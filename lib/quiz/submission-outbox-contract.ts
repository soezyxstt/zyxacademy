import { PKA_COURSE_ID } from "@/lib/pka-config";

export const QUIZ_FEEDBACK_EVENT = "quiz/feedback.requested" as const;
export const QUIZ_ANALYTICS_EVENT = "quiz/analytics.requested" as const;
export const MASTERY_RECOMPUTE_EVENT = "mastery/recompute.requested" as const;

export type QuizSubmissionOutboxEventName =
  | typeof QUIZ_FEEDBACK_EVENT
  | typeof QUIZ_ANALYTICS_EVENT
  | typeof MASTERY_RECOMPUTE_EVENT;

export const QUIZ_SUBMISSION_OUTBOX_CONTINUE_EVENT = "quiz/submission-outbox.continue" as const;
export const QUIZ_SUBMISSION_OUTBOX_JOB_ID = "quiz-submission-outbox-cron" as const;
export const QUIZ_SUBMISSION_OUTBOX_STALE_CLAIM_MS = 5 * 60_000;

export function quizSubmissionDispatchId(eventName: QuizSubmissionOutboxEventName, attemptId: string): string {
  if (eventName === QUIZ_FEEDBACK_EVENT) return `quiz-feedback:${attemptId}`;
  if (eventName === QUIZ_ANALYTICS_EVENT) return `quiz-analytics:${attemptId}`;
  return `quiz-mastery:${attemptId}`;
}

export interface QuizSubmissionOutboxRow {
  id: string;
  attemptId: string;
  eventName: QuizSubmissionOutboxEventName;
  payload: Record<string, unknown>;
  status: "pending";
  attempts: 0;
}

export interface BuildQuizSubmissionOutboxRowsInput {
  attemptId: string;
  studentId: string;
  courseId: string;
  masteryCourseId?: string | null;
}

export function buildQuizSubmissionOutboxRows(input: BuildQuizSubmissionOutboxRowsInput): QuizSubmissionOutboxRow[] {
  const rows: QuizSubmissionOutboxRow[] = [];
  const push = (eventName: QuizSubmissionOutboxEventName, payload: Record<string, unknown>) => {
    rows.push({
      id: quizSubmissionDispatchId(eventName, input.attemptId),
      attemptId: input.attemptId,
      eventName,
      payload,
      status: "pending",
      attempts: 0,
    });
  };
  if (input.courseId !== PKA_COURSE_ID) {
    push(QUIZ_FEEDBACK_EVENT, { attemptId: input.attemptId });
  }
  push(QUIZ_ANALYTICS_EVENT, {
    attemptId: input.attemptId,
    studentId: input.studentId,
    courseId: input.courseId,
  });
  if (input.masteryCourseId) {
    push(MASTERY_RECOMPUTE_EVENT, {
      studentId: input.studentId,
      courseId: input.masteryCourseId,
    });
  }
  return rows;
}
