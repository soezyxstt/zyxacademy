# Plan 034: Paginate token/schedule-group loaders, select member columns (finder P2)

> Primary maintains advisor README; do not edit it. Never em/en dashes/secrets.

## Why (finder HIGH code)
Tokens: `app/(admin)/admin/(academic)/tokens/actions.ts:19-37` findMany no limit with nested group.members.with.user:true; :58-65 maps all members; page ships all to TokensDashboard. Schedules: `schedules/actions.ts:132-138` all courses select() + all groups with members.user:true every week view, while slots/bookings :139-194 are week-scoped. Pattern to copy: `users/actions.ts:83` (.limit(USERS_PAGE_SIZE).offset(...)). Full user rows over-fetch: only name/email mapped (tokens :61-64).

## Scope
In: tokens actions/page/dashboard consumers, schedules actions week loader, tests. Out: token issuance/redemption (plan 004), schedule booking logic.

## Steps
1. Tokens: server pagination + search consistent with users pattern; default filter excludes expired/revoked unless UI explicitly requests (preserve existing UI filter affordances; if UI needs all, STOP/report instead of hiding data). Member select: only id/name/email columns mapped.
2. Schedules: scope groups query to courses/week relevance already used by slots (read loader fully first); member columns minimal.
3. Keep dashboard props compatible or update consumers in scope.

## Verify
typecheck/lint exit 0; parity for first page fixture; no full-user select remains (grep). Visual check primary if dashboard layout touched (executor: note screenshots needed, do not claim sign-off).
