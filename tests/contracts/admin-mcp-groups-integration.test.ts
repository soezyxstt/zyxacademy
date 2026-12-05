import { adminMcpTestPrincipal, seedAdminMcpAuthority } from "../helpers/admin-mcp-authority";
import { beforeAll, afterAll, expect, mock, test } from "bun:test";
import { createPostgresTestDb } from "../helpers/postgres";
import { eq } from "drizzle-orm";
import * as schema from "@/db/schema";
const { client, testDb: database } = await createPostgresTestDb();
mock.module("server-only", () => ({}));
mock.module("@/lib/db", () => ({ db: database })); mock.module("@/db", () => ({ db: database }));
mock.module("@/lib/authoring/mcp-auth", () => ({ MCP_MANUAL_CLIENT_ID: "zyx-admin-connection", requireMcpScope: (p: { scopes: string[] }, scope: string) => { if (!p.scopes.includes(scope)) throw new Error(`AUTHORING_MCP_SCOPE_REQUIRED:${scope}`); }, resolveMcpAdmin: async () => undefined }));
process.env.BETTER_AUTH_SECRET = "local-only-group-integration-signing-key";
const { registerGroupTools } = await import("@/lib/admin-mcp/group-tools");
const { hashEnrollmentTokenCode } = await import("@/lib/groups/enrollment-token-lifecycle");
const { saveCourseWithCanonicalProjection } = await import("@/lib/academic/course-canonical-sync");
const handlers = new Map<string, (input: Record<string, unknown>) => Promise<any>>();
const principal = adminMcpTestPrincipal({ userId: "admin", actorId: "admin", sessionId: "session", authMethod: "oauth" as const, scopes: ["groups:read", "groups:write", "access:read", "access:write", "access:secrets:read"] });
registerGroupTools({ registerTool: (name: string, _config: unknown, fn: (input: Record<string, unknown>) => Promise<any>) => handlers.set(name, fn) } as never, principal);
const call = async (name: string, input: Record<string, unknown>) => (await handlers.get(name)!({ expectedEnvironment: "local", expectedOrigin: process.env.BETTER_AUTH_URL || "http://localhost:3000", ...input })).structuredContent;
let sequence = 0;
async function commit(name: string, input: Record<string, unknown>) { const target = { ...input, requestKey: input.requestKey ?? `group-action-${++sequence}` }; const plan = await call(name, target); expect(plan.ok).toBe(true); return call(name, { ...target, dryRun: false, confirmationToken: plan.data.confirmationToken }); }
beforeAll(async () => {  for (const id of ["admin", "one", "two"]) { await database.insert(schema.user).values({ id, name: id, email: `${id}@example.test` }); await database.insert(schema.pengguna).values({ id }); } await seedAdminMcpAuthority(database, principal); await saveCourseWithCanonicalProjection({ id: "math", title: "Math", category: "Matematika", isNew: true, actorId: "admin" }); });
afterAll(async () => { await client.close(); });
const definition = { name: "Study group", packageType: "reguler_15", academicYear: "2026/2027", semester: "Ganjil", startDate: "2026-11-01T00:00:00Z", endDate: "2099-01-31T23:59:00Z", courseIds: ["math"] };
let token: any;
test("token creation is idempotent, prefix is exact, audit receipt does not contain its secret", async () => {
  const input = { ...definition, capacity: 1, requestKey: "one-token-create" };
  const created = await commit("tokens.create", input); expect(created.ok).toBe(true); token = created.data;
  expect(token.token).toBeUndefined(); expect((await commit("tokens.create", input)).data.id).toBe(token.id);
  const revealed = await call("tokens.reveal", { id: token.id }); expect(revealed.data.token).toMatch(/^Zyx-[0-9A-F]{32}-1-1$/);
  const [stored] = await database.select().from(schema.enrollmentTokens).where(eq(schema.enrollmentTokens.id, token.id));
  expect((stored as { tokenHash?: string }).tokenHash).toBe(hashEnrollmentTokenCode(revealed.data.token));
  expect(JSON.stringify(await database.select().from(schema.auditMutasi))).not.toContain(revealed.data.token);
});
test("membership creates enrollment and enforces the token's capacity transactionally", async () => {
  const snapshot = (await call("groups.inspect", { id: token.groupId })).data;
  const added = await commit("groups.members.add", { id: token.groupId, expectedRevision: snapshot.revision, userId: "one", role: "leader" }); expect(added.ok).toBe(true);
  expect(await database.select().from(schema.enrollments).where(eq(schema.enrollments.userId, "one"))).toHaveLength(1);
  const full = await commit("groups.members.add", { id: token.groupId, expectedRevision: added.data.revision, userId: "two" }); expect(full.error).toBe("GROUP_CAPACITY_REACHED");
  expect(await database.select().from(schema.groupMembers)).toHaveLength(1);
});
test("revocation and member removal preserve enrolled learning access", async () => {
  const revoked = await commit("tokens.revoke", { id: token.id, expectedRevision: token.revision }); expect(revoked.data.expiresAt.getTime()).toBeLessThan(Date.now());
  const snapshot = (await call("groups.inspect", { id: token.groupId })).data;
  expect((await commit("groups.members.remove", { id: token.groupId, expectedRevision: snapshot.revision, userId: "one" })).ok).toBe(true);
  expect(await database.select().from(schema.enrollments).where(eq(schema.enrollments.userId, "one"))).toHaveLength(1);
});
test("quota correction has a reason and refuses impossible usage", async () => {
  const snapshot = (await call("groups.inspect", { id: token.groupId })).data;
  expect((await commit("groups.adjust_quota", { id: token.groupId, expectedRevision: snapshot.revision, totalQuotaSessions: 1, usedQuotaSessions: 2, weeklyQuotaSessions: 1, reason: "Correction" })).error).toBe("INVALID_QUOTA");
  const changed = await commit("groups.adjust_quota", { id: token.groupId, expectedRevision: snapshot.revision, totalQuotaSessions: 10, usedQuotaSessions: 1, weeklyQuotaSessions: 1, reason: "Correction" }); expect(changed.ok).toBe(true);
});

for (const totalQuotaSessions of [0, 5, 10, 37]) {
  test(`custom token ${totalQuotaSessions} sessions previews, persists and replays its exact quota`, async () => {
    const input = { ...definition, packageType: undefined, totalQuotaSessions, capacity: 2, requestKey: `custom-token-${totalQuotaSessions}` };
    const before = await database.select({ id: schema.enrollmentTokens.id }).from(schema.enrollmentTokens);
    const plan = await call("tokens.create", input);
    expect(plan.ok).toBe(true);
    expect(plan.data.impact).toMatchObject({ capacity: input.capacity, packageType: "custom", totalQuotaSessions, weeklyQuotaSessions: totalQuotaSessions });
    expect(plan.data.impact.target).toMatchObject({ packageType: "custom", totalQuotaSessions, weeklyQuotaSessions: totalQuotaSessions });
    expect(await database.select({ id: schema.enrollmentTokens.id }).from(schema.enrollmentTokens)).toHaveLength(before.length);
    const saved = await call("tokens.create", { ...input, dryRun: false, confirmationToken: plan.data.confirmationToken });
    expect(saved.ok).toBe(true);
    expect(saved.data).toMatchObject({ packageType: "custom", totalQuotaSessions, weeklyQuotaSessions: totalQuotaSessions });
    expect(saved.data.token).toBeUndefined();
    expect((await call("groups.inspect", { id: saved.data.groupId })).data.group).toMatchObject({ packageType: "custom", totalQuotaSessions, weeklyQuotaSessions: totalQuotaSessions, usedQuotaSessions: 0 });
    expect((await commit("tokens.create", input)).data.id).toBe(saved.data.id);
    expect(await database.select({ id: schema.enrollmentTokens.id }).from(schema.enrollmentTokens)).toHaveLength(before.length + 1);
  });
}

test("custom explicit weekly limit zero and a numeric preset override survive token creation", async () => {
  for (const weeklyQuotaSessions of [0, 2]) {
    const saved = await commit("tokens.create", { ...definition, packageType: "intensif_30", totalQuotaSessions: 5, weeklyQuotaSessions, capacity: 1 });
    expect(saved.ok).toBe(true);
    expect((await call("groups.inspect", { id: saved.data.groupId })).data.group).toMatchObject({ packageType: "custom", totalQuotaSessions: 5, weeklyQuotaSessions });
  }
});

test("invalid custom quotas fail before signing a plan and leave no token or group", async () => {
  const tokensBefore = await database.select({ id: schema.enrollmentTokens.id }).from(schema.enrollmentTokens);
  const groupsBefore = await database.select({ id: schema.groups.id }).from(schema.groups);
  const cases = [
    { fields: { packageType: "custom" }, error: "CUSTOM_QUOTA_REQUIRED" },
    { fields: { packageType: "custom", totalQuotaSessions: 5, weeklyQuotaSessions: 6 }, error: "INVALID_WEEKLY_QUOTA" },
    { fields: { packageType: "custom", totalQuotaSessions: 0, weeklyQuotaSessions: 1 }, error: "INVALID_WEEKLY_QUOTA" },
    { fields: { totalQuotaSessions: -1 }, error: "INVALID_INPUT" },
    { fields: { totalQuotaSessions: 1.5 }, error: "INVALID_INPUT" },
    { fields: { totalQuotaSessions: 100001 }, error: "INVALID_INPUT" },
  ];
  for (const { fields, error } of cases) {
    const result = await call("tokens.create", { ...definition, ...fields, capacity: 1, requestKey: `invalid-token-${++sequence}` });
    expect(result).toMatchObject({ ok: false, error });
    expect(result.data?.confirmationToken).toBeUndefined();
    if (error === "CUSTOM_QUOTA_REQUIRED") {
      expect(result.action).toBe("correct_input");
      expect(result.recovery).toContain("totalQuotaSessions");
    }
  }
  expect(await database.select({ id: schema.enrollmentTokens.id }).from(schema.enrollmentTokens)).toHaveLength(tokensBefore.length);
  expect(await database.select({ id: schema.groups.id }).from(schema.groups)).toHaveLength(groupsBefore.length);
});

test("named presets still persist their exact session counts", async () => {
  for (const [packageType, total] of [["reguler_15", 15], ["intensif_30", 30], ["super_intensif_45", 45]] as const) {
    const result = await commit("tokens.create", { ...definition, packageType, capacity: 1 });
    expect(result.ok).toBe(true);
    expect((await call("groups.inspect", { id: result.data.groupId })).data.group).toMatchObject({ packageType, totalQuotaSessions: total, weeklyQuotaSessions: total });
  }
});

test("group metadata edits preserve zero quota and partial quota edits do not pick a preset", async () => {
  const created = await commit("tokens.create", { ...definition, packageType: "custom", totalQuotaSessions: 0, capacity: 1 });
  let snapshot = (await call("groups.inspect", { id: created.data.groupId })).data;
  const metadata = { ...definition, name: "Materials only revised", packageType: undefined, id: created.data.groupId };
  const changed = await commit("groups.update", { ...metadata, expectedRevision: snapshot.revision });
  expect(changed.ok).toBe(true);
  expect(changed.data.group).toMatchObject({ name: metadata.name, packageType: "custom", totalQuotaSessions: 0, weeklyQuotaSessions: 0 });
  snapshot = changed.data;
  const increased = await commit("groups.update", { ...metadata, totalQuotaSessions: 5, expectedRevision: snapshot.revision });
  expect(increased.ok).toBe(true);
  expect(increased.data.group).toMatchObject({ packageType: "custom", totalQuotaSessions: 5, weeklyQuotaSessions: 5 });
  const weeklyOnly = await commit("groups.update", { ...metadata, weeklyQuotaSessions: 0, expectedRevision: increased.data.revision });
  expect(weeklyOnly.ok).toBe(true);
  expect(weeklyOnly.data.group).toMatchObject({ packageType: "custom", totalQuotaSessions: 5, weeklyQuotaSessions: 0 });
  const repeatedPackage = await commit("groups.update", { ...metadata, packageType: "custom", weeklyQuotaSessions: 2, expectedRevision: weeklyOnly.data.revision });
  expect(repeatedPackage.ok).toBe(true);
  expect(repeatedPackage.data.group).toMatchObject({ packageType: "custom", totalQuotaSessions: 5, weeklyQuotaSessions: 2 });
});

test("metadata-only group edits retain legacy preset labels and their weekly limit", async () => {
  for (const [total, weekly, packageType] of [[15, 1, "reguler_15"], [30, 2, "intensif_30"], [45, 3, "super_intensif_45"], [37, 5, "custom"]] as const) {
    const id = crypto.randomUUID();
    const packageName = "Existing package label";
    await database.insert(schema.groups).values({ id, name: "Legacy group", packageType, packageName, totalQuotaSessions: total, weeklyQuotaSessions: weekly });
    for (const quotaFields of [{ packageType: undefined }, { packageType }, { packageType, totalQuotaSessions: total, weeklyQuotaSessions: weekly }]) {
      const snapshot = (await call("groups.inspect", { id })).data;
      const result = await commit("groups.update", { ...definition, ...quotaFields, id, expectedRevision: snapshot.revision });
      expect(result.ok).toBe(true);
      expect(result.data.group).toMatchObject({ packageType, packageName, totalQuotaSessions: total, weeklyQuotaSessions: weekly });
    }
  }
});
