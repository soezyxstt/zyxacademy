import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { studentQuizAnalytics, studentQuizAttempts, quizTemplates } from "@/db/schema";
import { auth } from "@/lib/auth";
import { hasAnyPeran } from "@/lib/auth/authorization";
import { headers } from "next/headers";
import { eq } from "drizzle-orm";
import { resolveCourseAccess } from "@/lib/student/course-access";
import { canAccessStudentQuizTemplate } from "@/lib/quiz/student-access";
import { canAccessQuizSnapshot } from "@/lib/quiz/question-scope";
import { canViewAttemptDiscussion } from "@/lib/quiz/review-release";
import { hasDisclosurePayload } from "@/lib/gamification/question-exposure-policy";
import { recordAttemptDisclosures, recordAuthorizedStaffAttemptDisclosures } from "@/lib/gamification/question-exposure";
import { queueClient } from "@/jobs/client";
import { normalizeLocale } from "@/lib/i18n/locale";
import { getAppLocale } from "@/lib/i18n/server";
import { projectQuizDiagnosis } from "@/lib/student-quiz-analytics/diagnosis-schema";
import { projectQuizMetrics } from "@/lib/student-quiz-analytics/presentation";
import { computedQuizMetricsSchema } from "@/lib/quiz/analytics-client";
import { localizedAssessmentTitle } from "@/lib/asesmen/english";

type Context = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Context) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id: attemptId } = await params;

  // Verify attempt ownership or admin/teacher role
  const [attempt] = await db
    .select({
      id: studentQuizAttempts.id,
      studentId: studentQuizAttempts.studentId,
      templateId: studentQuizAttempts.templateId,
      status: studentQuizAttempts.status,
      questionsSnapshot: studentQuizAttempts.questionsSnapshot,
    })
    .from(studentQuizAttempts)
    .where(eq(studentQuizAttempts.id, attemptId))
    .limit(1);

  if (!attempt) {
    return NextResponse.json({ error: "Attempt not found" }, { status: 404 });
  }

  const isOwner = attempt.studentId === session.user.id;
  const isAdminOrTeacher =
    (await hasAnyPeran(session.user.id, ["admin", "tutor"], { allowAdmin: true })) ||
    session.user.role === "admin" ||
    session.user.role === "teacher";

  if (!isOwner && !isAdminOrTeacher) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  // If attempt is not completed, block analytics access to prevent key answer leaks during active attempts
  if (attempt.status !== "completed") {
    return NextResponse.json({ status: "not_available", message: "Analytics are only accessible after quiz completion" });
  }

  const [template] = await db.select().from(quizTemplates).where(eq(quizTemplates.id, attempt.templateId)).limit(1);
  if (!template) return NextResponse.json({ error: "Kuis tidak tersedia." }, { status: 404 });
  const access = await resolveCourseAccess({ courseId: template.courseId, userId: session.user.id });
  if (isOwner ? !canAccessStudentQuizTemplate(access, template) || !await canAccessQuizSnapshot(access, attempt.questionsSnapshot) : access.tier !== "staff" || !access.hasCourseAccess) {
    return NextResponse.json({ error: "Akses kuis tidak tersedia." }, { status: 403 });
  }
  if (!isAdminOrTeacher && !canViewAttemptDiscussion(template, attempt.status)) {
    return NextResponse.json({ status: "not_available", message: "Pembahasan kuis belum tersedia." }, { status: 403 });
  }

  // Look up existing analytics
  const [analytics] = await db
    .select()
    .from(studentQuizAnalytics)
    .where(eq(studentQuizAnalytics.attemptId, attemptId))
    .limit(1);

  if (analytics) {
    if (hasDisclosurePayload(analytics.computedMetrics) || hasDisclosurePayload(analytics.aiDiagnosis)) {
      const questionIds = Array.isArray(attempt.questionsSnapshot) ? attempt.questionsSnapshot.flatMap(q => q && typeof q === "object" && typeof q.id === "string" ? [q.id] : []) : [];
      try {
        const disclosure = { userId: session.user.id, attemptId, questionIds, occurredAt: new Date(), requestId: crypto.randomUUID() };
        await db.transaction(tx => isOwner
          ? recordAttemptDisclosures(tx, disclosure)
          : recordAuthorizedStaffAttemptDisclosures(tx, { ...disclosure, attemptOwnerId: attempt.studentId, courseId: template.courseId }));
      } catch {
        return NextResponse.json({ error: "Pembahasan belum tersedia. Coba lagi." }, { status: 500 });
      }
    }
    const locale = normalizeLocale(req.nextUrl.searchParams.get("locale")) ?? await getAppLocale();
    const facts = computedQuizMetricsSchema.safeParse(analytics.computedMetrics);
    return NextResponse.json({
      ...analytics,
      computedMetrics: facts.success ? projectQuizMetrics({
        ...facts.data,
        quizTitle: localizedAssessmentTitle(facts.data.quizTitle, template.titleEn, locale),
      }, locale) : null,
      aiDiagnosis: projectQuizDiagnosis(analytics.aiDiagnosis, locale),
      errorMessage: analytics.status === "failed"
        ? (locale === "en" ? "Quiz diagnosis is unavailable." : "Diagnosis kuis tidak tersedia.")
        : null,
    });
  }


  const courseId = template?.courseId || "calc-1";

  try {
    const recordId = `sqa_${attemptId}`;

    const inserted = await db.insert(studentQuizAnalytics).values({
      id: recordId,
      attemptId,
      studentId: attempt.studentId,
      templateId: attempt.templateId,
      courseId,
      status: "processing",
      createdAt: new Date(),
      updatedAt: new Date(),
    }).onConflictDoNothing().returning({ id: studentQuizAnalytics.id });

    if (inserted.length) await queueClient.send({
      name: "quiz/analytics.requested",
      data: { attemptId, studentId: attempt.studentId, courseId },
    }).catch((err) => console.error("Inngest send error:", err));

    return NextResponse.json({
      id: recordId,
      attemptId,
      studentId: attempt.studentId,
      templateId: attempt.templateId,
      courseId,
      status: "processing",
      computedMetrics: null,
      aiDiagnosis: null,
    }, { status: 202 });
  } catch (err: any) {
    console.error("Failed to enqueue quiz analytics:", err);
    return NextResponse.json({ error: "Failed to generate analytics" }, { status: 500 });
  }
}

export async function POST(_req: NextRequest, { params }: Context) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id: attemptId } = await params;

  const [attempt] = await db
    .select({
      id: studentQuizAttempts.id,
      studentId: studentQuizAttempts.studentId,
      templateId: studentQuizAttempts.templateId,
      status: studentQuizAttempts.status,
      questionsSnapshot: studentQuizAttempts.questionsSnapshot,
    })
    .from(studentQuizAttempts)
    .where(eq(studentQuizAttempts.id, attemptId))
    .limit(1);

  if (!attempt) {
    return NextResponse.json({ error: "Attempt not found" }, { status: 404 });
  }

  const isOwner = attempt.studentId === session.user.id;
  const isAdminOrTeacher =
    (await hasAnyPeran(session.user.id, ["admin", "tutor"], { allowAdmin: true })) ||
    session.user.role === "admin" ||
    session.user.role === "teacher";

  if (!isOwner && !isAdminOrTeacher) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (attempt.status !== "completed") {
    return NextResponse.json({ error: "Cannot generate analytics for an active attempt" }, { status: 400 });
  }

  const [template] = await db.select().from(quizTemplates).where(eq(quizTemplates.id, attempt.templateId)).limit(1);
  if (!template) return NextResponse.json({ error: "Kuis tidak tersedia." }, { status: 404 });
  const access = await resolveCourseAccess({ courseId: template.courseId, userId: session.user.id });
  if (isOwner ? !canAccessStudentQuizTemplate(access, template) || !await canAccessQuizSnapshot(access, attempt.questionsSnapshot) : access.tier !== "staff" || !access.hasCourseAccess) {
    return NextResponse.json({ error: "Akses kuis tidak tersedia." }, { status: 403 });
  }
  if (!isAdminOrTeacher && !canViewAttemptDiscussion(template, attempt.status)) {
    return NextResponse.json({ status: "not_available", message: "Pembahasan kuis belum tersedia." }, { status: 403 });
  }

  const courseId = template?.courseId || "calc-1";

  // Mark or insert record in DB as processing immediately
  const [existing] = await db
    .select({ id: studentQuizAnalytics.id })
    .from(studentQuizAnalytics)
    .where(eq(studentQuizAnalytics.attemptId, attemptId))
    .limit(1);

  if (existing) {
    await db
      .update(studentQuizAnalytics)
      .set({ status: "processing", updatedAt: new Date() })
      .where(eq(studentQuizAnalytics.id, existing.id));
  } else {
    await db.insert(studentQuizAnalytics).values({
      id: `sqa_${attemptId}`,
      attemptId,
      studentId: attempt.studentId,
      templateId: attempt.templateId,
      courseId,
      status: "processing",
      createdAt: new Date(),
      updatedAt: new Date(),
    }).onConflictDoNothing();
  }

  await queueClient.send({
    name: "quiz/analytics.requested",
    data: { attemptId, studentId: attempt.studentId, courseId },
  });

  return NextResponse.json(
    { message: "Analytics generation re-queued", attemptId, status: "processing" },
    { status: 202 }
  );
}
