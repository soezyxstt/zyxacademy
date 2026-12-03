import type { LanguageModelV3CallOptions } from "@ai-sdk/provider";
import { upstreamModelName } from "@/lib/ai/provider/model-registry";
import { geminiKeyPool, type GeminiKey } from "@/lib/gemini-keys";
import {
  MODEL_IDS,
  assertOrdinaryRoutingAllowed,
} from "@/lib/ai/provider/model-registry";
import { logAiRequest } from "@/lib/ai/analytics";
import { getOpsAiProviderErrorMetadata } from "./provider-error";
import { ProviderAdapterError } from "@/lib/ai/provider/errors";
import { FunctionCallingConfigMode, type GoogleGenAI } from "@google/genai";
import { randomUUID } from "node:crypto";
import { RENDER_HELPER_UI_TOOL_NAME } from "@/lib/zyra/inline-explanation";

// ============================================================================
// 1. Interfaces & Types
// ============================================================================

export interface OpsAiModelStreamChunk {
  type: "text-delta" | "reasoning-delta" | "tool-call" | "finish" | "error";
  textDelta?: string;
  reasoningDelta?: string;
  toolCall?: {
    id: string;
    name: string;
    args: Record<string, unknown>;
    thoughtSignature?: string;
  };
  finishReason?: string;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  error?: Error;
}

export interface OpsAiModelToolDeclaration {
  name: string;
  description?: string;
  parameters?: Record<string, unknown>;
}

export interface OpsAiModelMessage {
  role: "user" | "model" | "assistant" | "tool";
  content?: string;
  parts?: Array<Record<string, unknown>>;
}

export interface OpsAiModelGenerateStreamOptions {
  sdkOptions?: LanguageModelV3CallOptions;
  systemPrompt?: string;
  messages: OpsAiModelMessage[];
  tools?: OpsAiModelToolDeclaration[];
  modelId?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  streamMock?: OpsAiModelStreamProvider | null;
}

export type OpsAiModelStreamProvider = (
  options: OpsAiModelGenerateStreamOptions
) => AsyncIterable<OpsAiModelStreamChunk>;

// ============================================================================
// 2. Test Mock Registry
// ============================================================================

let testMockProvider: OpsAiModelStreamProvider | null = null;

export function setOpsAiModelStreamMock(mock: OpsAiModelStreamProvider | null): void {
  testMockProvider = mock;
}

export function getOpsAiModelStreamMock(): OpsAiModelStreamProvider | null {
  return testMockProvider;
}

// ============================================================================
// 3. Provider Boundary: Key Management & Health Tracking
// ============================================================================

export interface ResolvedOpsAiModelKey {
  key: GeminiKey;
  modelId: string;
  viaGateway: boolean;
  client: GoogleGenAI;
}

/**
 * Resolves the best available Gemini key from geminiKeyPool respecting
 * quota, circuit breaker, and health state.
 */
export function getOpsAiModelKey(
  targetModelId: string = MODEL_IDS.stableFlash
): ResolvedOpsAiModelKey {
  const modelId = targetModelId;
  const bestKey = geminiKeyPool.getBestKey(modelId);

  if (!bestKey) {
    throw new ProviderAdapterError({
      code: "PROVIDER_ERROR",
      message: "Tidak ada kapasitas Gemini yang tersedia untuk model ini.",
      retryClassification: "rate_limited",
      modelId,
    });
  }

  const viaGateway = true;
  const client = bestKey.client;

  return {
    key: bestKey,
    modelId,
    viaGateway,
    client,
  };
}

export function recordModelSuccess(keyId: string, modelId: string): void {
  geminiKeyPool.markSuccess(keyId, modelId);
}

export function recordModelFailure(keyId: string, modelId: string, error: Error): void {
  geminiKeyPool.markFailure(keyId, modelId, error);
}

// ============================================================================
// 4. Model Streaming Generator
// ============================================================================

/**
 * Transforms OpsAi messages and tool declarations into Gemini SDK parameters
 * and streams results via geminiKeyPool.
 */
export async function* streamOpsAiModel(
  options: OpsAiModelGenerateStreamOptions
): AsyncGenerator<OpsAiModelStreamChunk, void, unknown> {
  // If a test mock is configured, use the request-captured snapshot first
  const activeMock = options.streamMock !== undefined ? options.streamMock : testMockProvider;
  if (activeMock) {
    yield* activeMock(options);
    return;
  }

  if (options.signal?.aborted) throw new Error("Aborted before starting model request");
  const modelId = options.modelId || MODEL_IDS.stableFlash;
  const entry = assertOrdinaryRoutingAllowed(modelId);
  if (entry.family === "chat-completions" && options.sdkOptions) {
    const { streamCompatibleOpsModel } = await import("./compatible-stream");
    yield* streamCompatibleOpsModel(modelId, options.sdkOptions, options.timeoutMs ?? 60000);
    return;
  }
  if (entry.family !== "generate-content") {
    throw new ProviderAdapterError({
      code: "CAPABILITY_REJECTED",
      message: `Model ${modelId} tidak mendukung streaming tool generateContentStream untuk Ops AI.`,
      retryClassification: "invalid_request",
      modelId: entry.id,
    });
  }
  const { key, client, viaGateway } = getOpsAiModelKey(entry.id);
  const startedAt = Date.now();

  // 1. Build Gemini contents
  const contents: Array<{ role: "user" | "model"; parts: Array<Record<string, unknown>> }> = [];

  for (const msg of options.messages) {
    const role = (msg.role === "assistant" || msg.role === "model") ? "model" : "user";
    if (msg.parts && msg.parts.length > 0) {
      contents.push({ role, parts: msg.parts });
    } else if (msg.content) {
      contents.push({ role, parts: [{ text: msg.content }] });
    }
  }

  // 2. Build Gemini config with tools
  const config: Record<string, unknown> = {};

  if (options.signal) {
    config.abortSignal = options.signal;
  }
  config.httpOptions = { timeout: options.timeoutMs ?? 60000 };

  if (options.systemPrompt) {
    config.systemInstruction = {
      parts: [{ text: options.systemPrompt }],
    };
  }

  if (options.tools && options.tools.length > 0) {
    const functionDeclarations = options.tools.map((t) => ({
      name: t.name,
      description: t.description || "",
      ...(t.name === RENDER_HELPER_UI_TOOL_NAME && t.parameters
        ? { parametersJsonSchema: t.parameters }
        : { parameters: t.parameters || { type: "object", properties: {} } }),
    }));
    config.tools = [{ functionDeclarations }];
    const choice = options.sdkOptions?.toolChoice;
    if (choice && choice.type !== "auto") {
      config.toolConfig = {
        functionCallingConfig: {
          mode: choice.type === "none" ? FunctionCallingConfigMode.NONE : FunctionCallingConfigMode.ANY,
          ...(choice.type === "tool" ? { allowedFunctionNames: [choice.toolName] } : {}),
        },
      };
    }
  }

  // 3. Stream from Gemini client
  try {
    if (options.signal?.aborted) {
      throw new Error("Aborted before starting model request");
    }

    const responseStream = await client.models.generateContentStream({
      model: upstreamModelName(entry.id),
      contents,
      config: config as any,
    });

    if (
      responseStream == null ||
      typeof (responseStream as any)[Symbol.asyncIterator] !== "function"
    ) {
      throw new Error(
        `Gemini generateContentStream returned a non-iterable response (${typeof responseStream}). ` +
        `This may indicate an API version mismatch or a gateway configuration issue.`
      );
    }

    let promptTokens = 0;
    let completionTokens = 0;
    let finishReason = "stop";
    let sawFunctionCall = false;

    for await (const chunk of responseStream) {
      if (options.signal?.aborted) {
        throw new Error("Model stream aborted by user");
      }

      // Inspect raw candidate parts first so thoughtSignature on functionCall
      // parts (required by Gemini 3+ and 4+ thinking models on subsequent tool
      // turns) and thought deltas are preserved.
      const candidateParts = (
        chunk.candidates?.[0]?.content?.parts as
          | Array<{
              text?: string;
              thought?: boolean;
              thoughtSignature?: string;
              functionCall?: { id?: string; name?: string; args?: Record<string, unknown> };
            }>
          | undefined
      );

      let yieldedFunctionCallFromParts = false;
      let yieldedTextFromParts = false;

      if (Array.isArray(candidateParts) && candidateParts.length > 0) {
        for (const part of candidateParts) {
          if (part.thought && typeof part.text === "string" && part.text) {
            yield {
              type: "reasoning-delta",
              reasoningDelta: part.text,
            };
          } else if (part.functionCall) {
            yieldedFunctionCallFromParts = true;
            sawFunctionCall = true;
            finishReason = "tool-calls";
            yield {
              type: "tool-call",
              toolCall: {
                id: part.functionCall.id || `call-${randomUUID().slice(0, 8)}`,
                name: part.functionCall.name || "",
                args: (part.functionCall.args as Record<string, unknown>) || {},
                ...(typeof part.thoughtSignature === "string" && part.thoughtSignature
                  ? { thoughtSignature: part.thoughtSignature }
                  : {}),
              },
            };
          } else if (!part.thought && typeof part.text === "string" && part.text) {
            yieldedTextFromParts = true;
            yield {
              type: "text-delta",
              textDelta: part.text,
            };
          }
        }
      }

      // Function-call presence is authoritative for agent-loop continuation.
      // Gemini commonly reports candidate finishReason=STOP even when the
      // candidate content contains functionCall parts, so do not let that STOP
      // overwrite tool-call semantics required by AI SDK ToolLoopAgent.
      if (!yieldedFunctionCallFromParts) {
        const functionCalls = chunk.functionCalls;
        if (functionCalls && functionCalls.length > 0) {
          sawFunctionCall = true;
          finishReason = "tool-calls";
          for (const fc of functionCalls) {
            yield {
              type: "tool-call",
              toolCall: {
                id: (fc as any).id || `call-${randomUUID().slice(0, 8)}`,
                name: fc.name || "",
                args: (fc.args as Record<string, unknown>) || {},
              },
            };
          }
        }
      }

      // Check for text delta when candidate parts were not populated (e.g. unit mocks)
      if (!yieldedTextFromParts && !Array.isArray(candidateParts)) {
        const text = chunk.text;
        if (text) {
          yield {
            type: "text-delta",
            textDelta: text,
          };
        }
      }

      // Capture usage metadata if present
      if (chunk.usageMetadata) {
        promptTokens = chunk.usageMetadata.promptTokenCount ?? promptTokens;
        completionTokens = chunk.usageMetadata.candidatesTokenCount ?? completionTokens;
      }

      if (!sawFunctionCall && chunk.candidates && chunk.candidates[0]?.finishReason) {
        finishReason = chunk.candidates[0].finishReason;
      }
    }

    recordModelSuccess(key.id, entry.id);
    await logAiRequest({
      operation: "generateContent",
      model: entry.id,
      viaGateway,
      latencyMs: Date.now() - startedAt,
      success: true,
    });

    yield {
      type: "finish",
      finishReason: sawFunctionCall ? "tool-calls" : finishReason,
      usage: {
        promptTokens,
        completionTokens,
        totalTokens: promptTokens + completionTokens,
      },
    };
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    recordModelFailure(key.id, entry.id, err);
    await logAiRequest({
      operation: "generateContent",
      model: entry.id,
      viaGateway,
      latencyMs: Date.now() - startedAt,
      success: false,
      error: getOpsAiProviderErrorMetadata(error).category,
    });
    throw err;
  }
}
