import { useState } from "react";
import { View } from "react-native";
import type { AdminChapter, AdminCourseOverview } from "../../../../../packages/native-parity/academic/courses/model";
import type { AdminChapterArchiveDraft, AdminChapterDraft, AdminChapterOrderDraft, CourseWriteTarget } from "../../../../../packages/native-parity/academic/courses/edit-contract";
import { useCourseWrite } from "./live-write";
import { Action, CourseDialog, CourseStatus, Field, Ink, layout } from "./ui";
import { type AcademicCopy, useAcademicCopy } from "../locale";

const errors = (localize: AcademicCopy) => ({
  invalid: localize("Periksa judul dan deskripsi bab.", "Check the chapter title and description."),
  denied: localize("Akses ditolak.", "Access denied."),
  missing: localize("Bab atau mata kuliah tidak ditemukan.", "Chapter or course not found."),
  conflict: localize("Bab sudah berubah. Muat versi terbaru sebelum mengedit lagi.", "The chapter has changed. Reload the latest version before editing."),
  retry: localize("Status penyimpanan belum diketahui. Coba lagi untuk memeriksa hasil.", "The save has yet to be confirmed. Try again to check the result."),
});

export function LiveChapterEditor({ chapter, edit, target, close, refresh }: {
  chapter?: AdminChapter;
  edit: NonNullable<AdminCourseOverview["chapterEdit"]>;
  target: CourseWriteTarget<AdminChapterDraft>;
  close(): void;
  refresh(): void;
}) {
  const localize = useAcademicCopy();
  const existing = target.pending();
  const [title, setTitle] = useState(existing?.draft.title ?? chapter?.title ?? "");
  const [description, setDescription] = useState(existing ? existing.draft.description ?? "" : chapter?.description ?? "");
  const [revision] = useState(existing?.draft.expectedRevision ?? edit.revision);
  const [invalidTitle, setInvalidTitle] = useState(false);
  function reload() {
    close();
    refresh();
  }

  const mutation = useCourseWrite(target, reload);
  const { status } = mutation;

  function submit() {
    if (!title.trim()) {
      setInvalidTitle(true);
      return;
    }
    mutation.submit({ title: title.trim(), description: edit.allowsDescription ? description.trim() || null : null, expectedRevision: revision });
  }

  return (
    <CourseDialog title={chapter ? localize("Edit bab", "Edit chapter") : localize("Tambah bab", "Add chapter")} onClose={close} dismissDisabled={mutation.busy} testID="course-chapter-dialog">
      <Field label={localize("Judul bab", "Chapter title")} value={title} maxLength={500} disabled={!mutation.editable} testID="course-chapter-title"
        onChangeText={(value) => { setTitle(value); setInvalidTitle(false); mutation.setStatus(null); }} />
      {edit.allowsDescription ? (
        <Field label={localize("Deskripsi bab", "Chapter description")} value={description} maxLength={20_000} disabled={!mutation.editable} multiline
          testID="course-chapter-description"
          onChangeText={(value) => { setDescription(value); mutation.setStatus(null); }} />
      ) : null}
      {invalidTitle ? <CourseStatus label={localize("Judul bab wajib diisi.", "Chapter title is required.")} error /> : null}
      {status === "retry" && mutation.confirmed ? (
        <View style={layout.group}>
          <CourseStatus label={localize("Bab sudah tersimpan.", "Chapter saved.")} />
          <Action label={localize("Muat rincian terbaru", "Reload chapter details")} onPress={mutation.retry} />
        </View>
      ) : status && status in errors(localize) ? <CourseStatus label={errors(localize)[status as keyof ReturnType<typeof errors>]} error
        retry={status === "retry" ? mutation.retry : undefined} /> : null}
      {mutation.stale ? <Action label={localize("Muat versi terbaru", "Load latest version")} onPress={reload} /> : null}
      {mutation.busy ? <CourseStatus label={localize("Menyimpan bab…", "Saving chapter…")} /> : null}
      <View style={layout.row}>
        <Action label={localize("Simpan bab", "Save chapter")} onPress={submit} variation="default" testID="course-chapter-save" disabled={!mutation.editable} />
        <Action label={localize("Batal", "Cancel")} onPress={close} variation="ghost" testID="course-chapter-cancel" disabled={mutation.busy} />
      </View>
    </CourseDialog>
  );
}

const structureErrors = (localize: AcademicCopy) => ({
  invalid: localize("Periksa data bab.", "Check the chapter details."), denied: localize("Akses ditolak.", "Access denied."), missing: localize("Bab atau mata kuliah tidak ditemukan.", "Chapter or course not found."),
  conflict: localize("Daftar bab sudah berubah. Muat versi terbaru.", "The chapter list has changed. Reload the latest version."),
  dependencies: localize("Bab masih digunakan oleh materi atau aktivitas. Selesaikan referensinya sebelum menghapus.", "Materials or activities still use this chapter. Resolve those references before deleting it."),
  retry: localize("Status perubahan belum diketahui. Coba lagi untuk memeriksa hasil.", "Changes have yet to be confirmed. Try again to check the result."),
});

function ChapterMutationFeedback({ mutation, reload }: {
  mutation: Pick<ReturnType<typeof useCourseWrite>, "status" | "busy" | "stale" | "retry">; reload(): void;
}) {
  const localize = useAcademicCopy();
  const { status } = mutation;
  return <>
    {mutation.busy ? <CourseStatus label={localize("Menyimpan perubahan…", "Saving changes…")} /> : null}
    {status && status in structureErrors(localize) ? <CourseStatus label={structureErrors(localize)[status as keyof ReturnType<typeof structureErrors>]}
      error retry={status === "retry" ? mutation.retry : undefined} /> : null}
    {mutation.stale || status === "dependencies" ? <Action label={localize("Muat versi terbaru", "Load latest version")} onPress={reload} /> : null}
  </>;
}

export function LiveChapterArchive({ chapter, revision, target, close, refresh }: {
  chapter: AdminChapter; revision: string; target: CourseWriteTarget<AdminChapterArchiveDraft>; close(): void; refresh(): void;
}) {
  const localize = useAcademicCopy();
  const reload = () => { close(); refresh(); };
  const mutation = useCourseWrite(target, reload);
  return <CourseDialog title={localize("Hapus bab?", "Delete chapter?")} onClose={close} dismissDisabled={mutation.busy} testID="course-chapter-archive-dialog">
    <Ink>{chapter.title}</Ink>
    <Ink kind="meta" tone="muted">{localize("Bab akan hilang dari mata kuliah.", "The chapter will be removed from the course.")}</Ink>
    <ChapterMutationFeedback mutation={mutation} reload={reload} />
    <View style={layout.row}>
      <Action label={localize("Hapus bab", "Delete chapter")} variation="destructive" disabled={!mutation.editable || mutation.status === "dependencies"}
        onPress={() => mutation.submit({ expectedRevision: revision, confirmed: true })} testID="course-chapter-archive-confirm" />
      <Action label={localize("Batal", "Cancel")} variation="ghost" onPress={close} disabled={mutation.busy} />
    </View>
  </CourseDialog>;
}

export function LiveChapterOrder({ chapters, revision, target, close, refresh }: {
  chapters: readonly AdminChapter[]; revision: string; target: CourseWriteTarget<AdminChapterOrderDraft>; close(): void; refresh(): void;
}) {
  const localize = useAcademicCopy();
  const existing = target.pending()?.draft.chapterIds;
  const byId = new Map(chapters.map(chapter => [chapter.id, chapter]));
  const initial = chapters.map(chapter => chapter.id);
  const [order, setOrder] = useState(existing ?? initial);
  const pageSize = 12;
  const [page, setPage] = useState(0);
  const reload = () => { close(); refresh(); };
  const mutation = useCourseWrite(target, reload);
  function move(index: number, offset: number) {
    if (!mutation.editable || index + offset < 0 || index + offset >= order.length) return;
    const next = [...order];
    [next[index], next[index + offset]] = [next[index + offset], next[index]];
    setOrder(next);
    setPage(Math.floor((index + offset) / pageSize));
  }
  const changed = order.some((id, index) => id !== initial[index]);
  return <CourseDialog title={localize("Susun bab", "Reorder chapters")} onClose={close} dismissDisabled={mutation.busy} testID="course-chapter-order-dialog">
    {order.slice(page * pageSize, (page + 1) * pageSize).map((id, offset) => {
      const index = page * pageSize + offset;
      return <View key={id} style={layout.group}>
        <Ink kind="strong">{`${index + 1}. ${byId.get(id)?.title ?? id}`}</Ink>
        <View style={layout.row}>
          <Action label={localize("Naikkan", "Move up")} testID={`course-chapter-up-${id}`} onPress={() => move(index, -1)} disabled={!mutation.editable || index === 0} />
          <Action label={localize("Turunkan", "Move down")} testID={`course-chapter-down-${id}`} onPress={() => move(index, 1)} disabled={!mutation.editable || index === order.length - 1} />
        </View>
      </View>;
    })}
    {order.length > pageSize ? <View style={layout.row}>
      <Action label={localize("Sebelumnya", "Previous")} onPress={() => setPage(page - 1)} disabled={page === 0} />
      <Ink kind="meta">{`${page + 1} / ${Math.ceil(order.length / pageSize)}`}</Ink>
      <Action label={localize("Berikutnya", "Next")} onPress={() => setPage(page + 1)} disabled={(page + 1) * pageSize >= order.length} />
    </View> : null}
    <ChapterMutationFeedback mutation={mutation} reload={reload} />
    <View style={layout.row}>
      <Action label={localize("Simpan urutan", "Save order")} variation="default" disabled={!mutation.editable || !changed}
        onPress={() => mutation.submit({ expectedRevision: revision, chapterIds: order })} testID="course-chapter-order-save" />
      <Action label={localize("Batal", "Cancel")} variation="ghost" onPress={close} disabled={mutation.busy} />
    </View>
  </CourseDialog>;
}
