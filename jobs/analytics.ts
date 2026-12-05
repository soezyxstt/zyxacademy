import { defineJob } from "./define-job";
import { db } from "@/db";
import { enrollments, studentQuizAnalytics, studentQuizAttempts } from "@/db/schema";
import { computeSnapshotPayload } from "@/lib/cohort-analytics";
import { computeQuizAnalyticsFacts } from "@/lib/student-quiz-analytics/calculator";
import { generateStudentQuizDiagnosis } from "@/lib/student-quiz-analytics/ai-pipeline";
import type { z } from "zod";
import { QUIZ_DIAGNOSIS_VERSION, localizedQuizDiagnosesSchema } from "@/lib/student-quiz-analytics/diagnosis-schema";
import { gt, sql, eq, and } from "drizzle-orm";

export const publicPageAnalyticsCron = defineJob(
  { id: "public-page-analytics-cron", triggers: [{ cron: "0 0 * * *" }] },
  async ({ step }) => step.run("sync-public-page-analytics", async () => {
    const origin = process.env.NEXT_PUBLIC_APP_URL;
    const secret = process.env.COMPUTE_SERVICE_SECRET;
    if (!["https://www.zyxacademy.com", "https://staging.zyxacademy.com"].includes(origin ?? "") || !secret) {
      throw new Error("PUBLIC_PAGE_ANALYTICS_CONFIGURATION_REQUIRED");
    }
    const response = await fetch(`${origin}/api/cron/analytics`, {
      headers: { Authorization: `Bearer ${secret}` }, redirect: "error", signal: AbortSignal.timeout(120000),
    });
    if (!response.ok || !(await response.json()).success) throw new Error("PUBLIC_PAGE_ANALYTICS_SYNC_FAILED");
    return { success: true };
  }),
);

export const courseAnalyticsSnapshotCron = defineJob(
  {
    id: "course-analytics-snapshot-cron",
    name: "Course Analytics Snapshot Cron",
    triggers: [{ cron: "0 2 * * *" }],
  },
  async ({ step }) => {
    const now = new Date();

    // Fetch all courses that have at least one active enrollment
    const activeCourseIds = await step.run("fetch-active-courses", async () => {
      const rows = await db
        .select({ courseId: enrollments.courseId })
        .from(enrollments)
        .where(gt(enrollments.expiresAt, now))
        .groupBy(enrollments.courseId)
        .having(sql`COUNT(*) > 0`);
      return rows.map((r) => r.courseId);
    });

    const { built, failed } = await step.run("snapshot-active-courses", async () => {
      let b = 0;
      let f = 0;
      for (const courseId of activeCourseIds) {
        try {
          await computeSnapshotPayload(courseId);
          b++;
        } catch {
          f++;
        }
      }
      return { built: b, failed: f };
    });

    return { activeCourseIds: activeCourseIds.length, built, failed };
  }
);

/**
 * Event-driven worker listening to "quiz/analytics.requested"
 * Computes deterministic facts and calls Gemini two-tier diagnosis pipeline.
 */
export const studentQuizAnalyticsWorker = defineJob(
  {
    id: "student-quiz-analytics-worker",
    name: "Student Quiz Analytics Worker",
    triggers: [{ event: "quiz/analytics.requested" }],
  },
  async ({ event, step }) => {
    const { attemptId, studentId, courseId } = event.data as {
      attemptId: string;
      studentId: string;
      courseId: string;
    };

    // Step 1: Compute facts deterministically & initialize DB row
    const metrics = await step.run("compute-facts", async () => {
      // Check existing row
      const [existing] = await db
        .select({ id: studentQuizAnalytics.id, status: studentQuizAnalytics.status })
        .from(studentQuizAnalytics)
        .where(eq(studentQuizAnalytics.attemptId, attemptId))
        .limit(1);

      if (existing?.status === "completed") return null;

      const facts = await computeQuizAnalyticsFacts(attemptId);

      const [attempt] = await db
        .select({ templateId: studentQuizAttempts.templateId })
        .from(studentQuizAttempts)
        .where(eq(studentQuizAttempts.id, attemptId))
        .limit(1);

      const templateId = attempt?.templateId || "";
      const recordId = existing?.id || `sqa_${attemptId}`;

      if (existing) {
        await db
          .update(studentQuizAnalytics)
          .set({
            status: "processing",
            computedMetrics: facts,
            updatedAt: new Date(),
          })
          .where(eq(studentQuizAnalytics.id, existing.id));
      } else {
        await db.insert(studentQuizAnalytics).values({
          id: recordId,
          attemptId,
          studentId,
          templateId,
          courseId,
          status: "processing",
          computedMetrics: facts,
          createdAt: new Date(),
          updatedAt: new Date(),
        }).onConflictDoNothing({ target: studentQuizAnalytics.attemptId });
      }

      return facts;
    });

    if (!metrics) return { attemptId, status: "completed" };

    // Locale-specific checkpoints preserve a completed response across delivery retries.
    let aiDiagnosis: z.infer<typeof localizedQuizDiagnosesSchema> | undefined;
    try {
      const id = await step.run(`generate-quiz-diagnosis-v${QUIZ_DIAGNOSIS_VERSION}-id`, () =>
        generateStudentQuizDiagnosis(attemptId, metrics, "id"));
      const en = await step.run(`generate-quiz-diagnosis-v${QUIZ_DIAGNOSIS_VERSION}-en`, () =>
        generateStudentQuizDiagnosis(attemptId, metrics, "en"));
      aiDiagnosis = { version: QUIZ_DIAGNOSIS_VERSION, diagnoses: { id, en } };
    } catch (error) {
      console.error("AI diagnosis step failed:", error);
    }

    // Step 3: Save diagnosis in DB
    await step.run(`save-analytics-record-v${QUIZ_DIAGNOSIS_VERSION}`, async () => {
      if (aiDiagnosis) {
        await db
          .update(studentQuizAnalytics)
          .set({
            status: "completed",
            aiDiagnosis,
            errorMessage: null,
            updatedAt: new Date(),
          })
          .where(and(eq(studentQuizAnalytics.attemptId, attemptId), eq(studentQuizAnalytics.status, "processing")));
      } else {
        await db
          .update(studentQuizAnalytics)
          .set({
            status: "failed",
            errorMessage: "QUIZ_DIAGNOSIS_UNAVAILABLE",
            updatedAt: new Date(),
          })
          .where(and(eq(studentQuizAnalytics.attemptId, attemptId), eq(studentQuizAnalytics.status, "processing")));
      }
    });

    return { attemptId, status: aiDiagnosis ? "completed" : "failed" };
  }
);
