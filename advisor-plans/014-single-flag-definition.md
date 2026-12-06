# Plan 014: One definition of FEATURE_LIVE enabled (5-04)

> Executor: follow step by step, honor STOP conditions. Primary maintains `advisor-plans/README.md`; do not edit it.

## Why
`lib/feature-flags.ts` has the only approved flag `FEATURE_LIVE` (line 47). `isFeatureFlagActive` (lines 51-55) accepts trimmed case-insensitive "1" or "true" but has ZERO production callers (only `tests/contracts/feature-flags.test.ts`). Every prod site hand-rolls `env.FEATURE_LIVE === "1"` (~15 sites: student layouts, offline page, native learning routes, live control/sessions/join, demo pages, navigation header, `lib/student/native-course-data.ts`, `lib/native/academic/tutor-support-services.ts`), and `getAllFeatureFlagsStatus` uses `rawValue === "1"` (line 62). Two definitions of "enabled". AGENTS.md: do not add flags; exactly one flag exists.

## Decision (behavior-preserving)
Adopt strict definition matching ALL current prod behavior: enabled iff value is exactly `"1"`. Redefine `isFeatureFlagActive(value)` to `return value === "1"`, migrate every prod site (including `process.env.FEATURE_LIVE` checks like `app/api/live/[sessionId]/control/route.ts:28`, `app/api/live/sessions/route.ts:31`, and `!== "1"` negations) to the helper, keep `getAllFeatureFlagsStatus` using the helper. This changes acceptance of "true" from helper-true to false, but prod sites already treat "true" as disabled today, so runtime behavior is IDENTICAL for every input. Do not widen to "true" (that would change gating).

## Scope
In: `lib/feature-flags.ts`, prod sites listed by your own grep for `FEATURE_LIVE`, `tests/contracts/feature-flags.test.ts`.
Out: adding flags, changing `lib/env.ts` schema (keep `z.string().optional()`), docs claims corrected in plan 016.

## Steps
1. Grep all `FEATURE_LIVE` in app/lib/components/jobs/workers; list sites.
2. Redefine helper; migrate sites mechanically (`env.FEATURE_LIVE === "1"` -> `isFeatureFlagActive(env.FEATURE_LIVE)`; `!== "1"` -> `!isFeatureFlagActive(...)`; dual env||process checks keep both operands through helper). Watch import cycles: feature-flags.ts imports nothing, safe.
3. Update test: "1" true; "true"/"TRUE"/" 1 "/"0"/""/undefined false. Status test asserts enabled matches helper.
4. MCP review: grep MCP for FEATURE_LIVE gating; record.

## Verify
typecheck/lint exit 0; feature-flags test passes; grep shows no remaining `FEATURE_LIVE === "1"` / `!== "1"` outside helper+env schema. STOP if any site relies on "true" acceptance (prove with grep in docs/deploy configs; do not widen silently).
