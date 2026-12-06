# Plan 010: Durable dispatch for quiz submission side effects (CORR-03)

> Executor: follow step by step, honor STOP conditions. Primary maintains `advisor-plans/README.md`; do not edit it. Generate migrations only; never apply.

## Why
Submit in `app/api/quiz/attempts/[id]/route.ts` commits once (already-submitted returns 404, lines 209/407), then post-commit side effects are catch-logged with no retry identity: mastery recompute `inngest.send("mastery/recompute.requested")`, option stats `recordQuestionOptionStats`, feedback `quiz/feedback.requested` (unless PKA course), analytics `quiz/analytics.requested`, recommendation mark. A transient send failure permanently loses mistake feedback/analytics for that attempt.

## Current state (verified)
- Queue adapter: `enqueueTask` in `lib/queue/cloud-tasks.ts` supports deterministic `id`; dedup hash is `[event.name, id]` (prepareTask line 31); Cloud Tasks 409 ALREADY_EXISTS is treated as success. `mastery/recompute.requested` id is overridden to a 30s-window hash in prepareTask (lines 24-29), so it is already coalescing-safe.
- Existing wakeup-only outbox (`lib/queue/outbox.ts` `wakeOutbox`/`withQueueWakeups`) coalesces `data:{}` wakeups after commit; it does NOT persist per-attempt payloads, so it cannot recover a lost feedback send. Do not pretend it solves this.
- Durable outbox precedent: `gamification_event_outbox` (`db/schema/social-gamification.ts:46`, unique `(user_id, source, evidence_id)`, status lifecycle). Mirror its shape.

## Scope
In: `app/api/quiz/attempts/[id]/route.ts` (submit path), new `quiz_submission_outbox` table in the schema file holding quiz attempts, jobs relay (`jobs/` + worker registration + relay allowlist in `app/api/internal/queue/route.ts` ONLY if the relay path is required for the new job), generated migration, focused tests.
Out: grading math, attempt schema, feedback/analytics job internals, `recordLearningEvents` semantics.

## Steps
1. Schema: add outbox table keyed unique on `(attempt_id, event_name)`, with payload jsonb, status pending/dispatched, attempts/error, timestamps. Run `bun run db:generate`; if generated diff touches other tables, STOP and report.
2. In the submit transaction (around the existing tx at line 335), insert outbox rows for feedback (skipped for PKA course) and analytics with deterministic ids derived from attempt id. Mastery recompute: keep existing send but ALSO record an outbox row only if you can prove the send is losable after commit; otherwise leave mastery as-is and say why.
3. Relay: add/extend a job that claims pending rows (status transition in tx), dispatches `enqueueTask` with deterministic id `quiz-feedback:<attemptId>` / `quiz-analytics:<attemptId>`, marks dispatched; on failure increments attempts and leaves pending. Register the job name everywhere required (worker dispatch map, cron/relay allowlist). If registration requires out-of-scope rewiring you cannot complete, STOP and report the exact missing registration.
4. Keep post-commit immediate sends as fast path only when outbox row exists; never double-send semantics change: deterministic ids make duplicates harmless (409 dedup).
5. MCP review: grep MCP for quiz submit/feedback triggers; record impact.

## Verify
typecheck/lint exit 0; submit tests pass incl. new case: simulated dispatch failure leaves pending row, relay retry dispatches exactly once with deterministic id; PKA course produces no feedback row. STOP if submit tx cannot insert rows without changing grading, or if job registration surface is broader than in-scope files.
