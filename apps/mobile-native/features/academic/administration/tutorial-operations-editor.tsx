import { randomUUID } from "expo-crypto";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import type { AdminTutorialCommand, AdminTutorialSchedule, TutorialBooking, TutorialSlot, TutorialTutor } from "../../../../../packages/academic/admin-tutorial-operations";
import type { AcademicTransport } from "../client";
import { Action, CourseDialog, Field, Ink, layout, MultiChoice, Picker } from "./ui";
import { pendingTutorialOperation, submitTutorialOperation, type TutorialAttempt } from "./tutorial-operations-client";
import { getAcademicCopy, type AcademicLocale, useAcademicLocale, type AcademicCopy, useAcademicCopy } from "../locale";

export type TutorialTarget =
  | { kind: "create-availability" }
  | { kind: "delete-availability" | "assign"; slot: TutorialSlot }
  | { kind: "move" | "cancel"; slot: TutorialSlot; booking: TutorialBooking }
  | { kind: "qualifications"; tutor: TutorialTutor }
  | { kind: "recover" };

const labels = (localize: AcademicCopy) => ({
  "create-availability": localize("Tambah ketersediaan tutor", "Add tutor availability"), "delete-availability": localize("Hapus ketersediaan", "Delete availability"),
  assign: localize("Tugaskan sesi", "Assign session"), move: localize("Pindahkan sesi", "Move session"), cancel: localize("Batalkan sesi", "Cancel session"), qualifications: localize("Simpan kualifikasi", "Save qualifications"),
  recover: localize("Periksa perubahan tutorial", "Check tutorial changes"),
});
const errors = (localize: AcademicCopy): Record<string, string> => ({
  TUTOR_NOT_FOUND: localize("Tutor tidak ditemukan.", "Tutor not found."), TUTOR_ASSIGNMENT_SUBJECT_NOT_FOUND: localize("Tutor tidak ditemukan.", "Tutor not found."), NOT_A_TUTOR: localize("Pengguna ini bukan tutor.", "This user is not a tutor."), TUTOR_INACTIVE: localize("Tutor tidak aktif.", "This tutor is inactive."),
  COURSE_NOT_FOUND: localize("Mata kuliah tidak tersedia.", "Course unavailable."), COURSE_INACTIVE_OR_NOT_FOUND: localize("Mata kuliah tidak aktif.", "This course is inactive."),
  SLOT_NOT_FOUND: localize("Slot tidak tersedia.", "Slot unavailable."), TARGET_SLOT_NOT_FOUND: localize("Slot tujuan tidak tersedia.", "Destination slot unavailable."), BOOKING_NOT_FOUND: localize("Sesi tidak ditemukan.", "Session not found."),
  SLOT_ALREADY_BOOKED: localize("Slot sudah terisi atau memiliki riwayat sesi.", "This slot is booked or has a booking history."), TARGET_SLOT_BOOKED: localize("Slot tujuan sudah terisi.", "The destination slot is already booked."),
  BOOKING_TERMINAL_STATE: localize("Sesi sudah selesai atau dibatalkan.", "The session has ended or was cancelled."),
  TUTOR_SLOT_OVERLAP: localize("Waktu ini bertumpang tindih dengan ketersediaan tutor.", "This time overlaps the tutor's availability."), DUPLICATE_TUTOR_SLOT: localize("Slot ini sudah ada.", "This slot already exists."),
  INVALID_SESSION_DATE: localize("Tanggal sesi tidak valid.", "Invalid session date."), INVALID_DURATION_NOT_90_MINUTES: localize("Durasi sesi harus 90 menit.", "Sessions must last 90 minutes."),
  INVALID_TIME_FORMAT: localize("Masukkan jam dengan format HH:MM.", "Enter the time in HH:MM format."), LOCATION_REQUIRED_FOR_OFFLINE: localize("Isi lokasi sesi tatap muka.", "Enter the location for the in-person session."),
  TUTOR_NOT_ASSIGNED_TO_COURSE: localize("Tutor belum memiliki kualifikasi untuk mata kuliah ini.", "The tutor is not qualified to teach this course."),
  GROUP_NOT_FOUND: localize("Kelompok tidak ditemukan.", "Group not found."), GROUP_NOT_ACTIVE: localize("Kelompok tidak aktif.", "This group is inactive."),
  GROUP_COURSE_NOT_ENROLLED: localize("Kelompok belum terdaftar pada mata kuliah ini.", "The group is not enrolled in this course."),
  GROUP_HAS_NO_MEMBERS: localize("Kelompok belum memiliki anggota.", "The group has no members."), GROUP_NOT_ELIGIBLE: localize("Kelompok belum memenuhi syarat penugasan.", "The group does not meet assignment requirements."),
  TOTAL_QUOTA_EXCEEDED: localize("Kuota sesi kelompok sudah tercapai.", "The group has reached its session quota."), WEEKLY_QUOTA_EXCEEDED: localize("Kuota sesi mingguan kelompok sudah tercapai.", "The group has reached its weekly session quota."),
  REQUEST_CONFLICT: localize("Permintaan berubah. Muat ulang jadwal.", "The request has changed. Reload the schedule."),
  REVISION_CONFLICT: localize("Jadwal atau kualifikasi sudah berubah. Muat versi terbaru.", "The schedule or qualifications changed. Reload the latest version."),
});

export const tutorialSlotLabel = (slot: TutorialSlot, locale: AcademicLocale) => {
  const localize = getAcademicCopy(locale);
  return `${slot.date} · ${slot.start} ${localize("sampai", "to")} ${slot.end} WIB · ${slot.tutorName}`;
};

export function AdminTutorialEditor({ target, data, transport, close, refresh, saved, denied }: {
  target: TutorialTarget; data: AdminTutorialSchedule; transport: AcademicTransport; close(): void; refresh(): void;
  saved(action: AdminTutorialCommand["action"]): void; denied(): void;
}) {
  const academicLocale = useAcademicLocale();
  const localize = useAcademicCopy();
  const [tutorId, setTutor] = useState("");
  const [date, setDate] = useState(data.weekStart);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [mode, setMode] = useState<"online" | "offline">("online");
  const [location, setLocation] = useState("");
  const [reason, setReason] = useState("");
  const [groupId, setGroup] = useState("");
  const [courseId, setCourse] = useState("");
  const [topic, setTopic] = useState("");
  const [destinationId, setDestination] = useState("");
  const [chosenCourses, setChosenCourses] = useState(target.kind === "qualifications" ? target.tutor.courseIds : []);
  const [uncertain, setUncertain] = useState(() => pendingTutorialOperation(transport));
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState(false);
  const operation = useRef<AbortController | null>(null);
  useEffect(() => () => { operation.current?.abort(); }, [transport]);

  function submit(attempt: TutorialAttempt) {
    if (operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true);
    setError("");
    void submitTutorialOperation(transport, attempt, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      if (result.status === "saved") return saved(attempt.command.action);
      if (result.status === "denied") return denied();
      if (result.status === "uncertain") { setUncertain(pendingTutorialOperation(transport) ?? attempt); return; }
      setUncertain(undefined);
      setError(Object.hasOwn(errors(localize), result.code) ? errors(localize)[result.code] : localize("Periksa isian dan coba lagi.", "Check the fields and try again."));
      setStale(result.status === "missing" || result.code === "REQUEST_CONFLICT" || result.code === "REVISION_CONFLICT" ||
        result.code === "SLOT_ALREADY_BOOKED" || result.code === "TARGET_SLOT_BOOKED" || result.code === "BOOKING_TERMINAL_STATE");
    }).finally(() => {
      if (operation.current === controller) operation.current = null;
      if (!controller.signal.aborted) setBusy(false);
    });
  }

  function draft(): AdminTutorialCommand | null {
    if (target.kind === "recover") return null;
    if (target.kind === "qualifications") return { action: "qualifications", id: target.tutor.id,
      expectedRevision: target.tutor.revision, courseIds: chosenCourses };
    const explanation = reason.trim();
    if (!explanation) return null;
    if (target.kind === "create-availability") {
      const minutes = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
      const hour = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
      if (!tutorId || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !hour.test(start) || !hour.test(end) ||
        minutes(end) - minutes(start) !== 90 || (mode === "offline" && !location.trim())) return null;
      return { action: "create-availability", tutorId, sessionDate: date, startTime: start, endTime: end,
        mode, location: mode === "offline" ? location.trim() : null, reason: explanation };
    }
    if (target.kind === "delete-availability") return { action: "delete-availability", id: target.slot.id,
      expectedRevision: target.slot.revision, reason: explanation };
    if (target.kind === "assign") return groupId && courseId ? { action: "assign", id: target.slot.id,
      expectedRevision: target.slot.revision, groupId, courseId, topic: topic.trim() || null, reason: explanation } : null;
    if (!("booking" in target)) return null;
    const booking = { id: target.booking.id, expectedRevision: target.booking.revision, reason: explanation };
    if (target.kind === "cancel") return { ...booking, action: "cancel" };
    const destination = data.slots.find(slot => slot.id === destinationId && slot.id !== target.slot.id && !slot.booking);
    return destination ? { ...booking, action: "move", targetSlotId: destination.id, expectedTargetRevision: destination.revision } : null;
  }

  function save() {
    if (uncertain) return submit(uncertain);
    const command = draft();
    if (!command) {
      setError(target.kind === "create-availability" ? localize("Isi tutor, tanggal (YYYY-MM-DD), jam sesi 90 menit, dan alasan. Sesi tatap muka memerlukan lokasi.", "Enter the tutor, date (YYYY-MM-DD), time for a 90-minute slot and reason. In-person sessions need a location.") : localize("Lengkapi pilihan dan alasan perubahan.", "Complete the selection and reason for the change."));
      return;
    }
    submit({ command, requestId: randomUUID() });
  }

  const editable = !busy && !uncertain && !stale;
  const title = uncertain ? labels(localize).recover : target.kind === "qualifications" ? localize("Kualifikasi tutor", "Tutor qualifications") : labels(localize)[target.kind];
  const destructive = target.kind === "delete-availability" || target.kind === "cancel";
  const group = data.groups.find(item => item.id === groupId);
  const choices = group ? [...data.courses].sort((a, b) => Number(group.courseIds.includes(b.id)) - Number(group.courseIds.includes(a.id))) : data.courses;
  return <CourseDialog title={title} onClose={close} dismissDisabled={busy} testID="admin-tutorial-editor">
    {uncertain ? <Ink>{labels(localize)[uncertain.command.action]}{localize(". Hasil perubahan belum diketahui.", ". Changes have yet to be confirmed.")}</Ink> : <>
      {"slot" in target ? <Ink>{tutorialSlotLabel(target.slot, academicLocale)}</Ink> : null}
      {"booking" in target ? <Ink>{target.booking.label}</Ink> : null}
      {target.kind === "create-availability" ? <>
        <Picker label="Tutor" options={data.tutors} selected={tutorId} onSelect={setTutor} disabled={!editable} />
        <Field label={localize("Tanggal (YYYY-MM-DD)", "Date (YYYY-MM-DD)")} value={date} onChangeText={setDate} editable={editable} maxLength={10} />
        <Field label={localize("Jam mulai WIB", "Start time (WIB)")} value={start} onChangeText={setStart} placeholder="09:00" editable={editable} maxLength={5} />
        <Field label={localize("Jam selesai WIB", "End time (WIB)")} value={end} onChangeText={setEnd} placeholder="10:30" editable={editable} maxLength={5} />
        <Picker label={localize("Moda", "Mode")} options={[{ id: "online", label: localize("Daring", "Online") }, { id: "offline", label: localize("Tatap muka", "In person") }]}
          selected={mode} onSelect={value => setMode(value === "offline" ? "offline" : "online")} disabled={!editable} />
        {mode === "offline" ? <Field label={localize("Lokasi", "Location")} value={location} onChangeText={setLocation} editable={editable} maxLength={500} /> : null}
      </> : null}
      {target.kind === "assign" ? <>
        <Picker label={localize("Kelompok aktif", "Active groups")} options={data.groups} selected={groupId} onSelect={setGroup} disabled={!editable} />
        <Picker label={localize("Mata kuliah", "Course")} options={choices} selected={courseId} onSelect={setCourse} disabled={!editable} />
        <Field label={localize("Topik (opsional)", "Topic (optional)")} value={topic} onChangeText={setTopic} editable={editable} maxLength={2000} />
      </> : null}
      {target.kind === "move" ? <Picker label={localize("Slot pengganti", "Replacement slot")} options={data.slots.filter(slot => slot.id !== target.slot.id && !slot.booking)
        .map(slot => ({ id: slot.id, label: tutorialSlotLabel(slot, academicLocale) }))} selected={destinationId}
        onSelect={setDestination} disabled={!editable} /> : null}
      {target.kind === "qualifications" ? <>
        <Ink kind="strong">{target.tutor.label}</Ink>
        <MultiChoice label={localize("Mata kuliah yang dapat diajar", "Courses the tutor can teach")} options={data.courses} chosen={chosenCourses} change={setChosenCourses} disabled={!editable} />
      </> : target.kind !== "recover" ? <Field label={localize("Alasan perubahan", "Reason for change")} value={reason} onChangeText={setReason} multiline
        editable={editable} maxLength={2000} testID="admin-tutorial-reason" /> : null}
    </>}
    {error ? <Ink tone="error">{error}</Ink> : null}
    {busy ? <Ink>{localize("Menyimpan perubahan…", "Saving changes…")}</Ink> : null}
    <View style={layout.row}>
      <Action label={localize("Tutup", "Close")} onPress={close} disabled={busy} />
      {stale ? <Action label={localize("Muat ulang", "Reload")} onPress={refresh} /> : target.kind !== "recover" || uncertain
        ? <Action label={uncertain ? localize("Periksa hasil", "Check result") : labels(localize)[target.kind]} variation={destructive ? "destructive" : "default"}
          onPress={save} disabled={busy} testID="admin-tutorial-submit" /> : null}
    </View>
  </CourseDialog>;
}
