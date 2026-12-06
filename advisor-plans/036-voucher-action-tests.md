# Plan 036: Tests for discount-voucher admin actions (finder P2, money-adjacent)

> Primary maintains advisor README; do not edit it. Never em/en dashes/secrets.

## Why (finder HIGH absence)
`app/(admin)/admin/pricing/actions.ts` exports at :78,113,153,268,294 have zero test references. Validation :159-210 (code pattern, percent 1-100, quota, Jakarta end-of-day expiry :187), active-window filter :117-128, duplicate check :212-223 (DB unique courses-schedules.ts:275 mitigates race). Calc lib tested; action layer not. Consumers voucher-management-tab, custom-price-estimator.

## Scope
In: new focused test file using existing PGlite/test DB helpers (model on nearest admin action test). Out: validation behavior changes (report bugs found, STOP if fix needed beyond test), pricing calc lib.

## Cases
Create valid; percent invalid (0,101,non-integer per code); code pattern invalid; duplicate code rejected; expired voucher absent from active list (Jakarta boundary: use lib/date-utils helpers in fixture, no hand-rolled dates); quota exhausted behavior per code; toggle/delete authorization (non-admin rejected per existing guard).

## Verify
bun test new file pass; typecheck:tests/lint scoped pass. If a case exposes bug, STOP and report with evidence instead of encoding bug as expected.
