import { createHash } from "node:crypto";
import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import { eq } from "drizzle-orm";
import * as schema from "@/db/schema";
import { createPostgresTestDb } from "../helpers/postgres";
import { adminMcpTestPrincipal, seedAdminMcpAuthority } from "../helpers/admin-mcp-authority";

// Isolated PostgreSQL fixture, with no external app or provider mutation.
const { client, testDb: db } = await createPostgresTestDb();
const actorId = "quota-ops-admin";
const chat = { actorId, sessionId: "quota-ops-session", chatId: "quota-chat", grantIds: [] as string[] };
mock.module("server-only", () => ({}));
mock.module("@/db", () => ({ db }));
mock.module("@/lib/db", () => ({ db }));
mock.module("@/lib/auth-session", () => ({ getAuthSession: async () => ({ user: { id: actorId, role: "admin" } }) }));
mock.module("next/cache", () => ({ revalidatePath: () => undefined }));
process.env.BETTER_AUTH_URL = "http://localhost:3100";
process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3100";
process.env.ZYX_MCP_ENVIRONMENT = "local";
process.env.BETTER_AUTH_SECRET = "local-only-ops-token-quota-fixture";

const { browserOperations } = await import("@/lib/admin-ops-ai/registered-operations");
const { createBrowserOperationTools } = await import("@/lib/admin-ops-ai/operation-tools");
const { confirmAdminOperation, readApprovedOperation } = await import("@/lib/admin-ops-ai/operation-approvals");
const { executeOpsAiTool, OPS_TOOL_DEFINITIONS } = await import("@/lib/admin-ops-ai/runtime-tools");
const { executeToolCall, executeConfirmedProposal } = await import("@/lib/admin-ops-ai/tools");
const { proposalStore } = await import("@/lib/admin-ops-ai/proposal-store");
const { saveCourseWithCanonicalProjection } = await import("@/lib/academic/course-canonical-sync");
const options = { toolCallId: "quota-tool-call", messages: [] };
const courseId = "quota-course";

beforeAll(async () => {
  await db.insert(schema.user).values({ id: actorId, name: "Admin", email: "quota-admin@example.test" });
  await seedAdminMcpAuthority(db, adminMcpTestPrincipal({ ...chat, userId: actorId, authMethod: "session", scopes: [] }));
  await saveCourseWithCanonicalProjection({ id: courseId, title: "Quota fixture", category: "Matematika", isNew: true, actorId });
});
afterAll(async () => { await client.close(); });

const tokenInput = {
  name: "Token Ops custom", courseIds: [courseId], capacity: 80,
  academicYear: "2026/2027", semester: "Ganjil",
  startDate: "2026-11-01T00:00:00Z", endDate: "2099-01-31T23:59:00Z",
};
async function prepareToken(input: Record<string, unknown>, allowWrites = true) {
  return await createBrowserOperationTools(chat, "quota-run", allowWrites).use_admin_operation.execute!(
    { operation: "tokens.create", argumentsJson: JSON.stringify(input) }, options,
  ) as { summary: string; proposal?: { id: string; approval?: string; preview: { fields?: Array<{ label: string; value: string }> } }; data?: unknown };
}
async function readTokenGroup(groupId: string) {
  const [group] = await db.select().from(schema.groups).where(eq(schema.groups.id, groupId));
  const [token] = await db.select().from(schema.enrollmentTokens).where(eq(schema.enrollmentTokens.groupId, groupId));
  return { group, token };
}

test("Ops exposes the shared token schema and keeps credential and provider exclusions", () => {
  const registry = browserOperations(chat);
  expect(registry.get("tokens.create")?.policy).toBe("once");
  expect(registry.get("tokens.create")?.protocol).toBe("plan");
  expect(registry.get("tokens.create")?.input.safeParse({ ...tokenInput, totalQuotaSessions: 0 }).success).toBe(true);
  expect(registry.has("tokens.reveal")).toBe(false);
  expect(registry.has("notifications.send")).toBe(false);
  expect(registry.has("forms.responses.export_sheet")).toBe(false);
  expect(registry.get("tokens.create")?.input.shape.confirmationToken).toBeUndefined();
});

for (const total of [0, 5, 10, 37]) {
  test(`shared Ops token creation persists ${total} sessions only after one-time approval`, async () => {
    const before = await db.select().from(schema.enrollmentTokens);
    const prepared = await prepareToken({ ...tokenInput, totalQuotaSessions: total });
    expect(prepared.proposal?.approval).toBe("once");
    const impact = prepared.proposal!.preview.fields!.find(field => field.label === "Dampak");
    expect(impact).toBeDefined();
    expect(JSON.parse(impact!.value)).toMatchObject({ packageType: "custom", totalQuotaSessions: total, weeklyQuotaSessions: total });
    expect(await db.select().from(schema.enrollmentTokens)).toHaveLength(before.length);
    const id = prepared.proposal!.id;
    expect((await confirmAdminOperation(chat, id, chat.chatId, "chat")).success).toBe(false);
    expect((await confirmAdminOperation({ ...chat, sessionId: "other-session" }, id, chat.chatId, "once")).success).toBe(false);
    expect((await confirmAdminOperation(chat, id, chat.chatId, "once")).success).toBe(true);
    const receipt = await readApprovedOperation(chat, id);
    expect(receipt?.status).toBe("applied");
    const result = receipt!.data as { target: string; token?: string };
    expect(result.token).toBeUndefined();
    const read = await browserOperations(chat).get("tokens.get")!.invoke({
      id: result.target, expectedEnvironment: "local", expectedOrigin: "http://localhost:3100",
    });
    expect(read.structuredContent?.ok).toBe(true);
    const metadata = read.structuredContent!.data as { groupId: string; token?: string };
    expect(metadata.token).toBeUndefined();
    const { group, token } = await readTokenGroup(metadata.groupId);
    expect(group.totalQuotaSessions).toBe(total);
    expect(group.weeklyQuotaSessions).toBe(total);
    expect(group.packageType).toBe("custom");
    expect(token.capacity).toBe(80);
    expect((await confirmAdminOperation(chat, id, chat.chatId, "once")).success).toBe(true);
    expect(await db.select().from(schema.enrollmentTokens)).toHaveLength(before.length + 1);
  });
}

test("read-only mode and invalid quotas cannot prepare a token mutation", async () => {
  const before = await db.select().from(schema.enrollmentTokens);
  expect((await prepareToken({ ...tokenInput, totalQuotaSessions: 0 }, false)).proposal).toBeUndefined();
  for (const quota of [
    { packageType: "custom" },
    { totalQuotaSessions: -1 },
    { totalQuotaSessions: 1.5 },
    { totalQuotaSessions: 100001 },
    { totalQuotaSessions: 0, weeklyQuotaSessions: 1 },
  ]) {
    expect((await prepareToken({ ...tokenInput, ...quota })).proposal).toBeUndefined();
  }
  const missing = await prepareToken({ ...tokenInput, packageType: "custom" });
  expect(missing.data).toMatchObject({ error: "CUSTOM_QUOTA_REQUIRED", action: "correct_input" });
  expect((missing.data as { recovery: string }).recovery).toContain("totalQuotaSessions");
  expect(await db.select().from(schema.enrollmentTokens)).toHaveLength(before.length);
});

for (const total of [0, 5, 10, 37]) {
  test(`legacy proposal preview, stored payload and executor preserve ${total} sessions`, async () => {
    const before = await db.select().from(schema.enrollmentTokens);
    const prepared = await executeOpsAiTool("propose_create_token", {
      courseIds: courseId, capacity: "80", packageType: "custom", totalQuotaSessions: total,
    }, { actorId, callerRole: "admin" });
    expect(prepared.proposal).toBeDefined();
    expect(prepared.proposal!.preview.fields).toContainEqual({ label: "Total Sesi", value: String(total) });
    const stored = await proposalStore.getProposal(prepared.proposal!.id);
    expect(stored!.payload).toMatchObject({ capacity: 80, packageType: "custom", totalQuotaSessions: total, weeklyQuotaSessions: total });
    expect(await db.select().from(schema.enrollmentTokens)).toHaveLength(before.length);
    const executed = await proposalStore.executeProposal({ proposalId: prepared.proposal!.id, actorId });
    expect(executed.success).toBe(true);
    const { group, token } = await readTokenGroup(String(executed.result!.groupId));
    expect(executed.result!.token).toBe(token.token);
    expect(executed.result!.token).toMatch(/^Zyx-[A-Z0-9]{8,32}-80-1$/);
    expect((token as { tokenHash?: string }).tokenHash).toBe(createHash("sha256").update(String(executed.result!.token)).digest("hex"));
    expect(group.name).not.toContain(String(executed.result!.token));
    expect(group.notes ?? "").not.toContain(String(executed.result!.token));
    expect(group.totalQuotaSessions).toBe(total);
    expect(group.weeklyQuotaSessions).toBe(total);
    expect(token.capacity).toBe(80);
    expect((await proposalStore.executeProposal({ proposalId: prepared.proposal!.id, actorId })).idempotent).toBe(true);
    expect(await db.select().from(schema.enrollmentTokens)).toHaveLength(before.length + 1);
  });
}

test("legacy compatibility tool and direct domain preserve explicit weekly zero", async () => {
  const input = { courseIds: courseId, capacity: "25", totalQuotaSessions: 10, weeklyQuotaSessions: 0 };
  const proposed = await executeToolCall("propose_create_token", input);
  expect(proposed.proposal!.params).toMatchObject({ capacity: 25, packageType: "custom", totalQuotaSessions: 10, weeklyQuotaSessions: 0 });
  const executed = await executeConfirmedProposal(proposed.proposal!);
  expect(executed.success).toBe(true);
  const [legacyToken] = await db.select().from(schema.enrollmentTokens).where(eq(schema.enrollmentTokens.token, String(executed.result!.token)));
  expect((await readTokenGroup(legacyToken.groupId!)).group.weeklyQuotaSessions).toBe(0);

  const direct = await executeOpsAiTool("create_enrollment_token", { ...input, courseIds: [courseId], capacity: 25 }, { actorId, callerRole: "admin" });
  const data = direct.data as { tokenId: string; totalQuotaSessions: number; weeklyQuotaSessions: number };
  const [token] = await db.select().from(schema.enrollmentTokens).where(eq(schema.enrollmentTokens.id, data.tokenId));
  const { group } = await readTokenGroup(token.groupId!);
  expect(group.totalQuotaSessions).toBe(10);
  expect(group.weeklyQuotaSessions).toBe(0);
  expect(token.capacity).toBe(25);
});

test("legacy tools reject invalid capacities and custom quotas without silently using presets", async () => {
  const before = await db.select().from(schema.enrollmentTokens);
  for (const capacity of [0, -1, 1.5, 1001, "3people"]) {
    await expect(executeOpsAiTool("propose_create_token", { courseIds: courseId, capacity, totalQuotaSessions: 5 }, { actorId })).rejects.toThrow();
  }
  await expect(executeOpsAiTool("propose_create_token", { courseIds: courseId, capacity: "3", packageType: "custom" }, { actorId })).rejects.toThrow("CUSTOM_QUOTA_REQUIRED");
  await expect(executeOpsAiTool("create_enrollment_token", { courseIds: [courseId], capacity: 3, totalQuotaSessions: 0, weeklyQuotaSessions: 1 }, { actorId, callerRole: "admin" })).rejects.toThrow("INVALID_WEEKLY_QUOTA");
  expect(OPS_TOOL_DEFINITIONS.propose_create_token.inputSchema.safeParse({ courseIds: courseId, capacity: "80", totalQuotaSessions: 0 }).success).toBe(true);
  expect(await db.select().from(schema.enrollmentTokens)).toHaveLength(before.length);
});

test("old custom proposals without a total fail instead of granting 15 sessions", async () => {
  const before = await db.select().from(schema.enrollmentTokens);
  const { publicProposal } = await proposalStore.createProposal({
    runId: "old-custom-run", stepId: "old-custom-step", actorId, type: "create_token",
    title: "Old custom token", description: "Compatibility fixture",
    preview: { summary: "Custom token with no recorded total" },
    payload: { courseIds: [courseId], capacity: 3, packageType: "custom" },
  });
  const result = await proposalStore.executeProposal({ proposalId: publicProposal.id, actorId });
  expect(result.success).toBe(false);
  expect(result.error).toContain("CUSTOM_QUOTA_REQUIRED");
  expect(await db.select().from(schema.enrollmentTokens)).toHaveLength(before.length);
});

test("old preset proposals retain their session quota", async () => {
  const { publicProposal } = await proposalStore.createProposal({
    runId: "old-preset-run", stepId: "old-preset-step", actorId, type: "create_token",
    title: "Old preset token", description: "Compatibility fixture",
    preview: { summary: "Regular token" },
    payload: { courseIds: [courseId], capacity: 3, packageType: "reguler_15" },
  });
  const result = await proposalStore.executeProposal({ proposalId: publicProposal.id, actorId });
  expect(result.success).toBe(true);
  const { group } = await readTokenGroup(String(result.result!.groupId));
  expect(group.totalQuotaSessions).toBe(15);
  expect(group.weeklyQuotaSessions).toBe(15);
  expect(group.packageType).toBe("reguler_15");
});
