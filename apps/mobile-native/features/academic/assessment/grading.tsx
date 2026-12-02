import { useStaffChromeVisibility } from "../../../routing/staff-chrome-visibility";
import { useCallback, useState } from "react";
import { View } from "react-native";
import {
  canGrade, filterQuizAttempts, type AssessmentContext, type AssessmentGateway, type GradeItem,
  type QuizAttempt, type QuizAttemptSummary,
} from "../../../../../packages/native-parity/academic/assessment";
import { QuizAnswerDetails } from "./QuizAnswerDetails";
import { Action, DataRow, Field, Ink, SearchBox, layout } from "../courses/ui";
import type { AcademicScreenProps } from "../contracts";
import { GradeAttachment } from "./grade-attachment";
import { AssessmentNotice, AssessmentPage, ChoiceCheck, dateLabel, MutationProblem, Pagination, ReadState, SectionRow, SelectField, useMutation, useRead } from "./ui";
import { useAcademicLocale, type AcademicCopy, useAcademicCopy } from "../locale";
import { useAssessmentLabels } from "./copy";

type Props = AcademicScreenProps & { gateway: AssessmentGateway; context: AssessmentContext; base: string };
const pageSize = 10;
const finishedStatuses = (localize: AcademicCopy) => ({ pending: localize("Menunggu penilaian", "Awaiting review"), graded: localize("Sudah dinilai", "Graded"), abandoned: localize("Ditinggalkan", "Abandoned") });
const attemptStatuses = (localize: AcademicCopy) => ({ in_progress: localize("Berlangsung", "In progress"), ...finishedStatuses(localize) });

export function QuizAttempts({ gateway, context, params, base, replace }: Props) {
  const academicLocale = useAcademicLocale();
  const localize = useAcademicCopy();
  const { result, retry } = useRead(useCallback((signal: AbortSignal) => gateway.listQuizAttempts(context, params.templateId, signal), [gateway, context, params.templateId]));
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [status, setStatus] = useState<keyof ReturnType<typeof attemptStatuses> | "all">("all");
  const [expanded, setExpanded] = useState("");
  const [includeInProgress, setIncludeInProgress] = useState(true);
  const title = result?.ok ? result.value.quizTitle : undefined;
  return <AssessmentPage title={localize("Hasil kuis", "Quiz results")} subtitle={title} back={() => replace(`${base}/quizzes`)} backLabel={localize("Kembali ke kuis", "Back to quizzes")}>
    <ReadState result={result} retry={retry}>{({ attempts }) => {
      const matches = filterQuizAttempts(attempts, search, status, includeInProgress);
      const currentPage = Math.min(page, Math.max(0, Math.ceil(matches.length / pageSize) - 1));
      return <>
        <SearchBox label={localize("Cari peserta", "Search participants")} value={search} onChange={(value) => { setSearch(value); setPage(0); }} />
        <SelectField label="Status" options={{ all: localize("Semua status", "All statuses"), ...finishedStatuses(localize), in_progress: attemptStatuses(localize).in_progress }}
          value={status} change={(value) => { setStatus(value); if (value === "in_progress") setIncludeInProgress(true); setPage(0); }} />
        <ChoiceCheck label={localize("Tampilkan percobaan berlangsung", "Show attempts in progress")} checked={includeInProgress} testID="academic-quiz-include-in-progress"
          change={() => {
            if (includeInProgress && status === "in_progress") setStatus("all");
            setIncludeInProgress(!includeInProgress);
            setPage(0);
          }} />
        <Ink kind="meta" tone="muted">{matches.length === attempts.length ? attempts.length : localize(`${matches.length} dari ${attempts.length}`, `${matches.length} of ${attempts.length}`)} {localize("percobaan", "attempts")}</Ink>
        {!matches.length ? <AssessmentNotice message={search || status !== "all" || !includeInProgress ? localize("Peserta yang cocok tidak ditemukan.", "No participants match your search.") : localize("Belum ada percobaan.", "No attempts yet.")} /> : null}
        {matches.slice(currentPage * pageSize, (currentPage + 1) * pageSize).map((attempt) => (
          <SectionRow key={attempt.id} testID={`academic-quiz-result-${attempt.id}`}>
            <Ink kind="heading">{attempt.studentName}</Ink>
            <Ink kind="meta" tone="muted">{attempt.studentEmail}</Ink>
            <Ink>{attemptStatuses(localize)[attempt.status]}{attempt.score === null ? "" : localize(` · Nilai ${attempt.score}/100`, ` · Score ${attempt.score}/100`)}</Ink>
            {attempt.startedAt ? <Ink kind="meta" tone="muted">{localize("Mulai ", "Start ")}{dateLabel(attempt.startedAt, academicLocale)}</Ink> : null}
            <Ink kind="meta" tone="muted">{dateLabel(attempt.submittedAt, academicLocale)} · {Math.floor(attempt.durationSeconds / 60)} {localize("menit ", "min ")}{attempt.durationSeconds % 60} {localize("detik", "seconds")}</Ink>
            {attempt.questions.length ? <View style={layout.row}>
              <Action label={expanded === attempt.id ? localize("Sembunyikan jawaban", "Hide answers") : localize(`Jawaban (${attempt.questions.length})`, `Answers (${attempt.questions.length})`)}
                onPress={() => setExpanded(expanded === attempt.id ? "" : attempt.id)} />
            </View> : null}
            {expanded === attempt.id ? <QuizAnswerDetails role="tutor" questions={attempt.questions} /> : null}
          </SectionRow>
        ))}
        <Pagination page={currentPage} count={matches.length} size={pageSize} change={setPage} />
      </>;
    }}</ReadState>
  </AssessmentPage>;
}

function matchesSearch(attempt: QuizAttemptSummary, search: string) {
  return [attempt.quizTitle, attempt.studentName, attempt.studentEmail].join(" ").toLowerCase().includes(search.trim().toLowerCase());
}

export function QuizGrading({ gateway, context, base, replace, query }: Props) {
  const academicLocale = useAcademicLocale();
  const localize = useAcademicCopy();
  const [attemptId, setAttemptId] = useState(query.attemptId || "");
  useStaffChromeVisibility({ hideTop: Boolean(attemptId), hideBottom: Boolean(attemptId) });
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const queue = useRead(useCallback((signal: AbortSignal) => gateway.pendingGrading(context, signal), [gateway, context]));
  const recovery = gateway.pendingQuizGrade?.(context);

  if (attemptId) {
    return <GradingDetails key={attemptId} gateway={gateway} context={context} attemptId={attemptId}
      onRecover={setAttemptId}
      back={() => setAttemptId("")} onSaved={(notice) => {
        setAttemptId("");
        setMessage(notice);
        queue.retry();
      }} />;
  }

  return <AssessmentPage title={localize("Penilaian kuis", "Quiz grading")} back={() => replace(`${base}/quizzes`)} backLabel={localize("Kembali ke kuis", "Back to quizzes")}>
    {message ? <AssessmentNotice message={message} /> : null}
    {recovery ? <AssessmentNotice message={localize("Periksa hasil penyimpanan sebelum menilai percobaan lain.", "Check whether your changes were saved before grading another attempt.")} action={
      <Action label={localize("Periksa hasil", "Check result")} onPress={() => setAttemptId(recovery.command.attemptId)} testID="academic-grade-recovery" />
    } /> : null}
    <ReadState result={queue.result} retry={queue.retry}>{(attempts) => {
      const filtered = attempts.filter((attempt) => matchesSearch(attempt, search));
      const currentPage = Math.min(page, Math.max(0, Math.ceil(filtered.length / pageSize) - 1));
      return <>
        <SearchBox label={localize("Cari peserta atau kuis", "Search participants or quizzes")} value={search} onChange={(value) => { setSearch(value); setPage(0); }} />
        <Ink kind="meta" tone="muted">{attempts.length} {localize("percobaan menunggu penilaian", "attempts awaiting grading")}</Ink>
        {!filtered.length ? <AssessmentNotice message={search ? localize("Percobaan yang cocok tidak ditemukan.", "No attempts match your search.") : localize("Semua percobaan sudah dinilai.", "All attempts have been graded.")} /> : null}
        {filtered.slice(currentPage * pageSize, (currentPage + 1) * pageSize).map((attempt) => (
          <DataRow key={attempt.id} title={attempt.studentName}
            description={`${attempt.quizTitle} · ${dateLabel(attempt.submittedAt, academicLocale)}`} detail={localize(`${attempt.remainingEssays} esai`, `${attempt.remainingEssays} essay answers`)}
            onPress={() => { setMessage(""); setAttemptId(recovery?.command.attemptId ?? attempt.id); }} testID={`academic-grade-attempt-${attempt.id}`} />
        ))}
        <Pagination page={currentPage} count={filtered.length} size={pageSize} change={setPage} />
      </>;
    }}</ReadState>
  </AssessmentPage>;
}

function GradingDetails({ gateway, context, attemptId, back, onSaved, onRecover }: {
  gateway: AssessmentGateway; context: AssessmentContext; attemptId: string; back(): void; onSaved(message: string): void; onRecover(attemptId: string): void;
}) {
  const localize = useAcademicCopy();
  const { result, retry } = useRead(useCallback((signal: AbortSignal) => gateway.loadGradingAttempt(context, attemptId, signal), [gateway, context, attemptId]));
  const mutation = useMutation(gateway, context);
  const recovery = gateway.pendingQuizGrade?.(context);
  const outstanding = recovery?.command.attemptId === attemptId ? recovery : null;
  function finish(effect: { message: string }, requestId: string) {
    gateway.confirmQuizGrade?.(context, requestId);
    onSaved(effect.message);
  }

  function reload() {
    mutation.reset();
    retry();
  }

  return <AssessmentPage title={result?.ok ? result.value.studentName : localize("Detail penilaian", "Grading details")}
    subtitle={result?.ok ? result.value.quizTitle : undefined}
    back={() => { if (!mutation.pending) back(); }} backLabel={localize("Kembali ke antrean", "Back to queue")}>
    {outstanding && !mutation.pending && !mutation.problem ? <AssessmentNotice
      message={localize("Hasil penyimpanan sebelumnya belum diketahui.", "The previous save has yet to be confirmed.")} action={<Action label={localize("Periksa hasil", "Check result")}
        onPress={() => mutation.resume(outstanding.requestId, outstanding.command, finish)} testID="academic-grade-resume" />} /> : null}
    {recovery && !outstanding ? <AssessmentNotice message={localize("Periksa penilaian sebelumnya sebelum melanjutkan.", "Check the previous grade before continuing.")} action={
      <Action label={localize("Periksa hasil", "Check result")} onPress={() => onRecover(recovery.command.attemptId)} />
    } /> : null}
    <ReadState result={result} retry={retry}>{(attempt) => (
      <GradeForm attempt={attempt} courseId={context.scope.kind === "tutor" ? context.scope.courseId : undefined}
        readOnly={!gateway.canGrade} busy={Boolean(recovery) || mutation.pending || mutation.problem?.code === "unavailable"}
        feedback={<MutationProblem mutation={mutation} reload={reload} />}
        save={(items, finalize) => mutation.send({ kind: "grading.save", attemptId, items, finalize }, finish)} />
    )}</ReadState>
  </AssessmentPage>;
}

function GradeForm({ attempt, courseId, busy, save, feedback, readOnly }: {
  attempt: QuizAttempt; readOnly: boolean; busy: boolean; save(items: GradeItem[], finalize: boolean): void;
  courseId?: string;
  feedback: React.ReactNode;
}) {
  const academicLocale = useAcademicLocale();
  const { questionTypes } = useAssessmentLabels();
  const localize = useAcademicCopy();
  type Draft = { score: string; notes: string };
  const [draft, setDraft] = useState<Record<string, Draft>>(() => Object.fromEntries(
    attempt.answers.filter((answer) => canGrade(answer.type)).map((answer) => [
      answer.questionId, { score: answer.reviewScore?.toString() ?? "", notes: answer.reviewNotes },
    ]),
  ));
  const [validation, setValidation] = useState("");

  function update(key: string, patch: Partial<Draft>) {
    setDraft((current) => ({ ...current, [key]: { ...current[key], ...patch } }));
  }

  function submit(finalize: boolean) {
    const items: GradeItem[] = [];
    for (const answer of attempt.answers) {
      const input = draft[answer.questionId];
      if (!input) continue;
      if (!input.score.trim()) {
        if (finalize && answer.type === "essay") {
          setValidation(localize("Berikan nilai untuk semua jawaban esai.", "Grade all essay answers."));
          return;
        }
        continue;
      }
      const score = Number(input.score);
      if (!Number.isFinite(score) || score < 0 || score > 100) {
        setValidation(localize("Nilai harus antara 0 dan 100.", "Scores must be between 0 and 100."));
        return;
      }
      if (score === answer.reviewScore && input.notes.trim() === answer.reviewNotes) continue;
      items.push({ questionId: answer.questionId, score, reviewNotes: input.notes.trim() || null, expectedRevision: answer.revision });
    }
    if (!items.length) {
      setValidation(localize("Isi atau ubah nilai untuk minimal satu jawaban.", "Enter or change a score for at least one answer."));
      return;
    }
    setValidation("");
    save(items, finalize);
  }

  return <>
    <Ink kind="meta" tone="muted">{dateLabel(attempt.submittedAt, academicLocale)}</Ink>
    {attempt.answers.map((answer, index) => (
      <SectionRow key={answer.questionId}>
        <Ink kind="meta" tone="muted">{localize("Soal ", "Question ")}{index + 1} · {questionTypes[answer.type]}</Ink>
        <Ink kind="strong">{answer.prompt}</Ink>
        <Ink>{answer.submittedAnswer || localize("Tidak ada jawaban", "No answer")}</Ink>
        {answer.attachmentLabel ? <Ink>{answer.attachmentLabel}</Ink> : null}
        {courseId && answer.attachmentAvailable ? <GradeAttachment fileName={answer.attachmentLabel}
          target={{ kind: "quiz-grade-attachment", courseId, attemptId: attempt.id, questionId: answer.questionId }} /> : null}
        {answer.automaticScore !== null ? <Ink kind="meta" tone="muted">{localize("Nilai otomatis ", "Automatic score ")}{answer.automaticScore}/100</Ink> : null}
        {readOnly ? <>
          {answer.reviewScore !== null ? <Ink>{localize("Nilai penilaian ", "Grading score ")}{answer.reviewScore}/100</Ink> : null}
          {answer.reviewNotes ? <Ink>{answer.reviewNotes}</Ink> : null}
        </> : draft[answer.questionId] ? <>
          <Field label={localize(`Nilai soal ${index + 1}, 0 sampai 100`, `Score for question ${index + 1}, from 0 to 100`)} keyboardType="decimal-pad" editable={!busy} value={draft[answer.questionId].score}
            onChangeText={(score) => update(answer.questionId, { score })} testID={`academic-grade-score-${answer.questionId}`} />
          <Field label={localize(`Catatan soal ${index + 1}`, `Feedback for question ${index + 1}`)} multiline editable={!busy} maxLength={2000} value={draft[answer.questionId].notes}
            onChangeText={(notes) => update(answer.questionId, { notes })} />
        </> : null}
      </SectionRow>
    ))}
    {validation ? <AssessmentNotice message={validation} error /> : null}
    {feedback}
    {readOnly ? <AssessmentNotice message={localize("Pengisian nilai tersedia di web.", "Grading is available on the web.")} /> : <View style={layout.row}>
      <Action label={localize("Simpan draf", "Save draft")} onPress={() => submit(false)} disabled={busy} testID="academic-grade-save" />
      <Action label={localize("Selesaikan penilaian", "Finish grading")} onPress={() => submit(true)} disabled={busy} variation="default" testID="academic-grade-finalize" />
    </View>}
  </>;
}
