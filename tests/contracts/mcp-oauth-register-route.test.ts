import { afterAll, expect, mock, test } from "bun:test";
import { NextRequest } from "next/server";
const saved = {
  secret: process.env.BETTER_AUTH_SECRET,
  authUrl: process.env.BETTER_AUTH_URL,
  appUrl: process.env.NEXT_PUBLIC_APP_URL,
  skip: process.env.SKIP_ENV_VALIDATION,
};
process.env.SKIP_ENV_VALIDATION = "1";
process.env.BETTER_AUTH_URL = "https://issuer.example";
process.env.NEXT_PUBLIC_APP_URL = "https://issuer.example";
process.env.BETTER_AUTH_SECRET = "register-route-contract-fixture-secret";
mock.module("server-only", () => ({}));
mock.module("@/db", () => ({ db: {} }));
mock.module("@/lib/db", () => ({ db: {} }));
const { POST } = await import("@/app/api/mcp/oauth/register/route");
const { readClientRegistration } = await import("@/lib/authoring/mcp-oauth");
afterAll(() => {
  for (const [key, value] of [["BETTER_AUTH_SECRET", saved.secret], ["BETTER_AUTH_URL", saved.authUrl], ["NEXT_PUBLIC_APP_URL", saved.appUrl], ["SKIP_ENV_VALIDATION", saved.skip]] as const) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

function registerRequest(body: unknown) {
  return new NextRequest("https://issuer.example/api/mcp/oauth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("register route issues a readable client for an allowed redirect URI", async () => {
  const response = await POST(registerRequest({
    client_name: "Fixture client",
    redirect_uris: ["https://client.example/callback"],
  }));
  expect(response.status).toBe(201);
  const body = await response.json() as {
    client_id: string;
    client_name: string;
    redirect_uris: string[];
    grant_types: string[];
    response_types: string[];
    token_endpoint_auth_method: string;
  };
  expect(typeof body.client_id).toBe("string");
  expect(body.client_id.length).toBeGreaterThan(0);
  expect(body.client_name).toBe("Fixture client");
  expect(body.redirect_uris).toEqual(["https://client.example/callback"]);
  expect(body.grant_types).toEqual(["authorization_code", "refresh_token"]);
  expect(body.response_types).toEqual(["code"]);
  expect(body.token_endpoint_auth_method).toBe("none");
  const registered = readClientRegistration(body.client_id);
  expect(registered.clientName).toBe("Fixture client");
  expect(registered.redirectUris).toEqual(["https://client.example/callback"]);
});

test("register route rejects a disallowed redirect URI", async () => {
  const response = await POST(registerRequest({
    client_name: "Fixture client",
    redirect_uris: ["http://client.example/callback"],
  }));
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error: "invalid_redirect_uri" });
});
