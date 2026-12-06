# Plan 024: Fail closed on missing live secret (finder P2-4, same family as plan 002)

> Primary maintains advisor README; do not edit it. Execute together with plan 017 in ONE executor/branch (shared callback file). Never em/en dashes/secrets (names only).

## Why (finder verified)
`LIVE_HMAC_SECRET` optional in `lib/env.ts:87`. Callback `app/api/live/callback/route.ts:47-51` compares against empty interpolation, non-constant-time, no FEATURE_LIVE gate (contrast join route:22). Realtime worker interpolates possibly-unset secret (`workers/realtime/src/room.ts:161,202,245`): unset yields publicly knowable expected credential. Callers mirror (`app/api/live/sessions/route.ts:456`, `app/api/live/[sessionId]/control/route.ts:176`). Correct in-repo patterns: `app/api/internal/queue/route.ts:26-29`, plan 002 workers. Caveat from finder: Node header trimming blunts direct callback bypass; center fix on worker interpolation + missing fail-closed everywhere. Deployment presence unverified: operator must confirm secret set per env before deploy (report, do not deploy).

## Scope
In: `app/api/live/callback/route.ts` (auth part only; lease logic is plan 017 same branch), `workers/realtime/src/room.ts`, `app/api/live/sessions/route.ts`, `app/api/live/[sessionId]/control/route.ts`, join route only if same empty-secret pattern found, tests.
Out: realtime protocol, FEATURE_LIVE gating semantics beyond matching join route (callback gate: if FEATURE_LIVE off, sessions cannot exist; use same 404 Disabled shape as join).

## Steps
1. Helper: require non-empty secret; timingSafeEqual behind length check (Node routes) / portable constant-time (realtime worker if CF runtime without node:crypto compat; check its wrangler config first).
2. Callback: unconfigured -> 503 (mirror `lib/live-student-join.ts:14-15`), gated on FEATURE_LIVE like join.
3. Worker: missing secret -> refuse auth (401) for all guarded paths; never interpolate undefined.
4. Callers: skip/fail clearly when secret missing instead of sending "Bearer undefined"/empty.
5. Tests: unset secret + "Bearer undefined"/empty bearer -> rejected; configured wrong -> rejected; correct -> unchanged.

## Verify
typecheck/lint exit 0; worker tests if present. STOP if realtime worker runtime cannot do constant-time compare portably (use TextEncoder portable loop as in plan 002 diktat).
