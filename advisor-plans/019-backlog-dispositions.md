# Plan 019: Dispositions for backlog items not covered by plans 001-027

This file records, per backlog item in `advisor-plans/README.md`, the disposition after this remediation pass: DONE via a numbered plan, DEFERRED with reason and next step, or DECISION NEEDED from operator (investigate items where evidence is insufficient for behavior change). It is not a code plan; items marked DEFERRED keep their original audit evidence and effort estimates.

## Security / correctness remaining

- SEC-05 (storage proxy public default for unmatched classes, wildcard CORS): DECISION NEEDED. Owner must rule which key classes are intentionally public before flipping defaults. Next step: owner-approved class list, then a code plan. Interim mitigation already in plans 021/022 (quiz branch authorization, nosniff/sandbox headers).
- SEC-06 (no global CSP/frame-ancestors/HSTS): DEFERRED as planned rollout. Next step: report-only CSP first per audit, measure violations in staging, then enforce. Needs staging verification, not a blind code change.
- CORR-04: covered by plan 017. CORR-03: plan 010. CORR-05: plan 011. SEC-04: plans 009 + 022.

## Backend perf remaining (all code-derived, none runtime-measured)

- PERF-04 (mastery-engine full history replay): DEFERRED. MED risk on write semantics; needs characterization tests on recompute outputs before optimizing. Next step: parity test suite, then batching plan.
- PERF-05 (analytics-service load-all + linear rescans): DEFERRED. MED confidence; same parity-first requirement.
- PERF-07 (search DB fallback leading-% ILIKE): DEFERRED. Must verify table size and EXPLAIN on authorized read-only environment first (audit-flagged precondition).
- PERF-08/09 (nightly cohort + weekly reflection/mastery crons scaling): DEFERRED. Output-parity checkable but touches cron/job paths; schedule after plans 006/010 land to avoid queue-surface churn.
- PERF-10 (`getDiscussionCandidateUserIds` per-user checks, no in-repo caller): DECISION NEEDED (investigate). Confirm external invocation with operator; if none, delete in a trivial follow-up. Do not touch until caller question answered.

## Frontend perf remaining

- FE-05 (defer root-layout runtimes on static pages): DEFERRED. Needs production-build bundle measurement first (MED confidence/risk), explicitly separated from plan 007 in that plan.
- FE-06 (raw img / unoptimized next/image sweep): DEFERRED. MED risk; AGENTS.md media fallback behavior must be preserved per site. Needs per-surface plan with visual checks.
- FE-08 (mathjs namespace import tree-shaking): DEFERRED. Needs bundle measurement to prove win; solver API risk MED.
- FE-09/FE-10: covered by plan 018.

## Tests remaining

- TEST-05 (tutor cluster merge, ~20k lines): DEFERRED (L effort). Funded by plan 005 savings; needs case-level merge plan, not bulk deletion.
- TEST-06 (transpile/mock harness consolidation): DEFERRED (L). Keep PII assertions in people-visibility; replace harness only.
- TEST-07 (fixed sleeps, in-test skips, wall-clock seeds): DEFERRED except two sleep sites folded into plan 005 Step 5. Remainder is S-M and can batch with TEST-05/06 work.
- TEST-08: partial in plan 020 (cloud-tasks planner inclusion + pricing route). MCP OAuth token/register/revoke route tests remain: DEFERRED pending OAuth test harness investigation (separate plan).

## Tech debt / deps remaining

- 5-02 (bundle-era context-pack cluster orphaned by #644): DECISION NEEDED. MED confidence on safe-to-delete pending owner confirmation of no out-of-repo consumer. Do not delete on repo evidence alone.
- 5-03 (~35 unreferenced one-off root scripts): DEFERRED. Needs per-file skim (run-once-complete cannot be proven by reference count); exceptions seed-embed/seed-public-demo stay.
- 5-05 (seven slugify copies): DEFERRED. MED risk; characterization tests first, then consolidate into lib/storage/keys.ts per AGENTS.md mandate.
- 5-07 (dual PDF engines): DEFERRED. MED confidence; consolidate behind existing pdf-reader boundary with parity tests.
- 5-08 (split 4,710-line mcp-server.ts): DEFERRED (L, MED risk). Existing register*Tools seam makes this safe as follow-up; not bundled into remediation.
- 5-09 (test-only authoring client wrappers): DEFERRED (S, LOW risk) as trivial follow-up once 5-08 sequencing is decided; test importers must move together.
- 6-04 (reactflow to @xyflow/react): DEFERRED (S-M, MED risk). Only 3 importing files; needs visual QA of flowchart surfaces.
- 6-06 (dual design systems @ui-sdk vs components/ui): DECISION NEEDED (investigate). Capability diff first; HIGH risk if rushed. No removal without diff.

## Repo bloat / DX / docs remaining

- DX-01 (+DX-09) (native-parity evidence 2,012 files): DEFERRED (L, MED risk). Binary relocation + link regeneration; keep routes index. Separate infra decision.
- DX-02: covered for tests tree by plan 005 Step 1; packages tree is DX-01.
- DX-03 (four parallel native trees): DEFERRED (L, HIGH risk, hash-pinned fixtures). Documentation-of-canonical-homes first when scheduled.
- DX-04 (archive staging scripts, merge eval/smoke pairs): DEFERRED (M). Mechanical but touches operator runbooks; do with DX-01 window.
- DX-06 (formatter/pre-commit/editorconfig, oxlint correctness, Bun version note): PARTIALLY DECISION NEEDED. Enabling oxlint correctness will surface many findings; needs triage budget decision. Bun >=1.4.5 for bun check should be documented (can ride with plan 016 follow-up).
- DX-07: cache part in plan 018 (FE-10). Composite-action extraction and pr36 trigger file removal DEFERRED (M/S) as separate CI hygiene change.
- DX-08 (drizzle snapshot retention): NO ACTION. Intentional retention per AGENTS.md; needs separate retention decision, explicitly out of scope.
- DOC-01/DX-05/DOC-02: covered by plan 016. 5-04: plan 014. 5-06: plan 015.

## Migration chain notes (2026-12-05)

- `drizzle-postgres/meta/0059_snapshot.json` is historically absent while `drizzle-postgres/0059_direct_entity_authoring.sql` exists and `_journal.json` references it. This is a historical gap in its own right, not only a side effect. Current code pins 0059 bytes explicitly in `scripts/production/cloud-run-migration-core.ts` and re-emits those `solution_collections` alters inside generated 0060, which was empirically verified harmless once. Regenerating a correct 0059 snapshot remains a future cleanup; `bun run db:generate` history since 0060/0061 depends on current snapshot 0061. Reviewer additionally verified `drizzle-kit check` reports everything fine and `drizzle-kit generate` reports no schema changes at head; migration FILES hashes match Git blobs. Regenerating a correct 0059 snapshot remains a future cleanup, not a current chain failure.

## PR #652 review fixes (2026-12-06)

- QuestionImage CLS: intrinsic width/height from source-figure assets now forwarded and rendered as img attributes; the explicit `w-auto` class was removed on the dimensioned path because it overrides the attribute hint that reserves space before load in Chrome. Verified with an isolated dev probe (gated image response, fonts settled): pre-load box 348x233 at 380px, post-load 348x234 at the same position, zero layout shifts after release. Unknown-dimension images keep the 4/3 reserved box on a definite-width wrapper.
- Route transition overlay: direct-import preload of the overlay chunk plus a visual-only loading fallback; cross-group positive capture remains unverified because every cross-group surface is auth-gated and the local fixture harness for that spec currently fails to bundle (pre-existing, unrelated files).
- Student-polish quiz first-paint: locator scoped to the visible streamed fallback copy; the hidden streamed segment is React Suspense mechanics under no-JS. Settings combobox and admin-loading-flows usage failures are pre-existing at the staging merge-base (implicated files identical, session-gated query); not regressions from this branch.
- Inngest removal (operator directed): the legacy `inngest` queue value is no longer coerced to Cloud Tasks and fails env validation; the `inngest` client alias and all call sites now use `queueClient`; v4 operation provider defaults to `cloud-tasks` and rejects other values. Deploy and smoke scripts that still name Inngest API endpoints or `INNGEST_*` env plumbing were left untouched because they are staging deploy machinery that needs staging-side verification; advisor-plans records remain historical.

## Done criteria for this file
Every backlog code in advisor-plans/README.md maps to exactly one disposition above or a numbered plan 001-027. Update this file if a disposition changes during remediation.
