# Plan 021: Fix quiz attachment authorization in storage proxy (P1, finder security)

> Primary maintains advisor README; do not edit it. Never em/en dashes/secrets.

## Why (traced end-to-end by finder)
`app/api/storage/file/[...key]/route.ts:213-223` grants quiz attachment access if caller's own attempt snapshot string `includes(key)`. Snapshot is built from client `answers` (`app/api/quiz/attempts/[id]/route.ts:374-377` spread) and answers accept unbounded strings/objects (169-180, essay text). Student A on same template can plant student B's attachment key as essay text in A's submission, then proxy serves B's private file to A. Submit route itself correctly requires registry membership (233-245); quiz uploads store owner metadata (`app/api/quiz/attachments/route.ts:133-140`); scoped tryout branch verifies object metadata (proxy 354-362). Quiz branch uses neither. Practical exploit needs leaked/shared key (timestamp+32-bit leaf), but invariant is broken by design; branch also never re-checks current course access.

## Scope
In: `app/api/storage/file/[...key]/route.ts` quiz branch only, quiz attachments route ONLY if metadata shape needed, tests.
Out: grading, snapshot format for stored attempts (legacy attempts must still serve their own files), other proxy branches.

## Steps
1. Read proxy quiz branch + submit registry validation + upload metadata exactly. Authorize by exact key match in caller's own attempt structured `_attachments` registry (same registry submit validates), not substring over snapshot JSON.
2. Additionally verify S3 object `uploadedby` metadata equals attempt owner via HeadObject, mirroring scoped branch 354-362. Legacy attempts without registry: fallback must still be owner-bound (attempt.studentId == session user AND key registered in that attempt's files if registry present); if legacy shape has no registry at all, STOP and report counts/shape rather than keeping substring on answers text.
3. Re-check current course access for caller on the attempt template course (mirror submit access path minimally) if branch currently skips it.
4. MCP: none expected; state grep result.

## Amendment after executor STOP (primary decision)
Executor proved three writer shapes: registry (current main submit), historical structured-fileKey no-registry (25-min window 2026-09-21, deployment unknown), daily route current no-registry scalars-only. Legitimate consumers read ONLY structured fileKey (`lib/student/assessment-projection.ts:111-117`, `lib/tutor/quiz-grading.ts:516-526`), never free text. Uploads have written S3 `uploadedBy` metadata across all eras. Therefore authorization = (exact key in caller attempt `_attachments` registry) OR (exact structured `fileKey` field == key found by structured JSON traversal of caller attempt answers, NOT substring over raw snapshot text), AND HeadObject `uploadedby` metadata == attempt owner, AND caller course access re-checked. Planted essay text never matches structured traversal; planted structured fileKey fails metadata owner check. Daily text-only keys have no legitimate consumer and are denied. No DB counts needed. Implement this amended design.

## Verify
Tests: A cannot fetch B key even with key planted as essay text or structured fileKey in A answers; owner can fetch own registry + structured-legacy attachments (metadata match); missing/mismatched metadata denied; non-member denied. typecheck/lint exit 0. Visual not required (API).
