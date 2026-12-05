# Plan 015: Replace banned UTC date slices in prod code (5-06)

> Executor: follow step by step, honor STOP conditions. Primary maintains `advisor-plans/README.md`; do not edit it. All date logic via `lib/date-utils.ts` (AGENTS.md); never `new Date().toISOString().slice(0,10)`, `setDate`, arithmetic hand-rolls.

## Why + verified sites (prod only)
- `app/api/admin/key-diagnostics/route.ts:20-21` todayUtc + startOfDay from slice. Use `todayUtc()` and `startOfDayUtc()` equivalents; preserve `gte(createdAt, startOfDay)` window exactly.
- `lib/cohort-analytics.ts:211` today, `:241` 28-days bound in DB query. Use `todayUtc()` / `formatIsoDateUtc(twentyEightDaysAgo)` (semantics identical UTC strings). Check how `today` is used in payload before replacing.
- `lib/zyra/learning-memory.service.ts:169` `weekStart: startDate.toISOString().slice(0,10)` -> `formatIsoDateUtc(startDate)`.
- `lib/ai/provider/recent-models.ts:63,73` slice comparisons -> `formatIsoDateUtc(release)` / `formatIsoDateUtc(now)`.
- `app/mcp/connections/page.tsx:33` display slice -> `formatIsoDateUtc(connection.expiresAt)` (keeps current UTC display string; do not switch to local display here).

## Out of scope
`workers/zyra-control-plane/**` (standalone CF worker, no date-utils import path; report as follow-up), `scripts/**` one-off scripts (plan 5-03 territory), comments in date-utils itself.

## Verify
grep prod dirs shows zero `toISOString().slice(0, 10)` outside date-utils comment; typecheck/lint exit 0; affected tests pass (recent-models, cohort, learning-memory, key-diagnostics if harness exists). Semantics proof: UTC date string identical for same instant (formatIsoDateUtc definition at date-utils:222). STOP if any site's value feeds a local-timezone expectation (then flag it, do not silently convert to UTC).
