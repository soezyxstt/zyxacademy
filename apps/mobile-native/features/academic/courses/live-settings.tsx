import { useState } from "react";
import { View } from "react-native";
import { allowedCategories } from "../../../../../packages/academic/course-categories";
import type { AdminCourseEditDraft, AdminCourseEditor, CourseWriteTarget } from "../../../../../packages/native-parity/academic/courses/edit-contract";
import type { AdminCourseSectionResult } from "../../../../../packages/native-parity/academic/courses/sections";
import { CoursePricingFields, useCoursePricingFields } from "./live-pricing";
import { useCourseWrite } from "./live-write";
import { Action, CourseDialog, CourseStatus, Field, Picker, layout } from "./ui";
import { useAcademicCopy } from "../locale";

type Settings = AdminCourseSectionResult & { type: "settings" };
const categories = allowedCategories.map((id) => ({ id, label: id }));

export function LiveCourseEdit({ data, save, refresh }: { data: Settings; save: AdminCourseEditor; refresh(): void }) {
  const localize = useAcademicCopy();
  const [open, setOpen] = useState(false);
  const target = save(data.course.id);
  return (
    <>
      <Action label={target.pending() ? localize("Periksa penyimpanan", "Check save status") : localize("Edit informasi", "Edit details")} onPress={() => setOpen(true)} testID="course-settings-edit" />
      {open ? <EditForm data={data} target={target} close={() => setOpen(false)} refresh={refresh} /> : null}
    </>
  );
}

function EditForm({ data, target, close, refresh }: { data: Settings; target: CourseWriteTarget<AdminCourseEditDraft>; close(): void; refresh(): void }) {
  const localize = useAcademicCopy();
  const existing = target.pending();
  const [revision] = useState(existing?.draft.expectedRevision ?? data.revision);
  const [title, setTitle] = useState(existing?.draft.title ?? data.course.title);
  const [category, setCategory] = useState(existing?.draft.category ?? data.course.category);
  const [description, setDescription] = useState(existing ? existing.draft.description ?? "" : data.description ?? "");
  const pricing = useCoursePricingFields(existing?.draft.pricing ?? data.pricing);
  function reload() {
    close();
    refresh();
  }

  const mutation = useCourseWrite(target, reload);
  const { status, setStatus, editable: canEdit } = mutation;

  function submit() {
    if (!title.trim()) {
      setStatus("invalid");
      return;
    }
    try {
      mutation.submit({ title: title.trim(), category, description: description.trim() || null, expectedRevision: revision,
        pricing: pricing.serialize() });
    } catch {
      setStatus("invalid");
    }
  }

  const errors = {
    invalid: localize("Periksa nama, kategori, dan rentang waktu akses gratis.", "Check the name, category and period of free access."),
    denied: localize("Akses ditolak.", "Access denied."),
    missing: localize("Mata kuliah tidak ditemukan.", "No courses found."),
    conflict: localize("Data sudah berubah. Muat versi terbaru sebelum mengedit lagi.", "The data has changed. Reload the latest version before editing again."),
    retry: localize("Status penyimpanan belum diketahui. Coba lagi untuk memeriksa hasil.", "The save has yet to be confirmed. Try again to check the result."),
  };

  return (
    <CourseDialog title={localize("Edit informasi mata kuliah", "Edit course details")} onClose={close} dismissDisabled={status === "sending"}>
      <Field label={localize("Nama mata kuliah", "Course name")} value={title} maxLength={500} disabled={!canEdit}
        onChangeText={(value) => { setTitle(value); setStatus(null); }} testID="course-settings-title" />
      {!data.canonicalOnly ? (
        <>
          {canEdit ? (
            <Picker label={localize("Kategori", "Category")} selected={category} onSelect={(value) => { setCategory(value); setStatus(null); }}
              options={categories} testID="course-settings-category" />
          ) : null}
          <Field label={localize("Deskripsi", "Description")} value={description} maxLength={20_000} disabled={!canEdit} multiline
            onChangeText={(value) => { setDescription(value); setStatus(null); }} />
        </>
      ) : null}
      <CoursePricingFields pricing={pricing} disabled={!canEdit} onChange={() => setStatus(null)} />
      {status === "retry" && mutation.confirmed ? (
        <View style={layout.group}>
          <CourseStatus label={localize("Informasi mata kuliah sudah tersimpan.", "Course details saved.")} />
          <Action label={localize("Muat rincian terbaru", "Reload chapter details")} onPress={mutation.retry} />
        </View>
      ) : status && status in errors ? <CourseStatus label={errors[status as keyof typeof errors]} error
        retry={status === "retry" ? mutation.retry : undefined} /> : null}
      {mutation.stale ? <Action label={localize("Muat versi terbaru", "Load latest version")} onPress={reload} /> : null}
      {status === "sending" ? <CourseStatus label={localize("Menyimpan perubahan…", "Saving changes…")} /> : null}
      <View style={layout.row}>
        <Action label={localize("Simpan", "Save")} variation="default" onPress={submit} disabled={!canEdit} testID="course-settings-save" />
        <Action label={localize("Batal", "Cancel")} variation="ghost" onPress={close} disabled={status === "sending"} />
      </View>
    </CourseDialog>
  );
}
