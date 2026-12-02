import { localizeAssessmentQuestion, localizedAssessmentTitle, readQuestionEnglish } from "@/lib/asesmen/english";
import { ZyraAssessmentReview } from "@/components/course/zyra-assessment-review";
import { reviewEvidence, essayReceipt } from "@/lib/student-assessment-review/evidence";
import { reviewQuizQuestion } from "@/lib/student/assessment-projection";
import { StudentQuizReview } from "@/components/course/student-quiz-review";
import { StudentQuizGateway } from "@/components/course/student-quiz-gateway";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { Lock } from "lucide-react";
import { CoursePageShell } from "@/components/course/course-page-shell";
import { QuizPlayer } from "@/components/course/quiz-player";
import { EnrollmentForm } from "@/components/enrollment-form";
import { Reveal } from "@/components/ui/reveal";
import { createMetadata } from "@/lib/site";
import { db } from "@/db";
import {
  recordAttemptDisclosures,
  recordAuthorizedCourseDisclosures,
} from "@/lib/gamification/question-exposure";
import {
  hasOpenedDiscussionBeforeCompletion,
  recordAssessmentDiscussionAccess,
} from "@/lib/asesmen/discussion-access";
import { quizTemplates, studentQuizAttempts, aiQuestionBank } from "@/db/schema";
import { and, or, eq, desc, sql, inArray, notInArray } from "drizzle-orm";
import { Button } from "@/components/ui/button";
import { QuizStartButton } from "./quiz-start-button";
import { TranslatedText } from "@/components/i18n/translated-text";
import { getAppLocale, getTranslations } from "@/lib/i18n/server";
import { normalizeDate } from "@/lib/date-utils";
import { getCourse } from "@/lib/course-utils";
import { getAuthSession } from "@/lib/auth-session";
import { resolveCourseAccess } from "@/lib/student/course-access";
import { canAccessQuizSnapshot, freeQuizQuestionScope } from "@/lib/quiz/question-scope";
import { canAccessStudentQuizTemplate, validatedQuizScope } from "@/lib/quiz/student-access";
import {
  canOpenDirectQuizReview,
  canViewQuizDiscussion,
  isQuizDiscussionClosed,
  projectQuizReviewSnapshot,
  publicQuizOptionTexts as publicOptionTexts,
} from "@/lib/quiz/review-release";

type Props = {
  params: Promise<{ id: string; quizId: string }>;
  searchParams: Promise<{ attemptId?: string; viewDiscussion?: string; view?: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id, quizId } = await params;
  const [course, t, locale] = await Promise.all([getCourse(id), getTranslations("learning"), getAppLocale()]);

  const courseIds = course
    ? [
        ...new Set(
          [course.id, course.canonicalId, course.legacyId, id].filter((value): value is string =>
            Boolean(value),
          ),
        ),
      ]
    : [];
  const [template] =
    courseIds.length > 0
      ? await db
          .select({ title: quizTemplates.title, titleEn: quizTemplates.titleEn })
          .from(quizTemplates)
          .where(and(eq(quizTemplates.id, quizId), inArray(quizTemplates.courseId, courseIds)))
          .limit(1)
      : [];

  const templateTitle = template && localizedAssessmentTitle(template.title, template.titleEn, locale);
  const title =
    course && templateTitle
      ? `${templateTitle} (${course.title})`
      : templateTitle
        ? templateTitle
        : t("metadata.quizTitleFallback");
  const description =
    course && templateTitle
      ? t("metadata.quizDetailDescription", { title: templateTitle, course: course.title })
      : t("metadata.quizDescription");

  return createMetadata({
    title,
    description,
    path: `/courses/${id}/quiz/${quizId}`,
  });
}

/**
 * Server component page for taking a quiz or reviewing completed quiz attempts.
 */
export default async function CourseQuizTakePage({ params, searchParams }: Props) {
  const { id, quizId } = await params;
  const { attemptId, viewDiscussion, view } = await searchParams;
  const wantsDirectReview = view === "review";

  const sessionPromise = getAuthSession();
  const coursePromise = getCourse(id).then(
    (data) => ({ ok: true as const, data }),
    (error: unknown) => ({ ok: false as const, error }),
  );

  const session = await sessionPromise;
  const studentId = session?.user?.id;
  if (!studentId) {
    return redirect(`/sign-in?next=${encodeURIComponent(`/courses/${id}/quiz/${quizId}`)}`);
  }

  const courseResult = await coursePromise;
  if (!courseResult.ok) {
    throw courseResult.error;
  }
  const course = courseResult.data;
  if (!course) notFound();

  const courseIds = [
    ...new Set(
      [course.id, course.canonicalId, course.legacyId, id].filter((value): value is string =>
        Boolean(value),
      ),
    ),
  ];
  const role = (session.user as { role?: string | null }).role;

  // The central resolver binds staff access to this active course. A tutor
  // without an assignment must not see draft quizzes or use the attempt flow
  // merely because the session contains a teacher-like role string.
  const [[template], access] = await Promise.all([
    courseIds.length > 0
      ? db
          .select()
          .from(quizTemplates)
          .where(and(eq(quizTemplates.id, quizId), inArray(quizTemplates.courseId, courseIds)))
          .limit(1)
      : Promise.resolve([]),
    resolveCourseAccess({
      courseId: course.canonicalId ?? course.id,
      userId: studentId,
      roleHint: role,
    }),
  ]);

  if (!template) notFound();
  const locale = await getAppLocale();
  const templateTitle = localizedAssessmentTitle(template.title, template.titleEn, locale);

  const isStaff = access.tier === "staff";
  if (template.status === "draft" && !isStaff) {
    notFound();
  }

  // Access is resolved on the server. Free users may start only a regular
  // quiz whose complete chapter scope is within the first two chapters.
  const parsedAccessRules =
    typeof template.selectionRules === "string"
      ? (() => {
          try {
            return JSON.parse(template.selectionRules);
          } catch {
            return {};
          }
        })()
      : template.selectionRules;
  const rules = (validatedQuizScope(template.selectionRules) ? parsedAccessRules : {}) as {
    tags?: string[];
    count?: number;
    difficulty_proportions?: Record<string, number>;
    chapterId?: string;
    chapterIds?: string[];
    fixedQuestionIds?: string[];
    fixed_question_ids?: string[];
    questionIds?: string[];
    question_ids?: string[];
  };
  const isAccessible = canAccessStudentQuizTemplate(access, template);

  const rawFixedQuestionIds =
    rules.fixedQuestionIds ?? rules.fixed_question_ids ?? rules.questionIds ?? rules.question_ids;
  const declaredFixedQuestionIds = Array.isArray(rawFixedQuestionIds)
    ? rawFixedQuestionIds.map((questionId) =>
        typeof questionId === "string" ? questionId.trim() : "",
      )
    : null;
  const hasMalformedFixedQuestionIds =
    rawFixedQuestionIds !== undefined &&
    (!declaredFixedQuestionIds ||
      declaredFixedQuestionIds.some((questionId) => !questionId) ||
      new Set(declaredFixedQuestionIds).size !== declaredFixedQuestionIds.length);
  const fixedQuestionIds =
    declaredFixedQuestionIds && !hasMalformedFixedQuestionIds
      ? [...new Set(declaredFixedQuestionIds)]
      : [];

  // Check if questions are available for this template
  const tags = (rules.tags as string[] | undefined) || [];
  const tagConditions = tags.map(
    (tag) =>
      sql`exists (select 1 from jsonb_array_elements_text(${aiQuestionBank.tags}::jsonb) as tag_value where tag_value = ${tag})`,
  );
  const tagCondition = tags.length > 0 ? or(...tagConditions) : undefined;
  const quizEligibilityCondition = or(
    eq(aiQuestionBank.origin, "zyx_original"),
    eq(aiQuestionBank.origin, "itb_example"),
    eq(aiQuestionBank.quizEligible, true),
  );
  const chapterScopeCondition =
    access.tier === "free" && isAccessible
      ? await freeQuizQuestionScope(access, template.selectionRules)
      : undefined;
  const fixedQuestionCondition = fixedQuestionIds.length > 0 ? inArray(aiQuestionBank.id, fixedQuestionIds) : undefined;
  const availabilityTagCondition = fixedQuestionIds.length > 0 ? undefined : tagCondition;

  if (!isAccessible) {
    return (
      <CoursePageShell
        title={<TranslatedText namespace="learning" messageKey="quizTake.locked" />}
        description={
          <TranslatedText
            namespace="learning"
            messageKey="quizTake.premiumDescription"
            values={{ course: course.title }}
          />
        }
        backHref={`/courses/${id}/quiz`}
        backLabel={<TranslatedText namespace="learning" messageKey="quizTake.backToList" />}
      >
        <Reveal>
          <div className="border-t border-border/70 py-3">
            <div className="flex items-start gap-3">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground ring-1 ring-border">
                <Lock className="size-5" />
              </div>
              <div>
                <h3 className="font-heading text-body-base font-bold text-foreground">
                  <TranslatedText namespace="learning" messageKey="courseAccess.needToken" />
                </h3>
                <p className="mt-1 text-body-sm text-muted-foreground">
                  <TranslatedText namespace="learning" messageKey="quizTake.activateToOpen" values={{ title: templateTitle }} />
                </p>
              </div>
            </div>
            <div className="mt-4">
              <EnrollmentForm />
            </div>
          </div>
        </Reveal>
      </CoursePageShell>
    );
  }

  const now = new Date();
  const openDate = template.openAt ? new Date(template.openAt) : null;
  const closeDate = template.closeAt ? new Date(template.closeAt) : null;
  const isClosedManually = template.manualStatus === "closed";
  const isOpenManually = template.manualStatus === "open";
  const isQuizClosed = isQuizDiscussionClosed({
    manualStatus: template.manualStatus,
    closeAt: closeDate,
    now,
  });

  const loadQuestionsCount = async () => {
    const [row] = await db
      .select({ count: sql<number>`count(*)` })
      .from(aiQuestionBank)
      .where(
        and(
          eq(aiQuestionBank.courseId, template.courseId),
          eq(aiQuestionBank.reviewStatus, "published"),
          quizEligibilityCondition,
          availabilityTagCondition,
          chapterScopeCondition,
          fixedQuestionCondition,
        ),
      );
    const availableQuestionCount = row?.count ?? 0;
    return hasMalformedFixedQuestionIds
      ? 0
      : fixedQuestionIds.length > 0
        ? availableQuestionCount === fixedQuestionIds.length
          ? availableQuestionCount
          : 0
        : availableQuestionCount;
  };
  // Start the gateway's count alongside attempt summaries only when this
  // request can reach the gateway without a review or schedule gate.
  const canReachGateway =
    !attemptId &&
    viewDiscussion !== "true" &&
    !wantsDirectReview &&
    !isClosedManually &&
    (isOpenManually || ((!openDate || now >= openDate) && (!closeDate || now <= closeDate)));
  const questionsCountPromise = canReachGateway ? loadQuestionsCount() : null;
  questionsCountPromise?.catch(() => {});

  // Bind both the requested attempt and the submission gate to this student
  // and template. A different student's attempt cannot unlock discussion.
  const previousAttempts = await db
    .select({
      id: studentQuizAttempts.id,
      status: studentQuizAttempts.status,
      score: studentQuizAttempts.score,
      durationSeconds: studentQuizAttempts.durationSeconds,
      submittedAt: studentQuizAttempts.submittedAt,
      startedAt: studentQuizAttempts.startedAt,
      gradingStatus: studentQuizAttempts.gradingStatus,
      leaderboardEligible: studentQuizAttempts.leaderboardEligible,
    })
    .from(studentQuizAttempts)
    .where(
      and(
        eq(studentQuizAttempts.studentId, studentId),
        eq(studentQuizAttempts.templateId, quizId),
      ),
    )
    .orderBy(desc(studentQuizAttempts.startedAt));
  const completedAttempts = previousAttempts.filter((attempt) => attempt.status === "completed");
  const requestedAttempt = attemptId
    ? previousAttempts.find((attempt) => attempt.id === attemptId)
    : null;
  if (attemptId && !requestedAttempt) notFound();
  const isReview = requestedAttempt?.status === "completed";

  const parsedRules =
    typeof template.selectionRules === "string"
      ? (() => {
          try {
            return JSON.parse(template.selectionRules);
          } catch {
            return {};
          }
        })()
      : (template.selectionRules as Record<string, any>) || {};

  const canOpenDirectReview = canOpenDirectQuizReview({
    ...template,
    openAt: openDate,
    closeAt: closeDate,
    explanationRelease: parsedRules?.explanationRelease,
    now,
  });

  const canViewDiscussion = canViewQuizDiscussion({
    explanationRelease: parsedRules?.explanationRelease,
    showDiscussion: template.showDiscussion,
    isQuizClosed,
    hasCompletedAttempt: completedAttempts.length > 0,
  });
  const isDirectReview = wantsDirectReview && canOpenDirectReview;
  const isViewDiscussion = (viewDiscussion === "true" && canViewDiscussion) || isDirectReview;

  if (!isReview && !isViewDiscussion) {
    if (isClosedManually) {
      return (
        <CoursePageShell
          title={<TranslatedText namespace="learning" messageKey="quizTake.closed" />}
          description={templateTitle}
          hideHeader
        >
          <Reveal>
            <div className="py-4 text-center">
              <h3 className="font-heading text-body-base font-bold text-foreground">
                <TranslatedText namespace="learning" messageKey="quizTake.closed" />
              </h3>
              <p className="mt-2 text-body-sm text-muted-foreground">
                <TranslatedText namespace="learning" messageKey="quizTake.closedManually" />
              </p>
              {canViewDiscussion && (
                <div className="mt-5 flex items-center justify-center gap-3">
                  <Button
                    asChild
                    size="sm"
                    className="rounded-md bg-brand-primary text-primary-foreground"
                  >
                    <Link href={`?viewDiscussion=true`}>
                      <TranslatedText namespace="learning" messageKey="quizTake.viewDiscussion" />
                    </Link>
                  </Button>
                </div>
              )}
            </div>
          </Reveal>
        </CoursePageShell>
      );
    }

    if (!isOpenManually) {
      if (openDate && now < openDate) {
        const tQuizAvailability = await getTranslations("learning.quizTake");
        return (
          <CoursePageShell
            title={<TranslatedText namespace="learning" messageKey="quizTake.notOpen" />}
            description={templateTitle}
            hideHeader
          >
            <Reveal>
              <div className="py-4 text-center">
                <h3 className="font-heading text-body-base font-bold text-foreground">
                  <TranslatedText namespace="learning" messageKey="quizTake.notOpen" />
                </h3>
                <p className="mt-2 text-body-sm text-muted-foreground">
                  {tQuizAvailability.rich("opensAt", {
                    date: openDate.toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" }),
                    highlight: (chunks) => <strong className="text-foreground">{chunks}</strong>,
                  })}
                </p>
              </div>
            </Reveal>
          </CoursePageShell>
        );
      }

      if (closeDate && now > closeDate) {
        const tQuizAvailability = await getTranslations("learning.quizTake");
        return (
          <CoursePageShell
            title={<TranslatedText namespace="learning" messageKey="quizTake.closed" />}
            description={templateTitle}
            hideHeader
          >
            <Reveal>
              <div className="py-4 text-center">
                <h3 className="font-heading text-body-base font-bold text-foreground">
                  <TranslatedText namespace="learning" messageKey="quizTake.closed" />
                </h3>
                <p className="mt-2 text-body-sm text-muted-foreground">
                  {tQuizAvailability.rich("closedAt", {
                    date: closeDate.toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" }),
                    highlight: (chunks) => <strong className="text-foreground">{chunks}</strong>,
                  })}
                </p>
                {canViewDiscussion && (
                  <div className="mt-5 flex items-center justify-center gap-3">
                    <Button
                      asChild
                      size="sm"
                      className="rounded-md bg-brand-primary text-primary-foreground"
                    >
                      <Link href={`?viewDiscussion=true`}>
                        <TranslatedText namespace="learning" messageKey="quizTake.viewDiscussion" />
                      </Link>
                    </Button>
                  </div>
                )}
              </div>
            </Reveal>
          </CoursePageShell>
        );
      }
    }
  }

  // Determine active in-progress attempt
  const inProgressAttempt = previousAttempts.find((a) => a.status === "in_progress");

  // ───────────────────────────────────────────────────────────────────────────
  // STATE A, B, C: Unified Discussion & Review
  // ───────────────────────────────────────────────────────────────────────────
  let targetAttempt = null;
  if (attemptId) {
    targetAttempt = requestedAttempt;
  } else if (isViewDiscussion) {
    targetAttempt = completedAttempts[0] || null;
  }

  const isDiscussionOpen = canViewDiscussion || isDirectReview;
  const shouldShowUnifiedView = targetAttempt?.status === "completed" || isViewDiscussion;
  const needsSnapshot =
    targetAttempt &&
    (targetAttempt.status === "in_progress" ||
      (targetAttempt.status === "completed" && isDiscussionOpen));
  const [targetAttemptSnapshot] =
    targetAttempt && needsSnapshot
      ? await db
          .select({
            questionsSnapshot: studentQuizAttempts.questionsSnapshot,
            answersSnapshot: studentQuizAttempts.answersSnapshot,
          })
          .from(studentQuizAttempts)
          .where(
            and(
              eq(studentQuizAttempts.id, targetAttempt.id),
              eq(studentQuizAttempts.studentId, studentId),
              eq(studentQuizAttempts.templateId, quizId),
              eq(studentQuizAttempts.status, targetAttempt.status),
            ),
          )
          .limit(1)
      : [];
  if (needsSnapshot && !targetAttemptSnapshot) notFound();
  if (
    targetAttemptSnapshot &&
    !(await canAccessQuizSnapshot(access, targetAttemptSnapshot.questionsSnapshot))
  ) {
    notFound();
  }

  // STATE B: Active player taking quiz
  if (targetAttempt?.status === "in_progress") {
    const formattedExam = {
      id: template.id,
      courseId: template.courseId,
      title: templateTitle,
      type: "quiz" as const,
      status: "published" as const,
      settings: {
        timeLimitSeconds: template.timeLimitSeconds,
        maxAttempts: template.maxAttempts ?? undefined,
        canGoBack: parsedRules?.canGoBack ?? true,
        requireAllAnswered: parsedRules?.requireAllAnswered ?? false,
        perQuestionTimerEnabled: parsedRules?.perQuestionTimerEnabled ?? false,
        perQuestionTimers: parsedRules?.perQuestionTimers,
        defaultQuestionTimerSeconds: parsedRules?.defaultQuestionTimerSeconds,
        shuffleQuestions: parsedRules?.shuffleQuestions,
        shuffleOptions: parsedRules?.shuffleOptions,
      },
      questions: (targetAttemptSnapshot!.questionsSnapshot as unknown as Array<{
          id: string;
          prompt: string;
          question_type?: string;
          options: string[];
          english?: unknown;
          origin?: "zyx_original" | "historical_reference" | "itb_example";
          sourceEventName?: string | null;
          sourceReferenceId?: string | null;
        }>
      ).map((raw, idx) => {
        const q = localizeAssessmentQuestion(raw, locale);
        const isMultiple = q.question_type === "multiple_choices";
        return {
          id: q.id,
          order: idx + 1,
          type: isMultiple ? "multiple_choices" : ((q.question_type as any) || "multiple_choice"),
          prompt: q.prompt,
          options: publicOptionTexts(q.options),
          origin: q.origin,
          sourceEventName: q.sourceEventName,
          sourceReferenceId: q.sourceReferenceId,
        };
      }),
    };

    const initialAnswers: Record<string, any> = {};
    if (
      targetAttemptSnapshot!.answersSnapshot &&
      typeof targetAttemptSnapshot!.answersSnapshot === "object"
    ) {
      const qSnapshot = (targetAttemptSnapshot!.questionsSnapshot as any[]) || [];
      for (const [qId, sel] of Object.entries(
        targetAttemptSnapshot!.answersSnapshot as Record<string, any>,
      )) {
        if (Array.isArray(sel)) {
          const qObj = qSnapshot.find((x) => x.id === qId);
          const isMultiple = qObj?.question_type === "multiple_choices";
          if (isMultiple) {
            initialAnswers[qId] = sel.filter((item) => typeof item === "number");
          } else if (sel.length > 0 && typeof sel[0] === "number") {
            initialAnswers[qId] = sel[0];
          } else {
            initialAnswers[qId] = sel;
          }
        } else {
          initialAnswers[qId] = sel;
        }
      }
    }
    const startedAtMs = targetAttempt.startedAt
      ? normalizeDate(targetAttempt.startedAt).getTime()
      : undefined;
    const closeAtMs = template.closeAt ? normalizeDate(template.closeAt).getTime() : undefined;

    return (
      <CoursePageShell title={templateTitle} hideHeader>
        <QuizPlayer
          courseId={id}
          expectedUserId={session.user.id}
          visualCourseId={template.courseId}
          exam={formattedExam}
          attemptId={targetAttempt.id}
          initialAnswers={initialAnswers}
          startedAtMs={startedAtMs}
          closeAtMs={closeAtMs}
        />
      </CoursePageShell>
    );
  }

  // Unified State
  if (shouldShowUnifiedView) {
    const rawSnapshot = projectQuizReviewSnapshot(targetAttemptSnapshot?.questionsSnapshot, isDiscussionOpen, locale);
    const answers = isDiscussionOpen
      ? ((targetAttemptSnapshot?.answersSnapshot as Record<string, number[]>) ?? {})
      : {};

    let snapshot = rawSnapshot.map((q) => ({
      ...q,
      promptUi: null as Record<string, unknown> | null,
      explanationUi: null as Record<string, unknown> | null,
    }));

    let unseenSnapshot: Array<{
      id: string;
      prompt: string;
      promptUi?: Record<string, unknown> | null;
      options: string[];
      correct_indices: number[];
      explanation: string;
      explanationUi?: Record<string, unknown> | null;
      difficulty: string;
      question_type?: string;
      acceptable_answers?: string[];
      origin?: "zyx_original" | "historical_reference" | "itb_example";
      sourceEventName?: string | null;
      sourceReferenceId?: string | null;
    }> = [];

    if (isDiscussionOpen) {
      const answeredIds = rawSnapshot
        .map((question) => question.id)
        .filter((value): value is string => typeof value === "string");

      // Enrich answered snapshot items with structured promptUi / explanationUi from question bank
      if (answeredIds.length > 0) {
        const uiRows = await db
          .select({
            id: aiQuestionBank.id,
            promptUi: aiQuestionBank.promptUi,
            explanationUi: aiQuestionBank.explanationUi,
          })
          .from(aiQuestionBank)
          .where(inArray(aiQuestionBank.id, answeredIds));
        const uiById = new Map(uiRows.map((row) => [row.id, row]));
        const englishById = new Map(
          locale === "en" && Array.isArray(targetAttemptSnapshot?.questionsSnapshot)
            ? targetAttemptSnapshot.questionsSnapshot.map((question) => [question.id, readQuestionEnglish(question.english)])
            : [],
        );
        snapshot = snapshot.map((q) => {
          const ui = uiById.get(q.id);
          const english = englishById.get(q.id);
          return {
            ...q,
            promptUi: english?.prompt ? null : (ui?.promptUi as Record<string, unknown> | null) ?? null,
            explanationUi: english?.explanation ? null : (ui?.explanationUi as Record<string, unknown> | null) ?? null,
          };
        });
      }

      const unseenCondition =
        answeredIds.length > 0 ? notInArray(aiQuestionBank.id, answeredIds) : undefined;
      const reviewProjection = {
        id: aiQuestionBank.id,
        prompt: aiQuestionBank.prompt,
        promptUi: aiQuestionBank.promptUi,
        options: aiQuestionBank.options,
        correctIndices: aiQuestionBank.correctIndices,
        questionType: aiQuestionBank.questionType,
        acceptableAnswers: aiQuestionBank.acceptableAnswers,
        difficulty: aiQuestionBank.difficulty,
        explanation: aiQuestionBank.explanation,
        english: aiQuestionBank.english,
        explanationUi: aiQuestionBank.explanationUi,
        origin: aiQuestionBank.origin,
        sourceEventName: aiQuestionBank.sourceEventName,
        sourceReferenceId: aiQuestionBank.sourceReferenceId,
      };
      let selected: Array<
        Pick<
          typeof aiQuestionBank.$inferSelect,
          | "id"
          | "prompt"
          | "promptUi"
          | "options"
          | "correctIndices"
          | "questionType"
          | "acceptableAnswers"
          | "difficulty"
          | "explanation"
          | "english"
          | "explanationUi"
          | "origin"
          | "sourceEventName"
          | "sourceReferenceId"
        >
      > = [];

      if (fixedQuestionIds.length > 0) {
        selected = await db
          .select(reviewProjection)
          .from(aiQuestionBank)
          .where(
            and(
              eq(aiQuestionBank.courseId, template.courseId),
              eq(aiQuestionBank.reviewStatus, "published"),
              quizEligibilityCondition,
              chapterScopeCondition,
              unseenCondition,
              inArray(aiQuestionBank.id, fixedQuestionIds),
            ),
          );
        selected.sort((a, b) => fixedQuestionIds.indexOf(a.id) - fixedQuestionIds.indexOf(b.id));
      } else {
        selected = await db
          .select(reviewProjection)
          .from(aiQuestionBank)
          .where(
            and(
              eq(aiQuestionBank.courseId, template.courseId),
              eq(aiQuestionBank.reviewStatus, "published"),
              quizEligibilityCondition,
              chapterScopeCondition,
              unseenCondition,
              tagCondition,
            ),
          )
          .orderBy(desc(aiQuestionBank.createdAt));
      }

      unseenSnapshot = selected.map((raw) => {
        const q = localizeAssessmentQuestion(raw, locale);
        let opts = q.options;
        if (typeof opts === "string") {
          try {
            opts = JSON.parse(opts);
          } catch {
            opts = [];
          }
        }
        let corrects = q.correctIndices;
        if (typeof corrects === "string") {
          try {
            corrects = JSON.parse(corrects);
          } catch {
            corrects = [];
          }
        }
        let acceptable = q.acceptableAnswers;
        if (typeof acceptable === "string") {
          try {
            acceptable = JSON.parse(acceptable);
          } catch {
            acceptable = [];
          }
        }
        return {
          id: q.id,
          prompt: q.prompt,
          promptUi: (q.promptUi as Record<string, unknown> | null) ?? null,
          options: publicOptionTexts(opts),
          correct_indices: Array.isArray(corrects) ? corrects : [],
          question_type: q.questionType ?? undefined,
          acceptable_answers: Array.isArray(acceptable) ? acceptable : undefined,
          difficulty: q.difficulty,
          explanation: q.explanation || "",
          explanationUi: (q.explanationUi as Record<string, unknown> | null) ?? null,
          origin: q.origin,
          sourceEventName: q.sourceEventName,
          sourceReferenceId: q.sourceReferenceId,
        };
      });
    }

    let openedBeforeCompletion = false;
    if (isDiscussionOpen && (snapshot.length || unseenSnapshot.length)) {
      const questionIds = snapshot
        .map((question) => question.id)
        .filter((value): value is string => typeof value === "string" && value.length > 0);
      const [accessRecord] = await Promise.all([
        recordAssessmentDiscussionAccess({
          userId: studentId,
          courseId: course.canonicalId ?? course.id,
          assessmentKind: "quiz",
          assessmentId: quizId,
          hasCompletedAttempt: completedAttempts.length > 0,
        }),
        db.transaction((tx) =>
          targetAttempt
            ? recordAttemptDisclosures(tx, {
                userId: studentId,
                attemptId: targetAttempt.id,
                questionIds,
                outsideSnapshot: {
                  questionIds: unseenSnapshot.map((question) => question.id),
                  canonicalCourseId: course.canonicalId ?? course.id,
                },
                occurredAt: new Date(),
                requestId: crypto.randomUUID(),
              })
            : recordAuthorizedCourseDisclosures(tx, {
                userId: studentId,
                canonicalCourseId: course.canonicalId ?? course.id,
                questionIds: unseenSnapshot.map((question) => question.id),
                contextId: quizId,
                occurredAt: new Date(),
                requestId: crypto.randomUUID(),
              }),
        ),
      ]);
      openedBeforeCompletion = accessRecord.openedBeforeCompletion;
    }

    const isDirectPreviewMode = !targetAttempt && isDirectReview;
    const leaderboardEligible = targetAttempt
      ? targetAttempt.leaderboardEligible
      : !openedBeforeCompletion;

    return <StudentQuizReview
        coaching={targetAttempt?.status === "completed" ? <ZyraAssessmentReview
          released={isDiscussionOpen}
          pendingManual={targetAttempt.gradingStatus === "pending"}
          diagnosisHref={isDiscussionOpen ? `/courses/${encodeURIComponent(id)}/quiz/${encodeURIComponent(quizId)}/summary/${encodeURIComponent(targetAttempt.id)}` : undefined}
          questionHref={`/courses/${encodeURIComponent(id)}/quiz/${encodeURIComponent(quizId)}?attemptId=${encodeURIComponent(targetAttempt.id)}&q=`}
          items={snapshot.map((q, i) => {
            const answer: unknown = answers[q.id];
            const stableChoice = typeof answer === "string" && q.stable_option_ids?.includes(answer);
            const row = reviewQuizQuestion(q, stableChoice ? [answer] : answer);
            // An essay's presence or upload is not evidence of correctness.
            return {
              ...reviewEvidence(i + 1, row.type, row.type === "essay" ? null : row.correct, row),
              ...(row.type === "essay" ? { receipt: essayReceipt(answer) } : {}),
            };
          })}
        /> : undefined}
        id={id}
        visualCourseId={template.courseId}
        quizId={quizId}
        template={{ title: templateTitle }}
        targetAttempt={
          targetAttempt
            ? {
                id: targetAttempt.id,
                score: targetAttempt.score,
                durationSeconds: targetAttempt.durationSeconds,
                submittedAt: targetAttempt.submittedAt,
                gradingStatus: targetAttempt.gradingStatus,
                leaderboardEligible: targetAttempt.leaderboardEligible,
              }
            : null
        }
        snapshot={snapshot}
        answers={answers}
        unseenSnapshot={unseenSnapshot}
        discussionAvailable={isDiscussionOpen}
        defaultViewMode="focused"
        isDirectPreview={isDirectPreviewMode}
        leaderboardEligible={leaderboardEligible}
        startActionHref={isDirectPreviewMode ? `/courses/${id}/quiz/${quizId}` : undefined}
      />;
  }

  // ───────────────────────────────────────────────────────────────────────────
  // STATE D: Gateway Confirmation page (Default if no attemptId)
  // ───────────────────────────────────────────────────────────────────────────
  const [questionsCount, openedDiscussionBeforeCompletion] = await Promise.all([
    questionsCountPromise ?? loadQuestionsCount(),
    hasOpenedDiscussionBeforeCompletion({
      userId: studentId,
      assessmentKind: "quiz",
      assessmentId: quizId,
    }),
  ]);

  return (
    <StudentQuizGateway
      id={id}
      courseTitle={course.title}
      template={{
        id: template.id,
        title: templateTitle,
        selectionRules: { count: (template.selectionRules as { count?: number })?.count },
        timeLimitSeconds: template.timeLimitSeconds,
        maxAttempts: template.maxAttempts,
      }}
      completedAttempts={completedAttempts.map(({ id, score, submittedAt, durationSeconds }) => ({
        id,
        score,
        submittedAt,
        durationSeconds,
      }))}
      inProgressAttempt={inProgressAttempt ? { id: inProgressAttempt.id } : null}
      questionsCount={questionsCount}
      startAction={<QuizStartButton courseId={id} templateId={template.id} />}
      directReviewHref={
        canOpenDirectReview && questionsCount > 0
          ? `/courses/${id}/quiz/${template.id}?view=review`
          : null
      }
      hasOpenedDiscussionBeforeCompletion={openedDiscussionBeforeCompletion}
    />
  );
}
