import { describe, it, expect, afterEach, mock } from "bun:test";
import { MODEL_IDS } from "@/lib/ai/provider/model-registry";
mock.module("server-only", () => ({}));
const {
  ZyxLanguageModel,
  createZyxLanguageModel,
} = await import("@/lib/admin-ops-ai/zyx-language-model-adapter");
const {
  setOpsAiModelStreamMock,
} = await import("@/lib/admin-ops-ai/model-factory");
const { createOpsAiAgent } = await import("@/lib/admin-ops-ai/runtime");

describe("Zyx Ops AI - LanguageModel Adapter (Tahap 3B)", () => {
  afterEach(() => {
    setOpsAiModelStreamMock(null);
  });

  it("instantiates with specificationVersion v3 and provider zyx-gemini", () => {
    const model = createZyxLanguageModel("gemini-2.5-flash");
    expect(model.specificationVersion).toBe("v3");
    expect(model.provider).toBe("zyx-gemini");
    expect(model.modelId).toBe("gemini-2.5-flash");
  });

  it("streams text-delta and finish events via doStream", async () => {
    setOpsAiModelStreamMock(async function* () {
      yield { type: "text-delta", textDelta: "Halo dari " };
      yield { type: "text-delta", textDelta: "Zyx Ops AI." };
      yield {
        type: "finish",
        finishReason: "stop",
        usage: { promptTokens: 10, completionTokens: 8, totalTokens: 18 },
      };
    });

    const model = new ZyxLanguageModel("gemini-2.5-flash");
    const streamResult = await model.doStream({
      prompt: [{ role: "user", content: [{ type: "text", text: "Halo" }] }],
    });

    expect(streamResult.stream).toBeDefined();

    const reader = streamResult.stream.getReader();
    const parts: any[] = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
    }

    const deltas = parts.filter((p) => p.type === "text-delta").map((p) => p.delta);
    expect(deltas).toEqual(["Halo dari ", "Zyx Ops AI."]);

    const finishPart = parts.find((p) => p.type === "finish");
    expect(finishPart).toBeDefined();
    expect(finishPart.finishReason.unified).toBe("stop");
  });

  it("closes reasoning from a failed attempt before opening a new block on the fallback model", async () => {
    const attempts: string[] = [];
    const model = new ZyxLanguageModel({
      resolveModelChain: async () => [MODEL_IDS.stableFlash, MODEL_IDS.stableFlashLite],
      streamMock: async function* ({ modelId }) {
        attempts.push(modelId!);
        if (modelId === MODEL_IDS.stableFlash) {
          yield { type: "reasoning-delta", reasoningDelta: "First attempt" };
          throw new Error("Provider disconnected");
        }
        yield { type: "reasoning-delta", reasoningDelta: "Fallback attempt" };
        yield { type: "text-delta", textDelta: "Answer" };
        yield { type: "finish", finishReason: "stop" };
      },
    });
    const { stream } = await model.doStream({
      prompt: [{ role: "user", content: [{ type: "text", text: "Status sistem" }] }],
    });
    const reader = stream.getReader();
    const parts = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
    }
    const reasoning = parts.filter((part) => part.type === "reasoning-start" || part.type === "reasoning-delta" || part.type === "reasoning-end");
    const [first, second] = reasoning.filter((part) => part.type === "reasoning-start").map((part) => part.id);
    expect(attempts).toEqual([MODEL_IDS.stableFlash, MODEL_IDS.stableFlashLite]);
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    expect(first).not.toBe(second);
    expect(reasoning).toEqual([
      { type: "reasoning-start", id: first },
      { type: "reasoning-delta", id: first, delta: "First attempt" },
      { type: "reasoning-end", id: first },
      { type: "reasoning-start", id: second },
      { type: "reasoning-delta", id: second, delta: "Fallback attempt" },
      { type: "reasoning-end", id: second },
    ]);
    expect(parts.at(-1)).toMatchObject({ type: "finish", finishReason: { unified: "stop" } });
  });

  it("generates aggregated text and usage via doGenerate", async () => {
    setOpsAiModelStreamMock(async function* () {
      yield { type: "text-delta", textDelta: "Sistem " };
      yield { type: "text-delta", textDelta: "berjalan normal." };
      yield {
        type: "finish",
        finishReason: "stop",
        usage: { promptTokens: 15, completionTokens: 5, totalTokens: 20 },
      };
    });

    const model = new ZyxLanguageModel("gemini-2.5-flash");
    const result = await model.doGenerate({
      prompt: [{ role: "user", content: [{ type: "text", text: "Status sistem" }] }],
    });

    expect(result.finishReason.unified).toBe("stop");
    expect(result.content).toHaveLength(1);
    expect(result.content[0].type).toBe("text");
    expect((result.content[0] as any).text).toBe("Sistem berjalan normal.");
    expect(result.usage.outputTokens.total).toBe(5);
  });

  it("translates tool calls in streaming response properly", async () => {
    setOpsAiModelStreamMock(async function* () {
      yield {
        type: "tool-call",
        toolCall: {
          id: "call-inspect-1",
          name: "inspect_schema",
          args: { tableName: "user" },
        },
      };
      yield { type: "finish", finishReason: "tool-calls" };
    });

    const model = new ZyxLanguageModel("gemini-2.5-flash");
    const streamResult = await model.doStream({
      prompt: [{ role: "user", content: [{ type: "text", text: "Periksa tabel user" }] }],
    });

    const reader = streamResult.stream.getReader();
    const parts: any[] = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
    }

    const toolCallPart = parts.find((p) => p.type === "tool-call");
    expect(toolCallPart).toBeDefined();
    expect(toolCallPart.toolCallId).toBe("call-inspect-1");
    expect(toolCallPart.toolName).toBe("inspect_schema");
    expect(JSON.parse(toolCallPart.input)).toEqual({ tableName: "user" });

    const finishPart = parts.find((p) => p.type === "finish");
    expect(finishPart.finishReason.unified).toBe("tool-calls");
  });

  it("preserves Gemini thoughtSignature on tool calls and echoes it on subsequent turns", async () => {
    const capturedMessages: any[] = [];
    setOpsAiModelStreamMock(async function* (options) {
      capturedMessages.push(options.messages);
      if (capturedMessages.length === 1) {
        yield { type: "reasoning-delta", reasoningDelta: "Checking blog tools..." };
        yield {
          type: "tool-call",
          toolCall: {
            id: "call-discover-1",
            name: "discover_admin_operations",
            args: { query: "articles" },
            thoughtSignature: "sig-gemini-3-5-abc",
          },
        };
        yield { type: "finish", finishReason: "tool-calls" };
        return;
      }
      yield { type: "text-delta", textDelta: "Siap membantu mengganti judul artikel." };
      yield { type: "finish", finishReason: "stop" };
    });

    const model = new ZyxLanguageModel("gemini-3.5-flash-lite");

    // Turn 1: emits reasoning-delta and tool-call with thoughtSignature in providerMetadata
    const turn1 = await model.doStream({
      prompt: [{ role: "user", content: [{ type: "text", text: "rename articles title" }] }],
    });
    const turn1Parts: any[] = [];
    const reader1 = turn1.stream.getReader();
    while (true) {
      const { done, value } = await reader1.read();
      if (done) break;
      turn1Parts.push(value);
    }

    expect(turn1Parts.some((p) => p.type === "reasoning-delta" && p.delta === "Checking blog tools...")).toBe(true);
    const tc = turn1Parts.find((p) => p.type === "tool-call");
    expect(tc?.providerMetadata).toEqual({ google: { thoughtSignature: "sig-gemini-3-5-abc" } });

    // Turn 2: AI SDK passes providerOptions.google.thoughtSignature back on the assistant tool-call part
    const turn2 = await model.doStream({
      prompt: [
        { role: "user", content: [{ type: "text", text: "rename articles title" }] },
        {
          role: "assistant",
          content: [
            {
              type: "tool-call",
              toolCallId: "call-discover-1",
              toolName: "discover_admin_operations",
              input: { query: "articles" },
              providerOptions: { google: { thoughtSignature: "sig-gemini-3-5-abc" } },
            },
          ],
        },
        {
          role: "tool",
          content: [
            {
              type: "tool-result",
              toolCallId: "call-discover-1",
              toolName: "discover_admin_operations",
              output: { type: "json", value: { operations: [{ name: "blog.update" }] } },
            },
          ],
        },
      ],
    });
    const reader2 = turn2.stream.getReader();
    while (!(await reader2.read()).done) {}

    const modelTurn = capturedMessages[1].find((m: any) => m.role === "model");
    expect(modelTurn?.parts?.[0]).toEqual({
      functionCall: { name: "discover_admin_operations", args: { query: "articles" } },
      thoughtSignature: "sig-gemini-3-5-abc",
    });
  });

  it("creates an AI SDK 6 ToolLoopAgent instance with unified tools and bounds (Tahap 3A)", () => {
    const agent = createOpsAiAgent({
      systemPrompt: "Instruksi sistem Zyx Ops AI",
      maxConsecutiveToolCalls: 3,
    });

    expect(agent).toBeDefined();
    expect(agent.version).toBe("agent-v1");
    expect(agent.id).toBe("zyx-ops-ai-agent");
    expect(agent.tools).toBeDefined();

    // Verify tools include model callable tools
    const toolNames = Object.keys(agent.tools || {});
    expect(toolNames).toContain("inspect_schema");
    expect(toolNames).toContain("get_system_metrics");
    expect(toolNames).toContain("navigate_admin");
    expect(toolNames).toContain("retrieve_admin_knowledge");

    // Strictly ensure no mutation executor is in agent tools
    expect(toolNames).not.toContain("execute_confirmed_proposal");
    expect(toolNames).not.toContain("update_course");
    expect(toolNames).not.toContain("delete_course");
  });
});
