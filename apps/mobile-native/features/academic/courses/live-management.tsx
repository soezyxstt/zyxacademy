import { useState } from "react";
import { View } from "react-native";
import { allowedCategories } from "../../../../../packages/academic/course-categories";
import type { AdminCourseArchiveDraft, AdminCourseCreateDraft, CourseWriteTarget } from "../../../../../packages/native-parity/academic/courses/edit-contract";
import { CoursePricingFields, useCoursePricingFields } from "./live-pricing";
import { useCourseWrite } from "./live-write";
import { Action, CourseDialog, CourseStatus, Field, Ink, Picker, layout } from "./ui";
import { useAcademicCopy } from "../locale";

const categories = allowedCategories.map(id => ({ id, label: id }));
export function LiveCourseCreateForm({ target, close, saved, reload }: {
  target: CourseWriteTarget<AdminCourseCreateDraft>; close(): void; saved(): void; reload(): void;
}) {
  const localize = useAcademicCopy();
  const existing = target.pending()?.draft;
  const [id, setId] = useState(existing?.id ?? "");
  const [title, setTitle] = useState(existing?.title ?? "");
  const [category, setCategory] = useState(existing?.category ?? "");
  const [description, setDescription] = useState(existing?.description ?? "");
  const pricing = useCoursePricingFields(existing?.pricing);
  const [validation, setValidation] = useState<string | null>(null);
  const mutation = useCourseWrite(target, saved);
  const { busy, editable, status } = mutation;

  function submit() {
    const code = id.trim().toLowerCase();
    const name = title.trim();
    if (!/^[a-z0-9][a-z0-9-]{0,99}$/.test(code)) return setValidation(localize("ID harus diawali huruf kecil atau angka. Gunakan huruf kecil, angka, dan tanda hubung.", "Start the ID with a lowercase letter or digit. Use lowercase letters, digits and hyphens."));
    if (!name) return setValidation(localize("Nama mata kuliah wajib diisi.", "Course name is required."));
    if (!categories.some(option => option.id === category)) return setValidation(localize("Pilih kategori mata kuliah.", "Choose a course category."));
    try {
      const values = pricing.serialize();
      setValidation(null);
      mutation.submit({ id: code, title: name, category, description: description.trim() || null,
        pricing: values });
    } catch {
      setValidation(localize("Masukkan tanggal dan waktu WIB yang valid. Waktu akhir harus setelah waktu mulai.", "Enter valid dates and times in WIB. The end time must follow the start time."));
    }
  }

  const change = (set: (value: string) => void) => (value: string) => { set(value); setValidation(null); mutation.setStatus(null); };
  const errors = {
    invalid: localize("Periksa informasi mata kuliah.", "Check the course details."), exists: localize("ID mata kuliah sudah terdaftar.", "This course ID already exists."), denied: localize("Akses ditolak.", "Access denied."),
    missing: localize("Mata kuliah tidak ditemukan.", "No courses found."), conflict: localize("Data sudah berubah. Muat daftar terbaru.", "The data has changed. Reload the latest list."),
    retry: localize("Status penyimpanan belum diketahui. Coba lagi untuk memeriksa hasil.", "The save has yet to be confirmed. Try again to check the result."),
  };
  return <CourseDialog title={localize("Tambah mata kuliah", "Add course")} onClose={close} dismissDisabled={busy}>
    <Field label={localize("ID mata kuliah", "Course ID")} value={id} onChangeText={change(setId)} disabled={!editable} maxLength={100}
      autoCorrect={false} autoCapitalize="none" testID="course-field-id" />
    <Field label={localize("Nama mata kuliah", "Course name")} value={title} onChangeText={change(setTitle)} disabled={!editable} maxLength={500} testID="course-field-title" />
    <Picker label={localize("Kategori", "Category")} selected={category} disabled={!editable} onSelect={change(setCategory)} options={categories} testID="course-field-category" />
    <Field label={localize("Deskripsi", "Description")} value={description} multiline onChangeText={change(setDescription)} disabled={!editable} maxLength={20_000} />
    <CoursePricingFields pricing={pricing} disabled={!editable} onChange={() => { setValidation(null); mutation.setStatus(null); }} />
    {validation ? <CourseStatus label={validation} error /> : null}
    {status && status in errors ? <CourseStatus label={errors[status as keyof typeof errors]} error retry={status === "retry" ? mutation.retry : undefined} /> : null}
    {mutation.stale ? <Action label={localize("Muat daftar terbaru", "Reload list")} onPress={reload} /> : null}
    {busy ? <CourseStatus label={localize("Menyimpan mata kuliah…", "Saving course…")} /> : null}
    <View style={layout.row}>
      <Action label={localize("Simpan", "Save")} variation="default" onPress={submit} disabled={!editable} testID="course-save" />
      <Action label={localize("Batal", "Cancel")} variation="ghost" onPress={close} disabled={busy} />
    </View>
  </CourseDialog>;
}

export function LiveCourseArchive({ target, title, revision, saved, refresh }: {
  target: CourseWriteTarget<AdminCourseArchiveDraft>; title: string; revision: string; saved(): void; refresh(): void;
}) {
  const localize = useAcademicCopy();
  const [open, setOpen] = useState(false);
  return <>
    <Action label={target.pending() ? localize("Periksa pengarsipan", "Check archive status") : localize("Arsipkan mata kuliah", "Archive course")} variation="destructive"
      onPress={() => setOpen(true)} testID="course-archive" />
    {open ? <ArchiveDialog {...{ target, title, revision, saved, refresh }} close={() => setOpen(false)} /> : null}
  </>;
}

function ArchiveDialog({ target, title, revision, close, saved, refresh }: {
  target: CourseWriteTarget<AdminCourseArchiveDraft>; title: string; revision: string; close(): void; saved(): void; refresh(): void;
}) {
  const localize = useAcademicCopy();
  const mutation = useCourseWrite(target, saved);
  const { busy, status } = mutation;
  const errors = {
    invalid: localize("Konfirmasi pengarsipan tidak valid.", "Invalid archive confirmation."), denied: localize("Akses ditolak.", "Access denied."), missing: localize("Mata kuliah tidak ditemukan.", "No courses found."),
    conflict: localize("Mata kuliah sudah berubah. Muat versi terbaru.", "The course has changed. Reload the latest version."),
    dependencies: localize("Mata kuliah masih memiliki data terkait. Selesaikan referensinya sebelum mengarsipkan.", "This course has related data. Resolve the references before archiving."),
    retry: localize("Status pengarsipan belum diketahui. Coba lagi untuk memeriksa hasil.", "Archiving has yet to be confirmed. Retry to check the result."),
  };
  return <CourseDialog title={localize("Arsipkan mata kuliah?", "Archive course?")} onClose={close} dismissDisabled={busy}>
    <Ink>{title}</Ink>
    <Ink kind="meta" tone="muted">{localize("Mata kuliah akan hilang dari daftar aktif dan akses offline terkait akan dicabut.", "The course will leave the active list and its offline access will be revoked.")}</Ink>
    {status && status in errors ? <CourseStatus label={errors[status as keyof typeof errors]} error retry={status === "retry" ? mutation.retry : undefined} /> : null}
    {mutation.stale || status === "dependencies" ? <Action label={localize("Muat versi terbaru", "Load latest version")} onPress={() => { close(); refresh(); }} /> : null}
    {busy ? <CourseStatus label={localize("Mengarsipkan mata kuliah…", "Archiving course…")} /> : null}
    <View style={layout.row}>
      <Action label={localize("Arsipkan", "Archive")} variation="destructive" onPress={() => mutation.submit({ expectedRevision: revision, confirmed: true })}
        disabled={!mutation.editable || status === "dependencies"} testID="course-archive-confirm" />
      <Action label={localize("Batal", "Cancel")} variation="ghost" onPress={close} disabled={busy} />
    </View>
  </CourseDialog>;
}
