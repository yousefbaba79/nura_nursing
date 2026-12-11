// Daily D1 → R2 backup.
//
// Produces a plain SQL dump (schema + data) of every table in the D1
// database and stores it in the BACKUPS R2 bucket as
// `daily/nura-backup-YYYY-MM-DDTHH-MM-SSZ.sql`. The dump can be loaded into
// an empty D1 database with `wrangler d1 execute <db> --remote --file=<dump>`
// (see BACKUPS.md).
//
// Backups older than BACKUP_RETENTION_DAYS are deleted after each run.

const BACKUP_PREFIX = "daily/";
const DEFAULT_RETENTION_DAYS = 90;

interface SchemaRow {
  type: string;
  name: string;
  tbl_name: string;
  sql: string | null;
}

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

function sqlLiteral(value: unknown): string {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : "NULL";
  }
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "boolean") return value ? "1" : "0";
  if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
    const bytes =
      value instanceof ArrayBuffer
        ? new Uint8Array(value)
        : new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    let hex = "";
    for (const b of bytes) hex += b.toString(16).padStart(2, "0");
    return `X'${hex}'`;
  }
  if (Array.isArray(value)) {
    // D1 can return BLOBs as plain number arrays.
    return sqlLiteral(new Uint8Array(value as number[]));
  }
  return `'${String(value).replace(/'/g, "''")}'`;
}

// Tables managed internally by SQLite/D1 that must not be dumped.
function isInternalTable(name: string): boolean {
  return name.startsWith("sqlite_") || name.startsWith("_cf_");
}

export async function dumpDatabase(db: D1Database): Promise<string> {
  const { results: schema } = await db
    .prepare(
      `SELECT type, name, tbl_name, sql FROM sqlite_master
       WHERE sql IS NOT NULL AND type IN ('table', 'index', 'trigger', 'view')
       ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'index' THEN 1 WHEN 'view' THEN 2 ELSE 3 END, name`,
    )
    .all<SchemaRow>();

  const objects = schema.filter((row) => !isInternalTable(row.tbl_name));
  const tables = objects.filter((row) => row.type === "table");

  const out: string[] = [
    `-- Nura Nursing D1 backup`,
    `-- Created: ${new Date().toISOString()}`,
    `-- Restore into an EMPTY database: wrangler d1 execute <db> --remote --file=<this file>`,
    `PRAGMA defer_foreign_keys = TRUE;`,
    ``,
  ];

  for (const table of tables) {
    out.push(`${table.sql};`);
  }
  out.push("");

  let totalRows = 0;
  for (const table of tables) {
    const ident = quoteIdent(table.name);
    const { results: cols } = await db
      .prepare(`SELECT name FROM pragma_table_info(?)`)
      .bind(table.name)
      .all<{ name: string }>();
    if (cols.length === 0) continue;
    const colList = cols.map((c) => quoteIdent(c.name)).join(", ");

    const rows = await db
      .prepare(`SELECT ${colList} FROM ${ident} ORDER BY rowid`)
      .raw();
    totalRows += rows.length;
    out.push(`-- ${table.name}: ${rows.length} row(s)`);

    // One statement per row (like `wrangler d1 export`), so no single
    // statement runs into D1's per-statement size limit on restore.
    for (const row of rows) {
      out.push(`INSERT INTO ${ident} (${colList}) VALUES (${row.map(sqlLiteral).join(", ")});`);
    }
    out.push("");
  }

  for (const obj of objects) {
    if (obj.type !== "table") out.push(`${obj.sql};`);
  }

  out.push(`-- Total rows: ${totalRows}`, "");
  return out.join("\n");
}

async function pruneOldBackups(bucket: R2Bucket, retentionDays: number) {
  const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  let cursor: string | undefined;
  let deleted = 0;
  do {
    const page = await bucket.list({ prefix: BACKUP_PREFIX, cursor });
    const stale = page.objects
      .filter((obj) => obj.uploaded.getTime() < cutoff)
      .map((obj) => obj.key);
    if (stale.length > 0) {
      await bucket.delete(stale);
      deleted += stale.length;
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return deleted;
}

export async function runBackup(env: {
  DB: D1Database;
  BACKUPS: R2Bucket;
  BACKUP_RETENTION_DAYS?: string;
}) {
  const dump = await dumpDatabase(env.DB);
  const stamp = new Date().toISOString().replace(/\.\d+Z$/, "Z").replace(/:/g, "-");
  const key = `${BACKUP_PREFIX}nura-backup-${stamp}.sql`;

  await env.BACKUPS.put(key, dump, {
    httpMetadata: { contentType: "application/sql; charset=utf-8" },
  });

  // Never prune if the new backup didn't land.
  const written = await env.BACKUPS.head(key);
  if (!written) throw new Error(`Backup ${key} was not found after upload`);

  const parsed = Number.parseInt(env.BACKUP_RETENTION_DAYS ?? "", 10);
  const retentionDays = Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_RETENTION_DAYS;
  const pruned = await pruneOldBackups(env.BACKUPS, retentionDays);

  // Log only metadata — never data.
  console.log(`Backup written: ${key} (${written.size} bytes); pruned ${pruned} old backup(s)`);
  return { key, size: written.size, pruned };
}
