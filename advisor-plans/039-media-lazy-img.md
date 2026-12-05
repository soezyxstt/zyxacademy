# Plan 039: Lazy/sized raw images + drop eager unoptimized thumbnails (FE-06 verified)

> Primary maintains advisor README; do not edit it. Never em/en dashes/secrets. Executor does NOT claim visual sign-off; primary verifies screenshots after merge.

## Why (finder HIGH)
Raw img without loading/decoding/dimensions: `components/course/markdown-renderer.tsx:284,887`, `components/forms/public-form-viewer.tsx:1018,1089,1174,1755`, question-image main now lazy (refined: :50 has lazy :55; zoom :83 still eager). ~29 unoptimized prod sites despite next.config AVIF/WebP (65-66), e.g. admin-video-dialog.tsx:565,699,742,898 loading="eager".

## Scope
In: listed files + each raw-img/unoptimized site finder lists after your own grep (prod TSX only). Out: media fallback semantics (AGENTS.md: structured fallback, no raw broken img; keep every onError/fallback handler byte-identical), hero/LCP images (above fold stay eager; markdown first image judgement: keep eager if it is article hero, else lazy; report per site).

## Steps
1. Inventory grep: raw `<img` in prod TSX; `unoptimized` in prod TSX. Per site table in report.
2. Below-fold raw imgs: loading="lazy" decoding="async" + width/height or sizes/aspect class already used by container. Keep handlers.
3. Thumbnails (admin video dialog list): remove loading="eager" -> lazy; remove unoptimized ONLY where src is remote http(s) covered by next/image remotePatterns and no custom loader requirement (verify config); local/static with intent keep and report why.
4. Zoom/lightbox images stay eager (user-opened).

## Verify
typecheck/lint exit 0; grep proof; primary visual later. STOP per site if unoptimized removal changes rendering (e.g. canvas/blob/data URLs: next/image cannot optimize those; keep + report).
