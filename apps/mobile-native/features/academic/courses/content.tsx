import { useState } from "react";
import { View } from "react-native";
import type { CourseDocument, CourseFixture, CourseQuestion } from "../../../../../packages/native-parity/academic/courses/fixtures";
import { adminCoursePath } from "../../../../../packages/native-parity/academic/courses/model";
import type { AcademicActor } from "../contracts";
import { DeleteRecord } from "./overview";
import { MutationStatus, useCourseMutation } from "./scope";
import { Action, CourseDialog, CourseStatus, DataRow, Field, Ink, Panel, Picker, SearchBox, Tabs, layout } from "./ui";
import { type AcademicCopy, useAcademicCopy } from "../locale";

const documentTabs = (localize: AcademicCopy) => [
  { id: "all", label: localize("Semua", "All") },
  { id: "materi", label: localize("Materi", "Material") },
  { id: "diktat", label: "Diktat" },
  { id: "bank_soal", label: localize("Bank soal", "Question bank") },
  { id: "pdf", label: "PDF" },
] as const;
const questionTabs = (localize: AcademicCopy) => [
  { id: "all", label: localize("Semua", "All") },
  { id: "Zyx", label: localize("Zyx asli", "Zyx original") },
  { id: localize("Referensi", "Reference"), label: localize("Referensi", "Reference") },
] as const;

const statusLabel = (localize: AcademicCopy) => ({ draft: localize("Draf", "Draft"), published: localize("Terbit", "Published") } as const);
type Navigate = (path: string) => void;

export function CourseDocuments({ data, initialTab, initialChapter, navigate, actor }: {
  data: CourseFixture; initialTab?: string; initialChapter?: string; navigate: Navigate; actor: AcademicActor;
}) {
  const localize = useAcademicCopy();
  const [tab, setTab] = useState(() => documentTabs(localize).find((item) => item.id === (initialTab === "bank-soal" ? "bank_soal" : initialTab))?.id ?? "all");
  const [chapter, setChapter] = useState(initialChapter ?? "");
  const [search, setSearch] = useState("");
  const [deleting, setDeleting] = useState<CourseDocument | null>(null);
  const [editing, setEditing] = useState(false);
  const term = search.trim().toLocaleLowerCase("id");
  const documents = data.documents.filter((document) => {
    if (chapter && chapter !== document.chapterId) return false;
    if (term && !document.title.toLocaleLowerCase("id").includes(term)) return false;
    if (tab === "materi") return document.type === "Artikel";
    if (tab === "diktat") return document.type === "Diktat";
    if (tab === "bank_soal") return document.type === "Soal UTS" || document.type === "Soal UAS";
    if (tab === "pdf") return document.type === "Lainnya" || document.type === "Soal UTS" || document.type === "Soal UAS";
    return true;
  });

  return (
    <>
      <Tabs<(ReturnType<typeof documentTabs>)[number]["id"]> options={documentTabs(localize)} selected={tab} onSelect={setTab} testID="course-document-tab" />
      <SearchBox label={localize("Cari dokumen", "Search documents")} value={search} onChange={setSearch} />
      {data.chapters.length ? (
        <Picker label={localize("Filter bab", "Filter chapters")} options={[{ id: "", label: localize("Semua bab", "All chapters") }, ...data.chapters.map(({ id, title }) => ({ id, label: title }))]}
          selected={chapter} onSelect={setChapter} />
      ) : null}
      <Panel title={localize("Dokumen", "Documents")} action={<Action label={localize("Tambah dokumen", "Add document")} onPress={() => setEditing(true)} />}>
        {documents.length === 0 ? <CourseStatus label={localize("Belum ada dokumen pada pilihan ini.", "No documents match your selection.")} /> : null}
        {documents.map((document) => {
          const path = adminCoursePath(data.course.slug, "documents", document.id);
          return (
            <View key={document.id} style={layout.compact}>
              <DataRow title={document.title} description={`${document.type} · ${data.chapters.find((item) => item.id === document.chapterId)?.title ?? localize("Tanpa bab", "No chapter")}`}
                detail={statusLabel(localize)[document.status]} onPress={() => navigate(path)} testID={`course-document-${document.id}`} />
              <View style={layout.row}>
                <Action label="Edit" onPress={() => navigate(`${path}?mode=edit`)} variation="ghost" />
                <Action label={localize("Hapus", "Delete")} onPress={() => setDeleting(document)} variation="ghost" />
              </View>
            </View>
          );
        })}
      </Panel>
      {editing ? (
        <CourseDialog title={localize("Tambah dokumen", "Add document")} onClose={() => setEditing(false)}>
          <DocumentEditor data={data} actor={actor} onDone={() => setEditing(false)} />
        </CourseDialog>
      ) : null}
      {deleting ? (
        <DeleteRecord title={deleting.title} impact={localize("Dokumen akan dihapus dari mata kuliah.", "The document will be removed from the course.")} actor={actor} data={data}
          close={() => setDeleting(null)} apply={(current) => ({ ...current, documents: current.documents.filter((item) => item.id !== deleting.id) })} />
      ) : null}
    </>
  );
}

export function CourseDocumentDetail({ data, document, initialMode, actor }: {
  data: CourseFixture; document: CourseDocument; initialMode?: string; actor: AcademicActor;
}) {
  const localize = useAcademicCopy();
  const [mode, setMode] = useState(initialMode === "edit" ? "edit" : "preview");
  const [editKey, setEditKey] = useState(0);
  const [status, setStatus] = useState(false);
  const [saved, setSaved] = useState(false);
  const publishing = useCourseMutation(actor, () => setStatus(false));
  return (
    <>
      <Ink kind="heading">{document.title}</Ink>
      <Ink kind="meta" tone="muted">{document.type} · {statusLabel(localize)[document.status]}</Ink>
      <Tabs options={[{ id: "preview", label: localize("Pratinjau", "Preview") }, { id: "edit", label: "Edit" }]}
        selected={mode} onSelect={(next) => { setMode(next); setSaved(false); }} />
      {saved ? <CourseStatus label={localize("Perubahan tersimpan.", "Changes saved.")} /> : null}
      {mode === "edit" ? (
        <DocumentEditor key={editKey} data={data} document={document} actor={actor}
          onDone={() => { setMode("preview"); setSaved(true); }} reload={() => setEditKey((value) => value + 1)}
          onCancel={() => setMode("preview")} />
      ) : (
        <>
          <Ink>{document.body}</Ink>
          <View style={layout.row}>
            <Action label={document.status === "published" ? localize("Tarik publikasi", "Withdraw publication") : localize("Terbitkan", "Publish")} onPress={() => setStatus(true)} />
          </View>
        </>
      )}
      {status ? (
        <CourseDialog title={document.status === "published" ? localize("Tarik publikasi dokumen?", "Unpublish document?") : localize("Terbitkan dokumen?", "Publish document?")}
          onClose={() => { publishing.clear(); setStatus(false); }}>
          <Ink>{document.title}</Ink>
          <Ink>{document.status === "published" ? localize("Peserta akan kehilangan akses ke dokumen.", "Participants will lose access to this document.") : localize("Dokumen akan tersedia untuk peserta yang memiliki akses.", "Participants with access will be able to open this document.")}</Ink>
          <MutationStatus mutation={publishing} reload={() => { publishing.clear(); setStatus(false); }} />
          <Action label={document.status === "published" ? localize("Tarik publikasi", "Withdraw publication") : localize("Terbitkan", "Publish")}
            disabled={publishing.result?.status === "conflict" || publishing.result?.status === "retry"}
            onPress={() => publishing.submit({
              slug: data.course.slug, operation: "update", revision: data.revision,
              apply: (current) => current ? {
                ...current,
                documents: current.documents.map((item) => item.id === document.id ? {
                  ...item, status: item.status === "published" ? "draft" : "published",
                } : item),
              } : localize("Mata kuliah tidak ditemukan.", "No courses found."),
            })} />
        </CourseDialog>
      ) : null}
    </>
  );
}

function DocumentEditor({ data, document, actor, onDone, onCancel, reload }: {
  data: CourseFixture; document?: CourseDocument; actor: AcademicActor; onDone(): void; onCancel?(): void; reload?(): void;
}) {
  const localize = useAcademicCopy();
  const [revision] = useState(data.revision);
  const [title, setTitle] = useState(document?.title ?? "");
  const [body, setBody] = useState(document?.body ?? "");
  const [chapterId, setChapterId] = useState(document?.chapterId ?? "");
  const mutation = useCourseMutation(actor, onDone);
  const save = () => mutation.submit({
    slug: data.course.slug, operation: "update", revision,
    apply(current, id) {
      if (!current) return localize("Mata kuliah tidak ditemukan.", "No courses found.");
      if (!title.trim() || !body.trim()) return localize("Judul dan isi wajib diisi.", "Enter a title and content.");
      const updated = { id: document?.id ?? id, title: title.trim(), body: body.trim(), chapterId: chapterId || null,
        status: document?.status ?? "draft", type: document?.type ?? "Artikel" } satisfies CourseDocument;
      return { ...current, documents: document ? current.documents.map((item) => item.id === document.id ? updated : item) : [...current.documents, updated] };
    },
  });
  return (
    <View style={layout.group}>
      <Field label={localize("Judul dokumen", "Document title")} value={title} onChangeText={(value) => { mutation.clear(); setTitle(value); }} />
      <Picker label={localize("Bab dokumen", "Document chapter")} selected={chapterId} onSelect={(value) => { mutation.clear(); setChapterId(value); }}
        options={[{ id: "", label: localize("Tanpa bab", "No chapter") }, ...data.chapters.map((item) => ({ id: item.id, label: item.title }))]} />
      <Field label={localize("Isi dokumen", "Document content")} value={body} onChangeText={(value) => { mutation.clear(); setBody(value); }} multiline />
      <MutationStatus mutation={mutation} reload={reload ?? onCancel} />
      <View style={layout.row}>
        <Action label={localize("Simpan dokumen", "Save document")} onPress={save} variation="default" disabled={mutation.result?.status === "retry" || mutation.result?.status === "conflict"} />
        {onCancel ? <Action label={localize("Batal", "Cancel")} onPress={onCancel} /> : null}
      </View>
    </View>
  );
}

export function CourseQuestions({ data, initialChapter, actor }: { data: CourseFixture; initialChapter?: string; actor: AcademicActor }) {
  const localize = useAcademicCopy();
  const [search, setSearch] = useState("");
  const [origin, setOrigin] = useState<(ReturnType<typeof questionTabs>)[number]["id"]>("all");
  const [difficulty, setDifficulty] = useState("");
  const [chapter, setChapter] = useState(initialChapter ?? "");
  const [view, setView] = useState<CourseQuestion | null>(null);
  const [showAnswer, setShowAnswer] = useState(false);
  const [deleting, setDeleting] = useState<CourseQuestion | null>(null);
  const matches = data.questions.filter((question) =>
    (origin === "all" || question.origin === origin) && (!difficulty || question.difficulty === difficulty) &&
    (!chapter || question.chapterId === chapter) && `${question.prompt} ${question.explanation}`.toLocaleLowerCase("id").includes(search.trim().toLocaleLowerCase("id"))
  );
  return (
    <>
      <Tabs<(ReturnType<typeof questionTabs>)[number]["id"]> selected={origin} options={questionTabs(localize)} onSelect={setOrigin} />
      <SearchBox label={localize("Cari soal", "Search questions")} value={search} onChange={setSearch} />
      <View style={layout.row}>
        <Picker label={localize("Tingkat kesulitan", "Difficulty")} selected={difficulty} onSelect={setDifficulty}
          options={[{ id: "", label: localize("Semua tingkat", "All levels") }, ...[localize("Mudah", "Easy"), localize("Sedang", "Medium"), localize("Sulit", "Hard")].map((id) => ({ id, label: id }))]} />
        {data.chapters.length ? (
          <Picker label={localize("Bab soal", "Question chapter")} selected={chapter} onSelect={setChapter}
            options={[{ id: "", label: localize("Semua bab", "All chapters") }, ...data.chapters.map(({ id, title }) => ({ id, label: title }))]} />
        ) : null}
      </View>
      <Panel title={localize(`Bank soal · ${matches.length}`, `Question bank · ${matches.length}`)}>
        {matches.length ? matches.map((item) => (
          <DataRow key={item.id} title={item.prompt} description={`${item.origin} · ${item.difficulty}`}
            onPress={() => { setShowAnswer(false); setView(item); }} />
        )) : <CourseStatus label={localize("Tidak ada soal pada pilihan ini.", "No questions match your selection.")} />}
      </Panel>
      {view ? (
        <CourseDialog title={localize("Detail soal", "Question details")} onClose={() => setView(null)}>
          <Ink kind="strong">{view.prompt}</Ink>
          {view.options.map((option, index) => (
            <DataRow key={option} title={`${String.fromCharCode(65 + index)}. ${option}`} detail={showAnswer && index === view.answer ? localize("Jawaban benar", "Correct answer") : undefined} />
          ))}
          <Action label={showAnswer ? localize("Sembunyikan pembahasan", "Hide solution") : localize("Lihat pembahasan", "View explanation")} onPress={() => setShowAnswer(!showAnswer)} />
          {showAnswer ? <Ink>{view.explanation}</Ink> : null}
          <Action label={localize("Hapus soal", "Delete question")} variation="destructive" onPress={() => { setDeleting(view); setView(null); }} />
        </CourseDialog>
      ) : null}
      {deleting ? (
        <DeleteRecord title={localize("soal", "questions")} impact={deleting.prompt} actor={actor} data={data} close={() => setDeleting(null)}
          apply={(current) => {
            if (current.quizzes.some((quiz) => quiz.questionStats.some((item) => item.questionId === deleting.id))) {
              return localize("Keluarkan soal dari kuis yang masih menggunakannya.", "Remove the question from any quizzes that still use it.");
            }
            return { ...current, questions: current.questions.filter((item) => item.id !== deleting.id) };
          }} />
      ) : null}
    </>
  );
}
