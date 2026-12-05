import { and, asc, eq, lt, or } from "drizzle-orm";
import { db } from "@/db";
import { quizSubmissionOutbox } from "@/db/schema";
import type { QueueEvent } from "@/lib/queue/cloud-tasks";
import { enqueueTask } from "@/lib/queue/cloud-tasks";
import { wakeOutbox } from "@/lib/queue/outbox";
import {
  QUIZ_SUBMISSION_OUTBOX_CONTINUE_EVENT,
  QUIZ_SUBMISSION_OUTBOX_STALE_CLAIM_MS,
  buildQuizSubmissionOutboxRows,
  quizSubmissionDispatchId,
  type BuildQuizSubmissionOutboxRowsInput,
  type QuizSubmissionOutboxRow,
} from "./submission-outbox-contract";

export {
  MASTERY_RECOMPUTE_EVENT,
  QUIZ_ANALYTICS_EVENT,
  QUIZ_FEEDBACK_EVENT,
  QUIZ_SUBMISSION_OUTBOX_CONTINUE_EVENT,
  QUIZ_SUBMISSION_OUTBOX_JOB_ID,
  QUIZ_SUBMISSION_OUTBOX_STALE_CLAIM_MS,
  buildQuizSubmissionOutboxRows,
  quizSubmissionDispatchId,
  type BuildQuizSubmissionOutboxRowsInput,
  type QuizSubmissionOutboxEventName,
  type QuizSubmissionOutboxRow,
} from "./submission-outbox-contract";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function insertQuizSubmissionOutboxRows(
  tx: Transaction,
  input: BuildQuizSubmissionOutboxRowsInput,
): Promise<QuizSubmissionOutboxRow[]> {
  const rows = buildQuizSubmissionOutboxRows(input);
  if (rows.length) {
    await tx.insert(quizSubmissionOutbox).values(rows).onConflictDoNothing();
    wakeOutbox(QUIZ_SUBMISSION_OUTBOX_CONTINUE_EVENT);
  }
  return rows;
}

export async function markQuizSubmissionOutboxDispatched(id: string): Promise<void> {
  await db
    .update(quizSubmissionOutbox)
    .set({ status: "dispatched", dispatchedAt: new Date(), lastError: null })
    .where(and(eq(quizSubmissionOutbox.id, id), eq(quizSubmissionOutbox.status, "pending")));
}

export async function recordQuizSubmissionOutboxDispatchError(id: string, error: unknown): Promise<void> {
  const message = error instanceof Error ? error.message : "QUEUE_DISPATCH_FAILED";
  await db
    .update(quizSubmissionOutbox)
    .set({ lastError: message.slice(0, 1000) })
    .where(and(eq(quizSubmissionOutbox.id, id), eq(quizSubmissionOutbox.status, "pending")));
}

export interface ProcessQuizSubmissionOutboxResult {
  claimed: number;
  dispatched: number;
  failed: number;
}

export interface ProcessQuizSubmissionOutboxOptions {
  limit?: number;
  dispatch?: (event: QueueEvent) => Promise<unknown>;
  now?: Date;
}

export async function processQuizSubmissionOutbox(
  options: ProcessQuizSubmissionOutboxOptions = {},
): Promise<ProcessQuizSubmissionOutboxResult> {
  const limit = options.limit ?? 100;
  if (!Number.isInteger(limit) || limit < 1) throw new Error("INVALID_OUTBOX_LIMIT");
  const effectiveLimit = Math.min(limit, 100);
  const now = options.now ?? new Date();
  const staleBefore = new Date(now.getTime() - QUIZ_SUBMISSION_OUTBOX_STALE_CLAIM_MS);
  const dispatch = options.dispatch ?? ((event: QueueEvent) => enqueueTask(event));

  const claimed = await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(quizSubmissionOutbox)
      .where(
        or(
          eq(quizSubmissionOutbox.status, "pending"),
          and(
            eq(quizSubmissionOutbox.status, "claimed"),
            lt(quizSubmissionOutbox.updatedAt, staleBefore),
          ),
        ),
      )
      .orderBy(asc(quizSubmissionOutbox.createdAt), asc(quizSubmissionOutbox.id))
      .limit(effectiveLimit)
      .for("update", { skipLocked: true });
    for (const row of rows) {
      await tx
        .update(quizSubmissionOutbox)
        .set({ status: "claimed", attempts: row.attempts + 1, updatedAt: now })
        .where(eq(quizSubmissionOutbox.id, row.id));
    }
    return rows;
  });

  let dispatched = 0;
  let failed = 0;
  for (const row of claimed) {
    let dispatchError: unknown = null;
    try {
      await dispatch({
        name: row.eventName,
        id: quizSubmissionDispatchId(row.eventName, row.attemptId),
        data: row.payload,
      });
    } catch (error) {
      dispatchError = error;
    }
    if (dispatchError) {
      const message = dispatchError instanceof Error ? dispatchError.message : "QUEUE_DISPATCH_FAILED";
      await db
        .update(quizSubmissionOutbox)
        .set({ status: "pending", lastError: message.slice(0, 1000) })
        .where(and(eq(quizSubmissionOutbox.id, row.id), eq(quizSubmissionOutbox.status, "claimed")));
      failed++;
    } else {
      await db
        .update(quizSubmissionOutbox)
        .set({ status: "dispatched", dispatchedAt: new Date(), lastError: null })
        .where(and(eq(quizSubmissionOutbox.id, row.id), eq(quizSubmissionOutbox.status, "claimed")));
      dispatched++;
    }
  }
  return { claimed: claimed.length, dispatched, failed };
}
