import { randomUUID } from "expo-crypto";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import {
  pkaAnnouncementBodyLimit, pkaAnnouncementTitleLimit, validatePkaAnnouncementText,
  pkaAnnouncementLanguages, pkaAnnouncementTranslationDraft, presentPkaAnnouncement,
  type PkaAnnouncementEdit, type PkaAnnouncementRevision,
} from "../../../../../packages/academic/pka-announcement-edit";
import type { AcademicTransport } from "../client";
import { savePkaAnnouncement } from "./pka-edit-client";
import { Action, CourseDialog, Field, Ink, Picker, SaveButtons, layout } from "./ui";
import { useAcademicCopy } from "../locale";

type Pending = { draft: PkaAnnouncementEdit; requestId: string };

// A pending PATCH may have committed even after navigation aborted its response.
// Bind recovery to the verified transport and the exact announcement.
const pendingEdits = new WeakMap<AcademicTransport, Map<string, Pending>>();

export function PkaAnnouncementEditor({ id, initial, transport, cancel, saved }: {
  id: string; initial: PkaAnnouncementRevision; transport: AcademicTransport;
  cancel(): void; saved(): void;
}) {
  const localize = useAcademicCopy();
  const recovered = pendingEdits.get(transport)?.get(id);
  const translations = recovered?.draft.translations === undefined ? initial.translations : recovered.draft.translations;
  const [title, setTitle] = useState(recovered?.draft.title ?? initial.title);
  const [body, setBody] = useState(recovered?.draft.body ?? initial.body);
  const [titleEn, setTitleEn] = useState(translations?.en.title ?? "");
  const [bodyEn, setBodyEn] = useState(translations?.en.body ?? "");
  const [language, setLanguage] = useState<"id" | "en">("id");
  const [revision, setRevision] = useState(recovered?.draft.expectedRevision ?? initial.revision);
  const [conflict, setConflict] = useState<PkaAnnouncementRevision>();
  const [uncertain, setUncertain] = useState<Pending | undefined>(recovered);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef<AbortController | undefined>(undefined);
  useEffect(() => {
    return () => {
      inFlight.current?.abort();
      inFlight.current = undefined;
    };
  }, [transport]);

  function submit(pending: Pending) {
    if (inFlight.current) return;
    let commands = pendingEdits.get(transport);
    if (!commands) {
      commands = new Map();
      pendingEdits.set(transport, commands);
    }
    commands.set(id, pending);
    const active = new AbortController();
    inFlight.current = active;
    setError("");
    setBusy(true);
    savePkaAnnouncement(transport, id, pending.draft, pending.requestId, active.signal).then((result) => {
      if (active.signal.aborted) return;
      if (result.status === "uncertain") {
        setUncertain(pending);
        return;
      }
      if (commands.get(id) === pending) commands.delete(id);
      setUncertain(undefined);
      switch (result.status) {
        case "saved": saved(); break;
        case "conflict": setConflict(result.announcement); break;
        case "invalid": setError(localize("Periksa judul dan isi pengumuman.", "Check the announcement title and message.")); break;
        case "missing": setError(localize("Pengumuman tidak ditemukan.", "Announcement not found.")); break;
        case "denied": setError(localize("Akses admin diperlukan. Periksa sesi Anda.", "Admin access is required. Check your session.")); break;
        case "request_conflict": setError(localize("Identitas permintaan telah digunakan. Muat ulang pengumuman.", "This request ID has already been used. Reload the announcement.")); break;
      }
    }).catch(() => {
      if (!active.signal.aborted) setUncertain(pending);
    }).finally(() => {
      if (inFlight.current === active) inFlight.current = undefined;
      if (!active.signal.aborted) setBusy(false);
    });
  }

  function start() {
    const draft = { title: title.trim(), body: body.trim(), translations: pkaAnnouncementTranslationDraft(titleEn, bodyEn), expectedRevision: revision };
    const errorMessage = validatePkaAnnouncementText(draft);
    if (errorMessage) { setError(errorMessage); return; }
    submit({ draft, requestId: randomUUID() });
  }

  return <CourseDialog title={localize("Edit pengumuman PKA", "Edit PKA announcement")} onClose={cancel} dismissDisabled={busy}>
    <Picker label={localize("Bahasa konten", "Content language")} options={pkaAnnouncementLanguages} selected={language}
      onSelect={value => setLanguage(value === "en" ? "en" : "id")} disabled={busy || Boolean(uncertain)} compact />
    <Field label={localize("Judul pengumuman", "Announcement title")} value={language === "en" ? titleEn : title}
      maxLength={pkaAnnouncementTitleLimit} editable={!busy && !uncertain}
      onChangeText={value => { (language === "en" ? setTitleEn : setTitle)(value); setError(""); }} testID="academic-live-pka-edit-title" />
    <Field label={localize("Isi pengumuman", "Announcement message")} value={language === "en" ? bodyEn : body}
      maxLength={pkaAnnouncementBodyLimit} multiline editable={!busy && !uncertain}
      onChangeText={value => { (language === "en" ? setBodyEn : setBody)(value); setError(""); }} />
    {error ? <View accessibilityLiveRegion="assertive"><Ink tone="error">{error}</Ink></View> : null}
    {conflict ? <View style={layout.group} accessibilityLiveRegion="assertive">
      <Ink tone="error">{localize("Pengumuman sudah diubah. Tinjau teks terbaru sebelum menyimpan.", "The announcement has changed. Review the latest text before saving.")}</Ink>
      <Ink kind="strong">{presentPkaAnnouncement(conflict, language).title}</Ink>
      <Ink>{presentPkaAnnouncement(conflict, language).body}</Ink>
      <View style={layout.row}>
        <Action label={localize("Gunakan revisi terbaru", "Use latest revision")} onPress={() => { setRevision(conflict.revision); setConflict(undefined); }} />
        <Action label={localize("Batal", "Cancel")} onPress={cancel} />
      </View>
    </View> : null}
    {uncertain ? <View style={layout.group} accessibilityLiveRegion="assertive">
      <Ink>{localize("Hasil penyimpanan belum diketahui.", "The save has yet to be confirmed.")}</Ink>
      <View style={layout.row}>
        <Action label={localize("Periksa dengan percobaan ulang", "Retry to check status")} onPress={() => submit(uncertain)} disabled={busy} />
        <Action label={localize("Tutup", "Close")} onPress={cancel} disabled={busy} />
      </View>
    </View> : null}
    {!conflict && !uncertain ? <SaveButtons onSave={start} onCancel={cancel} busy={busy} /> : null}
  </CourseDialog>;
}
