import { afterAll, beforeAll, expect, test } from "bun:test";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { multiSession } from "better-auth/plugins/multi-session";
import { and, eq } from "drizzle-orm";
import { account, pengguna, session, user, verification } from "@/db/schema";
import { accountSwitchPlugin } from "@/lib/auth/account-switch-plugin";
import { CREDENTIAL_ACCOUNT_HEADER } from "@/lib/auth/username-credential-policy";
import { usernameCredentialOptions, usernameCredentialPlugin } from "@/lib/auth/username-credential-plugin";
import { createUsernameCredential } from "@/lib/auth/username-credentials";
import type { AppDatabase } from "@/lib/db";
import { createPostgresTestDb } from "../helpers/postgres";

const origin = "http://127.0.0.1:3000";
const password = "local test password one";
const replacement = "local test password two";
let fixture: Awaited<ReturnType<typeof createPostgresTestDb>>;
let auth: ReturnType<typeof createAuth>;

function createAuth(db: AppDatabase) {
  return betterAuth({
    ...usernameCredentialOptions,
    baseURL: origin,
    secret: "local-tests-only-separate-credential-key",
    logger: { disabled: true },
    advanced: { disableOriginCheck: false },
    database: drizzleAdapter(db, { provider: "pg", schema: { account, session, user, verification } }),
    plugins: [usernameCredentialPlugin(), multiSession(), accountSwitchPlugin({
      isAccountAvailable: async (userId) => {
        const [identity] = await db.select().from(pengguna).where(eq(pengguna.id, userId));
        return identity?.status !== "suspended";
      },
    })],
  });
}

function post(path: string, body: Record<string, unknown>, extra: HeadersInit = {}) {
  return auth.handler(new Request(`${origin}/api/auth${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin, ...extra },
    body: JSON.stringify(body),
  }));
}

async function enroll(userId: string, displayUsername: string, rawPassword = password) {
  const { password: { hash } } = await auth.$context;
  return createUsernameCredential(fixture.testDb as unknown as AppDatabase, { userId, displayUsername, passwordHash: await hash(rawPassword) });
}

beforeAll(async () => {
  fixture = await createPostgresTestDb();
  auth = createAuth(fixture.testDb as unknown as AppDatabase);
  const identities = ["owner", "second", "third", "concurrent", "registered", "unverified", "suspended"];
  await fixture.testDb.insert(user).values(identities.map(id => ({ id, name: id, email: `${id}@example.invalid`, emailVerified: id !== "unverified" })));
  await fixture.testDb.insert(pengguna).values(identities.map((id): typeof pengguna.$inferInsert => ({ id, status: id === "suspended" ? "suspended" : "active" })));
  await fixture.testDb.insert(account).values({ id: "google-owner", accountId: "google-owner", providerId: "google", userId: "owner", scope: "calendar" });
}, 30_000);

afterAll(async () => { await fixture?.client.close(); });

test("enrollment adds a hashed credential to the existing identity and creates normal sessions", async () => {
  expect(await enroll("owner", "Sample.User")).toEqual({ status: "saved", username: "sample.user" });
  expect((await enroll("owner", "Other.User")).status).toBe("alreadySet");
  const linked = await fixture.testDb.select().from(account).where(eq(account.userId, "owner"));
  expect(linked).toHaveLength(2);
  expect(linked.find(row => row.providerId === "google")?.scope).toBe("calendar");
  const stored = linked.find(row => row.providerId === "credential")?.password;
  expect(stored).toBeTruthy();
  expect(stored).not.toBe(password);

  const invalid = await post("/sign-in/username", { username: "sample.user", password: "incorrect" });
  const unknown = await post("/sign-in/username", { username: "none.example", password: "incorrect" });
  expect(invalid.status).toBe(401);
  expect(unknown.status).toBe(401);
  expect(await invalid.json()).toEqual(await unknown.json());

  const valid = await post("/sign-in/username", { username: "SAMPLE.User", password });
  expect(valid.status).toBe(200);
  expect((await valid.json()).user).toMatchObject({ id: "owner", username: "sample.user" });
  const setCookies = valid.headers.getSetCookie();
  expect(setCookies.some(value => value.startsWith("better-auth.session_token_multi-"))).toBe(true);
  const headers = { cookie: setCookies.map(value => value.split(";")[0]).join("; ") };
  const unlink = await post("/unlink-account", { providerId: "credential", accountId: "owner" }, headers);
  expect(unlink.status).toBe(400);
  expect((await unlink.json()).code).toBe("CREDENTIAL_UNLINK_UNSUPPORTED");
  expect((await auth.api.getSession({ headers: new Headers(headers) }))?.user).toMatchObject({ id: "owner", username: "sample.user" });
  expect((await post("/update-user", { username: "different" }, headers)).status).toBe(400);

  const change = { currentPassword: password, newPassword: replacement };
  expect((await post("/change-password", change, { ...headers, [CREDENTIAL_ACCOUNT_HEADER]: "second" })).status).toBe(401);
  expect((await post("/change-password", change, { ...headers, [CREDENTIAL_ACCOUNT_HEADER]: "owner" })).status).toBe(200);
  expect((await post("/sign-in/username", { username: "sample.user", password })).status).toBe(401);
  expect((await post("/sign-in/username", { username: "sample.user", password: replacement })).status).toBe(200);

  await fixture.testDb.update(pengguna).set({ status: "suspended" }).where(eq(pengguna.id, "owner"));
  const unavailable = await post("/sign-in/username", { username: "sample.user", password: replacement });
  expect(unavailable.status).toBe(403);
  expect((await unavailable.json()).code).toBe("ACCOUNT_UNAVAILABLE");
});

test("duplicate username claims and unavailable identities leave no partial credentials", async () => {
  const claims = await Promise.all([enroll("second", "Shared.Name"), enroll("third", "shared.name")]);
  expect(claims.map(result => result.status).sort()).toEqual(["saved", "usernameTaken"]);
  const duplicateId = claims[0].status === "usernameTaken" ? "second" : "third";
  expect((await enroll("unverified", "unverified")).status).toBe("unavailable");
  expect((await enroll("suspended", "suspended")).status).toBe("unavailable");
  for (const id of [duplicateId, "unverified", "suspended"]) {
    const [identity] = await fixture.testDb.select({ username: user.username }).from(user).where(eq(user.id, id));
    expect(identity.username).toBeNull();
    expect(await fixture.testDb.select().from(account).where(and(eq(account.userId, id), eq(account.providerId, "credential")))).toHaveLength(0);
  }

  const repeated = await Promise.all([enroll("concurrent", "first.choice"), enroll("concurrent", "second.choice")]);
  expect(repeated.map(result => result.status).sort()).toEqual(["alreadySet", "saved"]);
  expect(await fixture.testDb.select().from(account).where(and(eq(account.userId, "concurrent"), eq(account.providerId, "credential")))).toHaveLength(1);
});

test("registration stays with Google and the password login endpoint rejects cross-site requests", async () => {
  expect((await post("/sign-in/email", { email: "owner@example.invalid", password })).status).toBe(404);
  expect((await enroll("registered", "claimed.name")).status).toBe("saved");
  const [claimed, unused] = await Promise.all(["claimed.name", "extra"].map(username =>
    post("/sign-up/email", { name: "Extra", email: "extra@example.invalid", username, password })
  ));
  expect(claimed.status).toBe(404);
  expect(unused.status).toBe(404);
  expect(await claimed.text()).toBe(await unused.text());
  const crossSite = await post("/sign-in/username", { username: "sample.user", password }, {
    origin: "https://untrusted.example.invalid",
    "sec-fetch-site": "cross-site",
  });
  expect(crossSite.status).toBe(403);
  expect((await crossSite.json()).code).toBe("INVALID_ORIGIN");
});
