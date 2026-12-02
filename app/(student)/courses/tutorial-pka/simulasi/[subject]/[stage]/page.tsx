import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { CheckCircle2, XCircle, AlertTriangle } from "lucide-react";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { pkaSimulationStages, quizTemplates, studentQuizAttempts } from "@/db/schema";
import { createMetadata } from "@/lib/site";
import { getAppLocale, getTranslations } from "@/lib/i18n/server";
import { optionAnswerIndices } from "@/lib/asesmen/attempt";
import { localizedAssessmentTitle } from "@/lib/asesmen/english";
import { normalizeQuestionProvenance } from "@/lib/asesmen/question-provenance";
import { checkAnswerCorrectness, questionAnswerType } from "@/lib/gamification/question-grading";
import { TranslatedText } from "@/components/i18n/translated-text";
import { cn } from "@/lib/utils";
import { PKA_SUBJECTS, type PkaSubject } from "@/lib/pka-config";
import { getSubjectStageState, recordPkaStageResult } from "@/lib/pka-simulation";
import { requirePkaSession } from "@/lib/pka-enrollment";
import { CoursePageShell } from "@/components/course/course-page-shell";
import { QuizPlayer } from "@/components/course/quiz-player";
import { QuizStartButton } from "@/app/(student)/courses/[id]/quiz/[quizId]/quiz-start-button";
import { MarkdownRenderer } from "@/components/course/markdown-renderer";
import { quizOptionClasses, quizOptionLetterClasses } from "@/components/course/quiz-option-styles";
import { MistakeFeedbackButton } from "@/components/pka/mistake-feedback-button";
import { Reveal } from "@/components/ui/reveal";
import { QuestionSourceCitation } from "@/components/course/question-source-citation";
import { normalizeDate } from "@/lib/date-utils";
import { projectQuestion, readQuizAnswers, records } from "@/lib/student/assessment-projection";
import { resolveCourseAccess } from "@/lib/student/course-access";
import { canViewAttemptDiscussion, projectQuizReviewSnapshot } from "@/lib/quiz/review-release";
import { canAccessStudentQuizTemplate } from "@/lib/quiz/student-access";
import { canAccessQuizSnapshot } from "@/lib/quiz/question-scope";

type Props = {
  params: Promise<{ subject: string; stage: string }>;
  searchParams: Promise<{ attemptId?: string }>;
};

function isPkaSubject(value: string): value is PkaSubject {
  return (PKA_SUBJECTS as readonly string[]).includes(value);
}

function subjectLabelKey(subject: PkaSubject) {
  switch (subject) {
    case "matematika": return "subjectMathematics";
    case "fisika": return "subjectPhysics";
    case "kimia": return "subjectChemistry";
  }
}

function stagePath(subject: string, stage: number | string) {
  return `/courses/tutorial-pka/simulasi/${subject}/${stage}`;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { subject, stage } = await params;
  const t = await getTranslations("studentExtras.pka");
  const label = isPkaSubject(subject) ? t(subjectLabelKey(subject)) : t("pka");
  return createMetadata({
    title: t("stageMetadataTitle", { subject: label, stage }),
    description: t("stageMetadataDescription", { subject: label, stage }),
    path: `/courses/tutorial-pka/simulasi/${subject}/${stage}`,
  });
}


export default async function PkaStagePage({ params, searchParams }: Props) {
  const { subject, stage: stageParam } = await params;
  const { attemptId } = await searchParams;
  const stage = Number(stageParam);
  const [t, locale] = await Promise.all([getTranslations("studentExtras.pka"), getAppLocale()]);
  const subjectName = isPkaSubject(subject) ? t(subjectLabelKey(subject)) : t("pka");

  if (!isPkaSubject(subject) || !Number.isInteger(stage) || stage < 1 || stage > 3) notFound();

  const userId = await requirePkaSession(stagePath(subject, stage));

  const [stageRow] = await db
    .select()
    .from(pkaSimulationStages)
    .where(and(eq(pkaSimulationStages.subject, subject), eq(pkaSimulationStages.stage, stage)))
    .limit(1);
  if (!stageRow) notFound();

  const [template] = await db.select().from(quizTemplates).where(eq(quizTemplates.id, stageRow.quizTemplateId)).limit(1);
  if (!template) notFound();

  const stageStates = await getSubjectStageState(userId, subject);
  const thisStageState = stageStates.find((s) => s.stage === stage)!;

  if (thisStageState.status === "locked") {
    return (
      <CoursePageShell>
        <div className="space-y-2">
          <Reveal>
            <div className="flex items-start gap-3 border-t border-border py-3">
              <AlertTriangle className="size-5 shrink-0 text-status-warning" />
              <div>
                <h1 className="font-heading text-h5 font-bold text-foreground"><TranslatedText namespace="studentExtras.pka" messageKey="stageLocked" values={{ stage }} /></h1>
                <p className="mt-1 text-body-sm text-muted-foreground"><TranslatedText namespace="studentExtras.pka" messageKey="completePrevious" /></p>
              </div>
            </div>
          </Reveal>
        </div>
      </CoursePageShell>
    );
  }

  // ── Attempt-specific states ────────────────────────────────────────────
  if (attemptId) {
    const [attempt] = await db
      .select()
      .from(studentQuizAttempts)
      .where(and(eq(studentQuizAttempts.id, attemptId), eq(studentQuizAttempts.studentId, userId)))
      .limit(1);
    if (!attempt || attempt.templateId !== template.id) notFound();
    const access = await resolveCourseAccess({ courseId: template.courseId, userId });
    if (!canAccessStudentQuizTemplate(access, template) || !await canAccessQuizSnapshot(access, attempt.questionsSnapshot)) notFound();

    if (attempt.status === "completed") {
      await recordPkaStageResult(attempt.id);
      const passed = (attempt.score ?? 0) >= stageRow.passScoreThreshold;
      const discussionAvailable = canViewAttemptDiscussion(template, attempt.status);
      const snapshot = projectQuizReviewSnapshot(attempt.questionsSnapshot, discussionAvailable, locale);
      const answers = (attempt.answersSnapshot ?? {}) as Record<string, unknown>;

      return (
        <CoursePageShell>
          <div className="space-y-2">
            <Reveal>
              <div
                className={cn(
                  "flex items-center gap-3 border-l-2 p-3",
                  passed ? "border-status-success bg-status-success/5" : "border-status-error bg-status-error/5",
                )}
              >
                {passed ? <CheckCircle2 className="size-8 shrink-0 text-status-success" /> : <XCircle className="size-8 shrink-0 text-status-error" />}
                <div>
                  <h1 className="font-heading text-h5 font-bold text-foreground">
                    <TranslatedText namespace="studentExtras.pka" messageKey="stageScoreTitle" values={{ subject: subjectName, stage, score: attempt.score ?? 0 }} />
                  </h1>
                  <p className="text-body-sm text-muted-foreground">
                    {passed
                      ? <TranslatedText namespace="studentExtras.pka" messageKey="passedStage" />
                      : t("failedStageThreshold", { threshold: stageRow.passScoreThreshold })}
                  </p>
                </div>
              </div>
            </Reveal>

            {discussionAvailable ? <Reveal>
              <div className="space-y-(--related-gap)">
                <h2 className="font-heading text-body-base font-bold text-foreground"><TranslatedText namespace="studentExtras.pka" messageKey="explanation" /></h2>
                <div className="divide-y divide-border/60">
                {snapshot.map((q, idx) => {
                  const rawSel = answers[q.id];
                  const qType = questionAnswerType(q);
                  const written = qType === "short_answer" || qType === "essay";
                  const selected = written ? [] : optionAnswerIndices(rawSel, q.stable_option_ids);
                  const correct = q.correct_indices;
                  const selectedText = written
                    ? typeof rawSel === "string" ? rawSel : Array.isArray(rawSel) ? String(rawSel[0] ?? "") : ""
                    : selected.map(i => q.options[i]).filter(Boolean).join("; ");
                  const isCorrect = qType === "essay" ? selectedText.trim().length > 0 : checkAnswerCorrectness(q, rawSel);
                  return (
                    <div key={q.id} className="p-(--panel-padding)">
                      <div className="flex items-start gap-2.5">
                        <span className={quizOptionLetterClasses(isCorrect ? "correct" : "wrong")}>{idx + 1}</span>
                        <div className="min-w-0 flex-1 text-body-base font-medium text-foreground">
                          <MarkdownRenderer content={q.prompt} className="space-y-(--compact-gap)" />
                        </div>
                      </div>
                      <ul className="mt-(--compact-gap) space-y-2 sm:pl-9">
                        {q.options.map((opt, i) => {
                          const isSelected = selected.includes(i);
                          const isRight = correct.includes(i);
                          const state = isSelected && isRight ? "correct" : isSelected && !isRight ? "wrong" : isRight ? "correct" : "idle";
                          return (
                            <li key={i} className={quizOptionClasses(state)}>
                              <span className={quizOptionLetterClasses(state)}>{String.fromCharCode(65 + i)}</span>
                              <MarkdownRenderer content={opt} className="space-y-(--compact-gap)" />
                            </li>
                          );
                        })}
                      </ul>
                      {q.explanation && (
                        <div className="mt-(--related-gap) space-y-(--compact-gap) border-t border-border/80 pt-(--related-gap) sm:ml-9">
                          <h4 className="font-heading text-body-xs font-bold uppercase tracking-wider text-foreground"><TranslatedText namespace="studentExtras.pka" messageKey="explanation" /></h4>
                          <div className="text-body-sm text-muted-foreground leading-relaxed">
                            <MarkdownRenderer content={q.explanation} className="space-y-(--compact-gap)" />
                          </div>
                        </div>
                      )}
                      {!isCorrect && (
                        <div className="mt-3 sm:ml-9">
                          <MistakeFeedbackButton
                            questionId={q.id}
                            selectedAnswer={selectedText || t("notAnswered")}
                          />
                        </div>
                      )}
                      <QuestionSourceCitation origin={q.origin} sourceEventName={q.sourceEventName} />
                    </div>
                  );
                })}
                </div>
              </div>
            </Reveal> : (
              <p className="text-body-sm text-muted-foreground">
                <TranslatedText namespace="learning" messageKey="quizTake.discussionUnavailable" />
              </p>
            )}
          </div>
        </CoursePageShell>
      );
    }

    if (attempt.status === "in_progress") {
      const questions = records(attempt.questionsSnapshot);
      const initialAnswers = readQuizAnswers(attempt.answersSnapshot, questions);
      const startedAtMs = attempt.startedAt ? normalizeDate(attempt.startedAt).getTime() : undefined;
      const closeAtMs = template.closeAt ? normalizeDate(template.closeAt).getTime() : undefined;

      const formattedExam = {
        id: template.id,
        courseId: template.courseId,
        title: localizedAssessmentTitle(template.title, template.titleEn, locale),
        questions: questions.map((raw, idx) => {
          const { id, type, prompt, options } = projectQuestion(raw, locale);
          return { id, order: idx + 1, type, prompt, options, ...normalizeQuestionProvenance(raw) };
        }),
        settings: {
          timeLimitSeconds: template.timeLimitSeconds,
        },
      };

      return (
        <CoursePageShell>
          <QuizPlayer
            courseId={template.courseId}
            expectedUserId={userId}
            exam={formattedExam}
            attemptId={attempt.id}
            redirectBasePath={stagePath(subject, stage)}
            initialAnswers={initialAnswers}
            startedAtMs={startedAtMs}
            closeAtMs={closeAtMs}
          />
        </CoursePageShell>
      );
    }
  }

  // ── Gateway (no attemptId) ─────────────────────────────────────────────
  const previousAttempts = await db
    .select()
    .from(studentQuizAttempts)
    .where(and(eq(studentQuizAttempts.studentId, userId), eq(studentQuizAttempts.templateId, template.id)))
    .orderBy(desc(studentQuizAttempts.startedAt));
  const inProgress = previousAttempts.find((a) => a.status === "in_progress");

  return (
    <CoursePageShell>
      <div className="space-y-2">
        <Reveal>
          <div className="border-t border-border py-3">
            <h1 className="font-heading text-h5 font-bold text-foreground">
              <TranslatedText namespace="studentExtras.pka" messageKey="stageTitle" values={{ subject: subjectName, stage }} />
            </h1>
            <p className="mt-2 text-body-sm text-muted-foreground">
              <TranslatedText namespace="studentExtras.pka" messageKey="stageInstructions" values={{ threshold: stageRow.passScoreThreshold, duration: template.timeLimitSeconds ? `${Math.round(template.timeLimitSeconds / 60)} ${t("minutes")}` : t("noTimeLimit") }} />
            </p>
            <div className="mt-5">
              {inProgress ? (
                <Link
                  href={`${stagePath(subject, stage)}?attemptId=${inProgress.id}`}
                  className="inline-flex items-center rounded-md bg-brand-secondary px-6 py-2 text-body-sm font-bold text-white shadow-sm transition-colors duration-150 hover:bg-brand-secondary/90"
                >
                  <TranslatedText namespace="studentExtras.pka" messageKey="continueSimulation" />
                </Link>
              ) : (
                <QuizStartButton
                  courseId={template.courseId}
                  templateId={template.id}
                  label={<TranslatedText namespace="studentExtras.pka" messageKey="startSimulation" />}
                  redirectBasePath={stagePath(subject, stage)}
                />
              )}
            </div>
          </div>
        </Reveal>
      </div>
    </CoursePageShell>
  );
}
