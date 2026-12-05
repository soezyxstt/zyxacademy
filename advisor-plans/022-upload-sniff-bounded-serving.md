# Plan 022: Bounded multipart + MIME sniffing on remaining uploads, safe serving headers (SEC-04 extension + finder P2-2/P2-3)

> Primary maintains advisor README; do not edit it. Run AFTER plan 021 merges (shared proxy file). Never em/en dashes/secrets.

## Why (finder verified)
Unbounded `req.formData()` at `app/api/videos/upload/route.ts:131`, `app/api/blog/upload/route.ts:85` (web branch), `app/api/admin/upload-pdf/route.ts:61`, `app/api/admin/media/route.ts:110`, `app/api/admin/media/ops/route.ts:40`, `app/api/admin/custom-forms/image/route.ts:30`; content-length-only prechecks bypassable by chunked encoding at `app/api/upload/route.ts:19-29`, `app/api/quiz/attachments/route.ts:48-61`, `app/api/exams/attachments/route.ts:37-50`. Declared-MIME/extension-only validation (quiz 99-118, blog web 93-97, videos 152-160) while helpers exist: native blog branch sniffs (103-108), `lib/video/upload-policy.ts:21` header checker, `detectFormFileMime`. Serving passes stored Content-Type inline (proxy 434-438, 472-475) but nosniff+CSP sandbox only for scoped/form (464-467). Batch presign (`app/api/admin/course-materials/batch/presign/route.ts:11-22,61`) has no size/contentLength; commit (32-33,207) never heads/verifies object before publishing.

## Scope
In: the upload routes above, `app/api/admin/course-materials/batch/{presign,commit}/route.ts`, proxy header setting for matched/authenticated responses, media-library file type handling (`lib/storage/media-library-files.ts`) only to derive type from sniffed bytes where helper exists.
Out: plan 009 files (forms/upload, zyra attachments) unless same helper reuse needed, file size product limits (reuse existing per-route limits), public marketing assets serving.

## Steps
1. Each multipart route: parse via `readBoundedMultipart` (lib/bounded-multipart.ts) with existing route limit before field extraction; preserve responses.
2. Sniff: apply existing helpers per surface (video header checker for videos, detectFormFileMime where used for forms, blog native sniff logic for web branch); reject mismatch. If a surface has no helper and bytes are images/PDF, use the nearest existing magic check in repo; do not invent a new sniffer library.
3. Proxy: set `X-Content-Type-Options: nosniff` and `Content-Security-Policy: sandbox` on all authenticated/matched responses (not only scoped/form), preserving cache rules.
4. Batch presign: add per-file size to schema, pass contentLength to getSignedUrl (plan 011 adds key safety there). Commit: `inspectUploadedObject` verify existence/size/checksum + PDF magic before inserting rows; mismatch rejects without publishing.
5. MCP check for upload/media tools; record.

## Verify
typecheck/lint exit 0; per-route tests or honest no-harness report + manual payload reasoning; presign/commit tests for oversize/mismatch if harness exists. STOP per route if bounded parse breaks field contract (report route, continue others? No: report all blockers, do not silently skip a route).
