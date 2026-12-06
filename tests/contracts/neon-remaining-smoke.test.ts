import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { remainingSmokeArguments, pollQueueOutcome, waitForOwnedSearchVector, assertDeterministicOutput } from "../../scripts/neon/smoke-remaining-workers";

test("remaining acceptance accepts only explicit production and optional deterministic recomputation", () => {
  for (const args of [[], ["prod"], ["staging"], ["production", "--all"], ["production", "--deterministic", "extra"]]) {
    expect(() => remainingSmokeArguments(args)).toThrow();
  }
  expect(remainingSmokeArguments(["production"]).deterministic).toBe(false);
  expect(remainingSmokeArguments(["production", "--deterministic"]).deterministic).toBe(true);
  const id = "neon-remaining-715cf391-a6bd-40a6-ab58-9e3fe98bab14";
  expect(remainingSmokeArguments(["production", "--deterministic", "--resume", id]).resume).toBe(id);
  expect(remainingSmokeArguments(["production", "--deterministic", "--skip-search", "--resume", id])).toMatchObject({ resume: id, deterministic: true, skipSearch: true });
  for (const args of [["production", "--skip-search"], ["production", "--deterministic", "--skip-search"],
    ["production", "--skip-search", "--resume", id], ["production", "--deterministic", "--resume", id, "--skip-search"]]) {
    expect(() => remainingSmokeArguments(args)).toThrow();
  }
  expect(() => remainingSmokeArguments(["production", "--resume", "foreign-fixture"])).toThrow();
});

test("queue outcome polling retries until verified and reports pending after the bound", async () => {
  let calls = 0, pauses = 0;
  const result = await pollQueueOutcome(async () => ++calls === 1 ? undefined : { synced: 1 }, 3, async () => { pauses++; });
  expect(result).toEqual({ synced: 1 });
  expect(calls).toBe(2);
  expect(pauses).toBe(1);
  await expect(pollQueueOutcome(async () => undefined, 2, async () => {})).rejects.toThrow("REMAINING_RUN_PENDING");
  await expect(pollQueueOutcome(async () => { throw new Error("DB_DOWN"); }, 2, async () => {})).rejects.toThrow("REMAINING_RUN_PENDING");
});

test("search acceptance waits for exact owned vector and validates access metadata", async () => {
  const id = "owned";
  const match = { id, metadata: { course_id: id, entity_id: id, min_role: 3 } };
  let reads = 0;
  await waitForOwnedSearchVector(async () => ++reads === 1 ? [] : [match], id, true, async () => {});
  expect(reads).toBe(2);
  await expect(waitForOwnedSearchVector(async () => [{ ...match, id: "foreign" }], id, true)).rejects.toThrow("REMAINING_SEARCH_FOREIGN_RESULT");
  await expect(waitForOwnedSearchVector(async () => [{ id, metadata: { ...match.metadata, min_role: 0 } }], id, true))
    .rejects.toThrow("REMAINING_SEARCH_METADATA_MISMATCH");
});

test("search deletion requires observed absence and never hides port errors", async () => {
  let reads = 0;
  await waitForOwnedSearchVector(async () => ++reads === 1 ? [{ id: "owned" }] : [], "owned", false, async () => {});
  expect(reads).toBe(2);
  await expect(waitForOwnedSearchVector(async () => { throw new Error("HTTP_FAILURE"); }, "owned", false)).rejects.toThrow("HTTP_FAILURE");
  await expect(waitForOwnedSearchVector(async () => [], "owned", true, async () => {})).rejects.toThrow("REMAINING_SEARCH_VECTOR_MISSING");
  await expect(waitForOwnedSearchVector(async () => [{ id: "owned" }], "owned", false, async () => {})).rejects.toThrow("REMAINING_SEARCH_VECTOR_DELETE_PENDING");
});

test("completed cron with partial failure or no business evidence cannot pass", () => {
  expect(() => assertDeterministicOutput("course-analytics-snapshot-cron", { activeCourseIds: 2, built: 1, failed: 1 })).toThrow();
  expect(() => assertDeterministicOutput("course-analytics-snapshot-cron", { activeCourseIds: 2, built: 1, failed: 0 })).toThrow();
  expect(() => assertDeterministicOutput("content-quality-audit-cron", { activeCourseIds: 0, flagged: 0, failed: 0 })).toThrow();
  expect(() => assertDeterministicOutput("content-quality-audit-cron", { activeCourseIds: 1, flagged: 0, failed: 0 })).toThrow();
  expect(() => assertDeterministicOutput("mastery-snapshot-cron", { activeStudents: 1, snapshotsWritten: 0 })).toThrow();
  assertDeterministicOutput("course-analytics-snapshot-cron", { activeCourseIds: 1, built: 1, failed: 0 });
  assertDeterministicOutput("content-quality-audit-cron", { activeCourseIds: 1, flagged: 2, failed: 0 });
  assertDeterministicOutput("mastery-snapshot-cron", { activeStudents: 1, snapshotsWritten: 1 });
});

test("production identity and queue guards precede fixture writes, cleanup follows physical acceptance", () => {
  const source = readFileSync("scripts/neon/smoke-remaining-workers.ts", "utf8");
  const firstWrite = source.indexOf("await db.transaction(");
  for (const guard of ["assertWorkerEnvironment(target, config)", 'assert.equal(database.rows[0].name, "neondb")',
    "assert.equal(config.WORKER_ORIGIN, target.origin)",
    "assert.equal(worker.version, config.ZYX_COMPUTE_REVISION)", "REMAINING_SEARCH_GLOBAL_QUEUE_NOT_EMPTY",
    "REMAINING_MASTERY_GLOBAL_QUEUE_NOT_EMPTY", "REMAINING_SEARCH_TARGET_MISMATCH"]) {
    expect(source.indexOf(guard)).toBeGreaterThan(-1);
    expect(source.indexOf(guard)).toBeLessThan(firstWrite);
  }
  expect(source).toContain("queueClient.send({ id: `${id}-${functionId}`, name: queueEvents[functionId] ?? functionId, data })");
  expect(source).toContain('"search.documents.sync"');
  expect(source).toContain('"mastery/recompute.requested"');
  expect(source.indexOf("await waitForOwnedSearchVector(readMatches, id, true)")).toBeLessThan(source.indexOf('searchPost("/v2/search/delete"'));
  expect(source.indexOf("await waitForOwnedSearchVector(readMatches, id, false)")).toBeLessThan(source.indexOf("accepted = true"));
  expect(source.indexOf("accepted = true")).toBeLessThan(source.indexOf("await tx.delete("));
  expect(source).toContain("if (fixturesCreated && !cleanupComplete)");
  expect(source).toContain("remaining-retained.json");
  expect(source).toContain("REMAINING_SMOKE_RESUME_EVIDENCE_MISMATCH");
  expect(source).toContain("REMAINING_SMOKE_RESUME_OWNER_MISMATCH");
  expect(source).toContain("REMAINING_SMOKE_RESUME_COURSE_MISMATCH");
  expect(source).toContain("let item = evidence.find(entry => entry.functionId === functionId)");
  expect(source).toContain("if (!item)");
  expect(source).toContain("if (resume)");
  expect(source).toContain("if (!skipSearch)");
  expect(source).toContain('checks.search = { status: "not_verified"');
  const independent = source.indexOf("independentAccepted = true");
  expect(independent).toBeGreaterThan(source.indexOf("checks.deterministic ="));
  expect(source.slice(independent, source.indexOf('stage = "delete-exact-owned-search-vector"'))).toContain("return;");
  expect(source.slice(independent, source.indexOf('stage = "delete-exact-owned-search-vector"'))).toContain('stage = "search-blocked"');
  expect(source).not.toContain('run("weekly-reflection-cron"');
  expect(source).not.toContain("sendOptionalEmail");
  expect(source).not.toContain("bun run build");
});
