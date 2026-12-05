# Plan 020: Run the orphaned queue test + cover the pricing route (TEST-08 partial)

> Primary maintains advisor README; do not edit it. Never em/en dashes/secrets.

## Why (verified)
- `lib/queue/cloud-tasks.test.ts` is a real suite (prepareTask dedup, mastery coalescing, provider resolution, outbox wakeups) sitting outside `tests/`, so `scripts/ci/plan.py` default selection (tests/ based) never runs it in CI.
- `app/api/pricing/route.ts` (thin GET over `getPricingDiscounts`, 503 with Indonesian message on failure) has zero unit/contract imports; only visual specs mention pricing.

## Scope
In: `scripts/ci/plan.py` (or planner selection config it reads), new test `tests/contracts/pricing-route.test.ts`, optionally moving cloud-tasks test if planner cannot include lib paths (prefer planner inclusion, keep file in place and relative imports intact).
Out: MCP OAuth lifecycle tests (needs separate harness investigation; report as follow-up with evidence), pricing route behavior changes.

## Steps
1. Read plan.py selection logic + ci.yml invocation. Include `lib/queue/cloud-tasks.test.ts` in default selection the way SCHEDULE_TESTS explicit sets work. Verify by running planner as CI does on a queue-touching path and on a neutral path; file must appear where intended and bun test on it passes directly.
2. Pricing contract test modeled on `tests/contracts/google-calendar-relay.test.ts` mock.module pattern: mock `@/lib/pricing-settings` getPricingDiscounts success -> 200 JSON + Cache-Control no-store; throws -> 503 {error:"Harga belum tersedia. Coba lagi."}. Import route handler directly.
3. MCP OAuth: grep tests for MCP token/register/revoke route imports; report coverage honestly (do not write OAuth harness here).

## Verify
typecheck:tests exit 0 (or typecheck), bun test both files pass, planner dry-run evidence recorded. STOP if planner inclusion would run the lib test in wrong shard/env (NODE_ENV) causing credential loads (the test itself asserts test-process exit before credentials; keep that).
