import { Fragment, useEffect, useRef, useState } from "react";
import { randomUUID } from "expo-crypto";
import { ActivityIndicator, View } from "react-native";
import { useProtectedInteraction } from "../../../routing/protected-interaction";
import { tryoutGradeNotesLimit, type TryoutGradeEditor } from "../../../../../packages/academic/tryout-grade";
import {
  parseGrade,
  readAnswers,
  TutorDataError,
  type TutorCourse,
  type TutorDashboard as DashboardData,
  type TutorDataSource,
  type TutorGrade,
  type TutorGrading as GradingData,
  type TutorSubmission,
} from "../../../../../packages/native-parity/academic/tutor/model";
import { Button } from "../../../components/Button";
import { GradeAttachment } from "../assessment/grade-attachment";
import { CourseAnalytics } from "./analytics";
import { Input } from "../../../components/Input";
import type { AcademicScreenProps } from "../contracts";
import { Choices, DashboardEmpty, DashboardRow, DashboardSection, Empty, Heading, Label, Row, TutorDetail, TutorPage, tutorLayout } from "./ui";
import { academicDateFormat, useAcademicLocale, type AcademicCopy, useAcademicCopy } from "../locale";

type Navigation = Pick<AcademicScreenProps, "theme" | "navigate" | "back">;

function courseRoute(course: TutorCourse) {
  return `/tutor/${encodeURIComponent(course.courseId)}`;
}

const sessionDateFormat = academicDateFormat({ weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Jakarta" });

export function TutorDashboard({ navigate, theme, data }: Navigation & { data: DashboardData }) {
  const academicLocale = useAcademicLocale();
  const localize = useAcademicCopy();
  const openSchedule = () => navigate("/tutor/schedule");
  const openTickets = () => navigate("/tutor/schedule?tab=tickets");
  const hasPendingTickets = data.counts.pendingTickets > 0;

  return <TutorPage theme={theme} title={localize("Dashboard pengajar", "Tutor dashboard")} dashboard>
    <View style={tutorLayout.dashboardSections}>
      <DashboardSection theme={theme} icon="sessions" title={localize("Sesi berikutnya", "Next session")}
        count={localize(`${data.counts.sessionsThisWeek} sesi pekan ini`, `${data.counts.sessionsThisWeek} sessions this week`)}
        scheduleLink={{ label: localize("Semua jadwal", "All schedules"), onPress: openSchedule }}>
        {data.upcomingSessions.map((session, index) => {
          const date = displayDate(session.sessionDate, localize("Tanggal belum ditentukan", "Date not set"), sessionDateFormat(academicLocale));
          const time = [session.startTime, session.endTime].flatMap((value) => value ? [value.slice(0, 5)] : []).join("-");
          const mode = session.mode === "online" ? localize("Daring", "Online") : session.mode === "offline" ? localize("Tatap muka", "In person") : undefined;
          return <DashboardRow key={session.id} theme={theme} divider={index > 0}
            title={session.courseTitle || session.topic || localize("Sesi tutorial", "Tutorial sessions")}
            subtitle={[session.groupName || localize("Kelompok", "Group"), mode].filter(Boolean).join(" · ")}
            date={date} time={time} onPress={openSchedule}
          />;
        })}
        {data.upcomingSessions.length === 0 ? <DashboardEmpty theme={theme} icon="clock" title={localize("Belum ada sesi mendatang", "No upcoming sessions")} onAddSlot={openSchedule} /> : null}
      </DashboardSection>
      <DashboardSection theme={theme} icon="teaching" title={localize("Pengajaran", "Teaching")}
        count={localize(`${data.counts.courses} mata kuliah · ${data.counts.activeGroups} kelompok aktif`, `${data.counts.courses} courses · ${data.counts.activeGroups} active groups`)}>
        {data.courses.map((course, index) => (
          <DashboardRow key={course.courseId} testID={`tutor-course-${course.courseId}`} theme={theme} title={course.title} divider={index > 0}
            subtitle={localize(`${course.groupCount} kelompok terkait`, `${course.groupCount} related groups`)}
            courseCode={course.code && !course.code.toLowerCase().startsWith("legacy-") ? course.code : undefined}
            course
            onPress={() => navigate(courseRoute(course))}
          />
        ))}
        {data.courses.length === 0 ? <DashboardEmpty theme={theme} icon="teaching" title={localize("Belum ada mata kuliah", "No courses yet")} description={localize("Penugasan mata kuliah tutor dikelola oleh admin.", "Course assignments for tutors are managed by an admin.")} /> : null}
      </DashboardSection>
      <DashboardSection theme={theme} icon="attention" title={localize("Perlu perhatian", "Needs attention")}
        count={hasPendingTickets ? localize(`${data.counts.pendingTickets} tiket menunggu`, `${data.counts.pendingTickets} pending tickets`) : undefined}
        scheduleLink={hasPendingTickets ? { label: localize("Semua tiket jadwal", "All schedule tickets"), onPress: openTickets } : undefined}>
        {data.pendingTickets.slice(0, 5).map((ticket, index) => <DashboardRow key={ticket.id} theme={theme} divider={index > 0}
          title={ticket.type === "cancellation" ? localize("Permintaan pembatalan", "Cancellation request") : localize("Permintaan penjadwalan ulang", "Rescheduling request")}
          subtitle={ticket.reason} onPress={openTickets}
        />)}
        {data.pendingTickets.length === 0 ? <DashboardEmpty theme={theme} icon="check" title={localize("Tidak ada tiket menunggu", "No pending tickets")} /> : null}
      </DashboardSection>
    </View>
    <View style={tutorLayout.cluster}>
      <Button theme={theme} variant="ghost" style={tutorLayout.sectionLink} onPress={() => navigate("/tutor/discussions")}>{localize("Diskusi", "Discussions")}</Button>
      <Button theme={theme} variant="ghost" style={tutorLayout.sectionLink} onPress={() => navigate("/tutor/docs")}>{localize("Dokumentasi", "Documentation")}</Button>
    </View>
  </TutorPage>;
}

const courseActions = (localize: AcademicCopy) => [
  ["participants", localize("Peserta dan kelompok", "Participants and groups")],
  ["discussions", localize("Diskusi", "Discussions")],
  ["materials", localize("Dokumen", "Documents")],
  ["videos", "Video"],
  ["quizzes", localize("Kuis", "Quiz")],
  ["quizzes/grading", localize("Penilaian kuis", "Quiz grading")],
  ["live", localize("Kuis langsung", "Live quiz")],
  ["tryouts", "Tryout"],
  ["grading", localize("Penilaian tryout", "Tryout grading")],
] as const;

export function TutorCourseOverview({ course, theme, back, navigate, source }: Navigation & { course: TutorCourse; source: TutorDataSource }) {
  const localize = useAcademicCopy();
  return <TutorPage theme={theme} title={course.title} subtitle={course.code ?? undefined} onBack={back}>
    <View>
      <Heading theme={theme} title={localize("Kelas", "Class")} count={localize(`${course.groupCount} kelompok aktif`, `${course.groupCount} active groups`)} />
      {courseActions(localize).map(([path, label]) => (
        <Row key={path} testID={`tutor-course-action-${path.replaceAll("/", "-")}`} theme={theme} title={label} onPress={() => navigate(`${courseRoute(course)}/${path}`)} />
      ))}
    </View>
    {source.analytics ? <CourseAnalytics theme={theme} courseId={course.courseId} analytics={source.analytics} refresh={source.refreshAnalytics}
      locale={source.locale ?? "id"} navigate={navigate} /> : null}
  </TutorPage>;
}

const submissionDateFormat = academicDateFormat({ dateStyle: "short", timeStyle: "short", timeZone: "Asia/Jakarta" });

function displayDate(value: string | null, fallback: string, format: Intl.DateTimeFormat) {
  if (!value) return fallback;
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? fallback : format.format(date);
}

type GradeTab = "pending" | "graded" | "all";
type GradeDraft = { score: string; notes: string };
const gradingTypes = (localize: AcademicCopy): Record<string, string> => ({ multiple_choice: localize("Pilihan ganda", "Multiple choice"), multiple_choices: localize("Pilihan ganda kompleks", "Multiple choice"), short_answer: localize("Jawaban singkat", "Short answer"), essay: localize("Esai", "Essay") });
const gradingStatus = (localize: AcademicCopy) => ({ completed: localize("Selesai", "Completed"), pending_review: localize("Menunggu penilaian", "Awaiting review"), graded: localize("Sudah dinilai", "Graded"), late: localize("Terlambat", "Late") });

export function TutorGrading({ theme, back, data, onSave, editor, reload }: Navigation & {
  data: GradingData;
  onSave?: (submissionId: string, grade: TutorGrade) => Promise<void>;
  editor?: TryoutGradeEditor;
  reload?: (signal: AbortSignal) => Promise<GradingData>;
}) {
  const academicLocale = useAcademicLocale();
  const localize = useAcademicCopy();
  const { canInteract } = useProtectedInteraction();
  const [tab, setTab] = useState<GradeTab>("pending");
  const [active, setActive] = useState<TutorSubmission | null>(null);
  const [drafts, setDrafts] = useState<Record<string, GradeDraft>>({});
  const [saved, setSaved] = useState<Record<string, TutorGrade>>({});
  const [refreshed, setRefreshed] = useState<GradingData>();
  const [refreshError, setRefreshError] = useState(false);
  const [notice, setNotice] = useState("");
  const [saveError, setSaveError] = useState("");
  const [conflictedSubmission, setConflictedSubmission] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [feedbackExpanded, setFeedbackExpanded] = useState(false);
  const savingRef = useRef(false);
  const controllerRef = useRef<AbortController | null>(null);
  useEffect(() => () => controllerRef.current?.abort(), []);

  const courseId = data.course.courseId;
  const submissions = (refreshed ?? data).submissions.map((submission) => {
    const grade = saved[submission.id];
    return grade ? { ...submission, score: grade.score, teacherNotes: grade.notes, status: "graded" as const } : submission;
  });
  const pending = submissions.filter((submission) => submission.status === "pending_review" || submission.status === "late" || editor?.pending(courseId, submission.id));
  const graded = submissions.filter((submission) => submission.status === "graded");
  const items = { pending, graded, all: submissions }[tab];
  const awaiting = active ? editor?.pending(courseId, active.id) : undefined;
  const stored = active ? editor?.draft(courseId, active.id) : undefined;
  const draft = active ? awaiting ? { score: String(awaiting.score), notes: awaiting.notes }
    : drafts[active.id] ?? stored ?? { score: active.score?.toString() ?? "", notes: active.teacherNotes ?? "" } : null;
  const outdated = Boolean(!awaiting && stored && active?.reviewRevision !== stored.expectedRevision);
  const blocked = Boolean(active && conflictedSubmission === active.id);
  const canSave = Boolean(onSave || (editor && active?.reviewRevision));
  const answers = active ? readAnswers(active) : [];

  function closeReview() {
    if (savingRef.current) return;
    setSaveError("");
    setActive(null);
  }

  function changeDraft(next: GradeDraft) {
    if (!active) return;
    setDrafts((previous) => ({ ...previous, [active.id]: next }));
    if (active.reviewRevision && editor) {
      editor.changeDraft(courseId, active.id, { ...next, expectedRevision: active.reviewRevision });
    }
  }

  function clearDraft(id: string) {
    editor?.changeDraft(courseId, id);
    setDrafts((previous) => {
      const next = { ...previous };
      delete next[id];
      return next;
    });
  }

  async function refresh(signal: AbortSignal, activeId?: string) {
    if (!reload) return;
    try {
      const result = await reload(signal);
      if (signal.aborted) return;
      setRefreshed(result);
      setSaved({});
      setRefreshError(false);
      if (activeId) {
        clearDraft(activeId);
        setActive(result.submissions.find((submission) => submission.id === activeId) ?? null);
        setConflictedSubmission(undefined);
        setSaveError("");
      }
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof TutorDataError && [401, 403, 404].includes(error.status)) {
        setActive(null);
        setRefreshed({ ...data, submissions: [] });
        setSaved({});
        setNotice(localize("Akses penilaian ditolak.", "Grading access denied."));
        return;
      }
      if (activeId) setSaveError(localize("Nilai terbaru gagal dimuat. Coba lagi.", "Could not load the latest scores. Try again."));
      else setRefreshError(true);
    }
  }

  async function refreshQueue(activeId?: string) {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    const controller = new AbortController();
    controllerRef.current = controller;
    try {
      await refresh(controller.signal, activeId);
    } finally {
      savingRef.current = false;
      if (!controller.signal.aborted) setSaving(false);
    }
  }

  async function publish() {
    if (!canInteract() || !active || !canSave || !draft || savingRef.current || blocked || outdated) return;
    const score = parseGrade(draft.score);
    if (score === null) {
      setSaveError(localize("Masukkan nilai 0 sampai 100.", "Enter a score from 0 to 100."));
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setSaveError("");
    const controller = new AbortController();
    controllerRef.current = controller;
    const { signal } = controller;
    try {
      const grade = { score, notes: draft.notes };
      if (editor && active.reviewRevision) {
        const result = await editor.publish(courseId, active.id, awaiting ?? { ...grade, expectedRevision: active.reviewRevision }, randomUUID(), signal);
        if (signal.aborted) return;
        if (result.status !== "saved") {
          if (result.status === "denied") {
            clearDraft(active.id);
            setActive(null);
            setRefreshed({ ...data, submissions: [] });
            setSaved({});
            setNotice(localize("Akses penilaian ditolak.", "Grading access denied."));
            return;
          }
          if (result.status === "conflict") setConflictedSubmission(active.id);
          setSaveError({
            invalid: localize("Periksa nilai dan catatan tutor.", "Check the grade and tutor feedback."),
            conflict: localize("Penilaian telah berubah. Muat nilai terbaru.", "Grading has changed. Reload the latest scores."),
            unknown: localize("Pengiriman nilai belum terkonfirmasi. Coba kirim lagi.", "The grade has yet to be confirmed. Try sending again."),
          }[result.status]);
          return;
        }
      } else {
        await onSave?.(active.id, grade);
        if (!signal.aborted) setSaved((previous) => ({ ...previous, [active.id]: grade }));
      }
      if (signal.aborted) return;
      clearDraft(active.id);
      setNotice(localize("Nilai berhasil disimpan.", "Score saved."));
      setActive(null);
      if (editor) await refresh(signal);
    } catch {
      if (!signal.aborted) setSaveError(localize("Nilai belum tersimpan. Coba simpan lagi.", "The score has yet to be saved. Try saving again."));
    } finally {
      savingRef.current = false;
      if (!signal.aborted) setSaving(false);
    }
  }

  return <>
    <TutorPage theme={theme} title={localize("Penilaian tryout", "Tryout grading")} subtitle={data.course.title} onBack={back}>
      {notice ? <Label theme={theme} tone="strong">{notice}</Label> : null}
      {refreshError ? <View style={tutorLayout.group}>
        <Label theme={theme} tone="error">{localize("Antrean gagal diperbarui.", "Could not refresh the queue.")}</Label>
        <Button theme={theme} variant="outline" style={tutorLayout.action} isLoading={saving} onPress={() => refreshQueue()}>{localize("Muat ulang antrean", "Reload queue")}</Button>
      </View> : null}
      <Choices theme={theme} label={localize("Filter penilaian tryout", "Mock exam grading filter")} value={tab} change={setTab} tabBar
        options={[["pending", localize(`Perlu dinilai (${pending.length})`, `To grade (${pending.length})`)], ["graded", localize(`Sudah dinilai (${graded.length})`, `Graded (${graded.length})`)], ["all", localize("Semua", "All")]]} />
      {items.length === 0
        ? <Empty theme={theme} title={tab === "pending" && submissions.length ? localize("Semua pengumpulan sudah dinilai", "All submissions have been graded") : tab === "graded" ? localize("Belum ada nilai", "No score yet") : localize("Belum ada pengumpulan", "No submissions yet")} />
        : <View>{items.map((submission) => (
          <Row key={submission.id} testID={`tutor-submission-${submission.id}`} theme={theme} title={submission.examTitle}
            subtitle={`${submission.studentName ?? localize("Siswa", "Student")} · ${displayDate(submission.submittedAt, localize("Tanggal belum tercatat", "Date unavailable"), submissionDateFormat(academicLocale))}`}
            meta={submission.score == null ? undefined : `${submission.score}%`}
            onPress={() => {
              if (savingRef.current) return;
              setFeedbackExpanded(false);
              setNotice("");
              setActive(submission);
            }}
          >
            <Label theme={theme} tone="muted">{editor?.pending(courseId, submission.id) ? localize("Pengiriman belum dikonfirmasi", "Submission has yet to be confirmed") : gradingStatus(localize)[submission.status]}</Label>
          </Row>
        ))}</View>}
    </TutorPage>
    {active && draft ? <TutorDetail
      theme={theme} title={active.examTitle} subtitle={active.studentName ?? localize("Siswa", "Student")} onBack={closeReview}
      footer={canSave ? <>
        {saveError ? <Label theme={theme} tone="error">{saveError}</Label> : null}
        {outdated || (blocked && !saveError) ? <Label theme={theme} tone="error">{localize("Penilaian telah berubah. Muat nilai terbaru.", "Grading has changed. Reload the latest scores.")}</Label> : null}
        {feedbackExpanded ? <Input theme={theme} accessibilityLabel={localize("Catatan tutor", "Tutor feedback")} placeholder={localize("Catatan tutor", "Tutor feedback")}
          multiline maxLength={tryoutGradeNotesLimit} value={draft.notes} editable={!saving && !awaiting && !blocked && !outdated}
          onChangeText={(notes) => changeDraft({ ...draft, notes })} /> : null}
        <View style={tutorLayout.cluster}>
          <Input theme={theme} accessibilityLabel={localize("Nilai akhir", "Final score")} placeholder="0-100" inputMode="numeric" style={{ width: 76, minHeight: 44 }}
            value={draft.score} editable={!saving && !awaiting && !blocked && !outdated} onChangeText={(score) => changeDraft({ ...draft, score })} />
          <Button theme={theme} variant="outline" style={tutorLayout.action}
            accessibilityState={{ expanded: feedbackExpanded }} onPress={() => setFeedbackExpanded((value) => !value)}>{localize("Catatan tutor", "Tutor feedback")}</Button>
          {blocked || outdated
            ? <Button theme={theme} style={tutorLayout.action} isLoading={saving} onPress={() => refreshQueue(active.id)}>{localize("Muat nilai terbaru", "Reload scores")}</Button>
            : <Button theme={theme} style={tutorLayout.action} isLoading={saving} onPress={publish}>
              {awaiting ? localize("Coba kirim lagi", "Try sending again") : localize("Simpan dan terbitkan", "Save and publish")}
            </Button>}
        </View>
      </> : undefined}
    >
      {answers.map((answer, index) => <Row key={answer.id} theme={theme}
        title={`${index + 1}. ${gradingTypes(localize)[answer.type] ?? localize("Soal", "Question")}`}
      >
        <Label theme={theme}>{answer.prompt}</Label>
        {answer.options.map((option, optionIndex) => (
          <Label key={optionIndex} theme={theme} tone={option.chosen || option.correct ? "strong" : "body"}>
            {`${String.fromCharCode(65 + optionIndex)}. ${option.label}${option.chosen ? localize(" · Dipilih", " · Selected") : ""}${option.correct ? localize(" · Kunci", " · Answer key") : ""}`}
          </Label>
        ))}
        {answer.options.length === 0 && (answer.text || !(answer.fileName || answer.attachmentAvailable))
          ? <Label theme={theme} tone="muted">{answer.text || localize("Tidak dijawab", "UNANSWERED")}</Label> : null}
        {!answer.attachmentAvailable && answer.fileName ? <Label theme={theme} tone="muted">{[answer.fileName, answer.fileSize].filter(Boolean).join(" · ")}</Label> : null}
        {(answer.attachments?.length ? answer.attachments : answer.attachmentAvailable ? [{ fileName: answer.fileName, fileSize: answer.fileSize }] : []).map((file, attachmentIndex) => (
          <Fragment key={active.id + ":" + answer.id + ":" + attachmentIndex}>
            {file.fileName ? <Label theme={theme} tone="muted">{[file.fileName, file.fileSize].filter(Boolean).join(" · ")}</Label> : null}
            <GradeAttachment theme={theme} fileName={file.fileName || undefined}
              target={{ kind: "tryout-grade-attachment", courseId, submissionId: active.id, questionId: answer.id, attachmentIndex }} />
          </Fragment>
        ))}
        {answer.accepted.length ? <Label theme={theme} tone="muted">{localize("Kunci ", "Answer key ")}{answer.accepted.join(", ")}</Label> : null}
      </Row>)}
      {answers.length === 0 ? <Empty theme={theme} title={localize("Jawaban tidak tersedia", "Answer unavailable")} /> : null}
      {!canSave && active.teacherNotes ? <Row theme={theme} title={localize("Catatan tutor", "Tutor feedback")} subtitle={active.teacherNotes} /> : null}
    </TutorDetail> : null}
  </>;
}
