import { beforeEach, expect, spyOn, test } from "bun:test";
import { GatewayAliasCooldownError, resetAliasHealthForTests } from "@/lib/ai/provider/alias-health";
beforeEach(resetAliasHealthForTests);
import { googleGatewayClient } from "../../lib/ai/provider/google-gateway-client";
import { createGeminiInteractionsAdapter } from "../../lib/ai/provider/gemini-interactions-adapter";

const env = { CF_AI_GATEWAY_URL: "https://gateway.ai.cloudflare.com/v1/account/gateway", CF_AI_GATEWAY_TOKEN: "test" };

test("the real SDK preserves a structured math and Python reply through Interactions", async () => {
  const answer = "2 pangkat 3 adalah 8.\n\n```python\nprint(2 ** 3)\n```";
  const fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(Response.json({
    status: "completed", steps: [{ type: "model_output", content: [{ type: "text", text: JSON.stringify({ answer }) }] }],
  }));
  try {
    const result = await createGeminiInteractionsAdapter(googleGatewayClient("gemini_1", env)).generate({
      modelId: "gemini-3.5-flash", parts: [{ type: "text", text: "Hitung 2 pangkat 3 dengan Python." }],
      config: { responseMimeType: "application/json", responseSchema: { type: "OBJECT", properties: { answer: { type: "STRING" } }, required: ["answer"] } },
    });
    expect(JSON.parse(result.text).answer).toBe(answer);
    const [url, init] = fetchSpy.mock.calls[0];
    const payload = await new Request(url, init).json();
    expect(payload.response_format).toEqual({ type: "text", mime_type: "application/json", schema: {
      type: "object", properties: { answer: { type: "string" } }, required: ["answer"],
    } });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  } finally { fetchSpy.mockRestore(); }
});

for (const status of [400, 422, 429, 503]) test(`preserves HTTP ${status} without SDK retries`, async () => {
  const fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(Response.json({
    error: { code: status, message: "fixture failure" },
  }, { status }));
  try {
    const client = googleGatewayClient("gemini_1", env);
    await expect(client.models.generateContent({ model: "gemini-test", contents: "test" })).rejects.toMatchObject({ status });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  } finally { fetchSpy.mockRestore(); }
});

test("rejects missing, foreign and credential-bearing endpoints and empty BYOK alias before networking", () => {
  for (const url of ["", "https://generativelanguage.googleapis.com", "https://evil@gateway.ai.cloudflare.com/v1/a/b"]) {
    expect(() => googleGatewayClient("gemini_1", { ...env, CF_AI_GATEWAY_URL: url })).toThrow();
  }
  expect(() => googleGatewayClient("gemini_1", { ...env, CF_AI_GATEWAY_TOKEN: "" })).toThrow();
  expect(() => googleGatewayClient("", env)).toThrow();
});

test("the installed SDK routes generation, embeddings and interactions under the gateway BYOK path without API keys", async () => {
  const fetchSpy = spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(Response.json({}));
  try {
    const client = googleGatewayClient("gemini_1", env);
    await client.models.generateContent({ model: "gemini-test", contents: "test" });
    await client.models.embedContent({ model: "gemini-test", contents: "test" });
    await client.interactions.create({ model: "gemini-test", input: "test" }, { maxRetries: 0 });
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    for (const [input, init] of fetchSpy.mock.calls) {
      const request = new Request(input, init);
      expect(request.url).toStartWith(env.CF_AI_GATEWAY_URL + "/google-ai-studio/");
      expect(request.headers.get("cf-aig-authorization")).toBe("Bearer test");
      expect(request.headers.get("cf-aig-byok-alias")).toBe("gemini_1");
      expect(request.headers.get("cf-aig-skip-cache")).toBe("true");
      expect(request.headers.get("cf-aig-collect-log-payload")).toBe("false");
      expect(request.headers.has("x-goog-api-key")).toBe(false);
      expect(new URL(request.url).searchParams.has("key")).toBe(false);
    }
  } finally { fetchSpy.mockRestore(); }
});

test("preserves a scoped public scaffold cache key and TTL", async () => {
  const key = "zyra:exact:v1:" + "a".repeat(64);
  const fetchSpy = spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json({}));
  try {
    const client = googleGatewayClient("gemini_1", env, 15000, { "cf-aig-cache-key": key, "cf-aig-cache-ttl": "300" });
    await client.models.generateContent({ model: "gemini-test", contents: "test" });
    const [input, init] = fetchSpy.mock.calls[0];
    const headers = new Request(input, init).headers;
    expect(headers.has("cf-aig-skip-cache")).toBe(false);
    expect(headers.get("cf-aig-cache-key")).toBe(key);
    expect(headers.get("cf-aig-cache-ttl")).toBe("300");
    expect(headers.get("cf-aig-byok-alias")).toBe("gemini_1");
  } finally { fetchSpy.mockRestore(); }
});

for (const method of ["generateContent", "generateContentStream"] as const) {
  test(`Gemini 3.8 Flash pins the default gateway credential for ${method}`, async () => {
    const fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(Response.json({
      error: { code: 400, message: "Missing credentials" },
    }, { status: 400 }));
    try {
      const client = googleGatewayClient("gemini_2", env);
      await expect(client.models[method]({ model: "gemini-3.8-flash", contents: "test" })).rejects.toThrow();
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const request = new Request(...fetchSpy.mock.calls[0]);
      expect(request.headers.get("cf-aig-byok-alias")).toBe("default");
      expect(request.headers.has("x-goog-api-key")).toBe(false);
      expect(new URL(request.url).searchParams.has("key")).toBe(false);
    } finally { fetchSpy.mockRestore(); }
  });
}

test("embedContent and interactions reject with GatewayAliasCooldownError when the BYOK alias is cooling down", async () => {
  const { withGatewayAlias } = await import("@/lib/ai/provider/alias-health");
  const baseUrl = env.CF_AI_GATEWAY_URL + "/google-ai-studio";
  for (let i = 0; i < 3; i++) {
    await withGatewayAlias(env, baseUrl, "gemini_1", async () => false, value => value);
  }
  const fetchSpy = spyOn(globalThis, "fetch");
  try {
    const client = googleGatewayClient("gemini_1", env, 15000);
    await expect(client.models.embedContent({ model: "gemini-embedding-2", contents: "test" })).rejects.toBeInstanceOf(GatewayAliasCooldownError);
    await expect(client.interactions.create({ model: "gemini-3.5-flash", input: "test" }, { maxRetries: 0 })).rejects.toBeInstanceOf(GatewayAliasCooldownError);
    expect(fetchSpy).not.toHaveBeenCalled();
  } finally {
    fetchSpy.mockRestore();
  }
});
