import { randomUUID } from "expo-crypto";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { pkaScheduleCreationNeedsDelivery, type PkaLifecycleCommand } from "../../../../../packages/academic/pka-lifecycle";
import { pkaAnnouncementBodyLimit, pkaAnnouncementLanguages, pkaAnnouncementTitleLimit, pkaAnnouncementTranslationDraft, validatePkaAnnouncementText } from "../../../../../packages/academic/pka-announcement-edit";
import { isValidPkaScheduleText } from "../../../../../packages/academic/pka-schedule-edit";
import type { AcademicTransport } from "../client";
import { submitPkaLifecycle, type PkaLifecycleAttempt } from "./pka-lifecycle-client";
import { Action, combineDateTime, CourseDialog, Field, Ink, Picker, layout, splitDateTime } from "./ui";
import { useAcademicCopy } from "../locale";

type PkaCreateAction = "create-schedule" | "send-announcement";
export type PkaLifecycleTarget =
  | { action: PkaCreateAction }
  | { command: Exclude<PkaLifecycleCommand, { action: PkaCreateAction }>; title: string };
export type PkaLifecycleRecovery = { attempt: PkaLifecycleAttempt; target: PkaLifecycleTarget };
const attempts = new WeakMap<AcademicTransport, PkaLifecycleRecovery>();

export function recoverPkaLifecycle(transport: AcademicTransport) { return attempts.get(transport); }
export function clearPkaLifecycle(transport: AcademicTransport) { attempts.delete(transport); }

export function PkaLifecycleDialog({ target, recovery, transport, close, reload, saved, denied }: {
  target: PkaLifecycleTarget; recovery?: PkaLifecycleRecovery; transport: AcademicTransport;
  close(): void; reload(): void; saved(action: PkaLifecycleCommand["action"], delivery?: "queued"): void; denied(): void;
}) {
  const localize = useAcademicCopy();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [titleEn, setTitleEn] = useState("");
  const [bodyEn, setBodyEn] = useState("");
  const [language, setLanguage] = useState<"id" | "en">("id");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [meetLink, setMeetLink] = useState("");
  const [uncertain, setUncertain] = useState(recovery?.attempt);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => { pending.current?.abort(); pending.current = null; }, [target, transport]);

  function submit(attempt: PkaLifecycleAttempt) {
    if (pending.current) return;
    const request = new AbortController();
    pending.current = request;
    const recovery = { attempt, target };
    attempts.set(transport, recovery);
    setBusy(true);
    setError("");
    void submitPkaLifecycle(transport, attempt, request.signal).then(result => {
      if (request.signal.aborted) return;
      if (result.status === "uncertain") {
        setUncertain(attempt);
        return;
      }
      if (attempts.get(transport) === recovery) attempts.delete(transport);
      setUncertain(undefined);
      switch (result.status) {
        case "saved": saved(attempt.command.action, result.delivery); break;
        case "conflict": setConflict(true); break;
        case "missing": reload(); break;
        case "denied": denied(); break;
        case "invalid": setError(localize("Periksa judul, tanggal, jam dan tautan HTTPS.", "Check the title, date, time and HTTPS link.")); break;
      }
    }).catch(() => {
      if (!request.signal.aborted) setUncertain(attempt);
    }).finally(() => {
      if (pending.current === request) pending.current = null;
      if (!request.signal.aborted) setBusy(false);
    });
  }

  function confirm() {
    if ("command" in target) {
      submit({ command: target.command, requestId: randomUUID() });
      return;
    }
    if (target.action === "send-announcement") {
      const fields = { title: title.trim(), body: body.trim() };
      const error = validatePkaAnnouncementText(fields);
      if (error) { setError(error); return; }
      const translations = pkaAnnouncementTranslationDraft(titleEn, bodyEn);
      submit({ command: { action: "send-announcement", ...fields, ...(translations && { translations }) }, requestId: randomUUID() });
      return;
    }
    const sessionAt = combineDateTime(date, time);
    const dateValue = Date.parse(sessionAt);
    if (!isValidPkaScheduleText(title.trim()) || !Number.isFinite(dateValue)) {
      setError(localize("Isi judul, tanggal dan jam (WIB).", "Enter the title, date and time (WIB)."));
      return;
    }
    const normalized = splitDateTime(sessionAt);
    if (normalized.date !== date.trim() || normalized.time !== time.trim()) {
      setError(localize("Tanggal atau jam (WIB) tidak valid.", "Invalid date or time (WIB)."));
      return;
    }
    submit({ command: { action: "create-schedule", title: title.trim(), sessionAt, meetLink: meetLink.trim() || null }, requestId: randomUUID() });
  }

  const create = "action" in target && target.action === "create-schedule";
  const send = "action" in target && target.action === "send-announcement";
  const change = "command" in target ? target.command : null;
  const remove = change?.action === "delete-schedule";
  const toggle = change?.action === "announcement-state"
    ? change.field === "archived" ? change.value ? localize("Arsipkan", "Archive") : localize("Pulihkan", "Restore") : change.value ? localize("Sematkan", "Pin") : localize("Lepas sematan", "Unpin") : "";
  const heading = create ? localize("Buat jadwal PKA", "Create PKA schedule") : send ? localize("Buat pengumuman PKA", "Create PKA announcement") : remove ? localize("Hapus jadwal PKA?", "Delete PKA schedule?") : localize(`${toggle} pengumuman?`, `${toggle} announcement?`);
  const editable = !busy && !uncertain && !conflict;
  const pendingFields = uncertain?.command.action === "create-schedule" ? uncertain.command : undefined;
  const pendingAnnouncement = uncertain?.command.action === "send-announcement" ? uncertain.command : undefined;
  const upcoming = pkaScheduleCreationNeedsDelivery(new Date(combineDateTime(date, time)));
  return <CourseDialog title={heading} onClose={close} dismissDisabled={busy} testID="academic-live-pka-lifecycle">
    {"title" in target && <Ink kind="strong">{target.title}</Ink>}
    {create ? <>
      <Field label={localize("Judul sesi", "Session title")} value={pendingFields?.title ?? title} onChangeText={setTitle} maxLength={180} editable={editable} />
      <View style={layout.row}>
        <Field label={localize("Tanggal (YYYY-MM-DD)", "Date (YYYY-MM-DD)")} value={pendingFields?.sessionAt.slice(0, 10) ?? date} onChangeText={setDate} maxLength={10} editable={editable} />
        <Field label={localize("Jam (WIB)", "Time (WIB)")} value={pendingFields?.sessionAt.slice(11, 16) ?? time} onChangeText={setTime} maxLength={5} editable={editable} />
      </View>
      <Field label={localize("Tautan Meet", "Meet link")} value={pendingFields?.meetLink ?? meetLink} onChangeText={setMeetLink} maxLength={250}
        autoCapitalize="none" keyboardType="url" editable={editable} />
    </> : null}
    {send ? <>
      <Picker label={localize("Bahasa konten", "Content language")} options={pkaAnnouncementLanguages} selected={language}
        onSelect={value => setLanguage(value === "en" ? "en" : "id")} disabled={!editable} compact />
      <Field label={localize("Judul pengumuman", "Announcement title")}
        value={language === "en" ? pendingAnnouncement?.translations?.en.title ?? titleEn : pendingAnnouncement?.title ?? title}
        onChangeText={language === "en" ? setTitleEn : setTitle}
        maxLength={pkaAnnouncementTitleLimit} editable={editable} />
      <Field label={localize("Isi pengumuman", "Announcement message")}
        value={language === "en" ? pendingAnnouncement?.translations?.en.body ?? bodyEn : pendingAnnouncement?.body ?? body}
        onChangeText={language === "en" ? setBodyEn : setBody}
        maxLength={pkaAnnouncementBodyLimit} multiline editable={editable} />
      <Ink>{localize("Peserta PKA menerima pemberitahuan sesuai preferensi mereka.", "PKA participants receive notifications according to their preferences.")}</Ink>
    </> : null}
    {error ? <Ink tone="error">{error}</Ink> : null}
    {conflict ? <>
      <Ink tone="error">{localize("Data sudah berubah. Muat ulang sebelum melanjutkan.", "The data has changed. Reload before continuing.")}</Ink>
      <Action label={localize("Muat ulang", "Reload")} onPress={reload} />
    </> : uncertain ? <>
      <Ink>{localize("Hasil penyimpanan belum diketahui.", "The save has yet to be confirmed.")}</Ink>
      <Action label={localize("Periksa dengan percobaan ulang", "Retry to check status")} onPress={() => submit(uncertain)} disabled={busy} />
    </> : <View style={layout.row}>
      <Action label={create ? upcoming ? localize("Simpan dan beri tahu peserta", "Save and notify participants") : localize("Simpan jadwal", "Save schedule") : send ? localize("Kirim pengumuman", "Send announcement") : remove ? localize("Hapus jadwal", "Delete schedule") : toggle}
        variation={remove ? "destructive" : "default"} onPress={confirm} disabled={busy} />
      <Action label={localize("Batal", "Cancel")} onPress={close} disabled={busy} />
    </View>}
  </CourseDialog>;
}
