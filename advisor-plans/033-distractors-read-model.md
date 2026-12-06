# Plan 033: Paginate distractors admin read model, stop write-on-read over full bank (finder P2)

> Primary maintains advisor README; do not edit it. Never em/en dashes/secrets.

## Why (finder HIGH)
`app/(admin)/admin/(eval)/distractors/distractors-read-model.ts:17` selects ALL questionOptionStats (no where/limit), :33 all aiQuestionBank rows for every stats question, :35 all courses, :46 writes disclosure transaction for all questions on EVERY read; page.tsx:20,32 renders all; also API `app/api/native/operations/evaluation/route.ts:88`.

## Scope
In: distractors-read-model + its page/API consumers + tests. Out: disclosure semantics (what is recorded), stats write path.

## Steps
1. SQL-side aggregate: total + per-option counts grouped by question (one grouped query over questionOptionStats), ordered by total attempts desc, paginate (limit/offset, page size following nearest admin pagination pattern e.g. users USERS_PAGE_SIZE).
2. Select only needed bank/course columns for returned page ids (inArray), not full bank/courses.
3. Record disclosures ONLY for returned page questions.
4. Preserve response shape fields used by page/API (add pagination fields only if consumers updated in scope).

## Verify
Tests/parity: totals for fixture questions identical pre/post; disclosure rows only for page. typecheck/lint exit 0. STOP if grouping changes totals (report SQL diff), or disclosure semantics require full-bank recording (prove from code, then report instead of changing).
