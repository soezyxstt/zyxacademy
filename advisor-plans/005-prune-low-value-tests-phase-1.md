# Plan 005: Prune low-value tests phase 1 (run archives, source-grep contracts, dead screenshots, expo demotion)

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `advisor-plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat ca994d395..HEAD -- tests/visual/native-parallel tests/contracts scripts/ci/plan.py playwright.config.ts`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P2
- **Effort**: M
- **Risk**: LOW (deletions) / MED (source-grep demotions — see Step 3)
- **Depends on**: none
- **Category**: tests
- **Planned at**: commit `ca994d395`, 2026-12-05

## Why this matters

The suite is large (`tests/` alone is 3,172 tracked files, ~160 MB) but the waste is structural, not vacuous — an audit found zero tautology/assertion-free tests. Four cuts give the same or better signal for materially less cost: (1) committed CI run outputs under `tests/visual/native-parallel/` (~500 files, ~59 MB of `*.tar.xz`) are historical evidence nobody re-runs; the load-bearing baselines in `references/` and `public-pages/` must stay. (2) 102 `expo-*` unit files sit in the default PR gate even though five native workflows state React Native development is paused and are dispatch-only. (3) ~25 contract files are pure source-text greps (`readFileSync` + `toContain` on prod source): they pass when the string sits in a comment, fail on renames, and duplicate typecheck/`i18n:check`/filesystem existence. (4) `page.screenshot()` appears at ~345 call sites in visual specs with **zero** `toHaveScreenshot` comparisons anywhere — PNGs are encoded on the serial Playwright path and discarded (main CI runs no visual job), while the DOM assertions in the same specs carry the actual signal.

## Current state

- `tests/visual/native-parallel/operations/` — run dirs like `android-run-45814961573/` (69 files), `ios-run-45844285297/` (41), plus `academic/device/<hash>/` (83 files); 13 `named-screens.tar.xz` archives ≈59 MB total. Live baselines to KEEP: `operations/references/` (97 files) and `operations/public-pages/`, consumed by `scripts/native-parity/operations/compare.py:46-47`. The web-reference PNGs under `native-parallel/**/web/` (980) are hash-manifest fixtures consumed by specs (e.g. `student/learning-reference.spec.ts:62`) — KEEP.
- `.github/workflows/native-parity.yml:4`, `native-integration-preview.yml:4`, `native-operations.yml:3`, `native-student-evidence.yml:4`, `academic-native-evidence.yml:4` — all state RN development paused, `workflow_dispatch`-only.
- `scripts/ci/plan.py` — default selection. `SCHEDULE_TESTS`/`AUTHORING_TESTS` sets at lines 19–32 show the existing pattern for special-cased test groups; selection logic is around line 240 (verify). `tests/unit/expo-*.test.ts` = 102 files (verified count).
- Example pure-grep contract, `tests/contracts/admin-course-workspace-routes.test.ts:11-17`:

```ts
test("renders Bab at the root without the former tab client", () => {
  const page = source(`${courseRoot}/page.tsx`);
  expect(page).toContain("<ChaptersTab");
  expect(page).not.toContain("CourseDetailClient");
  expect(page).not.toContain("<Tabs");
  expect(existsSync("components/admin/course-detail/course-detail-client.tsx")).toBe(false);
});
```

  Recon heuristic: 37 files / 3,505 lines where ≥60% of expects are `toContain` on read-file content; 69 files / 8,757 lines read prod source. A security-relevant subset encodes real invariants typecheck cannot see (auth guard presence, e.g. `course-access-surfaces.test.ts:16-22`; server-only import absence, e.g. `schedule-calendar-regressions.test.ts:14`).
- Screenshots: `git grep -c "page.screenshot(" -- tests/visual` ≈204 files; `git grep -l "toHaveScreenshot" -- tests/` → 0 files (both verified). The sanctioned capture path to KEEP is `tests/visual/visual-check.spec.ts:129-139` (human-inspection PNGs per AGENTS.md visual protocol).
- Explicit KEEP list (live prod paths, do not cut): `tests/contracts/{bundle-v2,idea-bundle-v2,product-bundle-v2,product-bundle-v5}.test.ts` (bundle read-compat still serves `app/api/materials/interactive-document/*` and `app/api/admin/bundles/idea`), Inngest-named queue cases (`lib/bundle`/`lib/queue` adapter-shaped `inngest.send` mocks are a live boundary), `expo-audio.test.ts` quality notwithstanding its demotion below, discussions Postgres `.cjs` suites.

Repo conventions: `bun test` is the unit/contract runner (`package.json:23`); visual is Playwright with `workers: 1`, `fullyParallel: false` (`playwright.config.ts` — verify). Main CI (`ci.yml`) runs planner-selected Bun tests sharded, 15-min timeout per shard; it does not run Playwright.

## Commands you will need

| Purpose | Command | Expected on success |
|---|---|---|
| Bun version | `bun --version` | `1.4.5` |
| Remaining tests pass | `bun test tests/contracts/admin-course-workspace-routes.test.ts` (only if kept — see Step 3) | all pass |
| Typecheck tests | `bun run typecheck:tests` | exit 0 |
| Visual smoke (scoped) | `bunx playwright test --config=playwright.config.ts tests/visual/visual-check.spec.ts` | pass |
| CI plan dry check | `python3 scripts/ci/plan.py --help` then the invocation CI uses (read `ci.yml` for exact args) | no error; expo files absent from default selection |

## Scope

**In scope** (the only files you should modify):
- Deletions: `tests/visual/native-parallel/operations/*-run-*/`, `tests/visual/native-parallel/academic/device/<hash>/`, their `*.tar.xz` archives, and `ios-smoke-*/` run-output dirs (enumerate exactly before deleting)
- Deletions: the pure-grep contract files you classify in Step 3 (list them in the PR description)
- `scripts/ci/plan.py` — exclude `tests/unit/expo-*.test.ts` from default selection (keep files)
- `tests/visual/*.spec.ts` — remove `page.screenshot()` call sites outside `visual-check.spec.ts`
- `.gitignore` — add `tests/visual/native-parallel/**/*-run-*/` output patterns if not present
- `advisor-plans/README.md` (status row only)

**Out of scope** (do NOT touch, even though they look related):
- `tests/visual/native-parallel/**/references/`, `public-pages/`, and `**/web/` PNG baselines — hash-checked fixtures; deleting breaks specs.
- Bundle-legacy and Inngest-named tests (KEEP list above) — they look dead but cover live compat paths.
- `packages/native-parity/**` code and evidence (separate removal; see backlog DX-01 in `advisor-plans/README.md`).
- Merging the tutor/zyra/admin-ops-ai multi-layer suites (TEST-05/06 in the audit) — real duplication, but a case-level merge is a follow-up plan, not bulk deletion.
- `playwright.config.ts` worker/parallel settings — changing serial execution is a separate decision.

## Git workflow

- Branch: `advisor/005-prune-low-value-tests`
- Commit style: conventional commits, one per step, e.g. `test(visual): stop committing native run archives`, `test(ci): demote expo suites from the default gate`.
- Do NOT push or open a PR unless the operator instructed it.

## Steps

### Step 1: Delete committed run archives (keep baselines)

1. Enumerate candidates: `git ls-files "tests/visual/native-parallel/operations/*-run-*" "tests/visual/native-parallel/academic/device" | Measure-Object` (PowerShell) or `git ls-files ... | wc -l` (bash). Expect ≈500 files.
2. For each candidate dir, confirm a sibling `references/` or `public-pages/` baseline exists and is NOT in the candidate set. If a `*-run-*` dir contains the only copy of a baseline consumed by `scripts/native-parity/operations/compare.py`, STOP for that dir and report it.
3. Delete the candidate dirs (`git rm -r`). Add `.gitignore` patterns so CI run outputs are not re-committed (`*-run-*/` under operations, `*.tar.xz` under native-parallel run dirs). Keep per-run text provenance (`README.md`, `provenance.json`) only if a runbook links it — check `route-evidence.md` links first; when in doubt keep the small text files and delete binaries.

**Verify**: `git ls-files tests/visual/native-parallel/operations/references | Measure-Object` → count unchanged from before Step 1 (record both counts). `git status --short` shows deletions only in candidate paths.

### Step 2: Demote expo-* suites from the default gate (do not delete files)

In `scripts/ci/plan.py`, mirror the `SCHEDULE_TESTS` special-casing (lines 19–26): exclude `tests/unit/expo-*.test.ts` from default PR selection. The files remain and run under the dispatch-only native workflows (`native-integration-preview.yml` etc.) — confirm those workflows select them by path or by directory; if they relied on the planner, add the explicit path there instead and note it.

**Verify**: run the planner the way CI does (read `.github/workflows/ci.yml` for exact invocation) on a change touching `apps/mobile-native` → plan output contains no `tests/unit/expo-` files. `bun test tests/unit/expo-audio.test.ts` still passes when run directly.

### Step 3: Delete pure-grep contracts; demote the security subset to one guard file

1. Classify: `git grep -l "readFileSync" -- tests/contracts` (221 files repo-wide use `readFileSync` in tests incl. other dirs; the pure-grep subset per recon is ~25 files where assertions are ≥60% `toContain` on source text with no imported code under test). For each candidate file, read it fully and assign one verdict:
   - DELETE: asserts only substrings/existence that typecheck (`bun run typecheck`), `bun run i18n:check`, or the filesystem already prove.
   - DEMOTE: encodes a security/architecture invariant typecheck cannot see (auth guard on a route, absence of a server-only import in client code, SQL predicate shape). Collect these assertions into ONE new table-driven file, e.g. `tests/contracts/source-guards.test.ts`, preserving the exact invariant text, and delete the originals.
2. JSON-value assertions (locale string equality) are covered by `bun run i18n:check` — delete those cases without replacement.
3. If a file mixes DELETE and DEMOTE content, keep only the DEMOTE cases moved to the guard file; do not leave a half-grep file behind.

**Verify**: `bun run typecheck:tests` → exit 0 (no dangling imports from deleted files). `bun run i18n:check` → exit 0. `bun test tests/contracts/source-guards.test.ts` (if created) → all pass. `git grep -l "readFileSync" -- tests/contracts | Measure-Object` → count decreased by at least the DELETE+DEMOTE file count.

### Step 4: Strip discarded screenshots from visual specs

Remove `page.screenshot(...)` call sites (and now-unused imports/variables) from every `tests/visual/*.spec.ts` EXCEPT `visual-check.spec.ts`, keeping all DOM assertions byte-identical. If a removed screenshot was paired with a comment explaining a visual-only state, keep the DOM assertion and delete only the capture line. Do not add `toHaveScreenshot` baselines in this plan.

**Verify**: `git grep -c "page.screenshot(" -- tests/visual` → only `visual-check.spec.ts` matches remain. `bunx playwright test --config=playwright.config.ts tests/visual/visual-check.spec.ts` → pass. Pick two other edited specs and run them scoped the same way → pass.

### Step 5: Fixed sleeps (small, same-file opportunistic fix)

Where a just-edited spec uses `waitForTimeout(6500)` for terminal boot (recon: `article-terminal.spec.ts:22`, `playground-terminal.spec.ts:21`), replace with `expect.poll` on the ready locator, following the existing pattern at `composer-viewport.spec.ts:28-31`. Only touch files you already edited in Step 4; do not sweep the whole tree in this plan.

**Verify**: `git grep -n "waitForTimeout(6500)" -- tests/visual` → no matches in edited files; scoped Playwright run of the edited spec passes.

## Test plan

- This plan's verification IS the test plan: after deletions, `bun run typecheck:tests` + `bun run i18n:check` + scoped `bun test` on surviving neighbors + scoped Playwright runs (Step 4) must pass.
- Add no new tests except the possible `source-guards.test.ts` from Step 3, modeled on `tests/contracts/course-access-surfaces.test.ts`'s invariant style.
- Also run `bun test tests/contracts/google-calendar-relay.test.ts` as a smoke check that contract deletion did not damage shared helpers (it is on the KEEP list).

## Done criteria

- [ ] Run-archive dirs and `*.tar.xz` gone from `git ls-files`; `references/`/`public-pages/`/`web/` baseline counts unchanged
- [ ] `tests/unit/expo-*` absent from default planner selection; files still exist and pass when run directly
- [ ] Classified grep-contract files deleted; security invariants preserved in one guard file (or explicitly reported as none found)
- [ ] `page.screenshot(` remains only in `visual-check.spec.ts`
- [ ] `bun run typecheck:tests`, `bun run i18n:check`, scoped Playwright runs pass
- [ ] No files outside the in-scope list modified (`git status`); deletion list enumerated in PR description
- [ ] `advisor-plans/README.md` status row updated

## STOP conditions

Stop and report back (do not improvise) if:

- A `*-run-*` directory turns out to hold the only copy of a baseline that `compare.py` or a spec hashes.
- A "pure-grep" file contains a behavioral assertion (imports and executes prod code) — your classification heuristic is wrong for that file; reclassify and report rather than deleting.
- The expo demotion breaks a dispatch-only workflow's selection (files no longer run anywhere).
- Removing screenshots requires changing a DOM assertion to keep a spec green (that spec was screenshot-only; report it instead of weakening it).

## Maintenance notes

- Expected effect (audit estimate, MED confidence): 8–12% fewer test lines from this phase; wall-clock savings larger than line savings because serial screenshot/sleep costs vanish. Measure with `git ls-files tests | Measure-Object` and a scoped visual run before/after, and record both numbers in the PR.
- Follow-ups deliberately deferred: tutor-cluster merge (≈20k lines across 31 files; keep DB suite for transaction cases, move policy cases to unit), `admin-ops-ai-ui.test.tsx` markup-`toContain` bulk, esbuild-transpile harness consolidation (`people-visibility.test.ts` keeps its PII assertions — only its harness is replaceable), and adding the missing high-value tests (MCP OAuth token endpoint, `app/api/pricing/route.ts`, `lib/queue/cloud-tasks.test.ts` into planner selection) using the freed budget.
- Reviewer: diff the deletion list against the KEEP list above before merging; bundle/Inngest-named deletions are the known trap.
