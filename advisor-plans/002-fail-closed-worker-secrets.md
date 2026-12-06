# Plan 002: Make worker shared-secret checks fail closed

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `advisor-plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat ca994d395..HEAD -- workers/neon-background/pdf-rpc.ts workers/neon-background/env.ts workers/vector-api/index.ts workers/diktat-renderer/src/index.ts`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P1
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none
- **Category**: security
- **Planned at**: commit `ca994d395`, 2026-12-05

## Why this matters

Three workers authenticate internal callers with a shared secret, and all three fail open or compare against a possibly-undefined secret. In `workers/neon-background/pdf-rpc.ts`, `verifyAuth` returns `true` when `COMPUTE_SERVICE_SECRET` is unset — the guarded handlers then read any storage key ending in `.pdf` and return page text/images, bypassing the storage proxy's per-class authorization entirely. In `workers/vector-api` and `workers/diktat-renderer`, the check compares the Authorization header against `` `Bearer ${env.SHARED_SECRET}` ``; if the secret is unset at runtime, the expected value is the literal string `"Bearer undefined"`, which any caller can send. Deploy scripts currently set these secrets, so this is config-dependent — but neither the env schema nor startup validation enforces that precondition, so one missed secret during a deploy silently opens the endpoints.

## Current state

- `workers/neon-background/pdf-rpc.ts:16-22` — the fail-open check:

```ts
function verifyAuth(c: Context): boolean {
  const secret = process.env.COMPUTE_SERVICE_SECRET;
  if (!secret) return true;
  const authHeader = c.req.header("Authorization");
  if (!authHeader) return false;
  return authHeader === `Bearer ${secret}`;
}
```

  The guarded routes in this file include PDF page reading (any `*.pdf` storage key, lines 42–61) and stored-original download; they use the storage layer directly, skipping the storage proxy's authorization (`app/api/storage/file/[...key]/route.ts`).
- `workers/neon-background/env.ts:90` — `COMPUTE_SERVICE_SECRET: optionalString`; `validateWorkerEnv` (lines 103–111) is called at startup from `workers/neon-background/app.ts:8` and only fails on schema shape, never on a missing secret.
- `workers/vector-api/index.ts:292` — `if (!auth || auth !== \`Bearer ${env.SHARED_SECRET}\`)` (secret typed as `string` at line 45, but a missing runtime env var yields `undefined`).
- `workers/diktat-renderer/src/index.ts:82` — same pattern (secret declared line 29).
- Established correct pattern in-repo: `workers/fly-browser/server.mjs:79` and `workers/python-runtime/index.mjs:35` use `timingSafeEqual` with a length check from `node:crypto`. Match that shape.

Repo conventions: workers are Hono apps deployed via the `prod:*-deploy` / `staging:*-deploy` scripts in root `package.json`. Never reproduce secret values in code, logs, or commits — reference env var names only. AGENTS.md: these workers are part of the queue/compute adapter boundary; do not change queue routing in this plan.

## Commands you will need

| Purpose | Command | Expected on success |
|---|---|---|
| Bun version | `bun --version` | `1.4.5` |
| Typecheck (web) | `bun run typecheck` | exit 0 |
| Lint | `bun run lint` | exit 0 |
| Worker tests (if present) | `bun test workers/` | all pass (note: may run zero files; record the result) |

## Scope

**In scope** (the only files you should modify):
- `workers/neon-background/pdf-rpc.ts` — `verifyAuth`
- `workers/neon-background/env.ts` — require the secret outside test/dev
- `workers/vector-api/index.ts` — auth comparison near line 292
- `workers/diktat-renderer/src/index.ts` — auth comparison near line 82
- `advisor-plans/README.md` (status row only)

**Out of scope** (do NOT touch, even though they look related):
- `workers/neon-background/queue-routes.ts` — authorizes via Google ID token (`authorize`, lines 16–25), a different mechanism; leave it.
- `workers/fly-browser/**` and `workers/python-runtime/**` — already use `timingSafeEqual` correctly.
- Deploy scripts and wrangler configs — do not change how secrets are provisioned; this plan only changes verification behavior. (Confirming deploy sets the secret is a reviewer task, noted below.)
- Any change to what the authenticated endpoints return.

## Git workflow

- Branch: `advisor/002-fail-closed-worker-secrets`
- Commit style: conventional commits, e.g. `fix(workers): fail closed when shared secret is unset`. One commit per worker is fine.
- Do NOT push or open a PR unless the operator instructed it. Do NOT deploy workers as part of this plan.

## Steps

### Step 1: Fail closed in the Neon background worker

1. In `workers/neon-background/env.ts`, make `COMPUTE_SERVICE_SECRET` required when `NODE_ENV` is not `test`. Minimal approach matching the existing style: keep the schema field, but in `validateWorkerEnv` after the successful parse, throw `INVALID_WORKER_ENV` if `source.NODE_ENV !== "test"` (note the schema defaults NODE_ENV to `"production"`, so read the effective value from the parsed result) and the secret is missing or empty.
2. In `workers/neon-background/pdf-rpc.ts` `verifyAuth`: return `false` when the secret is unset (delete the `if (!secret) return true;` open path). Compare with `timingSafeEqual` from `node:crypto` with the length guard used in `workers/python-runtime/index.mjs:35`: compute both buffers, return false on length mismatch before calling `timingSafeEqual`.

**Verify**: `git grep -n "return true" workers/neon-background/pdf-rpc.ts` → no match in `verifyAuth`. `bun run typecheck` → exit 0.

### Step 3: Fail closed in vector-api and diktat-renderer

In each file, at the cited comparison: first return unauthorized when the configured secret is missing/empty, then compare in constant time (`timingSafeEqual` on Buffers with length check, matching `workers/fly-browser/server.mjs:79`). Preserve each site's existing unauthorized response shape/status exactly — only the guard logic changes.

**Verify**: `git grep -n "Bearer \${env.SHARED_SECRET}" workers/` → no remaining unguarded string comparisons. `bun run lint` → exit 0.

### Step 4: Local smoke of the guard logic

Without deploying: run the worker's existing tests if any (`bun test workers/`), and by inspection confirm that (a) missing secret → unauthorized, (b) wrong secret → unauthorized, (c) correct secret → unchanged behavior. Do not start a production-mode dev server against real storage; if a local run is needed, use the worker's documented staging/test env only.

**Verify**: record the exact command and output in your handoff. If `bun test workers/` runs zero files, say so explicitly instead of claiming coverage.

## Test plan

- Existing worker tests under `workers/` (run whatever exists; do not invent new infrastructure).
- Add or extend a focused unit test only if the worker already has a test harness for `verifyAuth`/env validation: cases = missing secret rejected, empty secret rejected, wrong secret rejected, correct secret accepted, and (for neon-background) `validateWorkerEnv` throws with secret missing outside test env and passes with it set. Model the file on the nearest existing worker test; if none exists, STOP and report instead of creating a harness from scratch.
- Verification: the test command above → all pass.

## Done criteria

- [ ] `bun run typecheck` and `bun run lint` exit 0
- [ ] No `if (!secret) return true` pattern remains in `workers/neon-background/pdf-rpc.ts`
- [ ] Both `SHARED_SECRET` comparisons guard against a missing secret and use constant-time comparison
- [ ] `validateWorkerEnv` fails startup when the secret is absent outside test env
- [ ] No files outside the in-scope list are modified (`git status`); no secret values in the diff
- [ ] `advisor-plans/README.md` status row updated

## STOP conditions

Stop and report back (do not improvise) if:

- The code at the cited locations doesn't match the excerpts (drift since `ca994d395`).
- `validateWorkerEnv` is also called from a context where `NODE_ENV=test` is the norm and requiring the secret would break CI (check callers first: currently `workers/neon-background/app.ts:8`).
- A deploy config or runbook you inspect shows the secret is intentionally unset in some environment that still needs these endpoints (that environment relies on the fail-open behavior; report it, do not silently break or silently keep it).
- The fix appears to require touching an out-of-scope file.

## Maintenance notes

- Reviewer must confirm, per deployed environment (staging/production) and per worker, that `COMPUTE_SERVICE_SECRET` / `SHARED_SECRET` is actually set before deploying this change — after it lands, a missing secret means the worker refuses unauthenticated calls (desired) and may fail startup validation (neon-background). That is the point; coordinate the deploy.
- Local dev: developers running workers without the secret will now get 401s / startup failure. The error should be obvious; if the team wants a documented local-dev exemption, it must be an explicit `NODE_ENV` check added in a follow-up, not a return to fail-open.
- Deferred (separate decisions, not this plan): per-caller credentials instead of one shared secret; the storage-proxy authorization questions for course materials (see advisor-plans backlog, SECURITY-05).
