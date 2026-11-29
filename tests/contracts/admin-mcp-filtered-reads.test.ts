import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import { createPostgresTestDb } from "../helpers/postgres";
import * as schema from "@/db/schema";
const { client, testDb: database } = await createPostgresTestDb();
mock.module("@/lib/db", () => ({ db: database }));
mock.module("@/db", () => ({ db: database }));
mock.module("@/lib/authoring/mcp-auth", () => ({
  MCP_MANUAL_CLIENT_ID: "zyx-admin-connection",
  requireMcpScope: (p: { scopes: string[] }, scope: string) => { if (!p.scopes.includes(scope)) throw new Error(`AUTHORING_MCP_SCOPE_REQUIRED:${scope}`); },
  resolveMcpAdmin: async () => undefined,
}));
const { registerOperationsTools } = await import("@/lib/admin-mcp/operations-tools");
const handlers = new Map<string, (input: Record<string, unknown>) => Promise<any>>();
const principal = { userId: "admin", actorId: "admin", sessionId: "session", authMethod: "oauth" as const, scopes: ["courses:read", "groups:read", "access:read", "schedules:read", "jobs:read"] };
registerOperationsTools({ registerTool: (name: string, _config: unknown, handler: (input: Record<string, unknown>) => Promise<any>) => handlers.set(name, handler) } as never, principal);
const call = async (name: string, input: Record<string, unknown>) => (await handlers.get(name)!({ expectedEnvironment: "local", expectedOrigin: process.env.BETTER_AUTH_URL || "http://localhost:3000", ...input })).structuredContent;
const ids = (result: { data: { id: string }[] }) => result.data.map(row => row.id);
beforeAll(async () => {
  await database.insert(schema.user).values({ id: "admin", name: "Admin", email: "admin@example.test" });
  await database.insert(schema.courses).values([{ id: "a", title: "Algebra", category: "Matematika" }, { id: "b", title: "Calculus 100%", category: "Matematika" }, { id: "c", title: "Token-only course", category: "Matematika" }]);
  await database.insert(schema.groups).values([{ id: "g-a", name: "Algebra group" }, { id: "g-b", name: "Calculus Zyx-ABCDEF12-1-1", status: "inactive" }]);
  await database.insert(schema.groupCourses).values([{ id: "gc-a", groupId: "g-a", courseId: "a" }, { id: "gc-b", groupId: "g-b", courseId: "b" }]);
  await database.insert(schema.enrollmentTokens).values([{ id: "t-a", token: "Zyx-ABCDEF34-1-1", groupId: "g-a", expiresAt: new Date("2000-01-01") }, { id: "t-b", token: "Zyx-ABCDEF12-1-1", groupId: "g-b", expiresAt: new Date("2099-01-01") }]);
  await database.insert(schema.enrollmentTokenCourses).values([{ tokenId: "t-a", courseId: "a" }, { tokenId: "t-b", courseId: "b" }, { tokenId: "t-b", courseId: "c" }]);
  await database.insert(schema.academicSchedules).values([{ id: "s-a", title: "First", courseId: "a", type: "quiz", startDate: new Date("2026-12-01T02:00:00Z"), status: "published" }, { id: "s-b", title: "Second", courseId: "b", type: "quiz", startDate: new Date("2026-12-02T02:00:00Z"), status: "draft" }]);
  await database.insert(schema.aiGenerationJobs).values([{ id: "j-a", tutorId: "admin", courseId: "a", status: "completed", targetCount: 1, promptParameters: { secret: "do not expose" } }, { id: "j-b", tutorId: "admin", courseId: "b", status: "failed", targetCount: 1, promptParameters: {} }]);
});
afterAll(async () => { await client.close(); });
test("course search is literal, case insensitive, and applied before limit", async () => {
  expect(ids(await call("courses.list", { search: "CALCULUS", limit: 1 }))).toEqual(["b"]);
  expect(ids(await call("courses.list", { search: "%" }))).toEqual(["b"]);
  expect(ids(await call("courses.list", { id: "a", search: "Calculus" }))).toEqual([]);
});
test("group search and course filters do not expose or permit probing activation codes", async () => {
  const result = await call("groups.list", { courseId: "b", status: "inactive", search: "calculus", limit: 1 });
  expect(ids(result)).toEqual(["g-b"]);
  expect(result.data[0].name).toBe("Calculus Token aktivasi");
  expect(ids(await call("groups.list", { search: "ABCDEF12" }))).toEqual([]);
  expect(ids(await call("groups.list", { courseId: "b", status: "active" }))).toEqual([]);
  expect(ids(await call("groups.list", { courseId: "c", status: "inactive" }))).toEqual(["g-b"]);
});
test("token filters preserve secrecy and distinguish expiry from capacity", async () => {
  const result = await call("tokens.list", { courseId: "b", groupId: "g-b", expiry: "unexpired", limit: 1 });
  expect(ids(result)).toEqual(["t-b"]);
  expect(result.data[0].token).toBeUndefined();
  expect(ids(await call("tokens.list", { expiry: "expired" }))).toEqual(["t-a"]);
});
test("schedule range filters use absolute time and exclusive end", async () => {
  expect(ids(await call("schedules.list", { type: "quiz", startsFrom: "2026-12-01T09:00:00+07:00", startsBefore: "2026-12-02T09:00:00+07:00" }))).toEqual(["s-a"]);
  expect(ids(await call("schedules.list", { courseId: "b", status: "draft", limit: 1 }))).toEqual(["s-b"]);
  expect((await call("schedules.list", { startsFrom: "2026-12-03T00:00:00Z", startsBefore: "2026-12-01T00:00:00Z" })).error).toBe("INVALID_DATE_RANGE");
});
test("job filters run before limit and do not include prompts", async () => {
  const result = await call("jobs.list", { courseId: "b", status: "failed", limit: 1 });
  expect(ids(result)).toEqual(["j-b"]);
  expect(result.data[0].promptParameters).toBeUndefined();
  expect((await call("jobs.list", { status: "unknown" })).error).toBe("INVALID_INPUT");
});
