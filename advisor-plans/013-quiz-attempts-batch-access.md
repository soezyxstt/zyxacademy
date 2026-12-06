# Plan 013: Batch course access in quiz attempts list (PERF-06)

> Executor: follow step by step, honor STOP conditions. Primary maintains `advisor-plans/README.md`; do not edit it.

## Why
`app/api/quiz/attempts/route.ts` GET loads 50 attempts with bare `select()` (all columns, line ~645) and templates with bare `select()`, then calls `resolveCourseAccess` per template (~6+ queries each). The batch resolver already exists: `resolveCourseAccessBatch(userId, courseIds)` exported at `lib/student/course-access.ts:816`, same rules, one identity/enrollment fetch for all courses.

## Current state (verified)
- Per-template flow after access: `canAccessStudentQuizTemplate(access, template)`, draft check for staff, FreeQuizPolicy construction. Preserve exactly; only the access resolution changes from N calls to one batch call keyed by template.courseId.
- Note batch signature returns `Map<string, CourseAccessResult>` keyed by requested course id (normalized). Templates may repeat courseId; dedupe requested ids, map back per template.
- Caveat to verify: single `resolveCourseAccess` may be React-`cache`d per request; batch internal still calls `resolveStaffCourseAccess` per course (line ~804). That is acceptable and still removes actor/enrollment/chapter N+1; do not claim more.

## Scope
In: `app/api/quiz/attempts/route.ts` GET only, tests.
Out: POST submit path (plan 010 territory, different file `[id]/route.ts`), `canAccessStudentQuizTemplate` rules, response shape.

## Steps
1. Replace per-template `resolveCourseAccess({courseId, userId, roleHint})` inside Promise.all with one `resolveCourseAccessBatch(session.user.id, uniqueCourseIds)` before the loop; keep accessByTemplate semantics.
2. Project only needed columns in attempts/templates selects IF you can prove no downstream field is consumed beyond projections (grep the handler's full usage incl. serialization). If proof is unclear, keep select() and note it; batch resolver is the main win.
3. Parity: existing attempts-list tests pass unchanged; add/extend case with multiple templates across courses incl. denied/draft/non-staff.

## Verify
typecheck/lint exit 0; focused tests pass. STOP if batch returns different tier/reason for any fixture vs single resolver (report diff, do not patch resolver here).
