# Plan 007: Defer non-critical client JS (motion overlay, landing demos, modal charts, Firebase helpers, KaTeX CSS)

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `advisor-plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat ca994d395..HEAD -- app/template.tsx app/layout.tsx components/ui/page-transition.tsx components/landing components/tutor/analytics-client.tsx components/admin/zyra-usage-charts.tsx lib/firebase/messaging.ts`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P2
- **Effort**: M
- **Risk**: LOW (steps 2–5) / MED (step 1, motion overlay timing)
- **Depends on**: none
- **Category**: perf
- **Planned at**: commit `ca994d395`, 2026-12-05

## Why this matters

Several heavyweight client payloads ship on routes that never execute them. The root route template statically imports the entire `motion/react` runtime for every route, yet its overlay renders only on cross-layout-group transitions — never for student routes, never on initial load, never with reduced motion. `PageTransition` does the same: on app surfaces and reduced motion it returns a plain `div` but still bundles motion. The marketing homepage server-renders all 14 sections and statically imports every interactive below-fold demo (quiz, tutor chat, flashcards, mastery path, hero graph) even though `LandingVisible` only reveals them after scroll. Tutor analytics statically imports Recharts for a drawer opened on click; a notification-settings component statically imports the Firebase messaging SDK for a one-line `localStorage` check. And `katex/dist/katex.min.css` is imported in the root layout, render-blocking every page including legal/download pages with no math. Each step below defers one payload behind the interaction/visibility that actually needs it, using patterns already established in this repo.

## Current state

- `app/template.tsx:1-6` — `"use client"`, `import { motion } from "motion/react"` at module top. The overlay (`shouldAnimate` state, lines 46–80) is enabled only when `prevGroup !== null && prevGroup !== currentGroup` (line 67–69); skipped for student group (line 59), initial load (line 63), and reduced motion. The motion tree itself is lines 84–152.
- `components/ui/page-transition.tsx:4,36-42` — `import { motion }` top-level; for `reduceMotion || isAppSurface` returns a plain `<div data-page-transition="">`. Consumed by `components/site-main.tsx` and `components/application-shell.tsx` (per recon). AGENTS.md: `PageTransition` is applied by the shells; do not add another page-level wrapper — changing its internals is in scope, adding wrappers is not.
- `app/(marketing)/page.tsx` — all sections render in one server pass (recon line 66). Verified static demo imports: `components/landing/landing-demo-quiz.tsx:6` (`QuizDemo`), `landing-demo-tutor.tsx:7` (`TutorChatDemo`), `landing-demo-flashcards.tsx:8` (`FlashcardDemo`), `landing-demo-path.tsx:4` (`MasteryPathDemo`), `landing-hero.tsx:10` (`HeroGraphCard`, rendered line 64). Zero `dynamic()`/`lazy` under `components/landing/`; the established pattern exists at `components/demo/demo-student-pages.tsx:32` (same demo features lazy-loaded on `/demo`) — copy that pattern.
- `components/tutor/concept-drilldown.tsx:15` — top-level `recharts` import; statically imported by `components/tutor/analytics-client.tsx:29`, rendered at line 257 behind a Sheet the user opens on click. `components/admin/zyra-usage-charts.tsx:17` — Recharts, statically imported by `app/(admin)/admin/ops/analytics/analytics-client.tsx` (recon line 12) and rendered below the model table. Contrast: course-side Recharts (`chart-renderer`, sim viewers) is already behind `next/dynamic`.
- `lib/firebase/messaging.ts:16` — `import { deleteToken, getMessaging, getToken, onMessage } from "firebase/messaging"` at module top; the pause helpers (lines 33–40, `isBrowserPushPaused`/`resumeBrowserPush`) need only `localStorage` + `canUseBrowserPush`. `components/notifications/device-notification-settings.tsx:32` imports `isBrowserPushPaused` from it (used line 208). `app/(student)/settings/notifications/browser/page.tsx` imports the module for `pauseBrowserPush` in a click handler (recon). `components/notifications/push-permission-init.tsx:114` already dynamically imports the module — the precedent.
- `app/layout.tsx:3` — `import "katex/dist/katex.min.css"` global. Local imports already exist at `components/ui/scientific-input.tsx:5` and `components/course/zyra-composer-input.tsx:10` — the surface-scoped pattern to generalize.

Repo conventions (AGENTS.md): reuse `next/dynamic` as already done for `TutorDrawerView`, `LazyOpsAiPanel`, `three` (dynamic import in `zyra-mascot-3d.tsx`), `jsxgraph`, `@vidstack/react`. Typography/interaction rules: icon-only vs labeled actions unchanged; loading fallbacks must preserve layout height (no CLS). KaTeX consumers include `MathText` (`components/course/math-text`); any surface rendering math must keep the CSS.

## Commands you will need

| Purpose | Command | Expected on success |
|---|---|---|
| Bun version | `bun --version` | `1.4.5` |
| Typecheck | `bun run typecheck` | exit 0 |
| Lint | `bun run lint` | exit 0 |
| Build | `bun run build` | exit 0 (this plan affects the build; run it — it is slow, budget accordingly) |
| Visual (scoped) | `bunx playwright test --config=playwright.config.ts tests/visual/visual-check.spec.ts` | pass; inspect screenshots at 380px and 1536px per AGENTS.md |

## Scope

**In scope** (the only files you should modify):
- `app/template.tsx`, `components/ui/page-transition.tsx` (Step 1)
- `components/landing/landing-demo-*.tsx`, `components/landing/landing-hero.tsx` (Step 2)
- `components/tutor/analytics-client.tsx`, `app/(admin)/admin/ops/analytics/analytics-client.tsx` (Step 3)
- `lib/firebase/messaging.ts` (split helpers only), `components/notifications/device-notification-settings.tsx`, `app/(student)/settings/notifications/browser/page.tsx` (Step 4)
- `app/layout.tsx` + the math-rendering layout/components identified in Step 5
- `advisor-plans/README.md` (status row only)

**Out of scope** (do NOT touch, even though they look related):
- Root-layout provider tree generally (`QueryProvider`, theme/locale, toaster deferral — audit PERFORMANCE-05, MED confidence, needs bundle measurement; separate backlog item).
- Raw `<img>`/`next/image` sizing sweep on learning surfaces (audit PERFORMANCE-06) and the hero-canvas pause (PERFORMANCE-09) — valuable, separate plans.
- Animation design itself (durations/easing/overlay artwork) — only WHEN the code loads changes.
- Removing `motion` or `recharts` dependencies — they remain used, just deferred.

## Git workflow

- Branch: `advisor/007-defer-noncritical-client-js`
- Commit style: conventional commits, one per step, e.g. `perf(marketing): lazy-load below-fold landing demos`.
- Do NOT push or open a PR unless the operator instructed it.
- AGENTS.md visual rule: this is a material frontend change — run the scoped Playwright captures listed under Commands, open every screenshot yourself at 380×844 and 1536×864, and include the evidence in the handoff. Do not delegate the visual judgment.

## Steps

### Step 1: Load motion only when a transition will actually animate

1. In `app/template.tsx`: extract the motion overlay tree (lines 84–152) into a lazily imported client component in the same file's directory (e.g. `app/route-transition-overlay.tsx`, `"use client"`), loaded via `next/dynamic` with `ssr: false`. Render it only under the existing `shouldAnimate && !reducedMotion` condition (line 84). The tracker logic (lines 8–80) stays in `template.tsx` and must not import `motion/react`.
2. In `components/ui/page-transition.tsx`: keep the plain-`div` fast path (lines 36–42) motion-free. For the animated path, load a small dynamic client wrapper around the `motion.div` (lines 44–56) via `next/dynamic`, or replace with CSS transition classes. Preferred: dynamic wrapper that renders the same plain `div` (same `data-page-transition`, same className) as its loading fallback so layout never shifts; the `getTransitionConfig` values (duration/initialY/isStudent) are unchanged.
3. `getLayoutGroup`/`getTransitionConfig` exports and their semantics must not change (tests may import them — check `git grep -ln "getLayoutGroup\|getTransitionConfig" -- tests`).

**Verify**: `git grep -n "motion/react" -- app/template.tsx components/ui/page-transition.tsx` → no matches in these two files (it may remain in the new overlay/wrapper files). `bun run typecheck` → exit 0. Scoped visual run passes; cross-group navigation (e.g. marketing → admin) still shows the overlay in the browser check, same-group navigation shows none.

### Step 2: Lazy-load below-fold landing demos

In each server wrapper (`landing-demo-quiz.tsx`, `landing-demo-tutor.tsx`, `landing-demo-flashcards.tsx`, `landing-demo-path.tsx`), wrap the interactive demo component in `next/dynamic` inside the existing server component, mirroring `components/demo/demo-student-pages.tsx:32`. Give each a loading fallback with the same intrinsic height as the demo frame (use the existing `DemoFrame` dimensions/classes — inspect `components/landing/demo/demo-frame.tsx` and copy its sizing, do not invent new sizes). `HeroGraphCard` in `landing-hero.tsx:10,64` is above the fold — dynamic-import it the same way ONLY if its chunk is separable without delaying LCP visibly; otherwise leave the hero static and note why (hero is the LCP element; deferring it can hurt more than help).

**Verify**: `git grep -rn "next/dynamic" -- components/landing` → present in each edited wrapper. Scoped visual captures of `/` at 380px and 1536px show demos rendering with no height jump (compare screenshots before/after — capture "before" first).

### Step 3: Dynamic-import Recharts surfaces

1. `components/tutor/analytics-client.tsx`: replace the static `ConceptDrilldown` import (line 29) with `next/dynamic`, rendered at the existing line-257 site; fallback = the Sheet's existing closed/empty rendering or `null` (drawer is closed on load, so `null` is safe if the trigger button lives outside the drawer — verify).
2. `app/(admin)/admin/ops/analytics/analytics-client.tsx`: dynamic-import `ZyraUsageCharts` (recon import at file line 12) with a skeleton that preserves the chart block's height.

**Verify**: `git grep -n "from \"recharts\"" -- components/tutor/concept-drilldown.tsx components/admin/zyra-usage-charts.tsx` still matches (files unchanged except import removal at call sites — actually do not edit these two component files at all; only their importers). Scoped visual run of tutor analytics + admin analytics routes passes.

### Step 4: Split Firebase-free pause helpers out of the messaging module

1. Create `lib/firebase/push-pause.ts` containing `WEB_PUSH_PAUSE_KEY`, `isBrowserPushPaused`, `resumeBrowserPush` (moved verbatim from `lib/firebase/messaging.ts:33-40`, semantics identical, still client-only via `canUseBrowserPush`).
2. `lib/firebase/messaging.ts`: import/re-export from the new module so existing importers keep working during the transition; `pauseBrowserPush` stays in `messaging.ts` (it needs FCM).
3. `components/notifications/device-notification-settings.tsx:32`: point the `isBrowserPushPaused` import at the new module.
4. `app/(student)/settings/notifications/browser/page.tsx`: dynamic-import `@/lib/firebase/messaging` inside the click handler that calls `pauseBrowserPush` (pattern: `push-permission-init.tsx:114`).

**Verify**: `git grep -n "firebase/messaging" -- "components/notifications/device-notification-settings.tsx" "app/(student)/settings/notifications/browser/page.tsx"` → no static import remains (dynamic `import()` inside handler is expected in the page). `bun run typecheck` → exit 0.

### Step 5: Scope KaTeX CSS to math surfaces

1. Remove `import "katex/dist/katex.min.css"` from `app/layout.tsx:3`.
2. Find every component/layout that renders KaTeX output (`git grep -ln "katex\|MathText" -- components app | head -50`, then inspect): ensure each surface imports the CSS. Candidates per recon: course/discussion/math layouts and the already-importing `scientific-input.tsx` / `zyra-composer-input.tsx` (leave those two). Add the import at the shared component level (e.g. inside `MathText`'s module) rather than per-page, so no surface can forget it — verify `MathText` is a client component where a CSS import is legal; if it is used from server components, put the import in the nearest client boundary instead and say where.
3. Check discussion and Zyra composer surfaces render formulas unstyled-free in the visual run.

**Verify**: `grep -n "katex" app/layout.tsx` → no matches. Scoped visual captures: a course article page with math, a discussion with math, and `/` (marketing) — formulas styled on the first two, no KaTeX CSS requested on `/` (check network in the Playwright run or `git grep` the built CSS reference — simplest: assert via the visual spec's request log if available, else state the grep evidence).

### Step 6: Build and compare

**Verify**: `bun run build` → exit 0. Record bundle summary output before (Step 0: run build once on the base commit if time permits — otherwise state that no before-measurement exists) and after. Do not claim byte savings you did not measure.

## Test plan

- No new unit tests expected; behavior is load-timing only. Existing relevant suites must pass: `bun test tests/contracts/` files touching transitions/landing if any (`git grep -ln "getLayoutGroup\|getTransitionConfig\|PageTransition" -- tests` first).
- Visual evidence per AGENTS.md is the gate: scoped Playwright captures at 380×844 and 1536×864 for `/`, tutor analytics, admin analytics, notifications settings, and one math-bearing course page; open every screenshot; zero console errors attributable to the change; no CLS from fallbacks.
- Verification: commands above + screenshot inspection recorded in handoff.

## Done criteria

- [ ] `bun run typecheck`, `bun run lint`, `bun run build` exit 0
- [ ] `motion/react` absent from `app/template.tsx` and `components/ui/page-transition.tsx` import graphs (grep evidence)
- [ ] Landing demos dynamic-imported with height-preserving fallbacks; hero decision documented
- [ ] Recharts no longer statically imported by tutor/admin analytics clients
- [ ] Pause helpers importable without pulling `firebase/messaging`
- [ ] KaTeX CSS absent from root layout, present on all math surfaces (grep + visual evidence)
- [ ] Visual captures inspected at both viewports; no files outside scope modified (`git status`)
- [ ] `advisor-plans/README.md` status row updated

## STOP conditions

Stop and report back (do not improvise) if:

- The code at the cited locations doesn't match the excerpts (drift since `ca994d395`).
- Deferring the template overlay causes a visible flash-of-untransitioned content on cross-group navigation in the visual check (timing regression — report, do not paper over with delays).
- A KaTeX surface is found that has no client boundary where the CSS import is legal.
- `next/dynamic` with `ssr: false` is proposed inside a Server Component (not allowed) — the wrapper must be a client component; if restructuring exceeds the listed files, STOP.

## Maintenance notes

- Reviewer: check each `dynamic()` fallback's height against the real component (CLS is the failure mode), and that `data-page-transition` attributes survived (tests/e2e may select on them).
- The audit's PERFORMANCE-05 (defer root-layout runtimes on static pages) and PERFORMANCE-06 (responsive/lazy images) remain in the backlog — they need bundle measurement and media-fallback care respectively; do not fold them into a review of this plan.
- If `motion` usage later shrinks to only these wrappers, re-evaluate replacing motion with CSS entirely and dropping the dependency (separate decision).
