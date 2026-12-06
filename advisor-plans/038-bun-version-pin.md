# Plan 038: One Bun version everywhere (finder P2 drift)

> Primary maintains advisor README; do not edit it. Never em/en dashes/secrets. Run AFTER plan 016 merges (shared DEVELOPMENT.md).

## Why (finder HIGH drift)
package.json pin bun@1.4.5; Dockerfile.cloud-run:2 pins oven/bun:1.3.14 (install only :14, build via node :26); workflows v4-verification.yml:46, deploy-cloud-run-staging.yml:210, deploy-cloud-run-production.yml:110 pin 1.3.14 vs 1.4.5 elsewhere (ci.yml:87). docs/DEVELOPMENT.md:7 claims Bun 1.3.14 "(pinned in package.json)" false. Typecheck uses `bun check` (package.json:19,21-22; check.py:88,95) requiring new Bun (advisor DX-06; finder could not verify 1.3.14 absence offline, treat ≥1.4.5 as required per pin).

## Scope
In: `Dockerfile.cloud-run`, the 3 workflows (version pin lines only), `docs/DEVELOPMENT.md:7` (+ version note near typecheck if 016 left it), optionally `.bun-version` or bunfig enforcement IF repo has precedent (check first; no precedent = report only).
Out: pinning style unification beyond version (DX-07 composite action is plan 018 partial + deferred remainder), DEVELOPMENT ESLint lines (016 owns; coordinate).

## Steps
1. Grep all bun version pins (setup-bun versions, oven/bun tags, packageManager). Bump every 1.3.14 to 1.4.5. Single source ideal (composite action reading packageManager) is DX-07 remainder: note as follow-up, do not build composite here.
2. CI assert: where setup-bun already runs, no change needed beyond pin; do not add new steps unless trivially in same blocks.
3. Docs line 7 correct to 1.4.5 pinned in package.json, bun check requires it.

## Verify
grep proof no 1.3.14 remains; YAML parse; bun --version locally 1.4.5 typecheck still exit 0.
