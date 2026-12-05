import { afterAll, expect, mock, test } from "bun:test";
import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { courses, quizSubmissionOutbox, quizTemplates, studentQuizAttempts, user } from "@/db/schema";
import { PKA_COURSE_ID } from "@/lib/pka-config";
import { cronWindow } from "@/lib/queue/cron";
import { createPostgresTestDb } from "../helpers/postgres";

const { client, testDb } = await createPostgresTestDb();
mock.module("@/db", () => ({ db: testDb }));

const {
  QUIZ_ANALYTICS_EVENT,
  QUIZ_FEEDBACK_EVENT,
  QUIZ_SUBMISSION_OUTBOX_CONTINUE_EVENT,
  QUIZ_SUBMISSION_OUTBOX_JOB_ID,
  buildQuizSubmissionOutboxRows,
  quizSubmissionDispatchId,
} = await import("@/lib/quiz/submission-outbox-contract");
const { insertQuizSubmissionOutboxRows, processQuizSubmissionOutbox } = await import("@/lib/quiz/submission-outbox");

afterAll(() => client.close());

async function seedAttempt(suffix: string, courseId: string) {
  const studentId = `outbox-student-${suffix}`;
  const resolvedCourseId = courseId === PKA_COURSE_ID ? courseId : `outbox-course-${suffix}`;
  const templateId = `outbox-template-${suffix}`;
  const attemptId = `outbox-attempt-${suffix}`;
  await testDb.insert(user).values({ id: studentId, name: "Fixture", email: `${studentId}@example.invalid` });
  await testDb.insert(courses).values({ id: resolvedCourseId, title: "Fixture", category: "Matematika" });
  await testDb.insert(quizTemplates).values({
    id: templateId,
    courseId: resolvedCourseId,
    title: "Fixture",
    category: "chapter",
    selectionRules: {},
  });
  await testDb.insert(studentQuizAttempts).values({
    id: attemptId,
    studentId,
    templateId,
    status: "completed",
    questionsSnapshot: [],
  });
  return { studentId, courseId: resolvedCourseId, templateId, attemptId };
}

test("outbox rows use deterministic ids and skip feedback for the PKA course", () => {
  const rows = buildQuizSubmissionOutboxRows({
    attemptId: "attempt-1",
    studentId: "student-1",
    courseId: "calc-1",
    masteryCourseId: "calc-1",
  });
  expect(rows.map((row) => row.id)).toEqual([
    "quiz-feedback:attempt-1",
    "quiz-analytics:attempt-1",
    "quiz-mastery:attempt-1",
  ]);
  expect(rows.map((row) => row.eventName)).toEqual([
    QUIZ_FEEDBACK_EVENT,
    QUIZ_ANALYTICS_EVENT,
    "mastery/recompute.requested",
  ]);
  expect(quizSubmissionDispatchId(QUIZ_FEEDBACK_EVENT, "attempt-1")).toBe("quiz-feedback:attempt-1");
  expect(quizSubmissionDispatchId(QUIZ_ANALYTICS_EVENT, "attempt-1")).toBe("quiz-analytics:attempt-1");

  const pkaRows = buildQuizSubmissionOutboxRows({
    attemptId: "attempt-2",
    studentId: "student-2",
    courseId: PKA_COURSE_ID,
    masteryCourseId: PKA_COURSE_ID,
  });
  expect(pkaRows.map((row) => row.eventName)).toEqual([
    QUIZ_ANALYTICS_EVENT,
    "mastery/recompute.requested",
  ]);

  const withoutMastery = buildQuizSubmissionOutboxRows({
    attemptId: "attempt-3",
    studentId: "student-3",
    courseId: "calc-1",
    masteryCourseId: null,
  });
  expect(withoutMastery.map((row) => row.eventName)).toEqual([QUIZ_FEEDBACK_EVENT, QUIZ_ANALYTICS_EVENT]);
});

test("dispatch failure leaves the row pending and retry dispatches exactly once", async () => {
  const seed = await seedAttempt("retry", "calc-1");
  const previousProvider = process.env.QUEUE_PROVIDER;
  process.env.QUEUE_PROVIDER = "noop";
  try {
    await testDb.transaction(async (tx) => {
      await insertQuizSubmissionOutboxRows(tx as never, {
        attemptId: seed.attemptId,
        studentId: seed.studentId,
        courseId: seed.courseId,
        masteryCourseId: seed.courseId,
      });
    });
  } finally {
    if (previousProvider === undefined) delete process.env.QUEUE_PROVIDER;
    else process.env.QUEUE_PROVIDER = previousProvider;
  }

  const calls: Array<{ name: string; id?: string }> = [];
  let failFeedback = true;
  const dispatch = async (event: { name: string; id?: string }) => {
    calls.push({ name: event.name, id: event.id });
    if (event.name === QUIZ_FEEDBACK_EVENT && failFeedback) {
      failFeedback = false;
      throw new Error("QUEUE_DOWN");
    }
    return "ok";
  };

  const first = await processQuizSubmissionOutbox({ dispatch });
  expect(first).toEqual({ claimed: 3, dispatched: 2, failed: 1 });

  const [pending] = await testDb
    .select()
    .from(quizSubmissionOutbox)
    .where(eq(quizSubmissionOutbox.id, `quiz-feedback:${seed.attemptId}`));
  expect(pending.status).toBe("pending");
  expect(pending.attempts).toBe(1);
  expect(pending.lastError).toBe("QUEUE_DOWN");

  const second = await processQuizSubmissionOutbox({ dispatch });
  expect(second).toEqual({ claimed: 1, dispatched: 1, failed: 0 });

  const [dispatched] = await testDb
    .select()
    .from(quizSubmissionOutbox)
    .where(eq(quizSubmissionOutbox.id, `quiz-feedback:${seed.attemptId}`));
  expect(dispatched.status).toBe("dispatched");
  expect(dispatched.attempts).toBe(2);
  expect(dispatched.dispatchedAt).not.toBeNull();
  expect(dispatched.lastError).toBeNull();

  const feedbackCalls = calls.filter((call) => call.name === QUIZ_FEEDBACK_EVENT);
  expect(feedbackCalls).toEqual([
    { name: QUIZ_FEEDBACK_EVENT, id: `quiz-feedback:${seed.attemptId}` },
    { name: QUIZ_FEEDBACK_EVENT, id: `quiz-feedback:${seed.attemptId}` },
  ]);

  const third = await processQuizSubmissionOutbox({ dispatch });
  expect(third).toEqual({ claimed: 0, dispatched: 0, failed: 0 });
  expect(calls.filter((call) => call.name === QUIZ_FEEDBACK_EVENT)).toHaveLength(2);
});

test("stale claimed rows are reclaimed by the relay", async () => {
  const seed = await seedAttempt("stale", "calc-1");
  await testDb.insert(quizSubmissionOutbox).values({
    id: `quiz-analytics:${seed.attemptId}`,
    attemptId: seed.attemptId,
    eventName: QUIZ_ANALYTICS_EVENT,
    payload: { attemptId: seed.attemptId, studentId: seed.studentId, courseId: seed.courseId },
    status: "claimed",
    attempts: 1,
    updatedAt: new Date(Date.now() - 60 * 60_000),
  });

  const calls: Array<{ name: string; id?: string }> = [];
  const result = await processQuizSubmissionOutbox({
    dispatch: async (event) => {
      calls.push({ name: event.name, id: event.id });
      return "ok";
    },
  });
  expect(result.claimed).toBe(1);
  expect(result.dispatched).toBe(1);
  expect(calls).toEqual([{ name: QUIZ_ANALYTICS_EVENT, id: `quiz-analytics:${seed.attemptId}` }]);

  const [row] = await testDb
    .select()
    .from(quizSubmissionOutbox)
    .where(eq(quizSubmissionOutbox.id, `quiz-analytics:${seed.attemptId}`));
  expect(row.status).toBe("dispatched");
  expect(row.attempts).toBe(2);
});

test("relay job is registered for worker dispatch, cron recovery, and queue relay", async () => {
  const { queueJobs } = await import("@/jobs/define-job");
  await import("@/jobs/quiz-submission-outbox");
  const byId = queueJobs.get(QUIZ_SUBMISSION_OUTBOX_JOB_ID);
  const byEvent = queueJobs.get(QUIZ_SUBMISSION_OUTBOX_CONTINUE_EVENT);
  expect(byId).toBeDefined();
  expect(byEvent).toBe(byId);
  expect(byId?.definition.triggers).toEqual([
    { cron: "*/5 * * * *" },
    { event: QUIZ_SUBMISSION_OUTBOX_CONTINUE_EVENT },
  ]);

  const computeSource = readFileSync("jobs/compute.ts", "utf8");
  expect(computeSource).toContain("quizSubmissionOutboxCron");
  expect(computeSource).toContain("quiz-submission-outbox");

  const window = cronWindow("production", new Date("2026-11-23T00:00:00Z"));
  expect(window.filter((item) => item.job === QUIZ_SUBMISSION_OUTBOX_JOB_ID)).toEqual([
    { job: QUIZ_SUBMISSION_OUTBOX_JOB_ID, scheduledAt: Date.parse("2026-11-23T00:00:00Z") },
  ]);

  const relaySource = readFileSync("app/api/internal/queue/route.ts", "utf8");
  for (const name of [
    QUIZ_SUBMISSION_OUTBOX_CONTINUE_EVENT,
    QUIZ_SUBMISSION_OUTBOX_JOB_ID,
    QUIZ_FEEDBACK_EVENT,
    QUIZ_ANALYTICS_EVENT,
    "mastery/recompute.requested",
  ]) {
    expect(relaySource).toContain(`"${name}"`);
  }

  const submitSource = readFileSync("app/api/quiz/attempts/[id]/route.ts", "utf8");
  expect(submitSource).toContain("insertQuizSubmissionOutboxRows(tx");
  expect(submitSource).toContain('id: masteryDispatchId');
  expect(submitSource).toContain('id: feedbackDispatchId');
  expect(submitSource).toContain('id: analyticsDispatchId');
});
