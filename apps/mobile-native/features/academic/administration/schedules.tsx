import { useState } from "react";
import { View } from "react-native";
import {
  fixtureClock, type AcademicEvent, type AcademicEventFields, type Booking, type BookingFields,
  type EventStatus, type EventType, type TutorSlot, type TutorSlotFields,
} from "../../../../../packages/native-parity/academic/administration/fixtures";
import { AdministrationCalendar } from "./calendar";
import type { AcademicScreenProps } from "../contracts";
import { useAdministrationSnapshot, useAdministrationStore } from "./provider";
import {
  Action, CourseDialog, DataRow, Field, Ink, MultiChoice, PagedRows, Picker, SaveButtons, Subheading, Tabs, TimeFields,
  combineDateTime, courseName, courseNames, courseOptions, dateTimeLabel, idAndRevision, layout, splitDateTime,
  useAdministrationMutation,
} from "./ui";
import { useAcademicLocale, useAcademicCopy, type AcademicCopy } from "../locale";

const views = (localize: AcademicCopy) => [
  { id: "calendar", label: localize("Kalender", "Calendar") }, { id: "academic", label: localize("Daftar jadwal", "Schedule list") },
  { id: "tutors", label: "Tutor" }, { id: "tickets", label: localize("Tiket", "Tickets") }, { id: "audit", label: localize("Jejak audit", "Audit trail") },
] as const;
type ScheduleView = (ReturnType<typeof views>)[number]["id"];
const types = (localize: AcademicCopy): readonly { id: EventType; label: string }[] => [
  { id: "official_exam", label: localize("Ujian resmi", "Official exam") }, { id: "tryout", label: localize("Tryout", "Mock exam") },
  { id: "quiz", label: localize("Kuis", "Quiz") }, { id: "general", label: localize("Umum", "General") },
];
const statuses = (localize: AcademicCopy): readonly { id: EventStatus; label: string }[] => [
  { id: "published", label: localize("Terbit", "Published") }, { id: "draft", label: localize("Draf", "Draft") }, { id: "archived", label: localize("Arsip", "Archived") },
];
const scopes = (localize: AcademicCopy) => [
  { id: "all", label: localize("Semua jadwal", "All schedules") },
  { id: "academic", label: localize("Jadwal akademik", "Academic schedule") },
  { id: "tutorial", label: localize("Sesi tutorial", "Tutorial sessions") },
] as const;
const allCourses = (localize: AcademicCopy) => [{ id: "", label: localize("Semua mata kuliah", "All courses") }, ...courseOptions];
const daysPerWeek = 7;
const dayMillis = 24 * 60 * 60 * 1000;
const fixtureMonday = Date.parse("2026-11-23T00:00:00+07:00");

function EventForm({ initial, onSave, onCancel }: { initial?: AcademicEvent; onSave(fields: AcademicEventFields): void; onCancel(): void }) {
  const localize = useAcademicCopy();
  const start = splitDateTime(initial?.startsAt ?? fixtureClock);
  const end = splitDateTime(initial?.endsAt ?? "");
  const [title, setTitle] = useState(initial?.title ?? "");
  const [type, setType] = useState<EventType>(initial?.type ?? "general");
  const [courseId, setCourseId] = useState(initial?.courseId ?? "");
  const [startDate, setStartDate] = useState(start.date);
  const [startTime, setStartTime] = useState(initial ? start.time : "");
  const [endDate, setEndDate] = useState(end.date);
  const [endTime, setEndTime] = useState(end.time);
  const [location, setLocation] = useState(initial?.location ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [status, setStatus] = useState<EventStatus>(initial?.status ?? "published");
  return <Subheading title={initial ? localize("Edit jadwal", "Edit schedule") : localize("Buat jadwal akademik", "Create academic schedule")}>
    <Field label={localize("Judul jadwal", "Schedule title")} value={title} onChangeText={setTitle} testID="academic-schedule-title" />
    <View style={layout.row}>
      <Picker label={localize("Jenis jadwal", "Schedule type")} options={types(localize)} selected={type} onSelect={(id) => setType(id as EventType)} />
      <Picker label={localize("Mata kuliah", "Course")} options={allCourses(localize)} selected={courseId} onSelect={setCourseId} />
      <Picker label="Status" options={statuses(localize)} selected={status} onSelect={(id) => setStatus(id as EventStatus)} />
    </View>
    <TimeFields label={localize("mulai", "start")} date={startDate} time={startTime} setDate={setStartDate} setTime={setStartTime} />
    <TimeFields label={localize("selesai (opsional)", "end (optional)")} date={endDate} time={endTime} setDate={setEndDate} setTime={setEndTime} />
    <Field label={localize("Lokasi", "Location")} value={location} onChangeText={setLocation} />
    <Field label={localize("Keterangan", "Legend")} value={description} onChangeText={setDescription} multiline />
    <SaveButtons onCancel={onCancel} onSave={() => onSave({ title, type, courseId,
      startsAt: combineDateTime(startDate, startTime), endsAt: combineDateTime(endDate, endTime), location, description, status })} />
  </Subheading>;
}

function SlotForm({ tutors, onSave, onCancel }: {
  tutors: { id: string; label: string }[]; onSave(fields: TutorSlotFields): void; onCancel(): void;
}) {
  const localize = useAcademicCopy();
  const [tutorId, setTutorId] = useState("");
  const [date, setDate] = useState(splitDateTime(fixtureClock).date);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [mode, setMode] = useState<"online" | "offline">("online");
  const [location, setLocation] = useState("");
  return <Subheading title={localize("Tambah ketersediaan tutor", "Add tutor availability")}>
    <Picker label={localize("Pilih tutor", "Choose a tutor")} selected={tutorId} onSelect={setTutorId} options={tutors} />
    <TimeFields label={localize("mulai", "start")} date={date} time={start} setDate={setDate} setTime={setStart} />
    <Field label={localize("Jam selesai (WIB)", "End time (WIB)")} placeholder="14:30" value={end} onChangeText={setEnd} maxLength={5} />
    <Picker label={localize("Moda", "Mode")} options={[{ id: "online", label: localize("Daring", "Online") }, { id: "offline", label: localize("Tatap muka", "In person") }]} selected={mode} onSelect={(id) => setMode(id as typeof mode)} />
    {mode === "offline" ? <Field label={localize("Lokasi", "Location")} value={location} onChangeText={setLocation} /> : null}
    <SaveButtons onCancel={onCancel} onSave={() => onSave({ tutorId, startsAt: combineDateTime(date, start),
      endsAt: combineDateTime(date, end), mode, location: mode === "offline" ? location : "" })} />
  </Subheading>;
}

type Editing = { kind: "event"; initial?: AcademicEvent } | { kind: "slot" } | { kind: "assign"; slot: TutorSlot }
  | { kind: "move" | "cancel"; booking: Booking } | { kind: "tutor"; id: string; revision: number; courseIds: string[] };
type Selection = { kind: "event" | "slot" | "ticket"; id: string };

function AssignForm({ edit, save, cancel }: { edit: Extract<Editing, { kind: "assign" }>; save(fields: BookingFields): void; cancel(): void }) {
  const academicLocale = useAcademicLocale();
  const localize = useAcademicCopy();
  const { records } = useAdministrationSnapshot();
  const [groupId, setGroupId] = useState("");
  const [courseId, setCourseId] = useState("");
  const [reason, setReason] = useState("");
  const group = records.groups.find((entry) => entry.id === groupId);
  const courseChoices = courseOptions.filter((option) => group?.courseIds.includes(option.id));
  return <Subheading title={localize("Tugaskan sesi tutorial", "Assign tutorial session")}>
    <Ink>{dateTimeLabel(edit.slot.startsAt, academicLocale)}</Ink>
    <Picker label={localize("Pilih kelompok aktif", "Choose active group")} selected={groupId} onSelect={(id) => { setGroupId(id); setCourseId(""); }}
      options={records.groups.filter((entry) => entry.status === "active").map((entry) => ({ id: entry.id, label: entry.name }))} />
    {group ? <Picker label={localize("Pilih mata kuliah", "Choose course")} options={courseChoices} selected={courseId} onSelect={setCourseId} /> : null}
    <Field label={localize("Alasan penugasan", "Assignment reason")} value={reason} onChangeText={setReason} multiline />
    <SaveButtons onCancel={cancel} onSave={() => save({ groupId, courseId, slotId: edit.slot.id, reason })} saveLabel={localize("Tugaskan sesi", "Assign session")} />
  </Subheading>;
}

function ChangeBookingForm({ edit, available, save, cancel }: {
  edit: Extract<Editing, { kind: "move" | "cancel" }>; available: { id: string; label: string }[];
  save(slotId: string, reason: string): void; cancel(): void;
}) {
  const localize = useAcademicCopy();
  const [slotId, setSlotId] = useState("");
  const [reason, setReason] = useState("");
  return <Subheading title={edit.kind === "move" ? localize("Pindahkan sesi", "Move session") : localize("Batalkan sesi", "Cancel session")}>
    {edit.kind === "move" ? <Picker label={localize("Pilih slot pengganti", "Choose replacement slot")} options={available} selected={slotId} onSelect={setSlotId} /> : null}
    <Field label={localize("Alasan perubahan", "Reason for change")} value={reason} onChangeText={setReason} multiline />
    <SaveButtons onCancel={cancel} onSave={() => save(slotId, reason)} saveLabel={edit.kind === "move" ? localize("Pindahkan sesi", "Move session") : localize("Batalkan sesi", "Cancel session")} />
  </Subheading>;
}

function TutorForm({ draft, save, cancel }: {
  draft: Extract<Editing, { kind: "tutor" }>; save(ids: string[]): void; cancel(): void;
}) {
  const localize = useAcademicCopy();
  const [courseIds, setCourseIds] = useState(draft.courseIds);
  return <Subheading title={localize("Sertifikasi tutor", "Tutor certification")}>
    <MultiChoice label={localize("Mata kuliah yang dapat diajar", "Courses the tutor can teach")} options={courseOptions} chosen={courseIds} change={setCourseIds} />
    <SaveButtons onSave={() => save(courseIds)} onCancel={cancel} />
  </Subheading>;
}

const parseWeek = (raw: string) => {
  const value = Number(raw);
  return Number.isFinite(value) ? Math.max(-520, Math.min(520, Math.trunc(value))) : 0;
};

export function AdministrationSchedules({ query, replace }: Pick<AcademicScreenProps, "query" | "replace">) {
  const academicLocale = useAcademicLocale();
  const localize = useAcademicCopy();
  const { records } = useAdministrationSnapshot();
  const mutation = useAdministrationMutation(useAdministrationStore());
  const view = views(localize).find((option) => option.id === query.tab)?.id ?? "calendar";
  const week = parseWeek(query.week);
  const [scope, setScope] = useState<(ReturnType<typeof scopes>)[number]["id"]>("all");
  const [course, setCourse] = useState("");
  const [selection, setSelection] = useState<Selection>();
  const [editing, setEditing] = useState<Editing>();
  const selectedEvent = selection?.kind === "event" ? records.academicEvents.find((event) => event.id === selection.id) : undefined;
  const selectedSlot = selection?.kind === "slot" ? records.slots.find((slot) => slot.id === selection.id) : undefined;
  const selectedTicket = selection?.kind === "ticket" ? records.tickets.find((ticket) => ticket.id === selection.id) : undefined;
  const selectedBooking = records.bookings.find((booking) => booking.slotId === selectedSlot?.id && booking.status === "scheduled");
  const tutorName = (id: string) => records.users.find((user) => user.id === id)?.name ?? "Tutor";
  const tutorChoices = records.users.filter((user) => user.roles.includes("tutor") && user.status === "active").map((user) => ({ id: user.id, label: user.name }));
  const start = fixtureMonday + week * daysPerWeek * dayMillis;
  const end = start + daysPerWeek * dayMillis;

  function updateUrl(next: ScheduleView, offset: number) {
    replace(`/admin/schedules?tab=${next}&week=${parseWeek(String(offset))}`);
  }

  const visibleEvents = records.academicEvents.filter((event) => {
    if (course && event.courseId !== course) return false;
    if (view === "academic") return true;
    const date = Date.parse(event.startsAt);
    return scope !== "tutorial" && date >= start && date < end;
  });
  const visibleSlots = records.slots.filter((slot) => {
    const date = Date.parse(slot.startsAt);
    const booking = records.bookings.find((entry) => entry.slotId === slot.id && entry.status === "scheduled");
    return scope !== "academic" && date >= start && date < end && (!course || booking?.courseId === course);
  });
  const calendarRows = [...visibleEvents.map((event) => ({ kind: "event" as const, row: event })),
    ...visibleSlots.map((slot) => ({ kind: "slot" as const, row: slot }))]
    .sort((left, right) => Date.parse(left.row.startsAt) - Date.parse(right.row.startsAt));
  function eventRow(event: AcademicEvent) {
    return <DataRow key={event.id} title={event.title} description={`${courseName(event.courseId, academicLocale)} · ${dateTimeLabel(event.startsAt, academicLocale)}`}
      detail={statuses(localize).find((option) => option.id === event.status)?.label} onPress={() => setSelection({ kind: "event", id: event.id })} />;
  }

  const cancelEdit = () => setEditing(undefined);
  const doneEditing = { after: cancelEdit };
  return <>
    <View style={layout.row}>
      <Action label={localize("Buat jadwal", "Create schedule")} variation="default" onPress={() => setEditing({ kind: "event" })} testID="academic-schedule-create" />
      <Action label={localize("Tambah ketersediaan", "Add availability")} onPress={() => setEditing({ kind: "slot" })} />
    </View>
    {mutation.feedback}
    {editing?.kind === "event" ? <EventForm key={editing.initial?.id ?? "new"} initial={editing.initial} onCancel={cancelEdit}
      onSave={(fields) => mutation.run({ type: "event.save", ...idAndRevision(editing.initial), fields },
        { ...doneEditing, success: editing.initial ? localize("Jadwal diperbarui.", "Schedule updated.") : localize("Jadwal dibuat.", "Schedule created."),
          review: () => {
            const latest = records.academicEvents.find((event) => event.id === editing.initial?.id);
            return latest ? <Ink>{`${latest.title} · ${dateTimeLabel(latest.startsAt, academicLocale)}`}</Ink> : null;
          } })} /> : null}
    {editing?.kind === "slot" ? <SlotForm tutors={tutorChoices} onCancel={cancelEdit} onSave={(fields) =>
      mutation.run({ type: "slot.create", fields }, { ...doneEditing, success: localize("Ketersediaan ditambahkan.", "Availability added.") })} /> : null}
    {editing?.kind === "assign" ? <AssignForm edit={editing} cancel={cancelEdit} save={(fields) =>
      mutation.run({ type: "booking.assign", fields }, { ...doneEditing, success: localize("Sesi ditugaskan.", "Session assigned.") })} /> : null}
    {editing?.kind === "move" || editing?.kind === "cancel" ? <ChangeBookingForm edit={editing} cancel={cancelEdit}
      available={records.slots.filter((slot) => !records.bookings.some((booking) => booking.slotId === slot.id && booking.status === "scheduled")
        && records.certifications.some((entry) => entry.id === slot.tutorId && entry.courseIds.includes(editing.booking.courseId)))
        .map((slot) => ({ id: slot.id, label: `${dateTimeLabel(slot.startsAt, academicLocale)} · ${tutorName(slot.tutorId)}` }))}
      save={(slotId, reason) => {
        const { id, revision } = editing.booking;
        if (editing.kind === "move") return mutation.run({ type: "booking.move", id, revision, slotId, reason },
          { ...doneEditing, success: localize("Sesi dipindahkan.", "Session moved.") });
        mutation.run({ type: "booking.cancel", id, revision, reason }, { ...doneEditing, title: localize("Batalkan sesi tutorial?", "Cancel tutorial session?"),
          description: reason, confirmLabel: localize("Batalkan sesi", "Cancel session"), destructive: true, success: localize("Sesi dibatalkan.", "Session cancelled.") });
      }} /> : null}
    {editing?.kind === "tutor" ? <TutorForm key={editing.id} draft={editing} cancel={cancelEdit} save={(courseIds) =>
      mutation.run({ type: "tutor.courses", id: editing.id, revision: editing.revision, courseIds }, { ...doneEditing, success: localize("Sertifikasi tutor diperbarui.", "Tutor certification updated.") })} /> : null}

    <Tabs options={views(localize)} selected={view} onSelect={(next) => updateUrl(next, week)} testID="academic-schedules-tab" />
    {view === "calendar" ? <>
      <View style={layout.row}>
        <Action label={localize("Hari ini", "Today")} onPress={() => updateUrl(view, 0)} />
        <Picker label={localize("Cakupan jadwal", "Schedule scope")} options={scopes(localize)} selected={scope} onSelect={(id) => setScope(id as typeof scope)} />
        <Picker label={localize("Mata kuliah", "Course")} options={allCourses(localize)} selected={course} onSelect={setCourse} />
      </View>
      <AdministrationCalendar start={splitDateTime(new Date(start).toISOString()).date}
        today={splitDateTime(fixtureClock).date} dayOffset={week} onPeriodChange={(direction) => updateUrl(view, week + direction)}
        events={calendarRows.map((item) => ({
          id: item.row.id,
          dateId: splitDateTime(item.row.startsAt).date,
          title: item.kind === "event" ? item.row.title : tutorName(item.row.tutorId),
          caption: item.kind === "event" ? `${dateTimeLabel(item.row.startsAt, academicLocale)} · ${courseName(item.row.courseId, academicLocale)}` :
            `${dateTimeLabel(item.row.startsAt, academicLocale)} · ${records.bookings.some((booking) => booking.slotId === item.row.id && booking.status === "scheduled") ? localize("Dipesan", "Booked") : localize("Tersedia", "Available")}`,
        }))}
        onEventPress={(id) => {
          const match = calendarRows.find((entry) => entry.row.id === id);
          if (match) setSelection({ kind: match.kind, id });
        }} />
    </> : null}
    {view === "academic" ? <>
      <Picker label={localize("Mata kuliah", "Course")} options={allCourses(localize)} selected={course} onSelect={setCourse} />
      <PagedRows key={course} rows={visibleEvents} empty={localize("Belum ada jadwal akademik.", "No academic schedules yet.")} render={eventRow} />
    </> : null}
    {view === "tutors" ? <PagedRows rows={records.certifications} empty={localize("Belum ada tutor terdaftar.", "No tutors registered yet.")} render={(certification) =>
      <DataRow key={certification.id} title={tutorName(certification.id)} description={courseNames(certification.courseIds, academicLocale)}
        detail={localize(`${records.slots.filter((slot) => slot.tutorId === certification.id).length} slot`, `${records.slots.filter((slot) => slot.tutorId === certification.id).length} slots`)}
        onPress={() => setEditing({ kind: "tutor", ...certification })} />} /> : null}
    {view === "tickets" ? <PagedRows rows={records.tickets} empty={localize("Belum ada tiket.", "No tickets yet.")} render={(ticket) =>
      <DataRow key={ticket.id} title={ticket.title} description={courseName(ticket.courseId, academicLocale)} detail={ticket.status === "open" ? localize("Terbuka", "Open") : localize("Selesai", "Completed")}
        onPress={() => setSelection({ kind: "ticket", id: ticket.id })} />} /> : null}
    {view === "audit" ? <PagedRows rows={records.audits} empty={localize("Belum ada perubahan jadwal.", "No schedule changes yet.")} render={(row) =>
      <DataRow key={row.id} title={row.action} description={row.reason} detail={row.target} />} /> : null}

    {selectedEvent ? <CourseDialog title={selectedEvent.title} onClose={() => setSelection(undefined)}>
      <Ink>{`${types(localize).find((option) => option.id === selectedEvent.type)?.label} · ${courseName(selectedEvent.courseId, academicLocale)}`}</Ink>
      <Ink>{[dateTimeLabel(selectedEvent.startsAt, academicLocale), selectedEvent.endsAt && dateTimeLabel(selectedEvent.endsAt, academicLocale)].filter(Boolean).join(localize(" sampai ", " to "))}</Ink>
      {selectedEvent.location ? <Ink>{selectedEvent.location}</Ink> : null}
      {selectedEvent.description ? <Ink>{selectedEvent.description}</Ink> : null}
      <View style={layout.row}>
        <Action label={localize("Edit jadwal", "Edit schedule")} onPress={() => { setSelection(undefined); setEditing({ kind: "event", initial: selectedEvent }); }} />
        <Action label={localize("Hapus jadwal", "Delete schedule")} variation="destructive" onPress={() => {
          setSelection(undefined);
          mutation.run({ type: "event.delete", id: selectedEvent.id, revision: selectedEvent.revision }, {
            title: localize("Hapus jadwal?", "Delete event?"), description: selectedEvent.title, confirmLabel: localize("Hapus jadwal", "Delete schedule"), destructive: true, success: localize("Jadwal dihapus.", "Schedule deleted."),
          });
        }} />
      </View>
    </CourseDialog> : null}
    {selectedSlot ? <CourseDialog title={tutorName(selectedSlot.tutorId)} onClose={() => setSelection(undefined)}>
      <Ink>{localize(`${dateTimeLabel(selectedSlot.startsAt, academicLocale)} sampai ${dateTimeLabel(selectedSlot.endsAt, academicLocale)}`, `${dateTimeLabel(selectedSlot.startsAt, academicLocale)} to ${dateTimeLabel(selectedSlot.endsAt, academicLocale)}`)}</Ink>
      <Ink>{selectedSlot.mode === "online" ? localize("Daring", "Online") : localize(`Tatap muka · ${selectedSlot.location}`, `In person · ${selectedSlot.location}`)}</Ink>
      {selectedBooking ? <>
        <Ink>{`${records.groups.find((group) => group.id === selectedBooking.groupId)?.name ?? localize("Kelompok", "Group")} · ${courseName(selectedBooking.courseId, academicLocale)}`}</Ink>
        <View style={layout.row}>
          <Action label={localize("Pindahkan sesi", "Move session")} onPress={() => { setSelection(undefined); setEditing({ kind: "move", booking: selectedBooking }); }} />
          <Action label={localize("Batalkan sesi", "Cancel session")} variation="destructive" onPress={() => { setSelection(undefined); setEditing({ kind: "cancel", booking: selectedBooking }); }} />
        </View>
      </> : <View style={layout.row}>
        <Action label={localize("Tugaskan sesi", "Assign session")} onPress={() => { setSelection(undefined); setEditing({ kind: "assign", slot: selectedSlot }); }} />
        <Action label={localize("Hapus slot", "Delete slot")} variation="destructive" onPress={() => {
          setSelection(undefined);
          mutation.run({ type: "slot.delete", id: selectedSlot.id, revision: selectedSlot.revision }, {
            title: localize("Hapus ketersediaan?", "Delete availability?"), description: dateTimeLabel(selectedSlot.startsAt, academicLocale), confirmLabel: localize("Hapus slot", "Delete slot"), destructive: true, success: localize("Slot dihapus.", "Slot deleted."),
          });
        }} />
      </View>}
    </CourseDialog> : null}
    {selectedTicket ? <CourseDialog title={selectedTicket.title} onClose={() => setSelection(undefined)}>
      <Ink>{courseName(selectedTicket.courseId, academicLocale)}</Ink>
      <Ink>{selectedTicket.body}</Ink>
    </CourseDialog> : null}
  </>;
}
