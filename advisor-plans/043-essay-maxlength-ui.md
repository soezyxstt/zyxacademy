# Plan 043: Web essay textarea maxLength aligned with native cap (follow-up from 026)

> Operator constraint: no breaking changes beyond aligning web with already-existing native/mobile behavior, no flags. Do not edit advisor-plans/README.md.

## Why (026 executor verified)
Server now caps quiz essay strings at 20,000 chars (native operation cap, plan 026). Web textarea in `features/student-assessment/ui/shared/quiz-player-parts.tsx` has no maxLength, so a web user can type >20,000 chars and only learn at submit (400, draft preserved). Native/mobile UI enforce the cap inline.

## Scope
In: that textarea component (+ any other web essay textarea feeding quiz submit answers - grep for the same component reuse), tests/snapshots if harness exists.
Out: server caps (026 done), native/mobile code.

## Steps
1. Add maxLength={20000} (import/reuse the same constant source as server cap if one exists in shared code; if server cap is in lib/quiz/submit-answers.ts and importable client-side without server-only deps, reuse it, else define from existing native constant location - report source).
2. Show remaining-character affordance ONLY if component already has counter/helper pattern nearby (match existing pattern, sentence-case short copy, no filler helper text per AGENTS.md; if no pattern, attribute alone suffices - maxLength silently stops typing at cap identical to mobile).
3. Existing draft >20k: textarea value over cap renders value as-is (maxLength does not truncate existing value); submit still 400 by server. Do not truncate user draft silently.

## Verify
typecheck/lint exit 0; component tests if any pass; primary visual check after merge for quiz player surface (executor does not claim sign-off).
