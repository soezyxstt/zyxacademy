# Plan 008: Remove dead dependencies and declare the undeclared one (embla, react-icons, pngjs move, fflate)

> REVISED after executor STOP (verified defects): pngjs is a production runtime dependency (`lib/materials/interactive-document-png-worker.cjs` requires it; `lib/compute/product-v4-runtime-binding.ts` fingerprints its version), so pngjs STAYS in dependencies and both next.config.ts tracing entries STAY. Installed lucide-react@1.20.0 has no Youtube/Instagram/Linkedin, so all five brand glyphs (YouTube, Instagram, LinkedIn, TikTok, LINE) become inline SVG components in one shared `components/brand-icons.tsx`, then react-icons is removed. Steps 1 (dead primitives + embla) and 4 (fflate devDep) proceed as originally written.

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `advisor-plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat ca994d395..HEAD -- package.json next.config.ts components/ui/carousel.tsx components/ui/feature-card.tsx components/ui/step-card.tsx components/footer.tsx`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P3
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none
- **Category**: tech-debt
- **Planned at**: commit `ca994d395`, 2026-12-05

## Why this matters

Four dependency defects, each grep-verified during recon with a precise import-specifier sweep (lockfiles, generated indexes, and manifest-string mentions excluded). `embla-carousel-react` is imported by exactly one file, `components/ui/carousel.tsx`, which itself has zero importers — a carousel engine installed and lockfiled for a component nothing renders (its sibling primitives `feature-card.tsx` and `step-card.tsx` are likewise importer-free, corroborated by the repo's own inventory in `docs/mobile-native.md`). `react-icons` (a full icon library) provides exactly 5 distinct glyphs across 6 files, while the repo standard is `lucide-react` (459 importing files) and AGENTS.md mandates Lucide over ad-hoc glyphs. `pngjs` is test-only (one visual spec + two contract tests) yet sits in production `dependencies` AND in `next.config.ts` `outputFileTracingIncludes`, so it is copied into the production deployment. Conversely `fflate` is imported directly by ≥8 root files but declared nowhere in root `package.json` — it resolves only transitively today, so any parent dropping it breaks `build:authoring-skills` and neon smoke scripts at runtime.

## Current state

- `components/ui/carousel.tsx:5` — sole `embla-carousel-react` importer (`import useEmblaCarousel from "embla-carousel-react"`). Zero importers of `ui/carousel` in app/components/lib code (recon sweep; the only textual hit is the generated `lib/admin-ops-ai/ops-docs-index.json`, not code). `components/ui/feature-card.tsx`, `components/ui/step-card.tsx` — zero importers each; `docs/mobile-native.md:114` inventory agrees ("no direct app usage found"). All other 46 files in `components/ui/` have ≥1 importer.
- `package.json:128` — `"embla-carousel-react": "^8.6.0"`. `package.json:155` — `"react-icons": "^5.6.0"`; also `next.config.ts:49` `optimizePackageImports` includes `"react-icons"` (verified). The 5 glyphs: `FaYoutube` (`components/course/video/video-player-modal.tsx:25`, `course-videos-client.tsx:24`, `admin-video-dialog.tsx:43`), `FaInstagram` + `FaLinkedin` + `FaTiktok` (`components/footer.tsx:2`, `app/(marketing)/about/about-client.tsx:7`), `SiLine` (`components/blog/share-widget.tsx:17`). Lucide has `Youtube`, `Instagram`, `Linkedin`; it has no TikTok or LINE.
- `package.json:149` — `"pngjs": "7.0.0"` under `dependencies` (`@types/pngjs` at line 176 under devDependencies). Importers: `tests/visual/scene-3d-controls.spec.ts:2`, plus `createRequire(...)("pngjs/lib/crc")` in `tests/contracts/interactive-document-cold-delivery.test.ts:15` and `interactive-document-png-admission.test.ts:9`. `next.config.ts:9` — `"./node_modules/pngjs/**"` in `outputFileTracingIncludes`; `next.config.ts:35` — `pngjs` inside the package.json tracing glob (both verified firsthand).
- `fflate` — absent from root `package.json`; present in `bun.lock` only transitively (via `@neon/config-runtime`, `@types/three` per recon). Direct importers include `scripts/build-authoring-skills.ts:4` (wired: root `package.json:11` `build:authoring-skills`), `scripts/neon/smoke-product-pdf.ts` siblings, `tests/helpers/idea-draft.ts` (recon list; verify each importer you keep). Locked version `0.8.3`.

Repo conventions: icons are Lucide (`lucide-react`); AGENTS.md forbids raw unicode glyphs that render as boxes — inline brand SVGs for TikTok/LINE must be real SVG components, not emoji/unicode. Dependency removal must go through `bun remove`/`bun install` so `bun.lock` and manifests stay consistent; never hand-edit the lockfile.

## Commands you will need

| Purpose | Command | Expected on success |
|---|---|---|
| Bun version | `bun --version` | `1.4.5` |
| Typecheck | `bun run typecheck` | exit 0 |
| Lint | `bun run lint` | exit 0 |
| pngjs test sites | `bun test tests/contracts/interactive-document-cold-delivery.test.ts tests/contracts/interactive-document-png-admission.test.ts` | all pass |
| Build | `bun run build` | exit 0 |
| Install | `bun install` | exit 0, lockfile updated by bun only |

## Scope

**In scope** (the only files you should modify):
- Delete: `components/ui/carousel.tsx`, `components/ui/feature-card.tsx`, `components/ui/step-card.tsx`
- `package.json` + `bun.lock` (via bun commands only): remove `embla-carousel-react`, remove `react-icons`, move `pngjs` (dependency → devDependencies), add `fflate` to devDependencies at the locked version
- `next.config.ts` — remove `pngjs` from both tracing entries (lines 9, 35) and `react-icons` from `optimizePackageImports` (line 49)
- Icon swaps: `components/footer.tsx`, `app/(marketing)/about/about-client.tsx`, `components/blog/share-widget.tsx`, `components/course/video/video-player-modal.tsx`, `components/course/video/course-videos-client.tsx`, `components/course/video/admin-video-dialog.tsx` (verify exact paths via grep before editing)
- Possibly one new small file for inline TikTok/LINE SVG components (near their first consumer, e.g. `components/brand-icons.tsx` — only if two consumers need the same glyph; otherwise local to the file)
- `advisor-plans/README.md` (status row only)

**Out of scope** (do NOT touch, even though they look related):
- `reactflow` → `@xyflow/react` migration (3 files; worthwhile, separate plan — see backlog).
- Any other dependency upgrades. This plan removes/moves only.
- Rewriting the carousel/feature-card/step-card functionality anywhere — they have no callers; if a future need appears, restore from git history.
- `workers/python-runtime/package.json` `fflate` declaration — that worker declares its own; leave it.

## Git workflow

- Branch: `advisor/008-remove-dead-dependencies`
- Commit style: conventional commits, e.g. `chore(deps): remove embla-carousel-react and dead UI primitives`, `chore(deps): declare fflate, move pngjs to devDependencies`.
- Do NOT push or open a PR unless the operator instructed it.

## Steps

### Step 1: Delete the three importer-free primitives and embla

1. Re-verify zero importers yourself: `git grep -ln "ui/carousel\|ui/feature-card\|ui/step-card" -- app components lib hooks` → expect no code importers (a hit in generated `ops-docs-index.json` is not code; if you find a real code importer, STOP for that file).
2. `git rm` the three files. Then `bun remove embla-carousel-react`.

**Verify**: `bun run typecheck` → exit 0. `git grep -rn "embla" -- app components lib package.json` → no matches (lockfile excluded).

### Step 2: Replace react-icons glyphs with Lucide + two inline SVGs

1. `FaYoutube` → lucide `Youtube`; `FaInstagram` → `Instagram`; `FaLinkedin` → `Linkedin` (match existing size/className props at each site; lucide accepts the same props the react-icons components took at these call sites — verify per site).
2. `FaTiktok` (footer/about) and `SiLine` (share-widget): replace with small inline SVG components drawn as paths (24×24 viewBox, `fill="currentColor"`), placed next to their consumer. No unicode glyphs.
3. `bun remove react-icons`; remove `"react-icons"` from `next.config.ts:49` `optimizePackageImports`.

**Verify**: `git grep -rn "react-icons" -- app components lib` → no matches. `bun run typecheck` → exit 0. Scoped visual check of footer + one video surface + share widget (screenshots per AGENTS.md if layout-sensitive; icon swap within existing containers is low-risk but still capture `/` footer region).

### Step 3: Move pngjs to devDependencies and drop its prod tracing

1. `bun remove pngjs` then `bun add -d pngjs@7.0.0` (or the bun move equivalent that keeps the exact version) — `@types/pngjs` is already in devDependencies, leave it.
2. Remove `"./node_modules/pngjs/**"` from `next.config.ts` `outputFileTracingIncludes` (line 9) and remove `pngjs` from the package.json tracing glob string (line 35). Keep every other entry untouched.

**Verify**: `bun test tests/contracts/interactive-document-cold-delivery.test.ts tests/contracts/interactive-document-png-admission.test.ts` → all pass. `grep -n "pngjs" next.config.ts package.json` → only the devDependencies line in package.json.

### Step 4: Declare fflate

Add `fflate` to `devDependencies` at the currently locked version (check `grep -A2 '"fflate"' bun.lock` or `bun pm ls` output; recon says 0.8.3) via `bun add -d fflate@<locked-version>`. No code changes.

**Verify**: `bun run build:authoring-skills` → exit 0 (this is the wired production-ish consumer most likely to break). `grep -n '"fflate"' package.json` → present under devDependencies.

### Step 5: Full verification

**Verify**: `bun run typecheck` → 0; `bun run lint` → 0; `bun run build` → 0. `git diff --stat` shows changes confined to the in-scope list plus `bun.lock`.

## Test plan

- No new tests. Regression surface: the two pngjs contract tests (Step 3), `build:authoring-skills` (Step 4), typecheck (all steps), and scoped visual captures for footer/video/share-widget icon swaps.
- Verification: commands in Steps 1–5, outputs recorded in handoff.

## Done criteria

- [ ] Three dead primitives deleted; `embla-carousel-react` and `react-icons` absent from `package.json`/`bun.lock` (bun-managed)
- [ ] `pngjs` only in devDependencies; no `pngjs` in `next.config.ts`
- [ ] `fflate` declared in devDependencies at locked version; `build:authoring-skills` passes
- [ ] `bun run typecheck`, `bun run lint`, `bun run build` exit 0; pngjs contract tests pass
- [ ] No file outside the in-scope list modified (`git status`), lockfile changed only via bun
- [ ] `advisor-plans/README.md` status row updated

## STOP conditions

Stop and report back (do not improvise) if:

- Any "zero importer" file gains a code importer on your re-check (drift since `ca994d395`).
- A lucide icon lacks a prop the react-icons call site relied on in a way that changes rendering (report the site rather than hand-rolling a replacement for YouTube/Instagram/LinkedIn).
- `bun add -d pngjs` resolves a different version than 7.0.0.
- The fflate locked version cannot be determined from the lockfile (report what you found).

## Maintenance notes

- Reviewer: confirm `bun.lock` diff removes exactly the intended subtrees (embla + react-icons trees) and adds nothing unexpected.
- Follow-ups in backlog: `reactflow`→`@xyflow/react` (3 importing files + elkjs stays), bundle-era dead cluster after #644 (`lib/authoring/context-pack.ts` et al. — MED confidence, needs owner confirmation), slugify consolidation into `lib/storage/keys.ts`, PDF engine consolidation (`pdf-parse` vs direct `pdfjs-dist` with the hard version pin in `lib/compute/source-figure.ts:39`), and the ~35 unreferenced one-off root scripts.
- Deleting `carousel.tsx` also removes its `docs/mobile-native.md` inventory mention — update that doc line if you touch it (docs index rule: `docs/README.md` status unchanged, the file remains ACTIVE).
