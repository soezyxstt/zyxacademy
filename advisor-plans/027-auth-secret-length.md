# Plan 027: Require strong BETTER_AUTH_SECRET outside local dev (finder P2-7)

> Primary maintains advisor README; do not edit it. NEVER print secret values or lengths of real deployed secrets. Length checks on deployed envs are operator-only; this plan changes code validation only, no env access.

## Why (finder verified)
`lib/env.ts:22` requires only min(1). `lib/auth-secret.ts:3,24-28` stretches <32 char values with one SHA-256 over public constant salt (no iteration hardness): short passphrase = offline-brute-forceable from captured signed cookie. No effect if deployed secrets follow documented 32+ guidance (`docs/DEVELOPMENT.md:78`); deployment state unverified.

## Scope
In: `lib/env.ts` BETTER_AUTH_SECRET validation, `lib/auth-secret.ts` (only if needed), env/auth tests.
Out: rotating any real secret (operator action, forces re-login), changing session/cookie formats for already-strong secrets.

## Steps
1. Read lib/env.ts structure (how environment/NODE_ENV known at validation) and auth-secret usage/tests. Add refinement: outside local development (production-like env signals already used in file, e.g. NODE_ENV=production or ZYX_ENVIRONMENT staging/production if file uses it), require length >=32. Local/test keep permissive ONLY if existing tests/dev flow rely on short fixture secrets; prefer fixture secrets updated to 32+ chars in tests over exempting test env broadly. Report chosen trigger precisely.
2. If `validate` runs at build time in CI with placeholder secrets, ensure CI fixtures satisfy rule (update test fixtures to 32+ dummy strings, never real values).
3. Keep stretch fallback behavior for legacy short values in local dev only; do not break existing sessions when secret already >=32 (stretch path unchanged for them per current code: verify).

## Verify
typecheck/lint exit 0; env tests: short secret rejected in prod-like env, accepted locally per rule, 32+ accepted everywhere. STOP if env validation timing (build vs runtime) makes rule break builds with unset secret (then scope rule to runtime validation point and report).
