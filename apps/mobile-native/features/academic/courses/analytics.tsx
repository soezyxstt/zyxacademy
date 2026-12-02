import { useState } from "react";
import { View } from "react-native";
import type { CourseAttempt, CourseFixture, CourseQuiz } from "../../../../../packages/native-parity/academic/courses/fixtures";
import { completedCourseAttempts, summarizeCourseAttempts } from "../../../../../packages/native-parity/academic/courses/model";
import type { AcademicActor } from "../contracts";
import { formatDuration, QuizAttemptsTable, QuizResultsTable } from "./tables";
import { MutationStatus, useCourseMutation } from "./scope";
import { Action, CourseStatus, DataRow, Ink, Metrics, Panel, Picker, SearchBox, Tabs, layout, useCourseColors } from "./ui";
import { academicFormatLocale, type AcademicLocale, useAcademicLocale, type AcademicCopy, useAcademicCopy } from "../locale";

const quizCategories = (localize: AcademicCopy) => [localize("Harian", "Daily"), localize("Mingguan", "Weekly"), localize("Bab", "Chapter"), "Premium", localize("Simulasi", "Simulation")] as const;
const analyticsTabs = (localize: AcademicCopy) => [
  { id: "ai-insights", label: localize("Analisis", "Analysis") },
  { id: "questions", label: localize("Butir soal", "Questions") },
  { id: "score-dist", label: localize("Distribusi skor", "Score distribution") },
  { id: "attempts-sheet", label: localize("Pengerjaan", "Attempts") },
] as const;

export function CourseAnalytics({ data, navigate, results = false }: {
  data: CourseFixture; navigate(path: string): void; results?: boolean;
}) {
  const localize = useAcademicCopy();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const quizzes = data.quizzes.filter((item) => (!category || item.category === category) &&
    item.title.toLocaleLowerCase("id").includes(search.trim().toLocaleLowerCase("id")));
  const selectedIds = new Set(quizzes.map((item) => item.id));
  const filteredAttempts = data.attempts.filter((item) => selectedIds.has(item.quizId));
  const summary = summarizeCourseAttempts(filteredAttempts);

  return (
    <>
      {!results ? (
        <View style={layout.group}>
          <SearchBox label={localize("Cari kuis", "Search quizzes")} value={search} onChange={setSearch} testID="course-analytics-search" />
          <Picker label={localize("Kategori kuis", "Quiz category")} selected={category} onSelect={setCategory} testID="course-analytics-category"
            options={[{ id: "", label: localize("Semua kategori", "All categories") }, ...quizCategories(localize).map((id) => ({ id, label: id }))]} />
        </View>
      ) : null}
      <Metrics values={[
        { label: localize("Pengerjaan selesai", "Completed attempts"), value: summary.completed },
        { label: localize("Rata-rata skor", "Average score"), value: summary.completed ? summary.average : "-" },
        { label: localize("Kelulusan", "Pass rate"), value: summary.completed ? `${summary.passRate}%` : "-" },
      ]} />
      <Panel title={results ? localize("Hasil per kuis", "Results by quiz") : localize("Kuis", "Quiz")}>
        <QuizResultsTable slug={data.course.slug} navigate={navigate} rows={quizzes.map((quiz) => {
          const result = summarizeCourseAttempts(filteredAttempts.filter((attempt) => attempt.quizId === quiz.id));
          return {
            id: quiz.id, title: quiz.title, category: quiz.category, status: quiz.status, hasInsight: Boolean(quiz.insights),
            totalAttempts: result.completed, avgScore: result.average, passRate: result.passRate,
          };
        })} />
      </Panel>
    </>
  );
}

export function QuizAnalyticsDetail({ data, quiz, actor, initialTab }: {
  data: CourseFixture; quiz: CourseQuiz; actor: AcademicActor; initialTab?: string;
}) {
  const localize = useAcademicCopy();
  const [tab, setTab] = useState(() => analyticsTabs(localize).find((item) => item.id === initialTab)?.id ?? "ai-insights");
  const [selected, setSelected] = useState<string | null>(null);
  const attempts = data.attempts.filter((item) => item.quizId === quiz.id);
  const summary = summarizeCourseAttempts(attempts);
  const mutation = useCourseMutation(actor, () => undefined);
  const optionTotal = (options: readonly number[]) => options.reduce((total, value) => total + value, 0);

  function runAnalysis() {
    const highest = quiz.questionStats
      .flatMap(({ questionId, options }) => {
        const question = data.questions.find((item) => item.id === questionId);
        const total = optionTotal(options);
        return question && total ? [{ question, accuracy: Math.round((options[question.answer] ?? 0) * 100 / total) }] : [];
      })
      .sort((left, right) => left.accuracy - right.accuracy)[0];
    const insight = highest
      ? localize(`${summary.completed} pengerjaan selesai dengan rata-rata skor ${summary.average}. Akurasi terendah ${highest.accuracy}% pada soal “${highest.question.prompt}”`, `${summary.completed} completed attempts with an average score of ${summary.average}. Lowest accuracy: ${highest.accuracy}% on “${highest.question.prompt}”`)
      : localize(`${summary.completed} pengerjaan selesai dengan rata-rata skor ${summary.average}.`, `${summary.completed} completed attempts with an average score of ${summary.average}.`);
    mutation.submit({
      slug: data.course.slug, operation: "update", revision: data.revision,
      apply: (current) => current ? {
        ...current, quizzes: current.quizzes.map((item) => item.id === quiz.id ? { ...item, insights: insight } : item),
      } : localize("Mata kuliah tidak ditemukan.", "No courses found."),
    });
  }

  return (
    <>
      <Ink kind="heading">{quiz.title}</Ink>
      <Ink kind="meta" tone="muted">{quiz.category} · {quiz.status === "published" ? localize("Terbit", "Published") : localize("Draf", "Draft")}</Ink>
      <Metrics values={[
        { label: localize("Dimulai", "Started"), value: summary.started },
        { label: localize("Selesai", "Completed"), value: `${summary.completed} (${summary.completion}%)` },
        { label: localize("Rata-rata skor", "Average score"), value: summary.completed ? summary.average : "-" },
        { label: localize("Rata-rata durasi", "Average duration"), value: summary.duration ? formatDuration(summary.duration, localize) : "-" },
      ]} />
      <Tabs<(ReturnType<typeof analyticsTabs>)[number]["id"]> options={analyticsTabs(localize)} selected={tab} onSelect={setTab} testID="course-analytics-tab" />
      {tab === "ai-insights" ? (
        <Panel title={localize("Analisis performa", "Performance analysis")}>
          {quiz.insights ? <Ink>{quiz.insights}</Ink> : <CourseStatus label={summary.completed ? localize("Belum ada analisis tersimpan.", "No saved analysis yet.") : localize("Analisis tersedia setelah ada pengerjaan selesai.", "Analysis is available after an attempt is completed.")} />}
          <MutationStatus mutation={mutation} reload={mutation.clear} />
          <Action label={quiz.insights ? localize("Perbarui analisis", "Refresh analysis") : localize("Jalankan analisis", "Run analysis")} onPress={runAnalysis}
            disabled={!summary.completed || mutation.result?.status === "retry"} testID="course-analytics-run" />
        </Panel>
      ) : null}
      {tab === "questions" ? (
        <Panel title={localize("Akurasi per soal", "Accuracy by question")}>
          {!quiz.questionStats.length ? <CourseStatus label={localize("Belum ada hasil per soal.", "No question results yet.")} /> : null}
          {quiz.questionStats.map(({ questionId, options }) => {
            const question = data.questions.find((item) => item.id === questionId);
            if (!question) return null;
            const total = optionTotal(options);
            const correct = options[question.answer] ?? 0;
            return (
              <View key={questionId}>
                <DataRow title={question.prompt} detail={total ? `${Math.round(correct * 100 / total)}%` : "0 jawaban"}
                  onPress={() => setSelected(selected === questionId ? null : questionId)} expanded={selected === questionId} />
                {selected === questionId ? question.options.map((option, index) => (
                  <DataRow key={option} title={option} description={index === question.answer ? localize("Jawaban benar", "Correct answer") : undefined}
                    detail={localize(`${options[index] ?? 0} jawaban`, `${options[index] ?? 0} answers`)} />
                )) : null}
              </View>
            );
          })}
        </Panel>
      ) : null}
      {tab === "score-dist" ? <ScoreDistribution attempts={attempts} /> : null}
      {tab === "attempts-sheet" ? <CourseAttempts attempts={attempts} /> : null}
    </>
  );
}

function ScoreDistribution({ attempts }: { attempts: readonly CourseAttempt[] }) {
  const localize = useAcademicCopy();
  const completed = completedCourseAttempts(attempts);
  const palette = useCourseColors();
  return (
    <Panel title={localize("Distribusi skor", "Score distribution")}>
      {!completed.length ? <CourseStatus label={localize("Belum ada skor.", "No scores yet.")} /> : null}
      {completed.length ? [[0, 20], [21, 40], [41, 60], [61, 80], [81, 100]].map(([start, end]) => {
        const count = completed.filter((attempt) => attempt.score >= start && attempt.score <= end).length;
        const percent = (count / completed.length) * 100;
        return (
          <View key={start} style={layout.compact} accessible accessibilityLabel={localize(`Skor ${start} hingga ${end}, ${count} pengerjaan`, `Scores ${start} to ${end}, ${count} attempts`)}>
            <View style={layout.split}>
              <Ink kind="strong">{start} {localize("sampai ", "to ")}{end}</Ink>
              <Ink kind="meta" tone="muted">{count} {localize("pengerjaan", "attempts")}</Ink>
            </View>
            <View style={{ borderRadius: 4, height: 7, backgroundColor: palette.muted }}>
              <View style={{ borderRadius: 4, width: `${percent}%`, height: "100%", backgroundColor: palette.primary }} />
            </View>
          </View>
        );
      }) : null}
    </Panel>
  );
}

function CourseAttempts({ attempts }: { attempts: readonly CourseAttempt[] }) {
  const academicLocale = useAcademicLocale();
  const localize = useAcademicCopy();
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const filtered = attempts.filter((item) => (filter === "all" || (filter === "completed") === (item.score !== null)) &&
    item.name.toLocaleLowerCase("id").includes(search.trim().toLocaleLowerCase("id")));
  return (
    <Panel title={localize("Pengerjaan peserta", "Participant attempts")}>
      <SearchBox label={localize("Cari peserta", "Search participants")} value={search} onChange={setSearch} />
      <Picker label={localize("Status pengerjaan", "Attempt status")} selected={filter} onSelect={setFilter}
        options={[{ id: "all", label: localize("Semua status", "All statuses") }, { id: "completed", label: localize("Selesai", "Completed") }, { id: "active", label: localize("Berlangsung", "In progress") }]} />
      <QuizAttemptsTable rows={filtered.map((item) => ({
        id: item.id, name: item.name, dateLabel: formatDate(item.date, academicLocale),
        status: item.score === null ? localize("Berlangsung", "In progress") : localize("Selesai", "Completed"),
        duration: item.score === null ? null : item.duration, score: item.score,
      }))} />
    </Panel>
  );
}

function formatDate(date: string, locale: AcademicLocale) {
  return new Intl.DateTimeFormat(academicFormatLocale(locale), { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta" }).format(new Date(date));
}
