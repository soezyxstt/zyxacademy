# Plan 012: Batch the murid dashboard read model (PERF-03)

> Executor: follow step by step, honor STOP conditions. Primary maintains `advisor-plans/README.md`; do not edit it.

## Why
`lib/murid/read-model.ts` `readCourse` calls `getIdeaMasteryWithFallback(studentId, row.id)` per idea row (line 173, N+1), `getMuridDashboardReadModel` loads the ENTIRE `mataKuliah` catalog (line 200, `db.select({id, legacyCourseId}).from(mataKuliah)` no where) just to map legacy enrollments, and counts `diktatCount`/`publishedQuestionCount` by loading all rows then `.length`.

## Current state (verified)
- `getIdeaMasteryWithFallback` (`lib/pemahaman/compatibility.ts:74`) does one `pemahamanIde` select by (penggunaId, ideId), optional legacy baseline by concept name (not passed here), then `resolveIdeaMasteryRecord({idea, baseline, legacyConceptName})`. In read-model it is called without legacyConceptName, so baseline is always empty. Batch: one `inArray(pemahamanIde.ideId, ideaIds)` by penggunaId, map, `resolveIdeaMasteryRecord` each.
- Dashboard legacy enrollments need canonical mapping only for enrolled legacy courseIds: scope catalog query with `inArray(mataKuliah.legacyCourseId, legacyCourseIds)`; canonical enrollments already carry canonical id.
- counts: use `count(*)` (drizzle `count()` like elsewhere) filtered same as current selects.

## Scope
In: `lib/murid/read-model.ts` only, plus a batch helper in `lib/pemahaman/compatibility.ts` ONLY if needed (prefer local batch in read-model using existing select shape + `resolveIdeaMasteryRecord`), tests.
Out: response shape (`MuridDashboardReadModel`), mastery semantics, PKA read, route `app/api/murid/[...path]/route.ts`.

## Steps
1. Replace per-idea promise map with one inArray fetch + map + resolve; preserve ordering by code/id from ideaRows.
2. Scope the catalog select to legacyCourseIds actually enrolled (collect before query; empty set means skip query).
3. Replace diktatRows/questionRows length with count(*) aggregates keeping identical filters.
4. Parity: fixture/characterization run on base vs branch must produce identical read model JSON (same pass set in existing murid tests).

## Verify
typecheck/lint exit 0; existing murid/read-model tests pass unchanged; assert query-count shape if harness exposes it. STOP if `resolveIdeaMasteryRecord` needs per-idea DB data beyond pemahamanIde row (prove by reading it), or parity differs.
