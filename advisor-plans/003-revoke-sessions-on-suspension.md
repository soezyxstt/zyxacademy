# Plan 003: Revoke existing sessions when an account is suspended

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `advisor-plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat ca994d395..HEAD -- lib/admin/user-status.ts lib/auth/authorization.ts app/api/admin/ops/route.ts`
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

Suspending a user updates `pengguna.status` and records an offline invalidation, but never deletes the user's existing Better Auth session rows. Suspension is only enforced when creating or switching sessions. Meanwhile, roughly 30 admin route files under `app/api/admin/**` authorize on the legacy `session.user.role` field alone, bypassing `hasPeran` — the guard that filters on active identity status. A suspended admin therefore keeps a fully working admin session and can keep calling every role-only admin endpoint (ops metrics, uploads, analytics); suspended students/tutors likewise retain access to non-course endpoints that check only session possession. Course-content routes are less exposed because `resolveCourseAccess` re-checks identity status internally.

## Current state

- `lib/admin/user-status.ts:51-59` — `updateAdminUserStatus` (run inside the caller's transaction):

```ts
export async function updateAdminUserStatus(tx, target, actorId, status) {
  assertAdminUserStatusChange(actorId, target.id, status);
  const updatedAt = new Date(Math.max(Date.now(), (target.updatedAt?.getTime() ?? 0) + 1));
  if (target.updatedAt) {
    await tx.update(pengguna).set({ status, updatedAt }).where(eq(pengguna.id, target.id));
  } else if (!(await createLegacyIdentity(tx, target.id, { status, updatedAt }))) throw new Error("USER_IDENTITY_UNAVAILABLE");
  await recordOfflineChange(tx, { kind: "access", userId: target.id, action: "invalidate" });
  return adminUserStatusRevision(target.id, status, updatedAt);
}
```

  Note `session` is already imported (line 3) and used read-only at lines 31–33 (`assertWebUserStatusActor`). Lock order is defined by `lockAdminUserStatusActors` (lines 16–21, sorted user ids, `FOR UPDATE`) — any new write inside the transaction must respect it.
- `lib/auth/account-switch-plugin.ts:53-57,107` — suspension enforced at session create/switch only (per recon; verify before editing anything there).
- `lib/auth/authorization.ts:43-50` — `hasPeran`, the status-aware guard (per recon; read it before Step 2).
- Example role-only routes: `app/api/admin/ops/route.ts:6-10`, `app/api/admin/zyra/ops/route.ts:9-10`. Recon counted ~30 files under `app/api/admin/**` with the `session.user.role` pattern.

Repo conventions from AGENTS.md: admin mutations go through existing server actions/services (do not add a parallel admin path); `recordOfflineChange` invalidation already exists in this function — keep it. Identity status lives on `pengguna.status` (`"suspended"` vs active), mirrored by `adminUserStatusRevision` (lines 12–14). Self-suspension is already guarded (`assertAdminUserStatusChange`, line 47, throws `SELF_SUSPENSION`).

## Commands you will need

| Purpose | Command | Expected on success |
|---|---|---|
| Bun version | `bun --version` | `1.4.5` |
| Typecheck | `bun run typecheck` | exit 0 |
| Lint | `bun run lint` | exit 0 |
| Tests | `bun test tests/contracts/<user-status or auth test files you find>` | all pass |

## Scope

**In scope** (the only files you should modify):
- `lib/admin/user-status.ts` — delete the target's session rows on suspension, inside the same transaction
- Admin routes you migrate in Step 2 (each is a small guard swap; list every file you touch in the commit/PR description)
- Tests covering user status / admin authorization (extend the nearest existing file)
- `advisor-plans/README.md` (status row only)

**Out of scope** (do NOT touch, even though they look related):
- `lib/auth/account-switch-plugin.ts` session create/switch enforcement — it is correct as a second layer; do not weaken or remove it.
- Student/tutor non-course endpoints that check session possession (e.g. `app/api/notifications/read/route.ts`, `app/api/student/interventions/[id]/dismiss/route.ts`) — note them in your report as follow-ups; changing their auth model is a product decision beyond this plan. (Session deletion in Step 1 protects them anyway once sessions are gone.)
- Schema changes — `session` rows already exist; no migration in this plan.
- The MCP admin surface (`lib/admin-mcp/**`) — it has its own scope checks; do not refactor it here.

## Git workflow

- Branch: `advisor/003-revoke-sessions-on-suspension`
- Commit style: conventional commits, e.g. `fix(auth): revoke sessions when an admin suspends a user`. Separate commit for Step 1 vs Step 2 if convenient.
- Do NOT push or open a PR unless the operator instructed it. Do NOT run this against staging/production data; tests must use the existing test DB helpers.

## Steps

### Step 1: Delete the target's sessions inside the suspension transaction

In `updateAdminUserStatus`, when `status === "suspended"`, delete all `session` rows for the target user within the same `tx`, before returning the revision. Use the already-imported `session` table: `await tx.delete(session).where(eq(session.userId, target.id))`. Do this only in the suspended branch, after the status update and offline invalidation, so the existing lock order (user row locks acquired by `lockAdminUserStatusActors`/`lockAdminUserStatus`) is unchanged. Reactivation (`status` back to active) must NOT resurrect anything — it only updates status as today; the user signs in again.

**Verify**: `bun run typecheck` → exit 0. `git grep -n "delete(session)" -- lib/admin/user-status.ts` → exactly one match inside the suspended path.

### Step 2: Migrate role-only admin routes to the status-aware guard

1. Read `hasPeran` in `lib/auth/authorization.ts` (lines 43–50) and one already-migrated caller to learn the exact usage pattern; mirror it.
2. Find every role-only site: `git grep -ln "user.role" -- app/api/admin` then inspect each hit. For each route whose check is only `session.user.role === "admin"` (or equivalent), replace it with the `hasPeran`-based guard without changing the route's response shape or status codes for authorized callers.
3. Keep a list of files changed. If a route genuinely cannot use `hasPeran` (e.g. it has no identity context), STOP and report that file rather than inventing a guard.

**Verify**: `git grep -ln "user.role" -- app/api/admin` → returns only files you explicitly reported as exceptions (aim: none, or a short named list). `bun run typecheck` → exit 0.

### Step 3: Exempt sign-out and account recovery explicitly

Confirm by reading the sign-out and account-switch paths that a suspended identity (whose sessions are now deleted) can still reach a usable saved account / sign-out. Session deletion means the cookie no longer resolves; verify there is no flow that requires a live session merely to sign out or switch back to another saved account. If such a flow exists and breaks, STOP — the exemption design is a decision for the reviewer, not an improvisation.

**Verify**: name the files you read and the conclusion in your handoff.

## Test plan

- Find the existing tests for user status / admin authz first (`git grep -ln "updateAdminUserStatus\|user-status" -- tests`) and extend the nearest one. Cases to cover:
  1. Suspending a user deletes that user's session rows (and only that user's) in the same transaction.
  2. Reactivating a user does not recreate sessions and does not error.
  3. Self-suspension still throws `SELF_SUSPENSION` and deletes nothing.
  4. A migrated admin route rejects a suspended admin's formerly-valid session (401/403 per the route's existing convention) and still serves an active admin.
- Model DB setup on the existing file's helpers (136+ contract files use `createPostgresTestDb` per recon — reuse it, do not add a new harness).
- Verification: `bun test <extended file>` → all pass (including new cases).

## Done criteria

- [ ] `bun run typecheck` and `bun run lint` exit 0
- [ ] Extended/extant user-status tests pass, including the four new cases above
- [ ] `git grep -ln "user.role" -- app/api/admin` returns no unreported files
- [ ] No files outside the in-scope list are modified (`git status`)
- [ ] `advisor-plans/README.md` status row updated

## STOP conditions

Stop and report back (do not improvise) if:

- The code at the cited locations doesn't match the excerpts (drift since `ca994d395`).
- Deleting sessions would require a schema change or a lock-order change to avoid deadlocks with `lockAdminUserStatusActors`.
- A role-only admin route cannot adopt `hasPeran` without changing its public response shape.
- Step 3 finds a sign-out/recovery flow that breaks when sessions are deleted.

## Maintenance notes

- Reviewer: scrutinize that session deletion happens inside the same transaction as the status update (not as a best-effort follow-up call), and that reactivation semantics were not changed.
- Follow-up (deliberately deferred): migrate the student/tutor session-possession-only endpoints to status-aware checks; consider a periodic/status-aware check in the auth session hook as defense in depth.
- If multi-session device cookies exist for the target user, confirm they die with the session rows (they key off session ids per `lib/auth/account-switch-plugin.ts` recon) — call it out in the PR description either way.
