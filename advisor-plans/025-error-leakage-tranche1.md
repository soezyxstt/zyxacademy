# Plan 025: Stop leaking raw error messages to unauthenticated clients, tranche 1 (finder P2-5) + search role demotion

> Primary maintains advisor README; do not edit it. Run AFTER plans 021/022 (shared proxy/search files). Never em/en dashes/secrets.

## Why (finder verified, ~65 sites repo-wide)
Public/low-privilege raw `err.message` returns: storage proxy (`app/api/storage/file/[...key]/route.ts:501-505`), anonymous forms (`app/api/forms/[idOrSlug]/route.ts:38-39,173-174`), public search (`app/api/search/route.ts:295-302`), student uploads (`app/api/quiz/attachments/route.ts:226-228,346-348`, exams attachments, `app/api/upload/route.ts`, blog upload). Also finder note on search: `app/api/search/route.ts:56-77` role resolution is raise-only (cookie level 3 never lowered by empty peran, DB errors fall back to cookie role); plan 003 session deletion covers suspension, not demotion/DB-error fallbacks.

## Scope tranche 1 (unauthenticated + student-facing only)
In: storage proxy error path, forms [idOrSlug], search route (messages + role demotion), quiz/exams/upload/blog attachment error paths listed above. Centralize: typed/domain codes -> fixed Indonesian client message, detail logged server-side with request id (reuse existing logger shape in file).
Out: admin routes (~remaining sites; tranche 2 follow-up), deliberate domain error codes allowlisted (bundle codes stay), response status codes.

## Steps
1. Per site: replace raw message with fixed short ID/EN message matching surface language; keep status codes. Log original error server-side.
2. Search role: DB/peran result is authoritative when resolution succeeds (empty peran lowers role); ONLY fall back to cookie role when resolution itself errors/unavailable, and log. Preserve anonymous/public behavior.
3. Grep proof: no `error.message` returned in tranche files.

## Verify
typecheck/lint exit 0; focused tests pass; search role tests: demoted user loses elevated access, DB failure fallback logged. STOP if a client depends on specific message text (grep clients/i18n keys first).
