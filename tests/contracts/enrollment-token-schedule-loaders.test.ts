import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import * as schema from "@/db/schema";
import { createPostgresTestDb } from "../helpers/postgres";

const { client, testDb } = await createPostgresTestDb();
mock.module("server-only", () => ({}));
mock.module("@/db", () => ({ db: testDb }));
mock.module("@/lib/auth/admin-guards", () => ({
  assertAdmin: async () => ({ user: { id: "admin-1" } }),
}));
const { getEnrollmentTokens } = await import("@/app/(admin)/admin/(academic)/tokens/actions");
const { getAdminScheduleData } = await import("@/app/(admin)/admin/(academic)/schedules/actions");

afterAll(() => client.close());

const now = new Date();
const days = (value: number) => new Date(now.getTime() + value * 86_400_000);

async function seed() {
  await testDb.insert(schema.courses).values([
    { id: "course-kalkulus", title: "Kalkulus", category: "Matematika" },
    { id: "course-fisika", title: "Fisika", category: "Fisika" },
  ]);
  await testDb.insert(schema.user).values([
    { id: "student-1", name: "Sinta", email: "sinta@zyx.test", createdAt: days(-30), updatedAt: days(-30) },
    { id: "student-2", name: "Bima", email: "bima@zyx.test", createdAt: days(-30), updatedAt: days(-30) },
  ]);
  await testDb.insert(schema.groups).values([
    {
      id: "group-current", name: "Kelompok Berjalan", status: "active",
      startDate: days(-7), endDate: days(30), createdAt: days(-7), updatedAt: days(-7),
    },
    {
      id: "group-past", name: "Kelompok Lampau", status: "completed",
      startDate: days(-60), endDate: days(-7), createdAt: days(-60), updatedAt: days(-60),
    },
    {
      id: "group-future", name: "Kelompok Mendatang", status: "active",
      startDate: days(30), endDate: days(60), createdAt: days(-1), updatedAt: days(-1),
    },
    {
      id: "group-null-dates", name: "Kelompok Tanpa Tanggal", status: "active",
      startDate: null, endDate: null, createdAt: days(-3), updatedAt: days(-3),
    },
  ]);
  await testDb.insert(schema.groupCourses).values([
    { id: "group-course-current", groupId: "group-current", courseId: "course-kalkulus", createdAt: days(-7) },
  ]);
  await testDb.insert(schema.groupMembers).values([
    { id: "member-current", groupId: "group-current", userId: "student-1", role: "leader", joinedAt: days(-6) },
    { id: "member-past", groupId: "group-past", userId: "student-2", role: "member", joinedAt: days(-59) },
  ]);
  await testDb.insert(schema.enrollmentTokens).values([
    { id: "token-a", token: "TOKEN-A", groupId: "group-current", capacity: 3, createdAt: days(-1), expiresAt: days(30) },
    { id: "token-b", token: "TOKEN-B", groupId: "group-current", capacity: 3, createdAt: days(-2), expiresAt: days(30) },
    { id: "token-c", token: "TOKEN-C", groupId: "group-null-dates", capacity: 2, createdAt: days(-3), expiresAt: days(30) },
    { id: "token-expired", token: "TOKEN-EXPIRED", groupId: "group-past", capacity: 2, createdAt: days(-4), expiresAt: days(-1) },
  ]);
  await testDb.insert(schema.enrollmentTokenCourses).values([
    { tokenId: "token-a", courseId: "course-kalkulus" },
    { tokenId: "token-b", courseId: "course-kalkulus" },
    { tokenId: "token-c", courseId: "course-fisika" },
    { tokenId: "token-expired", courseId: "course-fisika" },
  ]);
}

describe("paginated enrollment token and schedule group loaders", () => {
  beforeAll(seed);

  test("returns the first token page with minimal member columns and excludes expired by default", async () => {
    const firstPage = await getEnrollmentTokens({ pageSize: 2 });
    expect(firstPage.total).toBe(3);
    expect(firstPage.page).toBe(1);
    expect(firstPage.tokens.map((token) => token.id)).toEqual(["token-a", "token-b"]);
    expect(Object.keys(firstPage.tokens[0].group!.members[0].user).sort()).toEqual(["email", "id", "name"]);
    expect(firstPage.tokens[0].group!.members[0].user).toEqual({
      id: "student-1",
      name: "Sinta",
      email: "sinta@zyx.test",
    });

    const secondPage = await getEnrollmentTokens({ page: 2, pageSize: 2 });
    expect(secondPage.tokens.map((token) => token.id)).toEqual(["token-c"]);

    const withExpired = await getEnrollmentTokens({ includeExpired: true, pageSize: 10 });
    expect(withExpired.total).toBe(4);
    expect(withExpired.tokens.map((token) => token.id)).toEqual(["token-a", "token-b", "token-c", "token-expired"]);
  });

  test("searches tokens by member, course title and token string", async () => {
    const byMember = await getEnrollmentTokens({ search: "sinta@zyx.test", pageSize: 10 });
    expect(byMember.tokens.map((token) => token.id)).toEqual(["token-a", "token-b"]);

    const byCourse = await getEnrollmentTokens({ search: "fisika", pageSize: 10 });
    expect(byCourse.tokens.map((token) => token.id)).toEqual(["token-c"]);

    const byToken = await getEnrollmentTokens({ search: "TOKEN-B", pageSize: 10 });
    expect(byToken.tokens.map((token) => token.id)).toEqual(["token-b"]);
  });

  test("scopes schedule groups to the displayed week and selects minimal course and member columns", async () => {
    const schedule = await getAdminScheduleData(0);

    expect(schedule.courses.map((course) => course.id).sort()).toEqual(["course-fisika", "course-kalkulus"]);
    expect(Object.keys(schedule.courses[0]).sort()).toEqual(["id", "title"]);

    expect(schedule.groups.map((group) => group.id).sort()).toEqual(["group-current", "group-null-dates"]);
    const current = schedule.groups.find((group) => group.id === "group-current")!;
    expect(current.courses.map((course) => course.courseId)).toEqual(["course-kalkulus"]);
    expect(Object.keys(current.members[0].user).sort()).toEqual(["email", "id", "name"]);
  });
});
