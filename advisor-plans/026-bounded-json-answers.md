# Plan 026: Bound and validate client JSON answers (finder P2-6)

> Primary maintains advisor README; do not edit it. Never em/en dashes/secrets.

## Why (finder verified)
Anonymous form POST `app/api/forms/[idOrSlug]/route.ts:112-113,128-154,164` reads unbounded JSON, stores `answers` verbatim with presence-only checks, extra keys persisted, one-response limit only for logged-in users (92). Quiz submit accepts unbounded record/string answers (`app/api/quiz/attempts/[id]/route.ts:169-188`). Impact: anonymous storage exhaustion, export/review pollution, type-validation bypass.

## Scope
In: forms [idOrSlug] POST, quiz submit answers parsing. Bounded reader reuse: check `lib/bounded-multipart.ts` siblings/native announcement handler pattern (`lib/native/academic/administration/announcement-edit-handler.ts:20` per finder) for bounded JSON; reuse or extract minimal helper in lib (no new subsystem).
Out: DB storage format for existing rows (read paths must tolerate historical oversize), question definition schema redesign.

## Steps
1. Bounded JSON read (choose limit from existing route/platform constants if present; if none, use 256 KiB for forms and 1 MiB for quiz only as STOP-and-report proposals? Executor: if no existing constant, STOP that route and report; do not invent product limits silently. Primary/operator picks numbers.)
   NOTE above parenthetical is deliberate: executor without an existing constant must stop and ask via report, not pick.
2. Validate answers against question definitions where definitions already loaded in handler: known keys only, type per question kind (string length caps, option arrays bounded, FILE_UPLOAD values must be valid protected keys shape). Preserve valid historical formats.
3. Reject oversize/unknown with existing error shapes.

## Verify
Tests: oversize rejected, unknown key rejected, valid fixture unchanged. STOP conditions as step 1. MCP forms export unaffected (read side).
