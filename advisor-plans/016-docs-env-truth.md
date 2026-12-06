# Plan 016: Truthful README, env templates, and docs registry (DOC-01 + DX-05 + DOC-02)

> Executor: follow step by step, honor STOP conditions. Primary maintains `advisor-plans/README.md`; do not edit it. Never use em/en dashes. Never put real secret values in templates (empty or obvious placeholder only).

## Why (verified firsthand)
- Root `README.md` stack says `Turso / SQLite`, `Cloudflare R2`, `Inngest` (line 19) and architecture repeats Turso/SQLite+R2+Inngest, contradicting settled architecture (Neon PostgreSQL only, Neon object storage buckets, Cloud Tasks active via QUEUE_PROVIDER, Inngest names retained as compatibility). Brand is Zyx.
- `README.md` dev setup says `cp .env.example .env.local` but no `.env.example` exists (only `.env.neon.example`, `.env.prod.example`). `lib/env.ts` schema has ~68 keys; `.env.prod.example` has 76 keys with ~29 schema keys missing (per audit; re-verify by diffing key lists).
- `docs/DEVELOPMENT.md:122` claims 7 feature flags with a 7-row table; `lib/feature-flags.ts` has exactly 1 (`FEATURE_LIVE`). Lines 31/54 call lint "ESLint"; the repo linter is oxlint.
- DOC-02: audit says bundle docs and `plans/native-parallel/*` missing from `docs/README.md`; bundle rows DO exist at lines 95-103, so re-verify file-by-file and only add genuinely missing rows.

## Scope
In: `README.md`, `.env.example` (new), `.env.prod.example` (add missing keys only), `docs/DEVELOPMENT.md` (flag section + linter naming), `docs/README.md` (registry rows for genuinely missing docs/plans files only, with explicit lifecycle status).
Out: runtime env behavior, `lib/env.ts` schema changes, feature flag semantics, deleting any docs.

## Steps
1. README: replace Turso/SQLite, R2-as-serving, Inngest-active wording with settled short truth: Next.js 16, React, TypeScript, Drizzle ORM, Neon PostgreSQL, Better Auth, Neon object storage, Cloudflare Vectorize, Cloud Tasks queue. Keep copy short, sentence case, no exclamation, no sparkle icons.
2. Env templates: extract keys from `lib/env.ts` schema; create `.env.example` with every schema key grouped like `.env.prod.example`, values empty/placeholder (`change-me` style only where a value shape is needed, never real credentials). Add missing schema keys to `.env.prod.example` in matching groups. Do not remove existing prod keys even if not in schema (report extras in handoff).
3. DEVELOPMENT.md: replace 7-flag claim/table with single `FEATURE_LIVE` row (enabled when exactly "1"); change ESLint wording to oxlint on lines 31/54 and any other lint naming you find.
4. Registry: list `docs/bundle/*.md` and `plans/native-parallel/*.md`; for each file without a `docs/README.md` row, add row with correct status tag (ACTIVE / TRANSITIONAL-LEGACY / HISTORICAL as evidenced by content; if unclear, use OPEN / IN PROGRESS? No: read file header and choose, report choice). Do not duplicate existing rows.
5. MCP review: docs-only except DEVELOPMENT flag table; confirm no MCP doc contract changes, record.

## Verify
`git diff` shows only listed files; key-diff script/list proves every lib/env.ts schema key present in both templates; README cp target exists; grep shows no "Turso / SQLite" stack claim, no "7 optional feature flags", no em/en dashes in edited files. STOP if a schema key is secret-shaped and placeholder guidance is unclear (use empty value, never invent a real-looking secret).
