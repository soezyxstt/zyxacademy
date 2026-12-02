import { describe, expect, it, mock } from "bun:test";
import type { ExecuteOpsAiRuntimeOptions } from "@/lib/admin-ops-ai/runtime";

const execute = mock((options: ExecuteOpsAiRuntimeOptions) => Response.json({
  responseLanguage: options.responseLanguage,
  browserChat: options.browserChat,
  toolContext: options.toolContext,
}));

mock.module("server-only", () => ({}));
mock.module("@/lib/auth", () => ({
  auth: {
    api: {
      getSession: async ({ headers }: { headers: Headers }) => headers.get("x-fixture-session")
        ? { user: { id: "admin-actor" }, session: { id: "session-id" } }
        : null,
    },
  },
}));
mock.module("@/lib/auth/authorization", () => ({ hasPeran: async () => true }));
mock.module("@/lib/admin-ops-ai/runtime", () => ({ createOpsAiRuntimeResponse: execute }));

const { POST } = await import("@/app/api/admin/ops-ai/route");

function request(body: unknown, { authenticated = true, sameOrigin = true } = {}) {
  return new Request("https://example.test/api/admin/ops-ai", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: sameOrigin ? "https://example.test" : "https://different.test",
      ...(authenticated ? { "x-fixture-session": "true" } : {}),
    },
    body: JSON.stringify(body),
  });
}

const turn = {
  messages: [{ role: "user", content: "What can you help with?" }],
  chatId: "chat-id",
  grantIds: ["prop-4c691df2-a672-48ba-ad57-dd231d024a80"],
};

describe("Ops AI authenticated language input", () => {
  it("forwards only the allowlisted language and the server-owned approval binding", async () => {
    const response = await POST(request({ ...turn, responseLanguage: "en", actorId: "different-actor" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      responseLanguage: "en",
      browserChat: {
        actorId: "admin-actor",
        sessionId: "session-id",
        chatId: turn.chatId,
        grantIds: turn.grantIds,
      },
      toolContext: { actorId: "admin-actor", callerRole: "admin" },
    });
  });

  it("keeps older clients compatible and rejects an unsupported language", async () => {
    const legacy = await POST(request(turn));
    expect(legacy.status).toBe(200);
    expect((await legacy.json()).responseLanguage).toBeUndefined();

    const invalid = await POST(request({ ...turn, responseLanguage: "en-US" }));
    expect(invalid.status).toBe(400);
    expect((await invalid.json()).code).toBe("INVALID_REQUEST");
  });

  it("requires authentication and the same-origin guard for localized requests", async () => {
    expect((await POST(request({ ...turn, responseLanguage: "en" }, { authenticated: false }))).status).toBe(401);
    expect((await POST(request({ ...turn, responseLanguage: "en" }, { sameOrigin: false }))).status).toBe(403);
  });
});
