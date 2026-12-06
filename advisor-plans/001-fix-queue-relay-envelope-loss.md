# Plan 001: Preserve the full event envelope in the internal queue relay

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `advisor-plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat ca994d395..HEAD -- app/api/internal/queue/route.ts lib/queue/cloud-tasks.ts workers/neon-background/queue-routes.ts`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P1
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none
- **Category**: bug
- **Planned at**: commit `ca994d395`, 2026-12-05

## Why this matters

When the compute runtime is Neon (`ZYX_COMPUTE_RUNTIME=neon`), `enqueueTask` relays jobs to the Next app at `/api/internal/queue`. That route validates the full event envelope `{name, id, data, delaySeconds}` and then throws the envelope away, calling `enqueueTask(event.data)`. Downstream, `prepareTask` reads `event.name` (now `undefined`, which still passes its name regex after string coercion to `"undefined"`), builds the task URL `/internal/tasks/undefined`, and the worker rejects it with 404 because no job named `undefined` exists. Every relayed job is misrouted or lost, cron jobs fire immediately instead of at their scheduled time (delaySeconds discarded), and deterministic cron task IDs are replaced with random ones so retries can duplicate jobs.

## Current state

- `app/api/internal/queue/route.ts` — relay endpoint; validates `{name, id, data, delaySeconds}` (lines 6–22), then discards everything except `data` at line 32.
- `lib/queue/cloud-tasks.ts` — `QueueEvent` = `{name, data, id?, delaySeconds?, queue?}` (lines 4–10). `prepareTask` (lines 15–47) builds the task URL from `event.name` (line 37) and the dedup hash from `[event.name, id]` (line 31); name regex at line 17 coerces `undefined` to the string `"undefined"` and passes. The relay caller is at lines 63–76: it runs when `ZYX_COMPUTE_RUNTIME === "neon"` and POSTs `{...event, id: event.id ?? randomUUID()}` (line 70) — the full envelope.
- `workers/neon-background/queue-routes.ts` — `dispatchQueueTask` rejects unknown names: line 30–31, `if (!name || !queueJobs.has(name)) return c.body(null, 404)`. Cron dispatch (lines 58–63) relies on `delaySeconds` and deterministic ids like `cron:${job}:${scheduledAt}`.

Excerpt (`app/api/internal/queue/route.ts:30-33`):

```ts
const event = childEvent.safeParse(await request.json().catch(() => null));
if (!event.success) return new Response(null, { status: 400 });
const id = await enqueueTask(event.data);
return Response.json({ id });
```

Repo conventions: queue work goes through the `lib/queue` adapter only; do not call Cloud Tasks APIs directly from routes. The route already authenticates with `timingSafeEqual` (lines 26–29) — keep that untouched. Note `next.config.ts` ignores build type errors, which is how the `enqueueTask(event.data)` type mismatch (data is `Record<string, unknown>`, not `QueueEvent`) survived; do not rely on the build to catch this class of error.

## Commands you will need

| Purpose | Command | Expected on success |
|---|---|---|
| Bun version | `bun --version` | `1.4.5` (packageManager pin; typecheck needs it) |
| Typecheck | `bun run typecheck` | exit 0 |
| Lint | `bun run lint` | exit 0 |
| Focused test | `bun test tests/contracts/google-calendar-relay.test.ts` | all pass |

## Scope

**In scope** (the only files you should modify):
- `app/api/internal/queue/route.ts` (the one call site)
- `tests/contracts/google-calendar-relay.test.ts` (extend only if a relay assertion is missing — see Test plan)
- `advisor-plans/README.md` (status row only)

**Out of scope** (do NOT touch, even though they look related):
- `lib/queue/cloud-tasks.ts` — `prepareTask`/`enqueueTask` behavior is correct; the bug is the route discarding the envelope.
- `workers/neon-background/queue-routes.ts` — the 404 on unknown job names is correct behavior.
- The `childEvent` zod schema's accepted name list — do not add/remove job names in this plan.

## Git workflow

- Branch: `advisor/001-queue-relay-envelope`
- Commit style: conventional commits, matching recent history, e.g. `fix(queue): preserve full event envelope in internal relay`. One commit is fine.
- Do NOT push or open a PR unless the operator instructed it.

## Steps

### Step 1: Pass the parsed envelope to enqueueTask

In `app/api/internal/queue/route.ts` line 32, replace:

```ts
const id = await enqueueTask(event.data);
```

with:

```ts
const id = await enqueueTask({ name: event.data.name, id: event.data.id, data: event.data.data, delaySeconds: event.data.delaySeconds });
```

(The zod parse result's payload is `event.data` in zod v4 safeParse terms: after `if (!event.success) return ...`, `event.data` is the parsed `{name, id, data, delaySeconds}` object. `enqueueTask` returns the task id; the route's JSON response shape `{id}` must not change.)

**Verify**: `bun run typecheck` → exit 0. `grep -n "enqueueTask(event.data)" app/api/internal/queue/route.ts` → no matches.

### Step 2: Confirm nothing else calls the relay with a bare payload

**Verify**: `git grep -n "api/internal/queue" -- app lib workers jobs` → only the sender in `lib/queue/cloud-tasks.ts` (lines 67–71) and the route itself. If you find another sender that posts a bare payload, STOP (see below) — the route's zod schema correctly rejects it with 400 today.

## Test plan

- Run the existing relay contract test, which per recon already expects relayed names to survive: `bun test tests/contracts/google-calendar-relay.test.ts` → all pass.
- If that file does not assert the task URL name for a relayed event, add one case modeled on its existing cases: post `{name: "google-calendar-sync-cron", id: "x", data: {}}` through the handler path used by the test and assert the enqueued task targets `/internal/tasks/google-calendar-sync-cron`, not `/undefined`. Keep the addition inside the same file/describe.
- Verification: `bun test tests/contracts/google-calendar-relay.test.ts` → all pass including any new case.

## Done criteria

- [ ] `bun run typecheck` exits 0
- [ ] `bun test tests/contracts/google-calendar-relay.test.ts` exits 0
- [ ] `bun run lint` exits 0
- [ ] `grep -rn "enqueueTask(event.data)" app/` returns no matches
- [ ] No files outside the in-scope list are modified (`git status`)
- [ ] `advisor-plans/README.md` status row updated

## STOP conditions

Stop and report back (do not improvise) if:

- The code at the locations in "Current state" doesn't match the excerpts (the codebase has drifted since this plan was written).
- Step 2 finds another sender posting a bare payload to `/api/internal/queue`.
- The relay contract test fails for a reason unrelated to your change (report the failure output verbatim; do not weaken the test).
- You discover the assumption "the Next app receiving the relay does not run with `ZYX_COMPUTE_RUNTIME=neon`" is false in a way that makes `enqueueTask` re-enter the relay branch and loop. (If both sides were neon, the route passing the full envelope would recurse. Check how `resolveQueueProvider` and the env are set in the deployed app before concluding this.)

## Maintenance notes

- The relay route's zod schema is an allowlist of job names; when a new cron/job is added to `lib/queue/cron.ts` or `jobs/`, this list must gain the name or the relay returns 400. Reviewer: check the schema list against `childEvent` consumers whenever jobs are added.
- Longer term, `event.data` here is confusingly named (zod result payload vs event payload). A future rename to `parsed` would prevent recurrence; deliberately out of scope here to keep the fix minimal.
- Deferred: removing `next.config.ts` type-error suppression. It hides exactly this bug class, but fixing it repo-wide is a separate effort.
