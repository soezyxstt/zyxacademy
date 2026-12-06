import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import * as schema from "@/db/schema";
import { createPostgresTestDb } from "../helpers/postgres";

const { testDb, client } = await createPostgresTestDb();
mock.module("server-only", () => ({}));
mock.module("@/db", () => ({ db: testDb }));
mock.module("@/lib/db", () => ({ db: testDb }));
mock.module("next/cache", () => ({ revalidatePath() {} }));
let authorized = true;
mock.module("@/lib/auth/admin-guards", () => ({ assertAdmin: async () => { if (!authorized) throw new Error("FORBIDDEN"); } }));
const { generateEnrollmentToken } = await import("@/app/(admin)/admin/(academic)/tokens/actions");
const { insertStudyGroupRecord, updateStudyGroupRecord } = await import("@/lib/groups/study-group-records");
const { issueEnrollmentTokenWithGroup } = await import("@/lib/groups/enrollment-token-lifecycle");
type GroupTx = Parameters<typeof insertStudyGroupRecord>[0];
const courseId = "quota-policy-course";
beforeAll(async () => { await testDb.insert(schema.courses).values({ id: courseId, title: "Quota policy course", category: "Matematika" }); });
afterAll(async () => { await client.close(); });

for (const total of [0, 5, 10, 37]) {
  test(`token server action stores ${total} sessions without substituting a preset`, async () => {
    const result = await generateEnrollmentToken([courseId], 8, total);
    expect(result.success).toBe(true);
    if (!result.groupId) throw new Error("Token missing group");
    const [group] = await testDb.select().from(schema.groups).where(eq(schema.groups.id, result.groupId));
    expect(group).toMatchObject({ packageType: "custom", totalQuotaSessions: total, weeklyQuotaSessions: total, usedQuotaSessions: 0 });
    expect(result.token).toMatch(/^Zyx-[A-F0-9]{32}-8-1$/);
  });
}

test("token action preserves explicit weekly zero, custom preset-sized totals and named presets", async () => {
  for (const [config, expected] of [
    [{ totalQuotaSessions: 5, weeklyQuotaSessions: 0 }, { packageType: "custom", totalQuotaSessions: 5, weeklyQuotaSessions: 0 }],
    [{ packageType: "custom", totalQuotaSessions: 15 }, { packageType: "custom", totalQuotaSessions: 15, weeklyQuotaSessions: 15 }],
    ["reguler_15", { packageType: "reguler_15", totalQuotaSessions: 15, weeklyQuotaSessions: 15 }],
    ["intensif_30", { packageType: "intensif_30", totalQuotaSessions: 30, weeklyQuotaSessions: 30 }],
    ["super_intensif_45", { packageType: "super_intensif_45", totalQuotaSessions: 45, weeklyQuotaSessions: 45 }],
  ] as const) {
    const result = await generateEnrollmentToken([courseId], 1, config);
    expect(result.success).toBe(true);
    if (!result.groupId) throw new Error("Token missing group");
    expect((await testDb.select().from(schema.groups).where(eq(schema.groups.id, result.groupId)))[0]).toMatchObject(expected);
  }
});

test("numeric web token options retain their legacy preset labels", async () => {
  for (const [total, weekly, packageType] of [
    [15, 1, "reguler_15"], [15, 15, "reguler_15"],
    [30, 2, "intensif_30"], [30, 30, "intensif_30"],
    [45, 3, "super_intensif_45"], [45, 45, "super_intensif_45"],
  ] as const) {
    for (const config of [total, { totalQuotaSessions: total, weeklyQuotaSessions: weekly }]) {
      const result = await generateEnrollmentToken([courseId], 1, config, weekly);
      expect(result.success).toBe(true);
      if (!result.groupId) throw new Error("Token missing group");
      expect((await testDb.select().from(schema.groups).where(eq(schema.groups.id, result.groupId)))[0]).toMatchObject({
        packageType, totalQuotaSessions: total, weeklyQuotaSessions: weekly,
      });
    }
  }
});

test("metadata edits retain legacy package identity and custom labels with repeated unchanged quotas", async () => {
  for (const [total, weekly, packageType] of [[15, 1, "reguler_15"], [30, 2, "intensif_30"], [45, 3, "super_intensif_45"], [37, 5, "custom"]] as const) {
    const id = randomUUID();
    const packageName = "Existing package label";
    await testDb.insert(schema.groups).values({ id, name: "Before", packageType, packageName, totalQuotaSessions: total, weeklyQuotaSessions: weekly });
    for (const repeatsCounts of [false, true]) {
      const [group] = await testDb.select().from(schema.groups).where(eq(schema.groups.id, id));
      await testDb.transaction(tx => updateStudyGroupRecord(tx as unknown as GroupTx, group, {
        name: "After", packageType, ...(repeatsCounts ? { totalQuotaSessions: total, weeklyQuotaSessions: weekly } : {}),
      }));
      expect((await testDb.select().from(schema.groups).where(eq(schema.groups.id, id)))[0]).toMatchObject({
        name: "After", packageType, packageName, totalQuotaSessions: total, weeklyQuotaSessions: weekly,
      });
    }
  }
});

test("token action rejects ambiguous or invalid quotas and unauthorized callers before persistence", async () => {
  const before = await testDb.select({ id: schema.enrollmentTokens.id }).from(schema.enrollmentTokens);
  for (const config of ["custom", { packageType: "custom" }, -1, 1.5, 100001, { totalQuotaSessions: 0, weeklyQuotaSessions: 1 }, { totalQuotaSessions: 5, weeklyQuotaSessions: 6 }] as const) {
    expect((await generateEnrollmentToken([courseId], 1, config)).success).toBe(false);
  }
  authorized = false;
  try { await expect(generateEnrollmentToken([courseId], 1, 5)).rejects.toThrow("FORBIDDEN"); }
  finally { authorized = true; }
  expect(await testDb.select({ id: schema.enrollmentTokens.id }).from(schema.enrollmentTokens)).toHaveLength(before.length);
});

test("zero-session groups remain zero through shared creation and editing", async () => {
  const id = randomUUID();
  const now = new Date();
  await testDb.transaction(tx => insertStudyGroupRecord(tx as unknown as GroupTx, id, {
    name: "Material access", packageType: "custom", totalQuotaSessions: 0, weeklyQuotaSessions: 0,
  }, now, new Date("2099-01-01T00:00:00Z")));
  const [created] = await testDb.select().from(schema.groups).where(eq(schema.groups.id, id));
  expect(created).toMatchObject({ totalQuotaSessions: 0, weeklyQuotaSessions: 0, packageType: "custom" });
  await testDb.transaction(tx => updateStudyGroupRecord(tx as unknown as GroupTx, created, {
    name: "Material access revised", totalQuotaSessions: 0, weeklyQuotaSessions: 0,
  }));
  expect((await testDb.select().from(schema.groups).where(eq(schema.groups.id, id)))[0]).toMatchObject({ name: "Material access revised", totalQuotaSessions: 0, weeklyQuotaSessions: 0 });
});

test("group edits reject impossible quota usage without clamping the saved values", async () => {
  const id = randomUUID();
  await testDb.insert(schema.groups).values({ id, name: "Used sessions", packageType: "custom", totalQuotaSessions: 5, weeklyQuotaSessions: 5, usedQuotaSessions: 1 });
  const [group] = await testDb.select().from(schema.groups).where(eq(schema.groups.id, id));
  await expect(testDb.transaction(tx => updateStudyGroupRecord(tx as unknown as GroupTx, group, { totalQuotaSessions: 0, weeklyQuotaSessions: 0 }))).rejects.toThrow("INVALID_QUOTA");
  await expect(testDb.transaction(tx => updateStudyGroupRecord(tx as unknown as GroupTx, group, { totalQuotaSessions: -1 }))).rejects.toThrow("INVALID_QUOTA");
  expect((await testDb.select().from(schema.groups).where(eq(schema.groups.id, id)))[0]).toMatchObject({ totalQuotaSessions: 5, weeklyQuotaSessions: 5, usedQuotaSessions: 1 });
});

test("direct token lifecycle rejects invalid quota pairs before writing its group", async () => {
  const before = await testDb.select({ id: schema.groups.id }).from(schema.groups);
  await expect(testDb.transaction(tx => issueEnrollmentTokenWithGroup(tx as unknown as GroupTx, {
    courseIds: [courseId], capacity: 1, packageType: "custom", totalQuotaSessions: 5, weeklyQuotaSessions: 6,
  }))).rejects.toThrow("INVALID_WEEKLY_QUOTA");
  expect(await testDb.select({ id: schema.groups.id }).from(schema.groups)).toHaveLength(before.length);
});
