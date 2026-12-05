# Plan 044: Durable Object redelivery alarm for live callbacks (follow-up from 017)

> Status: DEFERRED pending DO alarm design review (see trace below). No flags, no breaking changes when implemented. Do not edit advisor-plans/README.md.

## Trace (017 executor, verified)
Only callback caller is `sendCallback` in `workers/realtime/src/room.ts:680`; retries only on non-2xx, MAX_RETRIES=3 (:690), delays 50/100ms (:721); total window ~150ms << CLAIM_LEASE_TTL_MS 30s in callback route. No alarm or periodic re-invoke exists in workers/realtime. Plan 017 now returns retryable 503 while lease held (visible failure), but a holder that dies after claiming can still exhaust DO retries before stale takeover (30s) is possible. Callback already has expired-claim CAS takeover, so a later redelivery after TTL would succeed.

## Design direction (to implement when scheduled)
In DO room: on callback delivery failure/exhaustion, schedule `this.ctx.storage.setAlarm(now + CLAIM_LEASE_TTL_MS + buffer)`; alarm handler re-invokes sendCallback once (bounded total attempts persisted in DO storage, e.g. max 5 deliveries per session-result), clears alarm on success/alreadyDelivered. Must be idempotent with callback CAS + alreadyDelivered 200. No sleep-loop inside fetch (DO limits). Persist attempt count keyed by sessionId+claimToken in DO storage.

## Verify when implemented
Miniflare/DO test double: holder-death simulation -> retries exhausted -> alarm fires post-TTL -> takeover dispatch succeeds exactly once; normal path unchanged 200; alarm cleared on success. Requires workers/realtime test harness inspection first; STOP if DO storage/alarm API differs from assumptions.

## Why deferred now
DO alarm semantics need runtime verification against the realtime worker harness; blind implementation risks DO lifecycle bugs in live classroom path. Residual window is narrow (holder must die inside 30s after claim) and now fails visibly (503 logged) instead of silently.
