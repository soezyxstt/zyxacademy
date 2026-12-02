import { useState } from "react";
import { View } from "react-native";
import type {
  AdminFlashcardDraft, AdminFlashcardEditor, AdminFlashcardSetDraft, AdminFlashcardStatus, CourseWriteTarget,
} from "../../../../../packages/native-parity/academic/courses/edit-contract";
import type { AdminCourseSectionResult } from "../../../../../packages/native-parity/academic/courses/sections";
import { LiveCourseDelete } from "./live-delete";
import { useCourseWrite } from "./live-write";
import { Action, CourseDialog, CourseStatus, DataRow, Field, Ink, Picker, SearchBox, layout } from "./ui";
import { type AcademicCopy, useAcademicCopy, useAcademicLocale } from "../locale";

type Flashcards = Extract<AdminCourseSectionResult, { type: "flashcards" }>;
type FlashcardSet = Flashcards["sets"][number];
type Flashcard = FlashcardSet["cards"][number];
type FormProps<Draft> = { title: string; initial: Draft; target: CourseWriteTarget<Draft>; close(): void; refresh(): void };
type Editor = { kind: "set"; set?: FlashcardSet } | { kind: "card"; set: FlashcardSet; card?: Flashcard };

const statusLabel = (localize: AcademicCopy) => ({
  draft: localize("Draf", "Draft"), in_review: localize("Dalam tinjauan", "In review"), published: localize("Terbit", "Published"), retired: localize("Diarsipkan", "Archived"),
});
const publicationOptions = (localize: AcademicCopy) => {
  const labels = statusLabel(localize);
  return [
    { id: "published", label: labels.published },
    { id: "draft", label: labels.draft },
    { id: "retired", label: labels.retired },
  ] as const;
};

export function LiveFlashcards({ data, editor, refresh }: { data: Flashcards; editor?: AdminFlashcardEditor; refresh(): void }) {
  const localize = useAcademicCopy();
  const english = useAcademicLocale() === "en";
  const [search, setSearch] = useState("");
  const [chapter, setChapter] = useState("");
  const [status, setStatus] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [cardId, setCardId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editor | null>(null);
  const writable = data.writable && editor;
  const courseId = data.course.id;
  const aliases = new Map(data.chapters.flatMap(({ id, legacyId }) => legacyId ? [[legacyId, id] as const] : []));
  const chapterOptions = new Map([...(data.legacyChapters ?? []).filter(({ id }) => !aliases.has(id)), ...data.chapters]
    .map(({ id, title }) => [id, title]));
  const matchesChapter = (id: string | null) => !chapter || (chapter === "unassigned" ? !id : Boolean(id && (aliases.get(id) ?? id) === chapter));
  const term = search.trim().toLocaleLowerCase("id");
  const sets = data.sets.filter(set =>
    matchesChapter(set.chapterId) &&
    (!status || set.status === status) &&
    ([set.title, set.translations?.en.title].some(title => title?.toLocaleLowerCase("id").includes(term))
      || set.cards.some(card => [card.front, card.back, card.translations?.en.front, card.translations?.en.back]
        .some(value => value?.toLocaleLowerCase("id").includes(term)))));
  const close = () => setEditing(null);

  return <>
    <SearchBox label={localize("Cari set atau kartu", "Search sets or cards")} value={search} onChange={setSearch} />
    <View style={layout.row}>
      {chapterOptions.size ? <Picker label={localize("Filter bab", "Filter chapters")} compact options={[
        { id: "", label: localize("Semua bab", "All chapters") }, { id: "unassigned", label: localize("Tanpa bab", "No chapter") },
        ...Array.from(chapterOptions, ([id, label]) => ({ id, label })),
      ]} selected={chapter} onSelect={setChapter} /> : null}
      <Picker label={localize("Filter status", "Filter by status")} compact options={[
        { id: "", label: localize("Semua status", "All statuses") }, ...publicationOptions(localize), { id: "in_review", label: statusLabel(localize).in_review },
      ]} selected={status} onSelect={setStatus} />
      {writable && data.canCreateSet ? <Action label={writable.saveSet(courseId).pending() ? localize("Periksa set baru", "Check new set") : localize("Buat set", "Create set")}
        variation="default" onPress={() => setEditing({ kind: "set" })} testID="course-flashcard-create-set" /> : null}
    </View>
    {sets.length ? sets.map(set => <View key={set.id}>
      <DataRow title={english ? set.translations?.en.title ?? set.title : set.title} description={statusLabel(localize)[set.status]} detail={localize(`${set.cards.length} kartu`, `${set.cards.length} cards`)} expanded={open === set.id}
        onPress={() => setOpen(open === set.id ? null : set.id)} />
      {open === set.id ? <View style={layout.group}>
        {writable ? <View style={layout.row}>
          <Action label={writable.saveCard(courseId, set.id).pending() ? localize("Periksa kartu baru", "Check new card") : localize("Tambah kartu", "Add card")}
            onPress={() => setEditing({ kind: "card", set })} />
          {set.revision ? <Action label={writable.saveSet(courseId, set.id).pending() ? localize("Periksa perubahan set", "Check set changes") : localize("Edit set kartu", "Edit flashcard set")}
            onPress={() => setEditing({ kind: "set", set })} /> : null}
          {set.deleteRevision ? <LiveCourseDelete label={localize("Hapus set", "Delete set")} name={set.title}
            detail={localize(`Penghapusan juga menghapus ${set.cards.length} kartu.`, `This will also delete ${set.cards.length} cards.`)}
            dependencyError={localize("Set ini memiliki kartu atau riwayat belajar terkait. Ubah status terbit untuk menyembunyikannya.", "This set has cards or related study history. Change its publication status to hide it.")}
            revision={set.deleteRevision} target={writable.remove(courseId, set.id)} refresh={refresh} /> : null}
        </View> : null}
        {set.cards.map(card => {
          const explanation = (english ? card.translations?.en.explanation : undefined) ?? card.explanation;
          return <View key={card.id} style={layout.compact}>
          <DataRow title={english ? card.translations?.en.front ?? card.front : card.front} detail={card.status ? statusLabel(localize)[card.status] : undefined} expanded={cardId === card.id}
            onPress={() => setCardId(cardId === card.id ? null : card.id)} />
          {cardId === card.id ? <>
            <Ink>{english ? card.translations?.en.back ?? card.back : card.back}</Ink>
            {explanation ? <Ink tone="muted">{explanation}</Ink> : null}
            {writable && card.revision ? <View style={layout.row}>
              <Action label={writable.saveCard(courseId, set.id, card.id).pending() ? localize("Periksa perubahan kartu", "Check card changes") : localize("Edit kartu", "Edit card")}
                onPress={() => setEditing({ kind: "card", set, card })} />
              <LiveCourseDelete label={localize("Hapus kartu", "Delete card")} name={card.front} detail={localize("Kartu ini akan dihapus permanen.", "This card will be permanently deleted.")}
                dependencyError={localize("Kartu ini memiliki riwayat belajar. Ubah status terbit untuk menyembunyikannya.", "This card has study history. Change its publication status to hide it.")}
                revision={card.revision} target={writable.remove(courseId, set.id, card.id)} refresh={refresh} />
            </View> : null}
          </> : null}
          </View>;
        })}
      </View> : null}
    </View>) : <CourseStatus label={localize("Tidak ada set pada pilihan ini.", "No sets match your selection.")} />}
    {editing?.kind === "set" && writable ? <SetForm title={editing.set ? localize("Edit set kartu", "Edit flashcard set") : localize("Buat set kartu", "Create flashcard set")}
      close={close} refresh={refresh} target={writable.saveSet(courseId, editing.set?.id)}
      chapterOptions={editing.set?.projection === "legacy" ? data.legacyChapters ?? [] : data.chapters}
      chapterRequired={editing.set?.projection === "legacy"}
      initial={{
        title: editing.set?.title ?? "", chapterId: editing.set?.chapterId ?? null,
        ...(editing.set?.translations === undefined ? {} : { translations: editing.set.translations }),
        status: editing.set?.status === "in_review" ? "draft" : editing.set?.status ?? "published",
        expectedRevision: editing.set?.revision ?? null,
      }} /> : null}
    {editing?.kind === "card" && writable ? <CardForm legacy={editing.set.projection === "legacy"} title={editing.card ? localize("Edit kartu", "Edit card") : localize("Tambah kartu", "Add card")}
      close={close} refresh={refresh} target={writable.saveCard(courseId, editing.set.id, editing.card?.id)}
      setOptions={eligibleCardSets(data.sets, editing.set, editing.card)}
      initial={{
        front: editing.card?.front ?? "", back: editing.card?.back ?? "", explanation: editing.card?.explanation ?? null,
        ...(editing.card?.translations === undefined ? {} : { translations: editing.card.translations }),
        status: editing.card?.status ?? "published", targetSetId: editing.set.id, expectedRevision: editing.card?.revision ?? null,
      }} /> : null}
  </>;
}

function eligibleCardSets(sets: FlashcardSet[], source: FlashcardSet, card?: Flashcard) {
  if (!card) return [source];
  if (source.projection === "legacy") return sets.filter(set => set.projection !== "canonical");
  if (card.mirrored) return sets.filter(set => set.projection === "mirrored");
  return sets.filter(set => set.projection !== "legacy");
}

function StatusPicker({ current, editing, disabled, onSelect }: {
  current: AdminFlashcardStatus; editing: boolean; disabled: boolean; onSelect(next: AdminFlashcardStatus): void;
}) {
  const localize = useAcademicCopy();
  return <Picker label={localize("Status terbit", "Publication status")} compact options={editing ? publicationOptions(localize) : publicationOptions(localize).slice(0, 2)}
    selected={current} onSelect={id => onSelect(id as AdminFlashcardStatus)} disabled={disabled} />;
}

function SetForm({ title, initial, target, close, refresh, chapterOptions, chapterRequired }: FormProps<AdminFlashcardSetDraft> & {
  chapterOptions: Flashcards["chapters"]; chapterRequired?: boolean;
}) {
  const localize = useAcademicCopy();
  const [draft, setDraft] = useState(() => target.pending()?.draft ?? initial);
  const reload = () => { close(); refresh(); };
  const mutation = useCourseWrite(target, reload);
  const options = chapterOptions.map(({ id, title: label }) => ({ id, label }));
  if (!chapterRequired) options.unshift({ id: "", label: localize("Tanpa bab", "No chapter") });
  if (draft.chapterId && !options.some(({ id }) => id === draft.chapterId)) {
    options.push({ id: draft.chapterId, label: localize("Bab saat ini", "Current chapter") });
  }
  const update = (change: Partial<AdminFlashcardSetDraft>) => { setDraft(previous => ({ ...previous, ...change })); mutation.setStatus(null); };

  return <CourseDialog title={title} onClose={close} dismissDisabled={mutation.busy}>
    <Field label={localize("Judul set", "Set title")} value={draft.title} maxLength={500} onChangeText={value => update({ title: value })}
      disabled={!mutation.editable} testID="course-flashcard-set-title" />
    <Field label={localize("Judul set (bahasa Inggris)", "Set title (English)")} value={draft.translations?.en.title ?? ""}
      maxLength={500} disabled={!mutation.editable}
      onChangeText={title => update({ translations: title.trim() ? { en: { title } } : null })} />
    <Picker label={localize("Bab untuk set", "Chapter for this set")} compact options={options} selected={draft.chapterId ?? ""} disabled={!mutation.editable}
      onSelect={id => update({ chapterId: id || null })} />
    <StatusPicker current={draft.status} editing={Boolean(draft.expectedRevision)} disabled={!mutation.editable}
      onSelect={status => update({ status })} />
    <WriteFeedback mutation={mutation} reload={reload} invalid={localize("Periksa judul atau bab yang dipilih.", "Check the title or selected chapter.")} />
    <FormActions busy={mutation.busy} enabled={mutation.editable && Boolean(draft.title.trim()) && (!chapterRequired || Boolean(draft.chapterId))}
      close={close} submit={() => mutation.submit({ ...draft, title: draft.title.trim() })} />
  </CourseDialog>;
}

function CardForm({ title, initial, target, close, refresh, setOptions, legacy }: FormProps<AdminFlashcardDraft> & { setOptions: FlashcardSet[]; legacy: boolean }) {
  const localize = useAcademicCopy();
  const english = useAcademicLocale() === "en";
  const [draft, setDraft] = useState(() => target.pending()?.draft ?? initial);
  const [showEnglish, setShowEnglish] = useState(Boolean(draft.translations));
  const reload = () => { close(); refresh(); };
  const mutation = useCourseWrite(target, reload);
  const update = (change: Partial<AdminFlashcardDraft>) => { setDraft(previous => ({ ...previous, ...change })); mutation.setStatus(null); };

  function updateEnglish(field: "front" | "back" | "explanation", value: string) {
    const values = { ...draft.translations?.en, [field]: value };
    if (!value.trim()) delete values[field];
    update({ translations: Object.keys(values).length ? { en: values } : null });
  }

  return <CourseDialog title={title} onClose={close} dismissDisabled={mutation.busy}>
    <Picker label={localize("Set untuk kartu", "Set for this card")} compact options={setOptions.map(({ id, title, translations }) =>
      ({ id, label: english ? translations?.en.title ?? title : title }))}
      selected={draft.targetSetId} onSelect={id => update({ targetSetId: id })} disabled={!mutation.editable || setOptions.length < 2} />
    <StatusPicker current={draft.status} editing={Boolean(draft.expectedRevision) && !legacy} disabled={!mutation.editable}
      onSelect={status => update({ status })} />
    <Field label={localize("Pertanyaan", "Question")} value={draft.front} multiline maxLength={10_000} disabled={!mutation.editable}
      onChangeText={front => update({ front })} testID="course-flashcard-front" />
    <Field label={localize("Jawaban", "Answer")} value={draft.back} multiline maxLength={10_000} disabled={!mutation.editable}
      onChangeText={back => update({ back })} testID="course-flashcard-back" />
    <Field label={localize("Penjelasan (opsional)", "Explanation (optional)")} value={draft.explanation ?? ""} multiline maxLength={20_000} disabled={!mutation.editable}
      onChangeText={explanation => update({ explanation })} />
    {showEnglish ? <>
      <Field label={localize("Pertanyaan (bahasa Inggris)", "Question (English)")} value={draft.translations?.en.front ?? ""}
        multiline maxLength={10_000} disabled={!mutation.editable} onChangeText={value => updateEnglish("front", value)} />
      <Field label={localize("Jawaban (bahasa Inggris)", "Answer (English)")} value={draft.translations?.en.back ?? ""}
        multiline maxLength={10_000} disabled={!mutation.editable} onChangeText={value => updateEnglish("back", value)} />
      <Field label={localize("Penjelasan (bahasa Inggris)", "Explanation (English)")} value={draft.translations?.en.explanation ?? ""}
        multiline maxLength={20_000} disabled={!mutation.editable} onChangeText={value => updateEnglish("explanation", value)} />
    </> : <Action label={localize("Tambah terjemahan bahasa Inggris", "Add English translation")}
      disabled={!mutation.editable} onPress={() => setShowEnglish(true)} />}
    <WriteFeedback mutation={mutation} reload={reload} invalid={localize("Periksa isi kartu atau set yang dipilih.", "Check the card content or selected set.")} />
    <FormActions busy={mutation.busy} enabled={mutation.editable && Boolean(draft.front.trim() && draft.back.trim())} close={close}
      submit={() => mutation.submit({ ...draft, front: draft.front.trim(), back: draft.back.trim(), explanation: draft.explanation?.trim() || null })} />
  </CourseDialog>;
}

function WriteFeedback({ mutation, reload, invalid }: {
  mutation: Pick<ReturnType<typeof useCourseWrite>, "status" | "retry" | "stale" | "confirmed">; reload(): void; invalid: string;
}) {
  const localize = useAcademicCopy();
  const { status, retry, stale, confirmed } = mutation;
  const messages = {
    invalid, denied: localize("Akses ditolak.", "Access denied."), missing: localize("Set atau kartu tidak ditemukan.", "Set or card not found."),
    conflict: localize("Isi sudah berubah. Muat versi terbaru sebelum menyimpan.", "The content has changed. Reload the latest version before saving."),
    retry: localize("Status penyimpanan belum diketahui. Periksa hasil sebelum mengirim lagi.", "The save has yet to be confirmed. Check the result before sending again."),
  };
  return <>
    {status && status in messages ? <CourseStatus label={confirmed ? localize("Perubahan sudah tersimpan.", "Changes saved.") : messages[status as keyof typeof messages]}
      retry={status === "retry" ? retry : undefined} error={!confirmed} /> : null}
    {stale ? <Action label={localize("Muat versi terbaru", "Load latest version")} onPress={reload} /> : null}
    {status === "sending" ? <CourseStatus label={localize("Menyimpan…", "Saving…")} /> : null}
  </>;
}

function FormActions({ busy, enabled, close, submit }: { busy: boolean; enabled: boolean; close(): void; submit(): void }) {
  const localize = useAcademicCopy();
  return <View style={layout.row}>
    <Action label={localize("Simpan", "Save")} variation="default" disabled={!enabled} onPress={submit} testID="course-flashcard-save" />
    <Action label={localize("Batal", "Cancel")} variation="ghost" disabled={busy} onPress={close} />
  </View>;
}
