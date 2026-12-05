import { useState } from "react";
import { View } from "react-native";
import { adminCoursePath } from "../../../../../packages/native-parity/academic/courses/model";
import type { AdminCourseArchiver, AdminCourseEditor, AdminMaterialEditor } from "../../../../../packages/native-parity/academic/courses/edit-contract";
import type { AdminCourseLiveRead } from "../../../../../packages/native-parity/academic/courses/model";
import type { AdminCourseSectionResult } from "../../../../../packages/native-parity/academic/courses/sections";
import { Pagination } from "../../shared-ui/data-controls";
import { CourseLeaderboard } from "./leaderboard";
import { CourseDeleteDialog } from "./live-delete";
import { LiveQuizAttempts } from "./live-quiz-attempts";
import { QuizAnalysisAction, QuizInsightDetails } from "./live-quiz-insight";
import { LiveFlashcards } from "./live-flashcards";
import { LiveVideos } from "./live-videos";
import { AdminCoursePdfPreview } from "./admin-pdf-preview";
import { LivePdfTitleEdit } from "./live-material";
import { LiveDemoSelection } from "./live-demo-selection";
import { LiveCourseEdit } from "./live-settings";
import { LivePdfIntake } from "./live-pdf-intake";
import { LiveTextCourseDocument } from "./live-text-document";
import { LiveCourseArchive } from "./live-management";
import { QuizAttemptsTable, QuizResultsTable } from "./tables";
import { Action, CourseDialog, CourseStatus, DataRow, Ink, Metrics, Panel, Picker, SearchBox, Tabs, layout } from "./ui";
import { academicFormatLocale, type AcademicLocale, useAcademicLocale, type AcademicCopy, useAcademicCopy } from "../locale";

type SectionOf<T extends AdminCourseSectionResult["type"]> = AdminCourseSectionResult & { type: T };
type Query = Readonly<Record<string, string>>;
type Navigate = (path: string) => void;

const labels = (localize: AcademicCopy): Record<string, string> => ({
  published: localize("Terbit", "Published"), draft: localize("Draf", "Draft"), in_review: localize("Dalam tinjauan", "In review"), needs_review: localize("Perlu ditinjau", "Needs review"), validated: localize("Tervalidasi", "Validated"),
  approved: localize("Disetujui", "Approved"), rejected: localize("Ditolak", "Rejected"), changes_requested: localize("Perlu revisi", "Needs revision"), retired: localize("Diarsipkan", "Archived"),
  withdrawn: localize("Publikasi ditarik", "Unpublished"), validation_failed: localize("Validasi gagal", "Validation failed"), applied: localize("Diterapkan", "Applied"),
  failed: localize("Gagal", "Failed"), free: localize("Gratis", "Free"), premium: "Premium", limited_time_free: localize("Gratis sementara", "Free for a limited time"),
  zyx_original: localize("Zyx asli", "Zyx original"), historical_reference: localize("Referensi historis", "Historical reference"), itb_example: localize("Contoh ITB", "ITB example"),
  easy: localize("Mudah", "Easy"), medium: localize("Sedang", "Medium"), hard: localize("Sulit", "Hard"),
  in_progress: localize("Berlangsung", "In progress"), completed: localize("Selesai", "Completed"), abandoned: localize("Ditinggalkan", "Abandoned"),
});

function localLabel(localize: AcademicCopy, value: string | null) {
  const statusLabels = labels(localize);
  return value && (Object.hasOwn(statusLabels, value) ? statusLabels[value] : value);
}

function match(text: string, query: string) {
  return text.toLocaleLowerCase("id").includes(query.trim().toLocaleLowerCase("id"));
}

export function LiveCourseSection({ data, query, navigate, updateSettings, updateDemo, updateMaterial, removeVideo, removeQuestion, flashcardEditor, videoPlayer, archiveCourse, onArchived, refresh }: Pick<AdminCourseLiveRead, "updateDemo" | "removeVideo" | "removeQuestion" | "videoPlayer" | "flashcardEditor"> & {
  data: AdminCourseSectionResult; query: Query; navigate: Navigate; updateSettings?: AdminCourseEditor; updateMaterial?: AdminMaterialEditor; refresh(): void;
  archiveCourse?: AdminCourseArchiver; onArchived(): void;
}) {
  const localize = useAcademicCopy();
  const academicLocale = useAcademicLocale();
  switch (data.type) {
    case "analytics":
    case "results":
      return <LiveAnalytics data={data} navigate={navigate} />;
    case "quiz-insight":
      return <LiveQuizInsight data={data} initialTab={query.tab} refresh={refresh} />;
    case "documents":
      return <LiveDocuments data={data} query={query} navigate={navigate} refresh={refresh} />;
    case "document": {
      const { document, chapters, titleEdit } = data;
      const editTitle = titleEdit && updateMaterial ? (
        <LivePdfTitleEdit slug={data.course.slug} documentId={document.id} initial={titleEdit} target={updateMaterial(data.course.id, document.id)} refresh={refresh} onDeleted={() => navigate(adminCoursePath(data.course.slug, "documents"))} />
      ) : null;
      return (
        <Panel title={document.title} action={editTitle}>
          <Ink kind="meta" tone="muted">{document.category}{document.year ? ` · ${document.year}` : ""}</Ink>
          {document.status ? <DataRow title="Status" detail={localLabel(localize, document.status) ?? undefined} /> : null}
          {chapters.filter(({ id }) => document.chapterIds.includes(id)).map(({ id, title }) => <DataRow key={id} title={title} description={localize("Bab", "Chapter")} />)}
          {data.pdfPreview ? <AdminCoursePdfPreview courseId={data.course.id} materialId={document.id} title={document.title} /> : null}
          {document.kind === "article" ? <LiveTextCourseDocument slug={data.course.slug} courseId={data.course.id}
            documentId={document.id} initialEdit={query.mode === "edit"} refresh={refresh} />
            : !data.pdfPreview ? <CourseStatus label={localize("Pratinjau dokumen tidak tersedia.", "Document preview unavailable.")} /> : null}
        </Panel>
      );
    }
    case "review":
      return <LiveReview data={data} query={query} navigate={navigate} />;
    case "leaderboard":
      return <CourseLeaderboard attempts={data.attempts} participants={data.participants} />;
    case "videos":
      return <LiveVideos data={data} player={videoPlayer} remove={removeVideo} refresh={refresh} />;
    case "flashcards":
      return <LiveFlashcards data={data} editor={flashcardEditor} refresh={refresh} />;
    case "settings":
      return (
        <>
          <Panel title={localize("Informasi mata kuliah", "Course information")} action={updateSettings ? <LiveCourseEdit data={data} save={updateSettings} refresh={refresh} /> : null}>
            {data.description ? <Ink>{data.description}</Ink> : null}
            <DataRow title={localize("Akses peserta", "Participant access")} detail={localLabel(localize, data.pricing.category) ?? undefined} />
            {data.pricing.startsAt && data.pricing.endsAt ? (
              <View style={layout.group}>
                <DataRow title={localize("Mulai gratis", "Get started for free")} detail={displayWib(data.pricing.startsAt, academicLocale)} />
                <DataRow title={localize("Akhir gratis", "Free access ends")} detail={displayWib(data.pricing.endsAt, academicLocale)} />
              </View>
            ) : null}
          </Panel>
          <Panel title={localize("Demo publik", "Public demo")}>
            {updateDemo && data.demoSelection && <LiveDemoSelection course={data.course} revision={data.revision} active={data.isDemo}
              selection={data.demoSelection} target={updateDemo(data.course.id)} refresh={refresh} />}
            <Ink>{data.isDemo ? localize("Aktif untuk demo publik", "Active in public demo") : localize("Belum dipilih untuk demo publik", "Available for public demo")}</Ink>
            {data.demoChecks.map((check) => <DataRow key={check.label} title={check.label} description={localize(`${check.count} tersedia`, `${check.count} available`)} detail={check.ready ? localize("Siap", "Ready") : localize("Belum siap", "Not ready")} />)}
          </Panel>
          {archiveCourse ? <LiveCourseArchive target={archiveCourse(data.course.id)} title={data.course.title}
            revision={data.revision} saved={onArchived} refresh={refresh} /> : null}
        </>
      );
    case "questions":
      return <LiveQuestions data={data} query={query} navigate={navigate} remove={removeQuestion} refresh={refresh} />;
  }
}

function displayWib(timestamp: string, locale: AcademicLocale) {
  return new Intl.DateTimeFormat(academicFormatLocale(locale), { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(new Date(timestamp));
}

function LiveAnalytics({ data, navigate }: { data: SectionOf<"analytics" | "results">; navigate: Navigate }) {
  const localize = useAcademicCopy();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const categories = [...new Set(data.quizzes.map((row) => row.category))];
  const filtered = data.quizzes.filter((quiz) => (!category || quiz.category === category) && match(quiz.title, search));
  return (
    <>
      <Metrics values={[
        { label: localize("Pengerjaan selesai", "Completed attempts"), value: data.stats.totalAttempts },
        { label: localize("Rata-rata skor", "Average score"), value: data.stats.totalAttempts ? data.stats.avgScore : "-" },
        { label: localize("Kelulusan", "Pass rate"), value: data.stats.totalAttempts ? `${data.stats.passRate}%` : "-" },
      ]} />
      {data.type === "analytics" ? (
        <>
          <SearchBox label={localize("Cari kuis", "Search quizzes")} value={search} onChange={setSearch} testID="course-analytics-search" />
          <Picker label={localize("Kategori kuis", "Quiz category")} selected={category} onSelect={setCategory}
            options={[{ id: "", label: localize("Semua kategori", "All categories") }, ...categories.map((id) => ({ id, label: id }))]} />
        </>
      ) : null}
      <Panel title={localize("Hasil per kuis", "Results by quiz")}>
        <QuizResultsTable rows={filtered} slug={data.course.slug} navigate={navigate} />
      </Panel>
    </>
  );
}

const insightTabs = (localize: AcademicCopy) => [
  { id: "ai-insights", label: localize("Analisis", "Analysis") }, { id: "questions", label: localize("Butir soal", "Questions") }, { id: "score-dist", label: localize("Distribusi skor", "Score distribution") },
  { id: "attempts-sheet", label: localize("Pengerjaan", "Attempts") },
] as const;

function LiveQuizInsight({ data, initialTab, refresh }: { data: SectionOf<"quiz-insight">; initialTab?: string; refresh(): void }) {
  const localize = useAcademicCopy();
  const [tab, setTab] = useState(() => insightTabs(localize).find(({ id }) => id === initialTab)?.id ?? "ai-insights");
  const [selected, setSelected] = useState<string | null>(null);
  const ranges = ["0 sampai 20", "21 sampai 40", "41 sampai 60", "61 sampai 80", "81 sampai 100"];
  const summary = data.summary;
  return (
    <>
      <Ink kind="heading">{data.quiz.title}</Ink>
      <Ink kind="meta" tone="muted">{data.quiz.category} · {localLabel(localize, data.quiz.status)}</Ink>
      <Metrics values={[
        { label: localize("Dimulai", "Started"), value: summary.totalStarted },
        { label: localize("Selesai", "Completed"), value: `${summary.totalCompleted} (${summary.completionRate}%)` },
        { label: localize("Rata-rata skor", "Average score"), value: summary.totalCompleted ? summary.avgScore : "-" },
        { label: "Median", value: summary.totalCompleted ? summary.medianScore : "-" },
      ]} />
      <Tabs<(ReturnType<typeof insightTabs>)[number]["id"]> selected={tab} options={insightTabs(localize)} onSelect={setTab} testID="course-analytics-tab" />
      {tab === "ai-insights" ? (
        <Panel title={localize("Analisis performa", "Performance analysis")}>
          {data.quiz.courseId ? <QuizAnalysisAction quizId={data.quiz.id} courseId={data.quiz.courseId} totalCompleted={summary.totalCompleted} refresh={refresh} /> : null}
          {data.latestInsight ? (
            <>
              <Ink>{data.latestInsight.summary || data.latestInsight.report?.summaryOverview}</Ink>
              {data.latestInsight.report ? <QuizInsightDetails report={data.latestInsight.report} /> : null}
              <Ink kind="meta" tone="muted">{data.latestInsight.sampleSize} {localize("pengerjaan dianalisis", "attempts analysed")}</Ink>
            </>
          ) : <CourseStatus label={localize("Belum ada analisis tersimpan.", "No saved analysis yet.")} />}
        </Panel>
      ) : null}
      {tab === "score-dist" ? (
        <Panel title={localize("Distribusi skor", "Score distribution")}>
          {summary.totalCompleted ? ranges.map((label, index) => <DataRow key={label} title={label} detail={String(summary.scoreRanges[index] ?? 0)} />)
            : <CourseStatus label={localize("Belum ada skor.", "No scores yet.")} />}
        </Panel>
      ) : null}
      {tab === "attempts-sheet" && (data.quiz.courseId
        ? <LiveQuizAttempts key={data.quiz.courseId + ":" + data.quiz.id} courseId={data.quiz.courseId} quizId={data.quiz.id} title={data.quiz.title} />
        : <QuizAttemptRows attempts={data.attempts} />)}
      {tab === "questions" ? (
        <Panel title={localize("Akurasi per soal", "Accuracy by question")}>
          {data.questions.length ? data.questions.map((row) => (
            <View key={row.questionId}>
              <DataRow title={row.prompt} detail={`${row.accuracyRate}%`} expanded={selected === row.questionId}
                onPress={() => setSelected(selected === row.questionId ? null : row.questionId)} />
              {selected === row.questionId ? (
                <>
                  <Ink kind="meta" tone="muted">{row.totalAnswers} {localize("jawaban", "answers")}</Ink>
                  {row.options.map((option, index) => <DataRow key={`${row.questionId}-${index}`} title={option}
                    description={row.correctIndices.includes(index) ? localize("Jawaban benar", "Correct answer") : undefined} detail={localize(`${row.optionCounts[index] ?? 0} dipilih`, `${row.optionCounts[index] ?? 0} selected`)} />)}
                </>
              ) : null}
            </View>
          )) : <CourseStatus label={localize("Belum ada hasil per soal.", "No question results yet.")} />}
        </Panel>
      ) : null}
    </>
  );
}

function QuizAttemptRows({ attempts }: { attempts: SectionOf<"quiz-insight">["attempts"] }) {
  const academicLocale = useAcademicLocale();
  const localize = useAcademicCopy();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(0);
  const visible = attempts.filter((item) => (!status || item.status === status) && match(item.name ?? "", search));
  const size = 20;
  const pages = Math.ceil(visible.length / size);
  const current = Math.min(page, Math.max(0, pages - 1));
  return (
    <Panel title={localize("Pengerjaan peserta", "Participant attempts")}>
      <SearchBox label={localize("Cari peserta", "Search participants")} value={search} onChange={(value) => { setSearch(value); setPage(0); }} />
      <Picker label={localize("Status pengerjaan", "Attempt status")} selected={status}
        onSelect={(value) => { setStatus(value); setPage(0); }}
        options={[{ id: "", label: localize("Semua status", "All statuses") }, ...["completed", "in_progress", "abandoned"].map((id) => ({ id, label: labels(localize)[id] }))]} />
      <QuizAttemptsTable rows={visible.slice(current * size, (current + 1) * size).map((item) => ({
        id: item.id, name: item.name ?? localize("Peserta", "Participant"), status: localLabel(localize, item.status) || item.status,
        dateLabel: displayWib(item.submittedAt ?? item.startedAt, academicLocale),
        score: item.status === "completed" ? item.score : null, duration: item.durationSeconds,
      }))} />
      {pages > 1 ? (
        <View style={layout.row}>
          <Action label={localize("Sebelumnya", "Previous")} onPress={() => setPage(current - 1)} disabled={current === 0} />
          <Ink kind="meta" tone="muted">{current + 1} / {pages}</Ink>
          <Action label={localize("Berikutnya", "Next")} onPress={() => setPage(current + 1)} disabled={current + 1 === pages} />
        </View>
      ) : null}
    </Panel>
  );
}

const documentTabs = (localize: AcademicCopy) => [
  { id: "all", label: localize("Semua", "All") }, { id: "materi", label: localize("Materi", "Material") }, { id: "diktat", label: "Diktat" },
  { id: "bank_soal", label: localize("Bank soal", "Question bank") }, { id: "pdf", label: "PDF" },
] as const;

function LiveDocuments({ data, query, navigate, refresh }: { data: SectionOf<"documents">; query: Query; navigate: Navigate; refresh(): void }) {
  const localize = useAcademicCopy();
  const [tab, setTab] = useState(() => documentTabs(localize).find(({ id }) => id === (query.tab === "bank-soal" ? "bank_soal" : query.tab))?.id ?? "all");
  const [chapter, setChapter] = useState(query.chapter ?? "");
  const [search, setSearch] = useState("");
  const visible = data.documents.filter((row) => (tab === "all" || row.tab === tab || (tab === "pdf" && row.kind === "pdf")) &&
    (!chapter || row.chapterIds.includes(chapter)) && match(row.title, search));
  return (
    <>
      <Tabs<(ReturnType<typeof documentTabs>)[number]["id"]> options={documentTabs(localize)} selected={tab} onSelect={setTab} testID="course-document-tab" />
      {data.pdfUpload && data.chapters.length ? <LivePdfIntake courseId={data.course.id} refresh={refresh}
        chapters={data.chapters.map((row, index) => ({ ...row, orderIndex: row.orderIndex ?? index + 1 }))} /> : null}
      <SearchBox label={localize("Cari dokumen", "Search documents")} value={search} onChange={setSearch} />
      {data.chapters.length ? <ChapterPicker chapters={data.chapters} chapter={chapter} onSelect={setChapter} /> : null}
      {visible.length ? visible.map((row) => (
        <DataRow key={row.id} title={row.title} description={row.year ? `${row.category} · ${row.year}` : row.category}
          detail={localLabel(localize, row.status) ?? undefined} onPress={() => navigate(adminCoursePath(data.course.slug, "documents", row.id))} />
      )) : <CourseStatus label={localize("Belum ada dokumen pada pilihan ini.", "No documents match your selection.")} />}
    </>
  );
}

type ReviewKind = SectionOf<"review">["items"][number]["kind"];

function LiveReview({ data, query }: { data: SectionOf<"review">; query: Query; navigate: Navigate }) {
  const localize = useAcademicCopy();
  const kinds: { id: ReviewKind; label: string }[] = [
    { id: "idea", label: localize("Ide", "Ideas") },
    { id: "article", label: localize("Artikel", "Articles") },
    { id: "diktat", label: "Diktat" },
    { id: "flashcard", label: "Flashcard" },
    { id: "solution", label: localize("Pembahasan", "Solutions") },
  ];
  const initialKind = query.kind === "article" || query.kind === "diktat" || query.kind === "flashcard" || query.kind === "solution"
    ? query.kind
    : (query.tab ?? query.section) === "product" ? "article" : "idea";
  const [tab, setTab] = useState<ReviewKind>(initialKind);
  const list = data.items.filter((row) => row.kind === tab);
  return (
    <>
      <Tabs<ReviewKind> options={kinds} selected={tab} onSelect={setTab} testID="course-review-kind" />
      {data.legacyPendingCount > 0 ? <CourseStatus label={localize(`${data.legacyPendingCount} draf bundle lama menunggu migrasi di web.`, `${data.legacyPendingCount} legacy bundle drafts await migration on the web.`)} /> : null}
      {list.length ? list.map((row) => <DataRow key={row.id} title={row.title} description={row.subtitle} detail={localLabel(localize, row.status) ?? undefined}
        testID={`course-review-${row.id}`} />)
        : <CourseStatus label={localize("Belum ada konten untuk ditinjau.", "No content to review yet.")} />}
    </>
  );
}

type ChapterFilterProps = {
  chapters: readonly { id: string; title: string }[];
  chapter: string;
  onSelect(id: string): void;
};

function ChapterPicker({ chapters, chapter, onSelect }: ChapterFilterProps) {
  const localize = useAcademicCopy();
  return <Picker label={localize("Filter bab", "Filter chapters")} options={[{ id: "", label: localize("Semua bab", "All chapters") }, ...chapters.map(({ id, title }) => ({ id, label: title }))]}
    selected={chapter} onSelect={onSelect} />;
}

function LiveQuestions({ data, query, navigate, remove, refresh }: { data: SectionOf<"questions">; query: Query; navigate: Navigate;
  remove?: AdminCourseLiveRead["removeQuestion"]; refresh(): void;
}) {
  const localize = useAcademicCopy();
  const [search, setSearch] = useState("");
  const [chapter, setChapter] = useState(query.chapter ?? "");
  const [difficulty, setDifficulty] = useState("");
  const [origin, setOrigin] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [answers, setAnswers] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const changeFilter = (update: (value: string) => void) => (value: string) => { update(value); setPage(1); };
  const questions = data.questions.filter((question) => (!chapter || question.chapterId === chapter) &&
    (!difficulty || question.difficulty === difficulty) && (!origin || (origin === "zyx_original" ? question.origin === origin : (question.origin === "historical_reference" || question.origin === "itb_example"))) &&
    match(`${question.prompt} ${question.explanation ?? ""} ${question.sourceEventName ?? ""}`, search));
  const pageCount = Math.ceil(questions.length / size);
  const current = Math.max(1, Math.min(pageCount, page));
  const question = questions.find(({ id }) => id === selected);
  const target = question?.origin === "zyx_original" && question.deleteRevision ? remove?.(data.course.id, question.id) : undefined;
  return (
    <>
      <SearchBox label={localize("Cari soal", "Search questions")} value={search} onChange={changeFilter(setSearch)} />
      <View style={layout.row}>
        {data.chapters.length ? <ChapterPicker chapters={data.chapters} chapter={chapter} onSelect={changeFilter(setChapter)} /> : null}
        <Picker label={localize("Asal soal", "Question origin")} selected={origin} onSelect={changeFilter(setOrigin)} options={[{ id: "", label: localize("Semua asal", "All origins") },
          { id: "zyx_original", label: localize("Zyx asli", "Zyx original") }, { id: "reference", label: localize("Referensi", "Reference") }]} />
        <Picker label={localize("Kesulitan", "Difficulty")} selected={difficulty} onSelect={changeFilter(setDifficulty)} options={[{ id: "", label: localize("Semua tingkat", "All levels") },
          ...["easy", "medium", "hard"].map((id) => ({ id, label: labels(localize)[id] }))]} />
        <Picker label={localize("Soal per halaman", "Questions per page")} selected={String(size)} onSelect={value => { setSize(Number(value)); setPage(1); }}
          options={[10, 25, 50].map(value => ({ id: String(value), label: String(value) }))} />
        <Action label={localize("Buka studio bank soal", "Open question bank studio")} onPress={() => navigate("/admin/questions?qCourse=" + encodeURIComponent(data.course.id))} />
      </View>
      {questions.length ? questions.slice((current - 1) * size, current * size).map((row) => <DataRow key={row.id} title={row.prompt} description={[row.sourceEventName || localLabel(localize, row.origin), localLabel(localize, row.difficulty)].filter(Boolean).join(" · ")}
        onPress={() => { setAnswers(false); setDeleting(false); setSelected(row.id); }} />) : <CourseStatus label={localize("Tidak ada soal pada pilihan ini.", "No questions match your selection.")} />}
      {pageCount > 1 && <Pagination page={current} pageCount={pageCount} onPageChange={setPage} testID="course-questions-page"
        labels={{ previous: localize("Halaman sebelumnya", "Previous page"), next: localize("Halaman berikutnya", "Next page"), busy: localize("Memuat soal", "Loading questions") }}
        formatSummary={(number, total) => localize(`Halaman ${number} dari ${total}`, `Page ${number} of ${total}`)} />}
      {question && deleting && target && question.deleteRevision ? (
        <CourseDeleteDialog label={localize("Hapus soal", "Delete question")} name={question.prompt} detail={localize("Soal ini akan dihapus permanen.", "This question will be permanently deleted.")}
          dependencyError={localize("Soal masih digunakan pada kuis, materi, atau referensi terkait.", "Quizzes, materials or references still use this question.")}
          revision={question.deleteRevision} target={target} close={() => setDeleting(false)} refresh={() => {
            setSelected(null);
            refresh();
          }} />
      ) : question ? (
        <CourseDialog title={localize("Detail soal", "Question details")} onClose={() => setSelected(null)}>
          <Ink kind="strong">{question.prompt}</Ink>
          {question.options.map((option, index) => <DataRow key={index} title={option}
            detail={answers && question.correctIndices.includes(index) ? localize("Jawaban benar", "Correct answer") : undefined} />)}
          <Action label={answers ? localize("Sembunyikan pembahasan", "Hide solution") : localize("Lihat pembahasan", "View explanation")} onPress={() => setAnswers(!answers)} />
          {answers && question.explanation ? <Ink>{question.explanation}</Ink> : null}
          {target ? <Action label={target.pending() ? localize("Periksa penghapusan", "Check deletion") : localize("Hapus soal", "Delete question")} variation="ghost"
            onPress={() => setDeleting(true)} testID="admin-course-question-delete" /> : null}
        </CourseDialog>
      ) : null}
    </>
  );
}
