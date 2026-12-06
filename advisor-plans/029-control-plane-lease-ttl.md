# Plan 029: Control-plane lease must outlive the provider call (P1) + fallback lease relink (P2)

> Primary maintains advisor README; do not edit it. Never em/en dashes/secrets. Execute plans 029+030 together in this one executor (same files).

## Why P1 (finder traced HIGH)
`workers/zyra-control-plane/src/quota/ledger.ts:213` sets lease expiry now+30s at reserve; request lifecycle prepares (lib/ai/request-lifecycle.ts:452) BEFORE dispatch (479), provider deadlines are 30s (compatible-text.ts:172, gemini-generate-adapter.ts:81). Prepare+provider >30s -> `expire()` (ledger 354,366-377) terminal-commits dispatched lease as provider_timeout + health failure (320), real success commit then rejected by assertTransition requiring committed state (request-lifecycle 138,577): answered result discarded in reconciliation, allowance never committed, healthy slow models accrue failures toward circuit opening.

## Why P2 (finder HIGH)
Fallback success: attach happens once inside `if (!applicationDispatched)` (455,468); app commit at 585 uses selectedModel but never re-attaches; `lib/usage-budget-service.ts:587` single controlPlaneLeaseId column still points at failed first model's lease. Joins for reconciliation/refunds join wrong record. Test at ai-request-lifecycle.test.ts:343 asserts reserve/commit counts but never attach count (plan 030).

## Scope
In: `workers/zyra-control-plane/src/quota/ledger.ts`, `lib/ai/request-lifecycle.ts`, `lib/usage-budget-service.ts` only if attach API needs overwrite semantics, ai-request-lifecycle tests.
Out: provider deadlines values, circuit breaker thresholds, allowance amounts.

## Steps
1. Extend lease expiry at dispatch to now + providerDeadline + buffer, OR set reserve TTL to prepare budget + deadline + buffer. Choose by reading actual deadline source of truth per provider path; do not hardcode a second 30s. `expire()` must not terminal-commit a dispatched lease whose provider deadline has not passed (guard or expiry extension must make this unreachable; keep fencing).
2. Re-attach control-plane lease on EVERY model iteration after reserve (before dispatch), overwriting previous id. Extend fallback test: assert attach called with fallback lease id and allowance row points to serving lease.
3. Regression test P1: fake clock advance prepare+provider beyond old 30s, success commit accepted, no timeout health failure recorded.

## Verify
typecheck/lint exit 0; ai-request-lifecycle + control-plane ledger tests pass. STOP if deadline truth is per-provider config you cannot read at reserve/dispatch point (report structure, do not pick magic TTL). MCP: none (AI quota internal), state it.
