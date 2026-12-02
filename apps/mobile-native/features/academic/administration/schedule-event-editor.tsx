import { useState } from "react";
import { View } from "react-native";
import { academicEventTypes, type AcademicEventCommand, type AcademicEventFields } from "../../../../../packages/academic/admin-schedule-events";
import type { LiveRow } from "../../../../../packages/native-parity/academic/administration/live";
import type { AcademicTransport } from "../client";
import { createCourseCommandTarget } from "../courses/write-client";
import { useCourseWrite } from "../courses/live-write";
import { Action, CourseDialog, Field, Ink, layout, Picker, splitDateTime, TimeFields } from "./ui";
import { type AcademicCopy, useAcademicCopy } from "../locale";

const types = (localize: AcademicCopy) => ({ official_exam: localize("Ujian resmi", "Official exam"), tryout: "Tryout", quiz: localize("Kuis", "Quiz"), general: localize("Umum", "General") });
const targets = new WeakMap<AcademicTransport, ReturnType<typeof createCourseCommandTarget<AcademicEventCommand>>>();
const blank: AcademicEventFields = { type: "official_exam", title: "", courseId: null, description: null,
  startDate: "", endDate: null, location: null };

function jakartaInstant(date: string, time: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const instant = date + "T" + time + ":00+07:00";
  if (!Number.isFinite(Date.parse(instant)) || splitDateTime(instant).date !== date) return null;
  return instant;
}

export function ScheduleEventEditor({ row, courses, transport, send, close, reload }: {
  row?: LiveRow; courses: { id: string; label: string }[]; transport: AcademicTransport; send: NonNullable<AcademicTransport["command"]>;
  close(): void; reload(): void;
}) {
  const localize = useAcademicCopy();
  let factory = targets.get(transport);
  if (!factory) {
    factory = createCourseCommandTarget<AcademicEventCommand>(send.bind(transport), undefined, "/api/native/academic-administration/schedule-events");
    targets.set(transport, factory);
  }
  const target = factory("", "POST");
  const previous = target.pending()?.draft;
  const source = previous && previous.action !== "delete" ? previous.fields : row?.academicEvent ?? blank;
  const [fields, setFields] = useState<AcademicEventFields>(source);
  const [start, setStart] = useState(() => splitDateTime(source.startDate));
  const [end, setEnd] = useState(() => splitDateTime(source.endDate ?? ""));
  const [deleting, setDeleting] = useState(previous?.action === "delete");
  const write = useCourseWrite(target, reload);
  const startDate = jakartaInstant(start.date, start.time);
  const endDate = jakartaInstant(end.date, end.time);
  const valid = fields.title.trim() && startDate && ((!end.date && !end.time) || (endDate && Date.parse(endDate) > Date.parse(startDate)));
  function save() {
    if (!valid || !startDate) return;
    const original = row?.academicEvent;
    const preserveInstant = (prior: string | null | undefined, next: string | null) => {
      if (!prior || !next) return next;
      const a = splitDateTime(prior), b = splitDateTime(next);
      return a.date === b.date && a.time === b.time ? prior : next;
    };
    const data = { ...fields, title: fields.title.trim(), startDate: preserveInstant(original?.startDate, startDate) ?? startDate,
      endDate: preserveInstant(original?.endDate, endDate) };
    write.submit(row && original ? { action: "edit", id: row.id, expectedRevision: original.revision, fields: data }
      : { action: "create", fields: data });
  }
  const retry = Boolean(previous);
  return <CourseDialog title={retry ? localize("Periksa perubahan agenda", "Check event changes") : deleting ? localize("Hapus agenda?", "Delete event?") : row ? localize("Edit agenda", "Edit event") : localize("Buat agenda", "Create event")} onClose={close} dismissDisabled={write.busy}>
    {retry ? <Ink>{previous?.action === "delete" ? localize("Penghapusan agenda", "Event deletion") : source.title}</Ink> : deleting ? <Ink>{row?.title}</Ink> : <>
      <Field label={localize("Judul", "Title")} value={fields.title} onChangeText={title => setFields({ ...fields, title })} maxLength={500} />
      <Picker label={localize("Jenis", "Type")} selected={fields.type} options={academicEventTypes.map(id => ({ id, label: types(localize)[id] }))}
        onSelect={id => setFields({ ...fields, type: academicEventTypes.find(type => type === id) ?? fields.type })} />
      <Picker label={localize("Mata kuliah", "Course")} selected={fields.courseId ?? ""} options={[{ id: "", label: localize("Semua mata kuliah", "All courses") }, ...courses]}
        onSelect={id => setFields({ ...fields, courseId: id || null })} />
      <TimeFields label={localize("mulai", "start")} {...start} setDate={date => setStart({ ...start, date })} setTime={time => setStart({ ...start, time })} />
      <TimeFields label={localize("selesai (opsional)", "end (optional)")} {...end} setDate={date => setEnd({ ...end, date })} setTime={time => setEnd({ ...end, time })} />
      <Field label={localize("Lokasi", "Location")} value={fields.location ?? ""} onChangeText={location => setFields({ ...fields, location: location || null })} maxLength={1000} />
      <Field label={localize("Keterangan", "Legend")} value={fields.description ?? ""} onChangeText={description => setFields({ ...fields, description: description || null })} maxLength={20000} multiline />
    </>}
    {write.status === "retry" ? <Ink>{localize("Hasil perubahan belum diketahui.", "Changes have yet to be confirmed.")}</Ink> : null}
    {write.stale ? <Ink>{localize("Data agenda telah berubah. Muat ulang untuk melihat perubahan.", "The event has changed. Reload to see the changes.")}</Ink> : null}
    {write.status === "denied" ? <Ink tone="error">{localize("Akses Admin diperlukan.", "Admin access is required.")}</Ink> : null}
    {write.status === "invalid" ? <Ink tone="error">{localize("Periksa judul, mata kuliah dan rentang waktu.", "Check the title, course and time range.")}</Ink> : null}
    <View style={layout.row}>
      <Action label={localize("Tutup", "Close")} onPress={close} disabled={write.busy} />
      {write.stale || write.status === "denied" ? <Action label={localize("Muat ulang", "Reload")} onPress={reload} />
        : write.status === "retry" ? <Action label={localize("Coba lagi", "Try again")} onPress={write.retry} />
        : deleting && row?.academicEvent ? <Action label={localize("Hapus agenda", "Delete event")} variation="destructive" disabled={!write.editable}
          onPress={() => write.submit({ action: "delete", id: row.id, expectedRevision: row.academicEvent!.revision, confirmed: true })} />
        : <Action label={localize("Simpan", "Save")} variation="default" onPress={save} disabled={!write.editable || !valid} />}
      {row?.academicEvent && !deleting && write.editable ? <Action label={localize("Hapus", "Delete")} onPress={() => setDeleting(true)} /> : null}
    </View>
  </CourseDialog>;
}
