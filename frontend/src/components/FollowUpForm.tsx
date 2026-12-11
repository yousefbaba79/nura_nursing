import { type FormEvent, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { api, apiErrorMessage } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { whatsappUrl } from "../lib/whatsapp";
import { FOLLOW_UP_TYPES, FOLLOW_UP_STATUSES } from "../api/enums";
import { ConfirmDialog, ErrorBanner, AutoTextarea } from "./ui";
import type { FollowUp, Baby, NoteTemplate } from "../api/types";

interface Props {
  clientId: string;
  babies?: Baby[];
  clientPhone?: string | null;
  followUp?: FollowUp | null;
  onSaved: (followUp: FollowUp) => void;
  onCancel: () => void;
  onDeleted?: () => void;
}

function toLocalInput(value?: string | null) {
  if (!value) return "";
  const d = new Date(value);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function FollowUpForm({ clientId, babies, clientPhone, followUp, onSaved, onCancel, onDeleted }: Props) {
  const { t } = useTranslation();
  const { consultant } = useAuth();
  const [scheduledAt, setScheduledAt] = useState(toLocalInput(followUp?.scheduledAt));
  const [type, setType] = useState(followUp?.type || "CLINIC_VISIT");
  const [reason, setReason] = useState(followUp?.reason || "");
  const [notes, setNotes] = useState(followUp?.notes || "");
  const [status, setStatus] = useState(followUp?.status || "SCHEDULED");
  const [babyId, setBabyId] = useState(followUp?.babyId || "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const { data: noteTemplates } = useQuery({
    queryKey: ["note-templates"],
    queryFn: async () => (await api.get("/note-templates")).data.noteTemplates as NoteTemplate[],
  });

  function handleInsertTemplate(templateId: string) {
    const template = noteTemplates?.find((nt) => nt.id === templateId);
    if (!template) return;
    setNotes((cur) => (cur.trim() ? `${cur}\n${template.text}` : template.text));
  }

  const phone = clientPhone ?? followUp?.client?.phone ?? null;
  const showWhatsapp = !!consultant?.whatsappEnabled;

  function handleSendWhatsapp() {
    const url = phone ? whatsappUrl(phone, notes, consultant?.whatsappCountryCode) : null;
    if (!url) {
      setError(t("followUpForm.whatsappNoPhone"));
      return;
    }
    if (!notes.trim()) {
      setError(t("followUpForm.whatsappEmpty"));
      return;
    }
    setError("");
    window.open(url, "_blank", "noopener,noreferrer");
  }

  async function handleDelete() {
    if (!followUp) return;
    setDeleting(true);
    try {
      await api.delete(`/follow-ups/${followUp.id}`);
      setDeleteConfirm(false);
      onDeleted?.();
    } catch (err) {
      setError(apiErrorMessage(err, t("followUpForm.couldNotDelete")));
      setDeleteConfirm(false);
    } finally {
      setDeleting(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!scheduledAt) {
      setError(t("followUpForm.errorDateRequired"));
      return;
    }
    setSaving(true);
    setError("");
    try {
      const payload = {
        clientId,
        scheduledAt: new Date(scheduledAt).toISOString(),
        type,
        reason: reason || null,
        notes: notes || null,
        status,
        babyId: babyId || null,
      };
      const res = followUp ? await api.put(`/follow-ups/${followUp.id}`, payload) : await api.post("/follow-ups", payload);
      onSaved(res.data.followUp);
    } catch (err) {
      setError(apiErrorMessage(err, t("followUpForm.couldNotSave")));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <ErrorBanner message={error} />
      <div className="grid grid-cols-2 gap-4">
        <div className="col-span-2 sm:col-span-1">
          <label className="label" htmlFor="fu-scheduled">{t("followUpForm.dateTime")}</label>
          <input id="fu-scheduled" className="input" type="datetime-local" value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} required />
        </div>
        <div>
          <label className="label" htmlFor="fu-type">{t("followUpForm.type")}</label>
          <select id="fu-type" className="input" value={type} onChange={(e) => setType(e.target.value)}>
            {FOLLOW_UP_TYPES.map((ft) => (
              <option key={ft} value={ft}>
                {t(`enums.followUpType.${ft}`)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="fu-status">{t("followUpForm.status")}</label>
          <select id="fu-status" className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
            {FOLLOW_UP_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`enums.followUpStatus.${s}`)}
              </option>
            ))}
          </select>
        </div>
        {babies && babies.length > 0 && (
          <div>
            <label className="label" htmlFor="fu-baby">{t("followUpForm.relatedBaby")}</label>
            <select id="fu-baby" className="input" value={babyId} onChange={(e) => setBabyId(e.target.value)}>
              <option value="">{t("common.none")}</option>
              {babies.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.fullName}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      <div>
        <label className="label" htmlFor="fu-reason">{t("followUpForm.reason")}</label>
        <input id="fu-reason" className="input" value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
      <div>
        <div dir="ltr" className="mb-1 flex items-center justify-between gap-2">
          <label className="text-sm font-medium text-gray-700" htmlFor="fu-notes">{t("followUpForm.notes")}</label>
          {noteTemplates && noteTemplates.length > 0 && (
            <select
              className="input !w-auto text-sm"
              value=""
              onChange={(e) => {
                if (e.target.value) handleInsertTemplate(e.target.value);
                e.target.value = "";
              }}
            >
              <option value="">{t("followUpForm.insertTemplate")}</option>
              {noteTemplates.map((nt) => (
                <option key={nt.id} value={nt.id}>
                  {nt.label}
                </option>
              ))}
            </select>
          )}
        </div>
        <AutoTextarea id="fu-notes" className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        {showWhatsapp && (
          <div className="mt-2 flex justify-end">
            <button
              type="button"
              className="inline-flex items-center gap-1.5 rounded-md bg-green-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-50"
              onClick={handleSendWhatsapp}
              disabled={!notes.trim()}
              title={phone || undefined}
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden="true">
                <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.6.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.4.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 0 0 1.8-1.2 2.2 2.2 0 0 0 .1-1.2c0-.1-.2-.2-.5-.3Z" />
              </svg>
              {t("followUpForm.sendWhatsapp")}
            </button>
          </div>
        )}
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-gray-200 pt-3">
        {followUp ? (
          <button type="button" className="text-sm font-medium text-red-600 hover:underline" onClick={() => setDeleteConfirm(true)} disabled={saving}>
            {t("common.delete")}
          </button>
        ) : (
          <span />
        )}
        <div className="flex gap-2">
          <button type="button" className="btn-secondary" onClick={onCancel} disabled={saving}>
            {t("common.cancel")}
          </button>
          <button type="submit" className="btn-primary" disabled={saving}>
            {saving ? t("common.saving") : followUp ? t("common.saveChanges") : t("followUpForm.scheduleFollowUp")}
          </button>
        </div>
      </div>

      <ConfirmDialog
        open={deleteConfirm}
        title={t("followUpForm.deleteConfirmTitle")}
        description={t("followUpForm.deleteConfirmDescription")}
        confirmLabel={t("common.delete")}
        danger
        loading={deleting}
        onConfirm={handleDelete}
        onCancel={() => setDeleteConfirm(false)}
      />
    </form>
  );
}
