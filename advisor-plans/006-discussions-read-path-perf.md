# Plan 006: Take channel provisioning off the discussion read path and compute count versions once

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `advisor-plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat ca994d395..HEAD -- lib/discussions/service.ts lib/discussions/access.ts lib/discussions/counts-query.ts lib/discussions/actions.ts docs/discussions.md`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P2
- **Effort**: M
- **Risk**: MED
- **Depends on**: none
- **Category**: perf
- **Planned at**: commit `ca994d395`, 2026-12-05

## Why this matters

Two hot discussion paths pay costs unrelated to the data they return. (1) `listChannelMetadata` with no channel filter calls `ensureVisibleChannels` on EVERY read: it loads all active `mataKuliah` ids, all `courses` ids, `select()`s every global/course channel row (all columns), resolves entitlements for the entire catalog via `resolveDiscussionCourses`, then does sequential per-row UPDATEs to repair aliases — and `getAccessibleDiscussionChannels` immediately re-resolves the same entitlements. Provisioning is a write-side concern hiding inside a read. (2) `getDiscussionCounts` clients poll every 120s (`lib/discussions/counts-query.ts:17`); each call computes the expensive visibility/entitlement `version()` twice (before and after the count query, up to 3 attempts on revision churn), even though only the final aggregation is cached. The expensive component runs at least twice per poll per open client.

## Current state

- `lib/discussions/service.ts:129-176` — `ensureVisibleChannels(actor)`: three parallel full-catalog selects (lines 131–135, note bare `db.select()` on `discussionChannels` at line 134), `resolveDiscussionCourses(actor, ids)` for the whole catalog (line 140), an O(n²) `existing.some(...)` scan per row (lines 151–152), sequential per-row UPDATEs (lines 154–157), then batched inserts of missing channels (line 174).
- `lib/discussions/service.ts:205-209` — call site on the read path:

```ts
export async function listChannelMetadata(actorId: string, channelIds?: string[]) {
  const actor = await getDiscussionActor(actorId);
  if (channelIds !== undefined && (...)) throw invalid();
  if (channelIds === undefined) await ensureVisibleChannels(actor);
  const allowed = await getAccessibleDiscussionChannels(actor.id, channelIds === undefined ? {} : { channelIds });
```

  Also called from first-page `listChannelPage` (per recon, `service.ts:283`) — verify. Callers: server actions `lib/discussions/actions.ts:48-50`, native community route.
- `lib/discussions/service.ts:330-392` — `getDiscussionCounts`. `version()` (lines 337–363) does visibility/entitlement resolution, a candidate-channel select, `getAccessibleDiscussionChannels` per 500-id chunk (lines 346–348), a reads select, and hashing. It is invoked at line 365 (`before`) and again at line 387 (`if ((await version()).key !== before.key) continue;`) inside a 3-attempt loop (line 364). `getDiscussionActor` alone is invoked at lines 335, 342, 349 plus once per chunk inside `getAccessibleDiscussionChannels` (`lib/discussions/access.ts:182-189`).
- `lib/discussions/access.ts:186-189` — `getAccessibleDiscussionChannels` re-runs actor lookup + entitlement resolution per chunk.
- The counts cache (`getCachedDiscussionCounts`/`cacheDiscussionCounts`, service.ts lines 366/388) only saves the final aggregation query — the version computation it keys on is the expensive part and is never cached.

Repo conventions: discussions contract is `docs/discussions.md` (bilingual scoped Q&A, single-dispatch `@Zyra` cooldowns — do not change behavior, only where/when provisioning runs). AGENTS.md discussion case study: status presentation (open/answered/resolved), composer, and retry semantics are settled — this plan must not alter visible behavior, only move provisioning off reads and dedupe version computation. Keep the revision-race guarantee of `getDiscussionCounts` (the double-check exists so a result computed against a stale revision is not returned/cached); replace the second full computation with a cheaper revalidation, do not delete the check.

## Commands you will need

| Purpose | Command | Expected on success |
|---|---|---|
| Bun version | `bun --version` | `1.4.5` |
| Typecheck | `bun run typecheck` | exit 0 |
| Lint | `bun run lint` | exit 0 |
| Discussion tests | `bun test tests/discussions/` | all pass |
| Visual (scoped, if UI touched — it should not be) | `bunx playwright test --config=playwright.config.ts tests/visual/discussions.spec.ts` | pass |

## Scope

**In scope** (the only files you should modify):
- `lib/discussions/service.ts` — provisioning call sites, `version()` reuse/revalidation
- `lib/discussions/access.ts` — only if a chunk-level actor/entitlement reuse requires it (minimal, semantics-preserving)
- Tests under `tests/discussions/` (extend nearest existing file)
- `docs/discussions.md` — only if provisioning timing is described there and becomes inaccurate (one-line factual edit; update `docs/README.md` status only if required by AGENTS.md docs rule — the doc stays ACTIVE)
- `advisor-plans/README.md` (status row only)

**Out of scope** (do NOT touch, even though they look related):
- Channel/thread/message schema or the alias-repair semantics themselves — the repair logic moves/scopes, its rules do not change.
- `resolveDiscussionCourses` entitlement rules.
- The polling interval/client (`counts-query.ts` 120s) — server cost is the problem, not poll frequency.
- UI components (`components/discussions/**`) — no presentation change in this plan.
- `getDiscussionCandidateUserIds` (`access.ts:333-344`, per-user enumeration with no in-repo caller found) — separate backlog item; do not delete or rewrite it here.

## Git workflow

- Branch: `advisor/006-discussions-read-path-perf`
- Commit style: conventional commits, e.g. `perf(discussions): provision channels off the list read path`. One commit per step preferred.
- Do NOT push or open a PR unless the operator instructed it.

## Steps

### Step 1: Scope provisioning to the actor and move it off unscoped reads

1. Read `ensureVisibleChannels` fully (lines 129–176) and `resolveDiscussionCourses`. Restrict the catalog inputs to courses the actor can actually see: replace the all-`mataKuliah` + all-`courses` id loads (lines 132–133) and the unfiltered `discussionChannels` select (line 134) with queries scoped by the actor's enrollments/entitlements (the same source `resolveDiscussionCourses` already consults — find its enrollment query and reuse its shape; do not invent a second entitlement path).
2. Remove the `ensureVisibleChannels` call from `listChannelMetadata`'s unscoped branch (line 208) and from `listChannelPage` first-page if present (verify line 283). Replace with provisioning at the existing write/enrollment moments instead: find where enrollment/course-publish or first-access already runs (search callers of `ensureDiscussionTeamChannel`'s siblings and enrollment writes in `lib/groups/`/`lib/student/`); if no such hook exists for course channels, keep ONE scoped provisioning call but move it behind an explicit cheap check: only run the repair/insert path when the scoped visible set != existing channels for that actor's courses (compare counts/ids first with the scoped queries from sub-step 1).
3. Project only needed columns in the channels select (id/kind/courseId/legacyCourseId/requesterId/title) instead of bare `select()`.

**Verify**: `git grep -n "ensureVisibleChannels" -- lib/discussions` → zero call sites in `listChannelMetadata`/`listChannelPage` (definition may remain if Step 1.2 kept a scoped variant — rename it to reflect scoping, e.g. `ensureVisibleChannelsForActor`). `bun run typecheck` → exit 0. `bun test tests/discussions/` → all pass.

### Step 2: Compute the counts version once, revalidate cheaply

In `getDiscussionCounts` (service.ts lines 364–390): keep the first `version()` computation. Replace the second full `version()` at line 387 with a cheap revision probe: re-query only the revision inputs the key is built from — authorized channels' `countRevision` max/set and the actor's read revisions (`discussionChannelPreferences.readRevision`, as selected at lines 352–354) — for the SAME authorized channel id set captured by the first computation, then rebuild the hash from those values and compare. Also hoist the repeated `getDiscussionActor(actorId)` calls (lines 335, 342, 349) to one resolution per `getDiscussionCounts` call, passing the actor through `version()` instead of re-fetching; the role-change guard at line 349 must be preserved semantically (if you cannot preserve it with one resolution, keep that single re-check but drop the others).

**Verify**: `bun test tests/discussions/` → all pass, including any existing counts/cache tests. `grep -n "await version()" lib/discussions/service.ts` → the full `version()` is invoked once per attempt (the cheap probe is a different function).

### Step 3: Characterization check before/after

Before merging, run the discussion suites on the base commit and on your branch and diff results (same pass/fail set). If the repo has a counts-specific test (`git grep -ln "getDiscussionCounts" -- tests`), it must pass unchanged — its expectations are the parity contract.

**Verify**: record both runs' outputs in the handoff.

## Test plan

- Extend the nearest existing file under `tests/discussions/` (recon: 33 files there). Cases:
  1. Unscoped `listChannelMetadata` returns the same channels as before for a fixture actor, without issuing catalog-wide selects (assert via the test DB's query log if the harness exposes one; otherwise assert result parity + that no new channel rows appear from a pure read after the fixture is provisioned).
  2. A newly entitled course channel still gets provisioned on the chosen write path (enrollment/first-access), proven by listing channels after enrollment in the fixture.
  3. `getDiscussionCounts`: concurrent revision bump between version computation and count query still triggers the retry path (simulate by mutating `countRevision` mid-call if the harness allows; if not possible, assert cache key equality/inequality behavior on static fixtures and say so).
  4. Counts result parity on fixtures (global/course scopes, totals, per-channel map when `channelIds` passed).
- Model setup on the existing discussion test helpers; do not add a new harness.
- Verification: `bun test tests/discussions/` → all pass on both base and branch (Step 3).

## Done criteria

- [ ] `bun run typecheck`, `bun run lint`, `bun test tests/discussions/` exit 0
- [ ] No unscoped `ensureVisibleChannels` call remains in `listChannelMetadata`/`listChannelPage`
- [ ] `version()` full computation runs once per attempt in `getDiscussionCounts`; cheap probe preserves the stale-revision guard
- [ ] Fixture parity: channel lists and counts identical before/after (Step 3 evidence in handoff)
- [ ] No files outside the in-scope list modified (`git status`)
- [ ] `advisor-plans/README.md` status row updated

## STOP conditions

Stop and report back (do not improvise) if:

- The code at the cited locations doesn't match the excerpts (drift since `ca994d395`).
- No write-side hook exists for channel provisioning and the scoped-check variant (Step 1.2) cannot be made read-cheap — the timing decision then belongs to the reviewer.
- Preserving the revision-race guarantee requires the second full `version()` in some case you can demonstrate (name the case; do not just keep the slow path silently).
- Scoping provisioning changes which channels any actor sees in fixture parity tests.

## Maintenance notes

- Reviewer: the subtle points are (a) alias repair must still happen exactly when both aliases are visible to the actor — scoping must not skip a repair the old code performed for that actor; (b) the cheap probe must include read revisions, not just `countRevision`, or cache keys go stale when a user marks threads read.
- Follow-up candidates (backlog): batch `getDiscussionActor` inside `getAccessibleDiscussionChannels` chunks (`access.ts:182-189`); resolve or delete `getDiscussionCandidateUserIds` (`access.ts:333-344`, LOW confidence — no caller found, may be externally invoked).
- MCP impact: discussions actions are not MCP tools per recon (`docs/operations/admin-mcp.md` catalog); record the check (`git grep -ln "listChannelMetadata\|getDiscussionCounts" -- lib/*mcp*`) in the handoff even if negative.
