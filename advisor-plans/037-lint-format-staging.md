# Plan 037: Stage lint correctness and test coverage warn-first (finder P2 DX)

> Primary maintains advisor README; do not edit it. Never em/en dashes/secrets. Run AFTER plan 016 merges (DEVELOPMENT.md adjacency no; this plan touches config/scripts only, still sequence for safety).

## Why (finder HIGH)
`.oxlintrc.json:9` correctness off; ignorePatterns include tests/** and apps/** (:14,24-25); planner excludes tests from lint files (plan.py:277-278), check.py runs only those. ~1,100 test files + apps never linted locally verified (oxlint on test file: No files found, exit 0). No formatter/pre-commit/editorconfig.

## Scope (staged, measurable)
In: `.oxlintrc.json`, `scripts/ci/{plan,check}.py` lint file selection, `.editorconfig` (new), new plan doc section if needed. Out: fixing entire backlog in one change, adding formatter dependency (oxfmt not present; do not add deps without measurement/approval: report formatter choice as follow-up decision).

## Steps
1. Baseline counts FIRST: run oxlint with correctness enabled (temp config/flags, no commit) over prod and tests/**; record counts by category. If prod correctness errors >50, STOP after report-only commit? Executor: still land warn-first config, do not mass-fix.
2. Set correctness to "warn" (not error) in .oxlintrc.json; remove tests/** from ignorePatterns ONLY if test globals config exists/prevents flood of no-undef noise; otherwise keep ignore and report exact blocker with sample.
3. Planner/check: include tests in lint selection only if step 2 unblocked; else report.
4. Add .editorconfig matching existing style (indent/eol/charset as evidenced by repo files; check .gitattributes if any).

## Verify
lint exit 0 (warn-first must not break gate); counts recorded in handoff/PR. Follow-up plan for error promotion + formatter choice (format check-only) + pre-commit hook as separate decision.
