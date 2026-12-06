# Plan 042: Unify effective provider deadline and extend control-plane lease (unblock for 029 P1)

> Operator constraint: no breaking changes, no new flags, no migration. Always-on. Do not edit advisor-plans/README.md. Never em/en dashes/secrets.

## Background (029 executor verified)
- Registry deadlineMs = 15000 for every model (`lib/ai/provider/model-registry.ts`); worker model contract drops it (`workers/zyra-control-plane/src/quota/model-contract.ts`).
- `lib/ai/provider/compatible-text.ts:172` overrides to 30000 when live progress present or cohort != system; gemini-generate-adapter.ts:81 and lib/gemini.ts:202 raise to max(registry,30000) under live progress; gemini-interactions-adapter uses registry only. Same model has two effective deadlines by context.
- Worker lease TTL flat 30s at reserve (ledger.ts:213); prepare runs before dispatch (lib/ai/request-lifecycle.ts:452 prepare, :479 dispatch) so TTL clock starts before provider work; expire() terminal-commits dispatched leases as provider_timeout (ledger :354,366-377), success commit then rejected (request-lifecycle assertTransition committed-only).

## Step 0 (trace, report in handoff before coding choices)
Read lifecycle reserve/prepare/dispatch/commit order, worker reserve/dispatch/expire APIs and contracts (client + worker), all deadline override sites. State: (a) when TTL clock starts relative to prepare, (b) whether expiry can fire pre-dispatch, (c) exact worker API fields available for deadline carriage.

## Implementation direction (choose smallest correct after trace)
1. ONE effective-deadline helper in lib (e.g. `lib/ai/provider/deadline.ts`): `resolveProviderDeadlineMs(registryDeadlineMs, { liveProgress, cohort })` encapsulating current override rules verbatim; migrate compatible-text, gemini-generate-adapter, gemini.ts gateway client, interactions adapter to it. Behavior per path must be IDENTICAL (characterization: table of registry x live x cohort -> ms, before/after equal).
2. prepareProvider closure returns declared deadlineMs; lifecycle passes it to control-plane reserve/dispatch client.
3. Worker: carry deadline in model/lease contract; set reserve TTL = prepare allowance + deadline + buffer, and refresh expiry at dispatch to now + deadline + buffer. Buffer is a named constant with rationale (commit latency), not inline magic. expire() must not terminal-commit a dispatched lease before its (extended) deadline: with correct expiries this becomes unreachable for healthy calls; keep fencing tokens unchanged.
4. Fallback if worker contract carriage proves too invasive: worker-only dispatch extension using documented MAX deadline constant (30000, sourced from lib overrides, comment with sync obligation) + buffer, PLUS reserve TTL raise so pre-dispatch expiry cannot fire during prepare budget. Executor must justify choice with trace evidence; silent magic TTL is STOP.

## Verify
Characterization tests deadline helper identical outputs; lifecycle test: prepare+provider beyond old 30s flat TTL now commits successfully, no provider_timeout health failure; stuck lease still expires after extended deadline (fake clock). typecheck/lint exit 0; worker tests pass. STOP if preparer cannot surface deadline without changing provider adapter public behavior.
