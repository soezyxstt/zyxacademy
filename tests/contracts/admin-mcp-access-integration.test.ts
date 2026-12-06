import { adminMcpTestPrincipal, seedAdminMcpAuthority } from "../helpers/admin-mcp-authority";
import { beforeAll, afterAll, expect, mock, test } from "bun:test";
import { createPostgresTestDb } from "../helpers/postgres";
import { eq } from "drizzle-orm";
import * as schema from "@/db/schema";
const { client, testDb: database } = await createPostgresTestDb();
mock.module("@/lib/db", () => ({ db: database })); mock.module("@/db", () => ({ db: database })); mock.module("server-only", () => ({}));
mock.module("@/lib/authoring/mcp-auth", () => ({ MCP_MANUAL_CLIENT_ID: "zyx-admin-connection", requireMcpScope: (p: { scopes: string[] }, scope: string) => { if (!p.scopes.includes(scope)) throw new Error(`AUTHORING_MCP_SCOPE_REQUIRED:${scope}`); }, resolveMcpAdmin: async () => undefined }));
process.env.BETTER_AUTH_SECRET = "local-only-access-integration-signing-key";
const { registerAccessTools } = await import("@/lib/admin-mcp/access-tools");
const handlers = new Map<string, (input: Record<string, unknown>) => Promise<any>>();
const scopes = ["users:read", "users:roles:write", "users:status:write"];
const principal = adminMcpTestPrincipal({ userId: "admin", actorId: "admin", sessionId: "session", authMethod: "oauth", scopes });
function register(extra: string[] = []) { registerAccessTools({ registerTool: (name: string, _config: unknown, fn: (input: Record<string, unknown>) => Promise<any>) => handlers.set(name, fn) } as never, { ...principal, scopes: [...scopes, ...extra] }); }
register();
const call = async (name: string, input: Record<string, unknown>) => (await handlers.get(name)!({ expectedEnvironment: "local", expectedOrigin: process.env.BETTER_AUTH_URL || "http://localhost:3000", ...input })).structuredContent;
let sequence = 0;
async function commit(name: string, input: Record<string, unknown>) { const target = { ...input, requestKey: `access-action-${++sequence}` }; const plan = await call(name, target); expect(plan.ok).toBe(true); return call(name, { ...target, dryRun: false, confirmationToken: plan.data.confirmationToken }); }
beforeAll(async () => {  for (const id of ["admin", "student"]) { await database.insert(schema.user).values({ id, name: id, email: `${id}@example.test`, role: id === "admin" ? "admin" : "student" }); await database.insert(schema.pengguna).values({ id }); } for (const id of ["susp-target", "susp-bystander"]) { await database.insert(schema.user).values({ id, name: id, email: `${id}@example.test`, role: "student" }); await database.insert(schema.pengguna).values({ id }); } const expiresAt = new Date("2099-01-01T00:00:00Z"); await database.insert(schema.session).values([{ id: "susp-target-session-1", userId: "susp-target", token: "fixture-susp-target-1", expiresAt }, { id: "susp-target-session-2", userId: "susp-target", token: "fixture-susp-target-2", expiresAt }, { id: "susp-bystander-session", userId: "susp-bystander", token: "fixture-susp-bystander", expiresAt }]); await seedAdminMcpAuthority(database, principal, [...scopes, "users:roles:admin"]); });
afterAll(async () => { await client.close(); });
test("personal email requires a separate grant", async () => {
  const read = await call("users.get", { id: "student" }); expect(read.data.email).toBeUndefined();
  expect((await call("users.get", { id: "student", includeEmail: true })).error).toBe("AUTHORING_MCP_SCOPE_REQUIRED");
});
test("role grant cannot escalate to admin without the extra scope", async () => {
  const current = (await call("users.get", { id: "student" })).data;
  expect((await commit("users.set_roles", { id: "student", expectedRevision: current.revision, roles: ["admin"] })).error).toBe("AUTHORING_MCP_SCOPE_REQUIRED");
  expect((await database.select().from(schema.user).where(eq(schema.user.id, "student")))[0].role).toBe("student");
  register(["users:roles:admin"]);
  expect((await commit("users.set_roles", { id: "student", expectedRevision: current.revision, roles: ["admin"] })).ok).toBe(true);
  expect((await database.select().from(schema.user).where(eq(schema.user.id, "student")))[0].role).toBe("admin"); register();
});
test("self demotion and suspension are rejected, stale status changes cannot overwrite", async () => {
  const admin = (await call("users.get", { id: "admin" })).data;
  expect((await commit("users.set_roles", { id: "admin", expectedRevision: admin.revision, roles: ["murid"] })).error).toBe("SELF_ADMIN_CHANGE");
  expect((await commit("users.set_status", { id: "admin", expectedRevision: admin.revision, status: "suspended" })).error).toBe("SELF_ADMIN_CHANGE");
  const student = (await call("users.get", { id: "student" })).data;
  expect((await commit("users.set_status", { id: "student", expectedRevision: student.revision, status: "suspended" })).ok).toBe(true);
  expect((await commit("users.set_status", { id: "student", expectedRevision: student.revision, status: "active" })).error).toBe("REVISION_CONFLICT");
});

test("MCP suspension revokes only the target sessions and reactivation recreates none", async () => {
  const sessionsFor = async (userId: string) => (await database.select({ id: schema.session.id }).from(schema.session).where(eq(schema.session.userId, userId))).map(row => row.id).sort();
  const admin = (await call("users.get", { id: "admin" })).data;
  expect((await commit("users.set_status", { id: "admin", expectedRevision: admin.revision, status: "suspended" })).error).toBe("SELF_ADMIN_CHANGE");
  expect(await sessionsFor("admin")).toEqual(["session"]);
  const target = (await call("users.get", { id: "susp-target" })).data;
  expect((await commit("users.set_status", { id: "susp-target", expectedRevision: target.revision, status: "suspended" })).ok).toBe(true);
  expect(await sessionsFor("susp-target")).toEqual([]);
  expect(await sessionsFor("susp-bystander")).toEqual(["susp-bystander-session"]);
  expect(await sessionsFor("admin")).toEqual(["session"]);
  expect((await call("users.get", { id: "admin" })).ok).toBe(true);
  const suspended = (await call("users.get", { id: "susp-target" })).data;
  expect(suspended.status).toBe("suspended");
  expect((await commit("users.set_status", { id: "susp-target", expectedRevision: suspended.revision, status: "active" })).ok).toBe(true);
  expect(await sessionsFor("susp-target")).toEqual([]);
  expect(await sessionsFor("susp-bystander")).toEqual(["susp-bystander-session"]);
});

test("user filters apply before pagination and do not search private email", async () => {
  const result = await call("users.list", { search: "STUDENT", limit: 1 });
  expect(result.ok).toBe(true);
  expect(result.data.map((row: { id: string }) => row.id)).toEqual(["student"]);
  expect(result.data[0].email).toBeUndefined();
  expect((await call("users.list", { id: "student", status: "active" })).data).toEqual([]);
  expect((await call("users.list", { id: "student", status: "suspended" })).data).toHaveLength(1);
  expect((await call("users.list", { search: "example.test" })).data).toEqual([]);
  expect((await call("users.list", { search: "%" })).data).toEqual([]);
});
