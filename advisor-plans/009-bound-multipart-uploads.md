# Plan 009: Bound multipart parsing on anonymous and Zyra upload routes (SEC-04)

> Executor: follow step by step, honor STOP conditions. Primary maintains `advisor-plans/README.md`; do not edit it.

## Why
`app/api/forms/upload/route.ts` is anonymous and calls `req.formData()` (line 23) before the size check (line 76, `file.size > maxSizeMb...`): an attacker can force the runtime to buffer an unbounded multipart body before any rejection. `app/api/zyra/attachments/route.ts:31,69` does `request.formData()` then `file.arrayBuffer()` (whole file in memory), and `lib/zyra/images/storage.ts` `createZyraImageAttachment` has no stored-count cap per session/user.

## Current state (verified at ca994d395 + plans 001-002)
- Bounded helper exists and is used correctly for discussion images: `readBoundedMultipart(request, maxBytes)` at `lib/bounded-multipart.ts:1`. Read it first; reuse, do not reinvent.
- Discussion images are the reference correct usage; keep their limits unchanged.

## Scope
In: `app/api/forms/upload/route.ts`, `app/api/zyra/attachments/route.ts`, `lib/zyra/images/storage.ts` (stored-count cap only), tests for both routes if a harness exists.
Out: discussion upload path, size limits policy values (reuse existing configured limits, do not invent new product limits), storage keys (must still go through `lib/storage/keys.ts` builders).

## Steps
1. forms/upload: parse via `readBoundedMultipart` with the route's existing max size (maxSizeMb) BEFORE reading fields; preserve existing error responses for oversize/missing file. If the helper's error shape cannot map to existing responses without changing clients, STOP and report.
2. zyra/attachments: same bounded parse; reject declared/actual oversize before `arrayBuffer()` materializes unbounded content. Note: `File.arrayBuffer()` after bounded parse is fine because body bytes were already capped.
3. storage.ts: add stored-count cap in `createZyraImageAttachment` using existing schema queries (count active/non-expired attachments for the session/user); if no existing count query shape exists, follow the nearest count pattern in the same file/module. Cap value: reuse any existing constant in the module; if none exists, STOP and report instead of inventing a product limit.
4. MCP review: grep MCP surfaces for these routes; record impact (expected none, they are HTTP routes).

## Verify
`bun run typecheck` exit 0; `bun run lint` exit 0; focused route tests pass; oversize fixture returns rejection without buffering (assert via existing test doubles if present).
STOP if bounded helper cannot preserve field extraction (formSlug/questionNumber for forms) or if no cap constant exists and inventing one is required.
