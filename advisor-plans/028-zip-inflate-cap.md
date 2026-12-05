# Plan 028: Cap zip inflation output during extraction (P1 decompression bomb)

> Primary maintains advisor README; do not edit it. Never em/en dashes/secrets.

## Why (finder traced, HIGH confidence)
`lib/bundle/zip-reader.ts`: limits exist (8 MiB/file, 32 MiB archive, ratio 200 at line 35) but per-entry compressed/uncompressed checks (232) and ratio check (238) use header-declared sizes only; extraction calls `inflateRawSync(compressed)` at 285 with NO maxOutputLength, then checks actual size at 289 and total at 305 AFTER full allocation. Crafted entry declaring small sizes can expand ~1000:1 (zero-filled), OOM-killing shared web/MCP function before limits fire. Reachable via `lib/bundle/product-admission.ts:13`, `lib/bundle/staging.ts:147`.

## Scope
In: `lib/bundle/zip-reader.ts`, bundle zip tests. Out: zip format support, limits values (keep 8/32/200 unless code proves otherwise), admission policy.

## Steps
1. Pass `{ maxOutputLength: min(declaredUncompressed, perFileLimit) }` to inflateRawSync; map ERR_BUFFER_TOO_LARGE to ZIP_COMPRESSION_LIMIT (existing error shape). Use node:zlib options type already imported in file.
2. Enforce running total against ACTUAL extracted bytes inside loop (before adding next entry), not only after.
3. Keep declared-size prechecks (cheap rejection) unchanged.

## Verify
Tests: crafted entry with lying header (declared small, actual large) rejected with ZIP_COMPRESSION_LIMIT without allocating declared*truth; valid archives extract identical. typecheck/lint exit 0. MCP note: bundle staging is MCP-adjacent; record tools affected (none contract-changing).
