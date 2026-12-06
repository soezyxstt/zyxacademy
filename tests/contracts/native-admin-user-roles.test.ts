import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import { eq } from "drizzle-orm";
import * as tables from "@/db/schema";
import { handleNativeUserStatus } from "@/lib/native/academic/administration/user-status-handler";
import { createPostgresTestDb } from "../helpers/postgres";

const { testDb, client } = await createPostgresTestDb();
mock.module("@/db", () => ({ db: testDb }));
mock.module("server-only", () => ({}));
mock.module("next/cache", () => ({ revalidatePath() {} }));
let mockRouteSession: { user: { id: string; role: string } } | null = null;
mock.module("@/lib/auth", () => ({
  auth: { api: { getSession: async () => mockRouteSession } },
}));
mock.module("next/headers", () => ({ headers: async () => new Headers() }));
const { saveNativeUserRoles } = await import("@/lib/native/academic/administration/user-roles-service");
const { lockAdminUserRoles } = await import("@/lib/admin/user-roles");
const { lockAdminUserStatus, lockAdminUserStatusActors, updateAdminUserStatus } = await import("@/lib/admin/user-status");
const { GET: authoringContextGet } = await import("@/app/api/admin/authoring-context/route");
const admin = "roles-admin", target = "roles-target";
const origin = "https://roles.example.test";
beforeAll(async () => {
  await testDb.insert(tables.user).values([
    { id: admin, name: "Admin", email: "admin@example.test", role: "admin" },
    { id: target, name: "Target", email: "target@example.test", role: "teacher" },
  ]);
  await testDb.insert(tables.peran).values({ id: "roles-admin-nonstandard", code: "admin" }).onConflictDoNothing();
  const [seed] = await testDb.select().from(tables.peran).where(eq(tables.peran.code, "admin"));
  await testDb.insert(tables.pengguna).values([{ id: admin }, { id: target, status: "suspended" }]);
  await testDb.insert(tables.penggunaPeran).values({ id: "roles-membership", penggunaId: admin, peranId: seed.id, source: "test" });
  await testDb.insert(tables.session).values([admin, target].map((id) => ({
    id: id + "-session", userId: id, token: id + "-token", expiresAt: new Date(Date.now() + 300000),
  })));
});
afterAll(() => client.close());

function patch(id: string, data: object, key = crypto.randomUUID(), actorId = admin, sessionId = actorId + "-session") {
  return handleNativeUserStatus(new Request(origin, {
    method: "PATCH", headers: { origin, "content-type": "application/json", "idempotency-key": key },
    body: JSON.stringify({ accountId: actorId, confirmed: true, ...data }),
  }), ["users", id, "roles"], origin, {
    session: async () => ({ user: { id: actorId }, session: { id: sessionId } }),
    hasAdmin: async () => true, saveRoles: saveNativeUserRoles,
    save: async () => { throw new Error("Unexpected status write"); },
  });
}

test("confirmed role replacement preserves suspension, synchronizes legacy role and replays once", async () => {
  const current = await testDb.transaction(tx => lockAdminUserRoles(tx as unknown as Parameters<typeof lockAdminUserRoles>[0], target));
  expect(current.roles).toEqual([]);
  const draft = { expectedRevision: current.revision, roles: ["admin", "tutor"] };
  const key = crypto.randomUUID();
  expect((await patch(target, { ...draft, confirmed: false }, key)).status).toBe(422);
  expect((await patch(target, { ...draft, roles: ["admin", "admin"] }, key)).status).toBe(422);
  const saved = await patch(target, draft, key);
  expect(saved.status).toBe(200);
  expect(await (await patch(target, draft, key)).json()).toEqual(await saved.json());
  expect((await patch(target, { ...draft, roles: ["murid"] }, key)).status).toBe(409);
  expect((await patch(target, draft)).status).toBe(409);
  expect((await testDb.transaction(tx => lockAdminUserRoles(tx as unknown as Parameters<typeof lockAdminUserRoles>[0], target))).roles).toEqual(["admin", "tutor"]);
  const [account] = await testDb.select({ role: tables.user.role, status: tables.pengguna.status })
    .from(tables.user).innerJoin(tables.pengguna, eq(tables.user.id, tables.pengguna.id)).where(eq(tables.user.id, target));
  expect(account).toEqual({ role: "admin", status: "suspended" });
  expect(await testDb.select().from(tables.auditMutasi).where(eq(tables.auditMutasi.entityType, "native_user_roles"))).toHaveLength(1);
});

test("checks live Admin authority, session, account binding and self-demotion before writing", async () => {
  const { revision } = await testDb.transaction(tx => lockAdminUserRoles(tx as unknown as Parameters<typeof lockAdminUserRoles>[0], admin));
  const draft = { expectedRevision: revision, roles: ["murid"] };
  expect((await patch(admin, draft)).status).toBe(422);
  expect((await patch(admin, draft, crypto.randomUUID(), target)).status).toBe(403);
  expect((await patch(target, draft, crypto.randomUUID(), admin, "missing")).status).toBe(401);
  expect((await patch(admin, { ...draft, accountId: target })).status).toBe(403);
  expect((await testDb.transaction(tx => lockAdminUserRoles(tx as unknown as Parameters<typeof lockAdminUserRoles>[0], admin))).roles).toEqual(["admin"]);
});

type AppTransaction = Parameters<typeof lockAdminUserStatus>[0];
async function changeUserStatus(targetId: string, status: "active" | "suspended", actorId = admin) {
  return testDb.transaction(async (tx) => {
    const appTx = tx as unknown as AppTransaction;
    await lockAdminUserStatusActors(appTx, actorId, targetId);
    const locked = await lockAdminUserStatus(appTx, targetId);
    return updateAdminUserStatus(appTx, locked, actorId, status);
  });
}
const sessionsOf = (userId: string) => testDb.select({ id: tables.session.id }).from(tables.session).where(eq(tables.session.userId, userId));

test("self-suspension throws SELF_SUSPENSION and deletes nothing", async () => {
  let error: unknown;
  try {
    await changeUserStatus(admin, "suspended", admin);
  } catch (caught) {
    error = caught;
  }
  expect(error).toBeInstanceOf(Error);
  expect((error as Error).message).toBe("SELF_SUSPENSION");
  expect(await sessionsOf(admin)).toHaveLength(1);
  const [row] = await testDb.select({ status: tables.pengguna.status }).from(tables.pengguna).where(eq(tables.pengguna.id, admin));
  expect(row.status).toBe("active");
});

test("migrated admin route rejects a suspended admin and still serves an active admin", async () => {
  mockRouteSession = { user: { id: target, role: "admin" } };
  const suspended = await authoringContextGet();
  expect(suspended.status).toBe(403);
  expect(await suspended.json()).toEqual({ error: "AUTHORING_CONTEXT_FORBIDDEN" });

  mockRouteSession = { user: { id: admin, role: "admin" } };
  const active = await authoringContextGet();
  expect(active.status).toBe(410);
});

test("suspending a user deletes only that user's sessions in the same transaction", async () => {
  await changeUserStatus(target, "active");
  await testDb.insert(tables.session).values({
    id: target + "-session-2", userId: target, token: target + "-token-2", expiresAt: new Date(Date.now() + 300000),
  });
  expect(await sessionsOf(target)).toHaveLength(2);

  await changeUserStatus(target, "suspended");

  expect(await sessionsOf(target)).toHaveLength(0);
  expect(await sessionsOf(admin)).toHaveLength(1);
  const [row] = await testDb.select({ status: tables.pengguna.status }).from(tables.pengguna).where(eq(tables.pengguna.id, target));
  expect(row.status).toBe("suspended");
});

test("reactivating a suspended user recreates no sessions and does not error", async () => {
  const revision = await changeUserStatus(target, "active");
  expect(revision.status).toBe("active");
  expect(await sessionsOf(target)).toHaveLength(0);

  mockRouteSession = { user: { id: target, role: "admin" } };
  expect((await authoringContextGet()).status).toBe(410);
});
