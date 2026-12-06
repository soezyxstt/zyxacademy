# Plan 004: Harden enrollment-token redemption (capacity race, entropy, storage, throttling)

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `advisor-plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat ca994d395..HEAD -- lib/groups/redeem-token.ts lib/groups/enrollment-token-lifecycle.ts lib/groups/study-group-members.ts db/schema/courses-schedules.ts`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: MED
- **Depends on**: none
- **Category**: security
- **Planned at**: commit `ca994d395`, 2026-12-05

## Why this matters

Enrollment tokens are bearer credentials for paid group seats (`Zyx-XXXXXXXX-{capacity}-{courseIds.length}`, brand/token prefix per AGENTS.md), and the redemption path is weak in four compounding ways. (1) Capacity race: the group row is locked `FOR NO KEY UPDATE` and the token record `FOR SHARE` — neither conflicts with another redemption's identical locks — and the capacity check runs before the only mutual-exclusion primitive, a per-user advisory lock that does not serialize different users. Concurrent redemptions for the last seats all pass the check and overshoot the paid capacity. (2) Entropy: only 4 random bytes (`randomBytes(4)`), with the suffix (capacity 1–1000, course count) adding almost nothing, and tokens valid until semester end. (3) Storage: tokens are stored in plaintext and also embedded in the group name, so one DB or log leak exposes every live token. (4) No attempt throttling or counter at any of the three redemption entry points, so an authenticated attacker can enumerate the 32-bit space across accounts.

## Current state

- `lib/groups/enrollment-token-lifecycle.ts:15-17` — generation:

```ts
export function generateEnrollmentTokenCode(capacity: number, courseCount: number) {
  return `Zyx-${randomBytes(4).toString("hex").toUpperCase()}-${capacity}-${courseCount}`;
}
```

  Issuance (lines 19–43): group name is `` `Kelompok Token ${token}` `` (line 29, leaks the credential into a widely-visible field); token inserted in plaintext (line 39: `tx.insert(enrollmentTokens).values({ id, token, groupId, capacity, expiresAt, ... })`); expiry end of semester (line 25).
- `lib/groups/redeem-token.ts` — redemption transaction (read committed, line 126). The race, verbatim structure: group lock `.for("no key update")` (line 41); token record `.for("share")` (line 51); capacity check `if (!alreadyMember && members.length >= record.capacity)` (lines 54–59); only then the per-user advisory lock `pg_advisory_xact_lock(hashtextextended('group-enrollment:${userId}', 0))` (line 62). Token lookup is plaintext equality (lines 34–35).
- `lib/groups/study-group-members.ts:11-14` — the correct existing lock to reuse, with its lock-ordering precedent:

```ts
/** Serialize member changes and changes to the group's course access terms. */
export async function lockStudyGroupMembership(tx: Transaction, groupId: string) {
  const [group] = await tx.select().from(groups).where(eq(groups.id, groupId)).limit(1).for("update");
  return group ?? null;
}
```

- `db/schema/courses-schedules.ts:236-249` — `enrollmentTokens` pgTable (`enrollment_tokens`, token column, group index). You will add a hash column here plus a generated migration (see Step 3; AGENTS.md: edit `db/schema.ts` sources, run `bun run db:generate`, never hand-edit generated files under `drizzle/` or `drizzle-postgres/`).
- Entry points (do not change their response shapes): `app/api/native/student/courses/route.ts:43-50`, `app/(student)/dashboard/actions.ts:57`, `app/(student)/dashboard/groups/actions.ts:232` (per recon; verify before touching).

Repo conventions: keep the `Zyx-` prefix token shape parseable (already-issued tokens in the wild must keep working until they expire); brand is `Zyx`, never `ZYX`, except literal paths. Date handling goes through `lib/date-utils.ts`. This plan changes a database schema: per AGENTS.md you must verify the exact target environment before any migration is applied, and applying to staging/production needs explicit authorization — generating the migration files is in scope, applying them is not.

## Commands you will need

| Purpose | Command | Expected on success |
|---|---|---|
| Bun version | `bun --version` | `1.4.5` |
| Typecheck | `bun run typecheck` | exit 0 |
| Lint | `bun run lint` | exit 0 |
| Tests | `bun test tests/contracts/<token/group test files you find>` | all pass |
| Migration gen | `bun run db:generate` | new migration files under `drizzle-postgres/` |

## Scope

**In scope** (the only files you should modify):
- `lib/groups/redeem-token.ts` — lock ordering, hash lookup, throttling hook
- `lib/groups/enrollment-token-lifecycle.ts` — entropy, hashed storage, group name
- `lib/groups/study-group-members.ts` — read-only unless a tiny export is needed (prefer no change)
- `db/schema/courses-schedules.ts` — add `token_hash` column (+ unique index); generated migration output from `bun run db:generate`
- Tests for token redemption (extend nearest existing file)
- `advisor-plans/README.md` (status row only)

**Out of scope** (do NOT touch, even though they look related):
- The three redemption entry-point routes' request/response contracts (you may add a throttle call inside the service; do not redesign the endpoints).
- Token issuance UI (`app/(admin)/admin/(academic)/tokens/actions.ts` capacity bounds) beyond what Step 2 requires.
- Any application of migrations to a real database (staging/production). Generate only.
- Backfilling hashes for already-issued tokens as a data migration — Step 3's dual-lookup design makes a backfill unnecessary; do not write one.

## Git workflow

- Branch: `advisor/004-enrollment-token-hardening`
- Commit style: conventional commits, e.g. `fix(groups): serialize token redemption capacity checks`. Land Step 1 (race fix) as its own commit before the storage changes.
- Do NOT push or open a PR unless the operator instructed it. Do NOT run `bun run db:migrate` against any shared environment.

## Steps

### Step 1: Fix the capacity race by taking the group lock before the capacity read

In `redeem-token.ts`, acquire `lockStudyGroupMembership(tx, target.groupId)` (already imported in the lifecycle file from `./study-group-members`; import it here the same way) immediately after the token's `groupId` is known and BEFORE reading members/capacity. Keep the existing lock order used by `addStudyGroupMember`: group lock first, then the per-user advisory lock (line 62) — this ordering is what prevents deadlocks between the two paths. The existing `FOR NO KEY UPDATE` group select (lines 40–42) becomes redundant once the `FOR UPDATE` lock is taken; replace it with the helper call (keep reading `name`/`endDate` from the locked row it returns if convenient, otherwise keep a plain select after the lock).

**Verify**: `bun run typecheck` → exit 0. `grep -n "lockStudyGroupMembership" lib/groups/redeem-token.ts` → one call site before the capacity comparison.

### Step 2: Raise entropy and stop naming groups after tokens

1. In `generateEnrollmentTokenCode`, generate at least 128 bits: `randomBytes(16).toString("hex")` (32 hex chars) in the same `Zyx-<HEX>-<capacity>-<courseCount>` shape, so existing parsers/suffix logic keep working.
2. In `issueEnrollmentTokenWithGroup`, stop embedding the token in the group name: name the group without the credential (e.g. `Kelompok Token` plus a short non-secret suffix such as the first 6 chars of the token id — must not contain token material).

**Verify**: `grep -n "randomBytes(4)" lib/groups/ db/schema/` → no matches. `bun run typecheck` → exit 0.

### Step 3: Store hashes; redeem by hash with a legacy fallback

1. Add a `token_hash` text column to `enrollmentTokens` in `db/schema/courses-schedules.ts` (nullable during transition, unique index). Hash = SHA-256 hex of the token string via `node:crypto` `createHash` — no new dependency.
2. Issuance: store `hash(token)` in `token_hash`. Keep storing the plaintext `token` column populated for now ONLY if an existing read path requires it; first grep every reader of `enrollmentTokens.token` and list them in your handoff. If readers exist beyond redemption, STOP and report — removing plaintext reads everywhere is a larger decision.
3. Redemption: look up by `token_hash = hash(cleanToken)` first; if no row, fall back to the legacy plaintext equality (lines 34–35) so already-issued tokens keep working until expiry. Compare hashes with `timingSafeEqual` where an equality comparison on secrets remains.
4. Run `bun run db:generate` and include the generated migration. Do NOT apply it anywhere.

**Verify**: `bun run typecheck` → exit 0. `git status --short` shows new files only under `drizzle-postgres/` from generation, nothing hand-edited there.

### Step 4: Throttle redemption attempts

First search for an existing rate-limit helper (`git grep -ln "rateLimit\|rate-limit" -- lib app` excluding tests). If one exists, call it from `redeemGroupToken` keyed by user id (and IP if the caller surface passes it) before the token lookup, returning the existing `invalid` error code on excess attempts (do not leak whether the token exists). If no helper exists, STOP and report — do not invent a throttling subsystem inside this plan.

**Verify**: attempts beyond the helper's limit return `invalid` without a DB token lookup (assert via test double if the existing test file has one).

## Test plan

- Extend the nearest existing token/group redemption test file (find via `git grep -ln "redeemGroupToken\|enrollmentToken" -- tests`). Model DB setup on that file's existing helpers. Cases:
  1. Two concurrent redemptions by different users for a capacity-1 group: exactly one succeeds, the other gets `capacityReached`. (This is the regression test for Step 1; if the harness cannot run true concurrency, simulate by interleaving two transactions and say so.)
  2. Newly issued token: meets the length/entropy shape; `enrollmentTokens.token_hash` equals `hash(token)`; group name does not contain the token.
  3. Legacy token (plaintext row, no hash): still redeems successfully via fallback.
  4. Wrong token: `invalid`, and (Step 4) excess attempts are throttled.
  5. Already-member re-redemption behavior unchanged (`alreadyMember` cases already in the file keep passing).
- Verification: `bun test <extended file>` → all pass.

## Done criteria

- [ ] `bun run typecheck`, `bun run lint` exit 0; extended tests pass including the concurrency case
- [ ] Capacity check executes under `lockStudyGroupMembership` (group `FOR UPDATE`) acquired before the member count read
- [ ] `randomBytes(4)` gone; new tokens carry ≥128 bits; group names contain no token material
- [ ] New tokens stored hashed; legacy tokens redeem via fallback; generated migration committed, not applied
- [ ] No files outside the in-scope list modified (`git status`); no secret values in the diff
- [ ] `advisor-plans/README.md` status row updated

## STOP conditions

Stop and report back (do not improvise) if:

- The code at the cited locations doesn't match the excerpts (drift since `ca994d395`).
- Step 3 finds readers of the plaintext token column outside redemption/issuance (list them; the plaintext-removal decision belongs to the reviewer).
- Step 4 finds no existing rate-limit helper.
- `bun run db:generate` produces a diff touching tables other than `enrollment_tokens` (indicates unrelated schema drift — report, do not commit it blindly).
- The concurrency test cannot be made reliable in the existing harness (report the limitation; do not fake it with sleeps).

## Maintenance notes

- Reviewer: verify lock ordering (group `FOR UPDATE` before per-user advisory lock) matches `addStudyGroupMember` exactly — deadlock freedom depends on it.
- After this lands and the migration is applied (separate authorized step), a follow-up can drop the plaintext column and the legacy fallback once all issued tokens pass semester expiry; note the expiry horizon when scheduling that follow-up.
- Tokens remain valid until semester end by product design; shortening validity is a product decision, deliberately not in this plan.
- MCP impact (per AGENTS.md mandatory MCP review): check whether any MCP tool surfaces token issuance/redemption (`git grep -ln "enrollmentToken" -- lib/*mcp* lib/authoring lib/admin-mcp`); if a tool reads/writes tokens, its contract must follow the same hash/lock rules — record the check in the handoff even if the answer is "no MCP surface".
