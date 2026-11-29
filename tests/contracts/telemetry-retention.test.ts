import { afterAll, expect, mock, test } from "bun:test";
import * as schema from "@/db/schema";
import { createPostgresTestDb } from "../helpers/postgres";

const { client, testDb } = await createPostgresTestDb();
mock.module("@/db", () => ({ db: testDb }));
mock.module("@/lib/db", () => ({ db: testDb }));

const {
  MASTERY_RECOMPUTE_MAX_RETRIES,
  VECTOR_SYNC_MAX_ATTEMPTS,
  pruneTelemetryTables,
} = await import("@/lib/retention/prune-telemetry");

afterAll(() => client.close());

test("pruneTelemetryTables preserves retryable failed queue rows while pruning terminal old rows", async () => {
  const now = new Date("2026-11-29T12:00:00.000Z");
  const oldDate = new Date("2026-10-01T12:00:00.000Z");
  const recentDate = new Date("2026-11-20T12:00:00.000Z");

  await testDb.insert(schema.user).values({ id: "student-1", name: "Student", email: "student-retention@example.test" });
  await testDb.insert(schema.courses).values({ id: "course-1", title: "Course", category: "Matematika" });

  await testDb.insert(schema.vectorSyncQueue).values([
    {
      id: "vec-retryable-failed",
      courseId: "course-1",
      action: "upsert",
      namespace: "source_materials",
      status: "failed",
      attempts: VECTOR_SYNC_MAX_ATTEMPTS - 1,
      payload: {},
      createdAt: oldDate,
      updatedAt: oldDate,
    },
    {
      id: "vec-terminal-failed",
      courseId: "course-1",
      action: "upsert",
      namespace: "source_materials",
      status: "failed",
      attempts: VECTOR_SYNC_MAX_ATTEMPTS,
      payload: {},
      createdAt: oldDate,
      updatedAt: oldDate,
    },
    {
      id: "vec-old-completed",
      courseId: "course-1",
      action: "upsert",
      namespace: "source_materials",
      status: "completed",
      attempts: 1,
      payload: {},
      createdAt: oldDate,
      updatedAt: oldDate,
    },
    {
      id: "vec-recent-completed",
      courseId: "course-1",
      action: "upsert",
      namespace: "source_materials",
      status: "completed",
      attempts: 1,
      payload: {},
      createdAt: recentDate,
      updatedAt: recentDate,
    },
  ]);

  await testDb.insert(schema.masteryRecomputeQueue).values([
    {
      id: "mastery-retryable-failed",
      studentId: "student-1",
      courseId: "course-1",
      status: "failed",
      reason: "quiz",
      retries: MASTERY_RECOMPUTE_MAX_RETRIES - 1,
      createdAt: oldDate,
      updatedAt: oldDate,
    },
    {
      id: "mastery-terminal-failed",
      studentId: "student-1",
      courseId: "course-1",
      status: "failed",
      reason: "quiz",
      retries: MASTERY_RECOMPUTE_MAX_RETRIES,
      createdAt: oldDate,
      updatedAt: oldDate,
    },
    {
      id: "mastery-old-completed",
      studentId: "student-1",
      courseId: "course-1",
      status: "completed",
      reason: "quiz",
      retries: 0,
      createdAt: oldDate,
      updatedAt: oldDate,
    },
  ]);

  await pruneTelemetryTables(now);

  const remainingVectors = (await testDb.select({ id: schema.vectorSyncQueue.id }).from(schema.vectorSyncQueue))
    .map((row) => row.id)
    .sort();
  expect(remainingVectors).toEqual(["vec-recent-completed", "vec-retryable-failed"]);

  const remainingMastery = (await testDb.select({ id: schema.masteryRecomputeQueue.id }).from(schema.masteryRecomputeQueue))
    .map((row) => row.id)
    .sort();
  expect(remainingMastery).toEqual(["mastery-retryable-failed"]);
});
