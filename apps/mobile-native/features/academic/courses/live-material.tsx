import { useState } from "react";
import { getSubcategoriesForLevel1, LEVEL1_CATEGORIES, type MaterialLevel1Category, type CourseMaterialSubcategory } from "../../../../../lib/course-materials";
import { View } from "react-native";
import {
  validAdminMaterialTitle, type AdminMaterialEditor, type AdminMaterialTitleDraft, type AdminMaterialTitleEdit, type CourseWriteTarget,
} from "../../../../../packages/native-parity/academic/courses/edit-contract";
import { DocumentSuggestion } from "./document-suggestion";
import { LiveCourseDelete } from "./live-delete";
import { useCourseWrite } from "./live-write";
import { Action, CourseDialog, CourseStatus, Field, Ink, Picker, layout } from "./ui";
import { type AcademicCopy, useAcademicCopy } from "../locale";

type Props = {
  initial: AdminMaterialTitleEdit;
  slug: string; documentId: string;
  target: CourseWriteTarget<AdminMaterialTitleDraft>;
  refresh(): void;
};

export function LivePdfTitleEdit({ initial, target, slug, documentId, refresh, onDeleted }: Props & { target: ReturnType<AdminMaterialEditor>; onDeleted(): void }) {
  const localize = useAcademicCopy();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Action label={target.pending() ? localize("Periksa penyimpanan", "Check save status") : localize("Edit dokumen", "Edit document")} onPress={() => setOpen(true)} testID="course-material-edit-title" />
      {target.remove && <LiveCourseDelete label={localize("Hapus dokumen", "Delete document")} name={initial.title} detail={localize("PDF ini akan dihapus dari materi mata kuliah.", "This PDF will be removed from the course materials.")}
        target={target.remove} revision={initial.revision} refresh={onDeleted} />}
      {open ? <PdfTitleForm slug={slug} documentId={documentId} initial={initial} target={target} close={() => setOpen(false)} refresh={refresh} /> : null}
    </>
  );
}

const errors = (localize: AcademicCopy) => ({
  invalid: localize("Periksa judul, tahun, kategori, dan pilihan bab.", "Check the title, year, category and selected chapter."),
  denied: localize("Akses ditolak.", "Access denied."),
  missing: localize("Dokumen atau mata kuliah tidak ditemukan.", "Document or course not found."),
  conflict: localize("Dokumen sudah berubah. Muat versi terbaru sebelum mengedit lagi.", "The document has changed. Reload the latest version before editing."),
  retry: localize("Status penyimpanan belum diketahui. Coba lagi untuk memeriksa hasil.", "The save has yet to be confirmed. Try again to check the result."),
});

function PdfTitleForm({ initial, target, close, refresh, slug, documentId }: Props & { close(): void }) {
  const localize = useAcademicCopy();
  const previous = target.pending();
  const [title, setTitle] = useState(previous?.draft.title ?? initial.title);
  const [metadata, setMetadata] = useState(previous?.draft.metadata ?? initial.metadata);
  const [editingMetadata, setEditingMetadata] = useState(Boolean(previous?.draft.metadata));
  const [year, setYear] = useState(metadata?.year?.toString() ?? "");
  const [revision] = useState(previous?.draft.expectedRevision ?? initial.revision);
  function reload() {
    close();
    refresh();
  }
  const mutation = useCourseWrite(target, reload);
  const { status } = mutation;

  function save() {
    const cleaned = title.trim();
    if (!validAdminMaterialTitle(cleaned)) {
      mutation.setStatus("invalid");
      return;
    }
    if (editingMetadata && metadata) {
      if (!metadata.chapterIds.length || (year && (!/^\d{4}$/.test(year) || +year < 1900 || +year > 2100))) {
        mutation.setStatus("invalid");
        return;
      }
      mutation.submit({ title: cleaned, expectedRevision: revision, metadata: { ...metadata, year: year ? Number(year) : null } });
    } else mutation.submit({ title: cleaned, expectedRevision: revision });
  }

  return (
    <CourseDialog title={localize("Edit dokumen", "Edit document")} onClose={close} dismissDisabled={mutation.busy} testID="course-material-title-dialog">
      <Field label={localize("Judul dokumen", "Document title")} value={title} maxLength={500} disabled={!mutation.editable} testID="course-material-title"
        onChangeText={(value) => { setTitle(value); mutation.setStatus(null); }} />
      {metadata && initial.chapters && <>
        <DocumentSuggestion slug={slug} id={documentId} source="pdf"
          values={{ title, category: metadata.type, subcategory: metadata.subcategory, year: year ? Number(year) : null }}
          disabled={!mutation.editable} onSuggested={suggestion => {
            setTitle(suggestion.title);
            if (suggestion.year !== null) setYear(String(suggestion.year));
            setMetadata({ ...metadata, type: suggestion.category, subcategory: suggestion.subcategory,
              chapterIds: suggestion.chapterIds.length ? suggestion.chapterIds : metadata.chapterIds });
            setEditingMetadata(true);
          }} />
        <Picker label={localize("Kategori", "Category")} selected={metadata.type} options={LEVEL1_CATEGORIES.map(({ value, label }) => ({ id: value, label }))}
          disabled={!mutation.editable} onSelect={type => { setMetadata({ ...metadata, type: type as MaterialLevel1Category, subcategory: null }); setEditingMetadata(true); }} />
        <Picker label={localize("Subkategori", "Subcategory")} selected={metadata.subcategory ?? ""} disabled={!mutation.editable}
          options={[{ id: "", label: localize("Tanpa subkategori", "No subcategory") }, ...getSubcategoriesForLevel1(metadata.type).map(({ value, label }) => ({ id: value, label }))]}
          onSelect={value => { setMetadata({ ...metadata, subcategory: value ? value as CourseMaterialSubcategory : null }); setEditingMetadata(true); }} />
        <Field label={localize("Tahun", "Year")} value={year} keyboardType="number-pad" maxLength={4} disabled={!mutation.editable}
          onChangeText={value => { setYear(value); setEditingMetadata(true); }} />
        <Ink kind="heading">{localize("Bab terkait", "Related chapter")}</Ink>
        {[...initial.chapters, ...metadata.chapterIds.filter(id => !initial.chapters!.some(chapter => chapter.id === id)).map(id => ({ id, title: id }))].map(chapter => {
          const selected = metadata.chapterIds.includes(chapter.id);
          return <Action key={chapter.id} label={chapter.title} selected={selected} disabled={!mutation.editable} onPress={() => {
            setMetadata({ ...metadata, chapterIds: selected ? metadata.chapterIds.filter(id => id !== chapter.id) : [...metadata.chapterIds, chapter.id] });
            setEditingMetadata(true);
          }} />;
        })}
      </>}
      {status === "retry" && mutation.confirmed ? (
        <View style={layout.group}>
          <CourseStatus label={localize("Dokumen sudah tersimpan.", "Document saved.")} />
          <Action label={localize("Muat rincian terbaru", "Reload chapter details")} onPress={mutation.retry} />
        </View>
      ) : status && status in errors(localize) ? (
        <CourseStatus label={errors(localize)[status as keyof ReturnType<typeof errors>]} retry={status === "retry" ? mutation.retry : undefined} error />
      ) : null}
      {mutation.stale ? <Action label={localize("Muat versi terbaru", "Load latest version")} onPress={reload} /> : null}
      {mutation.busy ? <CourseStatus label={localize("Menyimpan dokumen…", "Saving document…")} /> : null}
      <View style={layout.row}>
        <Action label={localize("Simpan", "Save")} variation="default" onPress={save} disabled={!mutation.editable} testID="course-material-save-title" />
        <Action label={localize("Batal", "Cancel")} variation="ghost" onPress={close} disabled={mutation.busy} />
      </View>
    </CourseDialog>
  );
}
