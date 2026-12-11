# Database backups

The production D1 database (`nura-nursing-db`) is backed up in two ways:

1. **D1 Time Travel** (automatic, built into Cloudflare): restore the database to any
   minute in the last 30 days (paid Workers plan) or 7 days (free plan).
2. **Daily SQL dump to R2** (this repo): every day at 02:17 UTC the Worker's cron trigger
   dumps every table (schema + data) to the `nura-nursing-backups` R2 bucket as
   `daily/nura-backup-YYYY-MM-DDTHH-MM-SSZ.sql`. Dumps older than
   `BACKUP_RETENTION_DAYS` (default 90, set in `backend/wrangler.toml`) are deleted.

Code: `backend/src/lib/backup.ts`, wired up in `backend/src/worker.ts` (`scheduled`).

> These files contain patient health data and the consultant's password hash. Keep the
> bucket private (never enable public access or an `r2.dev` URL on it), and treat any
> downloaded copy accordingly.

## One-time setup

1. In the Cloudflare dashboard, open **R2 Object Storage** and enable R2 (the free tier
   covers this easily; Cloudflare may ask for a payment method).
2. Create the bucket and deploy:

   ```bash
   cd backend
   npx wrangler r2 bucket create nura-nursing-backups
   npm run deploy
   ```

   `wrangler deploy` registers the cron trigger. (Deploying before the bucket exists
   fails, leaving the previous version live.)

## Checking backups

```bash
cd backend
npx wrangler r2 object list nura-nursing-backups --remote   # or browse in the dashboard
```

Each run also logs `Backup written: <key> (<bytes> bytes)` (or `Backup failed: ...`) in
the Worker's logs (dashboard → Workers → nura-nursing-api → Logs). No data is logged.

## Downloading a backup

```bash
npx wrangler r2 object get nura-nursing-backups/daily/<file>.sql --remote --file=backup.sql
```

## Restoring

The dump is plain SQLite SQL and must be loaded into an **empty** database (it contains
`CREATE TABLE` statements and the `d1_migrations` history).

Safest path — restore into a new database, check it, then point the Worker at it:

```bash
npx wrangler d1 create nura-nursing-db-restore
npx wrangler d1 execute nura-nursing-db-restore --remote --file=backup.sql
npx wrangler d1 execute nura-nursing-db-restore --remote --command "SELECT count(*) FROM Client"
```

Then change `database_name` / `database_id` under `[[d1_databases]]` in
`backend/wrangler.toml` to the new database and run `npm run deploy`.

To try a backup locally instead: `npx wrangler d1 execute nura-nursing-db --local --file=backup.sql`
on a fresh local state (delete `backend/.wrangler/state` first).

For mistakes within the Time Travel window, `npx wrangler d1 time-travel restore
nura-nursing-db --timestamp=<ISO time>` restores in place and is usually quicker.

## Testing the backup job locally

```bash
cd backend
npm run db:migrate:local
npx wrangler dev --test-scheduled
curl "http://localhost:8787/__scheduled?cron=17+2+*+*+*"
```
