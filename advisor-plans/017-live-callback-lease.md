# Plan 017: Live-quiz callback lease-loss must not be silent success (CORR-04)

> Executor: trace first, change second. Honor STOPs. Primary maintains advisor README; do not edit it. Generate migrations only if truly needed (prefer none).

## Why
`app/api/live/callback/route.ts`: when another handler holds an active delivery lease (`deliveryStatus="processing"`, claimed within CLAIM_LEASE_TTL_MS 30s), the callback returns found/not-delivered/no-dispatch (lines ~176-187) and the route ultimately answers 200. The Durable Object retries callbacks only on non-2xx (per audit). If the lease holder died after claiming, nobody re-dispatches learning events/mastery after TTL expiry, and the 200 tells the DO the callback succeeded. Also an empty catch (lines ~283-285) swallows an in-transaction insert failure, which in Postgres aborts the transaction so later statements in that tx cannot succeed as intended.

## Trace required before any edit
1. Find the DO/worker caller of this callback (grep live callback URL/retry policy in workers + lib/live). Confirm retry condition (non-2xx only?) and whether DO re-invokes callback periodically while session open.
2. Trace what happens after lease TTL expires with status still processing: is there a stale-lease takeover path in this same file (CAS claim for stale lease at lines ~289+)? If takeover exists and is triggered by a later callback, the loss window may already be covered; prove or disprove with code path, do not assume.
3. Check line ~422 area: downstream dispatch failure returns 500 (good retry signal). Lease-loss returning 200 is the inconsistency.

## Scope (only if trace proves loss)
In: `app/api/live/callback/route.ts`, focused tests.
Fix direction options (choose smallest proven): return non-2xx (retryable) when lease is held by another handler AND this callback is the dispatch trigger; remove/convert empty catch so insert failure propagates out of tx (or savepoint if best-effort is intentional and documented). Preserve fencing-token CAS semantics and alreadyDelivered idempotency.
Out: DO code (report cross-boundary needs), schema, lease TTL product tuning.

## Verify
Existing live callback tests pass; new case: lease held by other token -> retryable response (not 200 ok) OR proven takeover path with test; insert failure no longer silent-swallowed inside tx. STOP and report if DO retries on fixed schedule regardless of status (then 200 is harmless and fix reduces to empty-catch only), or if changing status breaks DO contract you cannot update in scope.
