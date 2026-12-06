/**
 * POST /api/live/callback ; called by the Durable Object on session end.
 * Writes live_quiz_results rows, learning_events, and triggers mastery recompute.
 */

import { NextRequest, NextResponse } from "next/server";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { db } from "@/db";
import { liveQuizSessions, liveQuizResults, masteryRecomputeQueue } from "@/db/schema";
import { env } from "@/lib/env";
import { and, eq, isNull } from "drizzle-orm";
import { recordLearningEvents } from "@/lib/learning-events";
import { queueClient } from "@/jobs/client";
import { buildLiveQuizLearningEventId } from "@/lib/live-quiz-learning-event";

const LeaderboardEntrySchema = z.object({
  userId: z.string().min(1),
  name: z.string(),
  score: z.number(),
  rank: z.number().int().positive(),
});

const AnswerEntrySchema = z.object({
  choice: z.number().int().nonnegative(),
  receivedTs: z.number(),
});

const QuestionSchema = z.object({
  prompt: z.string(),
  options: z.array(z.string()),
  correctIndex: z.number().int().nonnegative(),
  coding: z.object({ problemId: z.string().min(1), version: z.number().int().positive() }).passthrough().optional(),
});

const CallbackBodySchema = z.object({
  sessionId: z.string().min(1),
  courseId: z.string().min(1),
  leaderboard: z.array(LeaderboardEntrySchema),
  answersByQuestion: z.record(z.string(), z.record(z.string(), AnswerEntrySchema)).default({}),
  questions: z.array(QuestionSchema).default([]),
  codingResults: z.record(z.string(), z.record(z.string(), z.object({ score: z.number().min(0).max(1), ordinal: z.number().int().positive() }))).default({}),
});

const CLAIM_LEASE_TTL_MS = 30_000;

export async function POST(req: NextRequest) {
  if (env.FEATURE_LIVE !== "1") return NextResponse.json({ error: "Disabled" }, { status: 404 });

  const secret = env.LIVE_HMAC_SECRET;
  if (!secret) return NextResponse.json({ error: "Server not configured for live quiz" }, { status: 503 });

  const auth = req.headers.get("Authorization");
  const received = Buffer.from(auth ?? "", "utf8");
  const expected = Buffer.from(`Bearer ${secret}`, "utf8");
  if (!auth || expected.length !== received.length || !timingSafeEqual(expected, received)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const parsed = CallbackBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid body", issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const { sessionId, leaderboard, answersByQuestion, questions, codingResults } = parsed.data;

  type ClaimResult = {
    found: boolean;
    alreadyDelivered: boolean;
    leaseHeldByOther: boolean;
    legacyCourseId: string;
    shouldDispatchSideEffects: boolean;
    claimToken: string;
    learningEventInputs: Array<{
      id: string;
      studentId: string;
      courseId: string;
      eventType: "quiz_answer";
      correctness: number;
      weight: number;
    }>;
    studentIds: string[];
  };

  const MAX_CALLBACK_ATTEMPTS = 5;
  let claim: ClaimResult | null = null;

  const buildLearningEvents = (legacyCourseId: string) => {
    return leaderboard.flatMap((entry) => {
      const events: Array<{
        id: string;
        studentId: string;
        courseId: string;
        eventType: "quiz_answer";
        correctness: number;
        weight: number;
      }> = [];
      for (const [qiStr, answers] of Object.entries(answersByQuestion)) {
        const qi = Number(qiStr);
        const answer = answers[entry.userId];
        if (!answer) continue;
        const q = questions?.[qi];
        if (!q || q.coding) continue;
        const correct = q.correctIndex === answer.choice;
        events.push({
          id: buildLiveQuizLearningEventId(sessionId, entry.userId, qi),
          studentId: entry.userId,
          courseId: legacyCourseId,
          eventType: "quiz_answer",
          correctness: correct ? 1 : 0,
          weight: 1,
        });
      }
      for (const [qiStr, results] of Object.entries(codingResults)) {
        const qi = Number(qiStr), result = results[entry.userId];
        if (!result || !questions[qi]?.coding) continue;
        events.push({ id: buildLiveQuizLearningEventId(sessionId, entry.userId, qi), studentId: entry.userId, courseId: legacyCourseId, eventType: "quiz_answer", correctness: result.score, weight: 1 });
      }
      return events;
    });
  };

  for (let attempt = 1; attempt <= MAX_CALLBACK_ATTEMPTS; attempt++) {
    try {
      claim = await db.transaction(async (tx) => {
        // 1. Derive legacy course ID and delivery status from stored session inside the transaction
        const [sessionRow] = await tx
          .select({
            id: liveQuizSessions.id,
            courseId: liveQuizSessions.courseId,
            state: liveQuizSessions.state,
            endedAt: liveQuizSessions.endedAt,
            deliveryStatus: liveQuizSessions.deliveryStatus,
            deliveryClaimedAt: liveQuizSessions.deliveryClaimedAt,
            deliveryClaimToken: liveQuizSessions.deliveryClaimToken,
          })
          .from(liveQuizSessions)
          .where(eq(liveQuizSessions.id, sessionId))
          .limit(1);

        if (!sessionRow) {
          return {
            found: false,
            alreadyDelivered: false,
            leaseHeldByOther: false,
            legacyCourseId: "",
            shouldDispatchSideEffects: false,
            claimToken: "",
            learningEventInputs: [],
            studentIds: [],
          };
        }

        const legacyCourseId = sessionRow.courseId;

        // If delivery has already completed successfully, return immediately (idempotency guard)
        if (sessionRow.deliveryStatus === "delivered") {
          return {
            found: true,
            alreadyDelivered: true,
            leaseHeldByOther: false,
            legacyCourseId,
            shouldDispatchSideEffects: false,
            claimToken: sessionRow.deliveryClaimToken ?? "",
            learningEventInputs: [],
            studentIds: [],
          };
        }

        const now = new Date();
        const isLeaseActive =
          sessionRow.deliveryStatus === "processing" &&
          sessionRow.deliveryClaimedAt != null &&
          now.getTime() - new Date(sessionRow.deliveryClaimedAt).getTime() < CLAIM_LEASE_TTL_MS;

        if (isLeaseActive) {
          // Another concurrent handler currently holds an active lease and is actively dispatching.
          // The caller must retry rather than treat this as a completed delivery: if the lease
          // holder dies before dispatching, a later retry can take over once the lease expires.
          return {
            found: true,
            alreadyDelivered: false,
            leaseHeldByOther: true,
            legacyCourseId,
            shouldDispatchSideEffects: false,
            claimToken: sessionRow.deliveryClaimToken ?? "",
            learningEventInputs: [],
            studentIds: [],
          };
        }

        // 2. Claim exclusive lease with fresh fencing token using Compare-And-Set (CAS)
        const claimToken = randomUUID();
        const existingResults = await tx
          .select({ id: liveQuizResults.id, studentId: liveQuizResults.studentId })
          .from(liveQuizResults)
          .where(eq(liveQuizResults.sessionId, sessionId));

        const studentIdsFromPayload = [...new Set(leaderboard.map((e) => e.userId))];

        const casCondition = and(
          eq(liveQuizSessions.id, sessionId),
          eq(liveQuizSessions.deliveryStatus, sessionRow.deliveryStatus),
          sessionRow.deliveryClaimToken != null
            ? eq(liveQuizSessions.deliveryClaimToken, sessionRow.deliveryClaimToken)
            : isNull(liveQuizSessions.deliveryClaimToken),
        );

        if (existingResults.length === 0) {
          // Attempt CAS claim for initial processing
          const claimedRows = await tx
            .update(liveQuizSessions)
            .set({
              state: "ended",
              endedAt: sessionRow.endedAt ?? now,
              participantCount: leaderboard.length,
              deliveryStatus: "processing",
              deliveryClaimedAt: now,
              deliveryClaimToken: claimToken,
            })
            .where(casCondition)
            .returning({ id: liveQuizSessions.id });

          if (claimedRows.length === 0) {
            // Lost the CAS race to another concurrent claimer
            return {
              found: true,
              alreadyDelivered: false,
              leaseHeldByOther: true,
              legacyCourseId,
              shouldDispatchSideEffects: false,
              claimToken: "",
              learningEventInputs: [],
              studentIds: [],
            };
          }

          // Write per-student result rows
          const resultRows = leaderboard.map((entry) => {
            const answersForStudent: Array<{
              questionIndex: number;
              choice: number;
              correct: boolean;
              codingScore?: number;
            }> = [];

            for (const [qiStr, answers] of Object.entries(answersByQuestion)) {
              const qi = Number(qiStr);
              const answer = answers[entry.userId];
              if (!answer || questions?.[qi]?.coding) continue;
              const correct = questions?.[qi]?.correctIndex === answer.choice;
              answersForStudent.push({ questionIndex: qi, choice: answer.choice, correct });
            }

            for (const [qiStr, results] of Object.entries(codingResults)) {
              const qi = Number(qiStr), result = results[entry.userId];
              if (!result || !questions[qi]?.coding) continue;
              answersForStudent.push({ questionIndex: qi, choice: -1, correct: result.score === 1, codingScore: result.score });
            }
            return {
              id: randomUUID(),
              sessionId,
              studentId: entry.userId,
              courseId: legacyCourseId,
              score: entry.score,
              rank: entry.rank,
              answersSnapshot: answersForStudent,
            };
          });

          if (resultRows.length > 0) {
            await tx.insert(liveQuizResults).values(resultRows);
          }

          for (const studentId of studentIdsFromPayload) {
            // A failed insert must propagate: in Postgres it aborts the transaction, so
            // swallowing it here would silently lose the claim and result rows above.
            await tx.insert(masteryRecomputeQueue).values({
              id: `req-${randomUUID()}`,
              studentId,
              courseId: legacyCourseId,
              status: "pending",
              reason: "live_quiz_completed",
              retries: 0,
              createdAt: now,
              updatedAt: now,
            });
          }
        } else {
          // Attempt CAS claim for stale lease takeover or failed attempt retry
          const claimedRows = await tx
            .update(liveQuizSessions)
            .set({
              deliveryStatus: "processing",
              deliveryClaimedAt: now,
              deliveryClaimToken: claimToken,
            })
            .where(casCondition)
            .returning({ id: liveQuizSessions.id });

          if (claimedRows.length === 0) {
            // Lost the CAS race to another concurrent takeover or finalizer
            return {
              found: true,
              alreadyDelivered: false,
              leaseHeldByOther: true,
              legacyCourseId,
              shouldDispatchSideEffects: false,
              claimToken: "",
              learningEventInputs: [],
              studentIds: [],
            };
          }
        }

        const studentIds = studentIdsFromPayload.length > 0
          ? studentIdsFromPayload
          : [...new Set(existingResults.map((r) => r.studentId))];

        const learningEventInputs = buildLearningEvents(legacyCourseId);

        return {
          found: true,
          alreadyDelivered: false,
          leaseHeldByOther: false,
          legacyCourseId,
          shouldDispatchSideEffects: true,
          claimToken,
          learningEventInputs,
          studentIds,
        };
      });

      break;
    } catch (error) {
      // Under high concurrency, check if results now exist and are delivered
      const [existingSession] = await db
        .select({
          id: liveQuizSessions.id,
          deliveryStatus: liveQuizSessions.deliveryStatus,
        })
        .from(liveQuizSessions)
        .where(eq(liveQuizSessions.id, sessionId))
        .limit(1);

      if (existingSession?.deliveryStatus === "delivered") {
        return NextResponse.json({ ok: true });
      }

      if (attempt < MAX_CALLBACK_ATTEMPTS) {
        await new Promise((resolve) => setTimeout(resolve, attempt * 15));
        continue;
      }

      console.error("Callback transaction processing error after retries:", error);
      return NextResponse.json({ error: "Callback processing failed" }, { status: 500 });
    }
  }

  if (!claim || !claim.found) {
    return NextResponse.json({ error: "Session not found" }, { status: 404 });
  }

  if (claim.alreadyDelivered) {
    return NextResponse.json({ ok: true });
  }

  if (claim.leaseHeldByOther || !claim.shouldDispatchSideEffects) {
    // Another handler holds the active delivery lease. Answer retryable instead of 200 so the
    // Durable Object does not record a successful callback for a delivery that has not happened;
    // a retry after delivery returns 200 above, and a retry after lease expiry can take over.
    return NextResponse.json(
      { error: "Delivery already in progress" },
      { status: 503 },
    );
  }

  if (claim.shouldDispatchSideEffects) {
    try {
      if (claim.learningEventInputs.length > 0) {
        await recordLearningEvents(claim.learningEventInputs);
      }

      if (claim.studentIds.length > 0) {
        await Promise.all(
          claim.studentIds.map((studentId) =>
            queueClient.send({
              id: `mastery-recompute-${sessionId}-${studentId}`,
              name: "mastery/recompute.requested",
              data: {
                studentId,
                courseId: claim!.legacyCourseId,
                reason: "live_quiz_completed",
              },
            })
          )
        );
      }

      // Finalize conditionally with fencing token so expired owners cannot overwrite a newer claim
      await db
        .update(liveQuizSessions)
        .set({
          deliveryStatus: "delivered",
          deliveredAt: new Date(),
        })
        .where(
          and(
            eq(liveQuizSessions.id, sessionId),
            eq(liveQuizSessions.deliveryClaimToken, claim.claimToken),
          )
        );

      return NextResponse.json({ ok: true });
    } catch (dispatchError) {
      console.error("Callback downstream dispatch failed:", dispatchError);
      // Mark failed conditionally on current claimToken
      await db
        .update(liveQuizSessions)
        .set({ deliveryStatus: "failed" })
        .where(
          and(
            eq(liveQuizSessions.id, sessionId),
            eq(liveQuizSessions.deliveryClaimToken, claim.claimToken),
          )
        )
        .catch(() => {});

      return NextResponse.json(
        { error: "Callback downstream dispatch failed" },
        { status: 500 }
      );
    }
  }

  return NextResponse.json({ ok: true });
}
