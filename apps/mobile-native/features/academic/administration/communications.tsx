import { useState } from "react";
import { View } from "react-native";
import {
  fixtureClock, type Announcement, type Broadcast, type BroadcastFields, type PkaSession, type PkaSessionFields,
} from "../../../../../packages/native-parity/academic/administration/fixtures";
import { getBroadcastAudience, validateBroadcast } from "../../../../../packages/native-parity/academic/administration/store";
import { pkaAnnouncementBodyLimit, pkaAnnouncementTitleLimit } from "../../../../../packages/academic/pka-announcement-edit";
import type { AcademicScreenProps } from "../contracts";
import { useAdministrationSnapshot, useAdministrationStore } from "./provider";
import {
  Action, CourseDialog, DataRow, Field, Ink, PagedRows, Picker, SaveButtons, SearchBox, Subheading, Tabs, TimeFields,
  combineDateTime, courseName, courseOptions, dateLabel, dateTimeLabel, idAndRevision, layout, matchWords,
  normalSearch, splitDateTime, useAdministrationMutation,
} from "./ui";
import { useAcademicLocale, useAcademicCopy, type AcademicCopy } from "../locale";

const targetOptions = (localize: AcademicCopy) => [
  { id: "all", label: localize("Semua pengguna", "All users") }, { id: "course", label: localize("Mata kuliah", "Course") }, { id: "user", label: localize("Pengguna tertentu", "Specific user") },
] as const;
const notificationTabs = (localize: AcademicCopy) => [{ id: "compose", label: localize("Tulis pesan", "Write a message") }, { id: "history", label: localize("Riwayat", "History") }] as const;
const initialBroadcast: BroadcastFields = { title: "", body: "", link: "", target: "all", targetId: "" };

export function AdministrationNotifications({ query, replace }: Pick<AcademicScreenProps, "query" | "replace">) {
  const academicLocale = useAcademicLocale();
  const localize = useAcademicCopy();
  const { records } = useAdministrationSnapshot();
  const mutation = useAdministrationMutation(useAdministrationStore());
  const tab = query.tab === "history" ? "history" : "compose";
  const [draft, setDraft] = useState<BroadcastFields>(initialBroadcast);
  const [error, setError] = useState("");
  const [detail, setDetail] = useState<Broadcast>();
  const users = records.users.map((entry) => ({ id: entry.id, label: `${entry.name} · ${entry.email}` }));
  const audience = (entry: BroadcastFields) => entry.target === "all" ? localize("Semua pengguna", "All users") : entry.target === "course" ? courseName(entry.targetId, academicLocale)
    : records.users.find((user) => user.id === entry.targetId)?.name ?? localize("Pengguna", "User");
  function setField<K extends keyof BroadcastFields>(field: K, value: BroadcastFields[K]) {
    setDraft((current) => ({ ...current, [field]: value }));
    setError("");
  }
  function send() {
    const message = validateBroadcast(records, draft);
    if (message) { setError(message); return; }
    const count = getBroadcastAudience(records, draft);
    mutation.run({ type: "broadcast.send", fields: draft }, {
      title: localize("Kirim notifikasi?", "Send notification?"), description: localize(`${draft.title.trim()} · ${audience(draft)} · ${count} penerima`, `${draft.title.trim()} · ${audience(draft)} · ${count} recipients`),
      confirmLabel: localize("Kirim notifikasi", "Send notification"), success: localize(`Notifikasi tercatat untuk ${count} penerima.`, `Notification recorded for ${count} recipients.`),
      after: () => { setDraft(initialBroadcast); replace("/admin/notifications?tab=history"); },
    });
  }
  return <>
    <Tabs options={notificationTabs(localize)} selected={tab} onSelect={(id) => replace(`/admin/notifications?tab=${id}`)} testID="academic-notifications-tab" />
    {mutation.feedback}
    {tab === "compose" ? <>
      <Picker label={localize("Penerima", "Recipients")} options={targetOptions(localize)} selected={draft.target} onSelect={(id) => {
        setDraft((current) => ({ ...current, target: id as BroadcastFields["target"], targetId: "" }));
        setError("");
      }} />
      {draft.target === "course" ? <Picker label={localize("Pilih mata kuliah", "Choose course")} options={courseOptions} selected={draft.targetId} onSelect={(id) => setField("targetId", id)} /> : null}
      {draft.target === "user" ? <Picker label={localize("Pilih pengguna", "Choose user")} options={users} selected={draft.targetId} onSelect={(id) => setField("targetId", id)} /> : null}
      <Field label={localize("Judul notifikasi", "Notification title")} value={draft.title} onChangeText={(text) => setField("title", text)} maxLength={100} testID="academic-broadcast-title" />
      <Field label={localize("Isi notifikasi", "Notification message")} value={draft.body} onChangeText={(text) => setField("body", text)} maxLength={500} multiline testID="academic-broadcast-message" />
      <Field label={localize("Tautan internal", "Internal link")} placeholder="/dashboard" value={draft.link} onChangeText={(text) => setField("link", text)} autoCapitalize="none" />
      {draft.title.trim() || draft.body.trim() ? <Subheading title={localize("Pratinjau notifikasi", "Preview notification")}>
        {draft.title.trim() ? <Ink kind="strong">{draft.title.trim()}</Ink> : null}
        {draft.body.trim() ? <Ink>{draft.body.trim()}</Ink> : null}
        <Ink kind="meta" tone="muted">{localize(`${audience(draft)} · ${getBroadcastAudience(records, draft)} penerima`, `${audience(draft)} · ${getBroadcastAudience(records, draft)} recipients`)}</Ink>
      </Subheading> : null}
      {error ? <View accessibilityLiveRegion="assertive"><Ink tone="error">{error}</Ink></View> : null}
      <View style={layout.row}><Action label={localize("Kirim notifikasi", "Send notification")} variation="default" onPress={send} disabled={mutation.blocked} testID="academic-broadcast-send" /></View>
    </> : <PagedRows rows={records.broadcasts} empty={localize("Belum ada notifikasi yang dikirim.", "No notifications have been sent yet.")} render={(entry) =>
      <DataRow key={entry.id} title={entry.title} description={`${audience(entry)} · ${dateTimeLabel(entry.createdAt, academicLocale)}`}
        detail={localize(`${entry.succeeded}/${entry.attempted} terkirim`, `${entry.succeeded}/${entry.attempted} sent`)} onPress={() => setDetail(entry)} />} />}
    {detail ? <CourseDialog title={detail.title} onClose={() => setDetail(undefined)}>
      <Ink>{detail.body}</Ink>
      <Ink>{localize(`${audience(detail)} · ${detail.attempted} penerima · ${detail.failed} gagal`, `${audience(detail)} · ${detail.attempted} recipients · ${detail.failed} failed`)}</Ink>
      <Ink kind="meta" tone="muted">{`${detail.link} · ${dateTimeLabel(detail.createdAt, academicLocale)}`}</Ink>
    </CourseDialog> : null}
  </>;
}

const pkaTabs = (localize: AcademicCopy) => [
  { id: "registrations", label: localize("Pendaftaran", "Registration") }, { id: "announcements", label: localize("Pengumuman", "Announcement") }, { id: "schedules", label: localize("Jadwal", "Schedules") },
] as const;
type PkaTab = (ReturnType<typeof pkaTabs>)[number]["id"];

export function AdministrationPka({ tab, navigate }: { tab: PkaTab; navigate(path: string): void }) {
  const localize = useAcademicCopy();
  return <>
    <Tabs options={pkaTabs(localize)} selected={tab} testID="academic-pka-tab"
      onSelect={(next) => { if (next !== tab) navigate(`/admin/tutorial-pka/${next}`); }} />
    {tab === "registrations" ? <Registrations /> : tab === "announcements" ? <Announcements /> : <Sessions />}
  </>;
}

function Registrations() {
  const academicLocale = useAcademicLocale();
  const localize = useAcademicCopy();
  const { records } = useAdministrationSnapshot();
  const [query, setQuery] = useState("");
  const [selection, setSelection] = useState("");
  const [showProof, setShowProof] = useState(false);
  const selected = records.registrations.find((entry) => entry.id === selection);
  const visible = records.registrations.filter((entry) => matchWords(normalSearch(query), [entry.fullName, entry.email, entry.faculty, entry.instagram]));
  return <>
    <SearchBox label={localize("Cari nama, email, fakultas, atau Instagram", "Search name, email, faculty or Instagram")} value={query} onChange={setQuery} testID="academic-pka-registration-search" />
    <PagedRows key={query} rows={visible} empty={localize("Belum ada pendaftaran PKA.", "No PKA registrations yet.")} filtered={Boolean(query)} render={(entry) =>
      <DataRow key={entry.id} title={entry.fullName} description={`${entry.faculty} · ${entry.email}`}
        detail={dateLabel(entry.createdAt, academicLocale)} onPress={() => { setSelection(entry.id); setShowProof(false); }} />} />
    {selected ? <CourseDialog title={selected.fullName} onClose={() => setSelection("")}>
      <Ink>{`${selected.faculty} · ${selected.email}`}</Ink>
      <Ink>{`@${selected.instagram}`}</Ink>
      <Ink>{selected.announcements ? localize("Menerima pengumuman", "Receiving announcements") : localize("Pengumuman dinonaktifkan", "Announcements disabled")}</Ink>
      <Ink kind="meta" tone="muted">{localize(`Terdaftar ${dateLabel(selected.createdAt, academicLocale)}`, `Registered ${dateLabel(selected.createdAt, academicLocale)}`)}</Ink>
      <Action label={showProof ? localize("Tutup bukti", "Close evidence") : localize("Lihat bukti", "View evidence")} onPress={() => setShowProof(!showProof)} testID="academic-pka-registration-proof" />
      {showProof ? <Subheading title={localize("Bukti mengikuti akun", "Proof of following")}>
        {selected.proof === "available" ? <Ink>{localize(`@${selected.instagram} · Mengikuti Zyx Academy`, `@${selected.instagram} · Following Zyx Academy`)}</Ink> :
          <Ink tone="error">{localize("Bukti belum tersedia. Minta pendaftar mengunggah ulang.", "Evidence unavailable. Ask the registrant to upload it again.")}</Ink>}
      </Subheading> : null}
    </CourseDialog> : null}
  </>;
}

function Announcements() {
  const academicLocale = useAcademicLocale();
  const localize = useAcademicCopy();
  const { records } = useAdministrationSnapshot();
  const mutation = useAdministrationMutation(useAdministrationStore());
  const [editing, setEditing] = useState<Announcement | "new">();
  const [selected, setSelected] = useState("");
  const [archived, setArchived] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const announcement = records.announcements.find((entry) => entry.id === selected);
  const rows = records.announcements.filter((entry) => entry.archived === archived).sort((left, right) => Number(right.pinned) - Number(left.pinned));
  function edit(next: Announcement | "new") {
    setSelected("");
    setEditing(next);
    setTitle(next === "new" ? "" : next.title);
    setBody(next === "new" ? "" : next.body);
  }
  return <>
    <View style={layout.row}><Action label={localize("Buat pengumuman", "Create announcement")} variation="default" onPress={() => edit("new")} testID="academic-pka-announcement-create" /></View>
    {mutation.feedback}
    {editing ? <Subheading title={editing === "new" ? localize("Pengumuman baru", "New announcement") : localize("Edit pengumuman", "Edit announcement")}>
      <Field label={localize("Judul pengumuman", "Announcement title")} value={title} onChangeText={setTitle} maxLength={pkaAnnouncementTitleLimit} />
      <Field label={localize("Isi pengumuman", "Announcement message")} value={body} onChangeText={setBody} maxLength={pkaAnnouncementBodyLimit} multiline />
      <SaveButtons saveLabel={editing === "new" ? localize("Kirim pengumuman", "Send announcement") : localize("Simpan", "Save")} busy={mutation.blocked}
        onCancel={() => setEditing(undefined)} onSave={() => {
          const initial = editing === "new" ? undefined : editing;
          const delivery = !initial && title.trim() && body.trim() ? {
            title: localize("Kirim pengumuman PKA?", "Send PKA announcement?"), description: localize(`${title.trim()} · ${records.registrations.length} peserta`, `${title.trim()} · ${records.registrations.length} participants`), confirmLabel: localize("Kirim pengumuman", "Send announcement"),
          } : {};
          mutation.run({ type: "pka.announcement.save", ...idAndRevision(initial), fields: { title, body } }, {
            ...delivery, success: initial ? localize("Pengumuman diperbarui.", "Announcement updated.") : localize("Pengumuman tercatat di riwayat.", "Announcement recorded in history."), after: () => setEditing(undefined),
          });
        }} />
    </Subheading> : null}
    <View style={layout.row}>
      <Action label={localize("Aktif", "Active")} selected={!archived} onPress={() => setArchived(false)} />
      <Action label={localize("Arsip", "Archived")} selected={archived} onPress={() => setArchived(true)} />
    </View>
    <PagedRows key={archived ? "archive" : "current"} rows={rows} empty={archived ? localize("Belum ada pengumuman di arsip.", "No archived announcements yet.") : localize("Belum ada pengumuman aktif.", "No active announcements yet.")}
      render={(entry) => <DataRow key={entry.id} title={entry.title} description={localize(`${dateLabel(entry.sentAt, academicLocale)} · ${entry.recipients} penerima`, `${dateLabel(entry.sentAt, academicLocale)} · ${entry.recipients} recipients`)}
        detail={entry.pinned ? localize("Disematkan", "Pinned") : undefined} onPress={() => setSelected(entry.id)} />} />
    {announcement ? <CourseDialog title={announcement.title} onClose={() => setSelected("")}>
      <Ink>{announcement.body}</Ink>
      <View style={layout.row}>
        <Action label="Edit" onPress={() => edit(announcement)} />
        {!announcement.archived ? <Action label={announcement.pinned ? localize("Lepas sematan", "Unpin") : localize("Sematkan", "Pin")} onPress={() => {
          setSelected("");
          mutation.run({ type: "pka.announcement.pin", id: announcement.id, revision: announcement.revision },
            { success: announcement.pinned ? localize("Sematan dilepas.", "Announcement unpinned.") : localize("Pengumuman disematkan.", "Announcement pinned.") });
        }} /> : null}
        <Action label={announcement.archived ? localize("Pulihkan", "Restore") : localize("Arsipkan", "Archive")} onPress={() => {
          setSelected("");
          mutation.run({ type: "pka.announcement.archive", id: announcement.id, revision: announcement.revision },
            { title: announcement.archived ? localize("Pulihkan pengumuman?", "Restore announcement?") : localize("Arsipkan pengumuman?", "Archive announcement?"),
              description: announcement.title, confirmLabel: announcement.archived ? localize("Pulihkan", "Restore") : localize("Arsipkan", "Archive"),
              success: announcement.archived ? localize("Pengumuman dipulihkan.", "Announcement restored.") : localize("Pengumuman diarsipkan.", "Announcement archived.") });
        }} />
      </View>
    </CourseDialog> : null}
  </>;
}

const future = (date: string) => Date.parse(date) > Date.parse(fixtureClock);
const sessionsTabs = (localize: AcademicCopy) => [{ id: "all", label: localize("Semua sesi", "All sessions") }, { id: "upcoming", label: localize("Akan datang", "Upcoming") }, { id: "past", label: localize("Riwayat", "History") }] as const;

function SessionForm({ initial, save, cancel, busy }: {
  initial?: PkaSession; save(fields: PkaSessionFields): void; cancel(): void; busy: boolean;
}) {
  const localize = useAcademicCopy();
  const current = splitDateTime(initial?.sessionAt ?? fixtureClock);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [date, setDate] = useState(current.date);
  const [time, setTime] = useState(initial ? current.time : "");
  const [meetLink, setMeetLink] = useState(initial?.meetLink ?? "");
  const at = combineDateTime(date, time);
  const informs = future(at) && (!initial || Boolean(meetLink.trim() && initial.meetLink !== meetLink.trim()));
  return <Subheading title={initial ? localize("Edit jadwal PKA", "Edit PKA schedule") : localize("Buat jadwal PKA", "Create PKA schedule")}>
    <Field label={localize("Judul sesi", "Session title")} value={title} onChangeText={setTitle} testID="academic-pka-session-title" />
    <TimeFields label={localize("sesi", "sessions")} date={date} time={time} setDate={setDate} setTime={setTime} />
    <Field label={localize("Tautan Meet (opsional)", "Meet link (optional)")} value={meetLink} onChangeText={setMeetLink} autoCapitalize="none" keyboardType="url" />
    {informs ? <Ink kind="meta" tone="muted">{localize("Peserta akan menerima pemberitahuan.", "Participants will receive a notification.")}</Ink> : null}
    <SaveButtons busy={busy} onSave={() => save({ title, sessionAt: at, meetLink })} onCancel={cancel} />
  </Subheading>;
}

function Sessions() {
  const academicLocale = useAcademicLocale();
  const localize = useAcademicCopy();
  const { records } = useAdministrationSnapshot();
  const mutation = useAdministrationMutation(useAdministrationStore());
  const [tab, setTab] = useState<(ReturnType<typeof sessionsTabs>)[number]["id"]>("all");
  const [editing, setEditing] = useState<PkaSession | "new">();
  const [selected, setSelected] = useState("");
  const session = records.sessions.find((entry) => entry.id === selected);
  const rows = records.sessions.filter((entry) => tab === "all" || (tab === "upcoming" ? future(entry.sessionAt) : !future(entry.sessionAt)))
    .sort((left, right) => Date.parse(right.sessionAt) - Date.parse(left.sessionAt));
  return <>
    <View style={layout.row}><Action label={localize("Buat jadwal PKA", "Create PKA schedule")} variation="default" onPress={() => setEditing("new")} testID="academic-pka-session-create" /></View>
    {mutation.feedback}
    {editing ? <SessionForm key={editing === "new" ? "new" : editing.id} initial={editing === "new" ? undefined : editing}
      busy={mutation.blocked} cancel={() => setEditing(undefined)} save={(fields) => {
        const initial = editing === "new" ? undefined : editing;
        const sends = future(fields.sessionAt) && (!initial || Boolean(fields.meetLink.trim() && fields.meetLink.trim() !== initial.meetLink));
        mutation.run({ type: "pka.session.save", ...idAndRevision(initial), fields }, {
          ...(sends ? { title: localize("Simpan dan beri tahu peserta?", "Save and notify participants?"), description: fields.title, confirmLabel: localize("Simpan jadwal", "Save schedule") } : {}),
          success: initial ? localize("Jadwal PKA diperbarui.", "PKA schedule updated.") : localize("Jadwal PKA dibuat.", "PKA schedule created."), after: () => setEditing(undefined),
        });
      }} /> : null}
    <Tabs<(ReturnType<typeof sessionsTabs>)[number]["id"]> options={sessionsTabs(localize)} selected={tab} onSelect={setTab} />
    <PagedRows key={tab} rows={rows} empty={localize("Belum ada jadwal PKA.", "No PKA sessions scheduled yet.")} render={(entry) =>
      <DataRow key={entry.id} title={entry.title} description={dateTimeLabel(entry.sessionAt, academicLocale)}
        detail={future(entry.sessionAt) ? localize(`${entry.recipients} penerima`, `${entry.recipients} recipients`) : localize("Sesi lampau", "Past session")} onPress={() => setSelected(entry.id)} />} />
    {session ? <CourseDialog title={session.title} onClose={() => setSelected("")}>
      <Ink>{dateTimeLabel(session.sessionAt, academicLocale)}</Ink>
      <Ink>{session.meetLink || localize("Tautan Meet belum tersedia.", "Meet link unavailable.")}</Ink>
      <View style={layout.row}>
        <Action label={localize("Edit jadwal", "Edit schedule")} onPress={() => { setSelected(""); setEditing(session); }} />
        <Action label={localize("Hapus jadwal", "Delete schedule")} variation="destructive" onPress={() => {
          setSelected("");
          mutation.run({ type: "pka.session.delete", id: session.id, revision: session.revision }, {
            title: localize("Hapus jadwal PKA?", "Delete PKA schedule?"), description: session.title, confirmLabel: localize("Hapus jadwal", "Delete schedule"), destructive: true, success: localize("Jadwal PKA dihapus.", "PKA session deleted."),
          });
        }} />
      </View>
    </CourseDialog> : null}
  </>;
}
