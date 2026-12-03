import { logAiRequest } from "@/lib/ai/analytics";
import { randomUUID } from "node:crypto";
import type { LanguageModelV3CallOptions, LanguageModelV3StreamPart } from "@ai-sdk/provider";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { buildAiGatewayHeaders } from "@/lib/ai/gateway-metadata";
import {
  compatibleSettings,
  conventionProviderForGroup,
  getDiscoveredByokAliases,
  openAiRequestPolicy,
  selectGatewayCredential,
} from "@/lib/ai/provider/compatible-text";
import { getTextProfile } from "@/lib/ai/provider/model-registry";
import { GatewayAliasCooldownError, generationAliasOutcome, withGatewayAlias } from "@/lib/ai/provider/alias-health";
import type { OpsAiModelStreamChunk } from "./model-factory";
import { getOpsAiProviderErrorMetadata } from "./provider-error";

function isTrailingChunkParseError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as { name?: unknown; message?: unknown; cause?: unknown };
  const name = typeof err.name === "string" ? err.name : "";
  const message = typeof err.message === "string" ? err.message : "";
  if (
    name === "AI_TypeValidationError" ||
    name === "TypeValidationError" ||
    name === "AI_JSONParseError" ||
    name === "JSONParseError" ||
    name === "ZodError" ||
    name === "SyntaxError"
  ) {
    return true;
  }
  if (
    /type validation failed|json parsing failed|unexpected end of json|unexpected token|invalid_type|invalid json/i.test(
      message
    )
  ) {
    return true;
  }
  if (err.cause && err.cause !== error) {
    return isTrailingChunkParseError(err.cause);
  }
  return false;
}

function formatStreamErrorDetail(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error.trim()) return error;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

export async function* consumeCompatibleOpsStream(
  stream: ReadableStream<LanguageModelV3StreamPart>,
  meta: {
    model: string;
    startedAt: number;
    onLogSuccess?: (latencyMs: number) => Promise<void>;
  }
): AsyncGenerator<OpsAiModelStreamChunk> {
  const reader = stream.getReader();
  const logSuccess =
    meta.onLogSuccess ??
    (async (latencyMs: number) => {
      await logAiRequest({
        model: meta.model,
        operation: "chatCompletions",
        viaGateway: true,
        latencyMs,
        success: true,
      });
    });

  let sawText = false;
  let sawToolCalls = false;
  let sawFinish = false;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;

      if (value.type === "error") {
        console.warn("[OpsAi Compatible Stream Error]:", {
          model: meta.model,
          sawText,
          sawToolCalls,
          ...getOpsAiProviderErrorMetadata(value.error),
        });
        if ((sawText || sawToolCalls) && isTrailingChunkParseError(value.error)) {
          break;
        }
        throw new Error(
          `Gateway streaming gagal: ${formatStreamErrorDetail(value.error)}`,
          { cause: value.error }
        );
      }

      if (value.type === "reasoning-delta") {
        if (value.delta) {
          yield { type: "reasoning-delta", reasoningDelta: value.delta };
        }
      }

      if (value.type === "text-delta") {
        if (value.delta) sawText = true;
        yield { type: "text-delta", textDelta: value.delta };
      }

      if (value.type === "tool-call") {
        sawToolCalls = true;
        const parsedArgs =
          typeof value.input === "string" && value.input.trim()
            ? (JSON.parse(value.input) as Record<string, unknown>)
            : {};
        yield {
          type: "tool-call",
          toolCall: {
            id: value.toolCallId,
            name: value.toolName,
            args: parsedArgs,
          },
        };
      }

      if (value.type === "finish") {
        sawFinish = true;
        await logSuccess(Date.now() - meta.startedAt).catch(() => {});
        const promptTokens = value.usage?.inputTokens?.total ?? 0;
        const completionTokens = value.usage?.outputTokens?.total ?? 0;
        const finishReason =
          value.finishReason?.unified ?? (sawToolCalls ? "tool-calls" : "stop");
        yield {
          type: "finish",
          finishReason,
          usage: {
            promptTokens,
            completionTokens,
            totalTokens: promptTokens + completionTokens,
          },
        };
      }
    }

    if (!sawFinish && (sawText || sawToolCalls)) {
      console.warn(
        "[OpsAi Compatible Stream] Stream ended without finish event after emitting output; synthesizing finish.",
        { model: meta.model, sawText, sawToolCalls }
      );
      await logSuccess(Date.now() - meta.startedAt).catch(() => {});
      yield {
        type: "finish",
        finishReason: sawToolCalls ? "tool-calls" : "stop",
        usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
      };
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export async function* streamCompatibleOpsModel(id: string, options: LanguageModelV3CallOptions, timeoutMs: number): AsyncGenerator<OpsAiModelStreamChunk> {
  const settings = compatibleSettings(process.env, id);
  if (!settings) throw new Error("Gateway streaming belum tersedia.");
  let effectiveSettings = settings;
  const profile = getTextProfile(id);
  if (settings.conventionManaged && profile && getDiscoveredByokAliases(profile.group) === undefined) {
    const provider = conventionProviderForGroup(profile.group);
    if (provider && provider !== "gemini") {
      const cachedAliases = await import("@/lib/ai/provider/selector-catalog")
        .then(mod => mod.loadCachedDiscoveredByokAliases(provider, process.env))
        .catch(() => null);
      if (cachedAliases && cachedAliases.length > 0) {
        effectiveSettings = { ...settings, credentials: [...cachedAliases] };
      }
    }
  }
  const headers = buildAiGatewayHeaders({ requestId: randomUUID(), userCohort: "admin", feature: "admin-ops-ai", routeClass: "default", modelId: id, deadlineMs: timeoutMs });
  const { fixedSampling, requiresReasoning, defaultReasoningEffort } = openAiRequestPolicy(id, effectiveSettings.model);
  const requestedEffort = (options.providerOptions?.zyxgateway as { reasoningEffort?: string } | undefined)?.reasoningEffort;
  const reasoningEffort = requestedEffort === undefined ||
    (requiresReasoning && (requestedEffort === "none" || requestedEffort === "minimal"))
    ? defaultReasoningEffort
    : undefined;
  const deadline = AbortSignal.timeout(timeoutMs);
  const abortSignal = options.abortSignal ? AbortSignal.any([options.abortSignal, deadline]) : deadline;
  const streamWithAlias = (alias: string) => {
    const gatewayHeaders = { ...headers, "cf-aig-authorization": "Bearer " + effectiveSettings.token, "cf-aig-byok-alias": alias, "cf-aig-no-wholesale": "true" };
    // GPT 6.2 only supports function calling on Responses. Keep existing BYOK
    // routing, request attribution, and cooldown behavior on both transports.
    if (requiresReasoning && (options.tools?.length || options.prompt.some(message => message.role === "tool"))) {
      const provider = createOpenAI({
        baseURL: effectiveSettings.url.replace(/\/chat\/completions$/, ""),
        apiKey: "cloudflare-byok",
        headers: gatewayHeaders,
        fetch: Object.assign((url: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
          const forwarded = new Headers(init?.headers);
          forwarded.delete("authorization");
          return withGatewayAlias(process.env, effectiveSettings.url, alias,
            () => fetch(url, { ...init, headers: forwarded, redirect: "error" }), generationAliasOutcome, true);
        }, { preconnect: fetch.preconnect }),
      });
      return provider.responses(effectiveSettings.model).doStream({
        ...options,
        abortSignal,
        temperature: undefined,
        topP: undefined,
        providerOptions: {
          ...options.providerOptions,
          openai: { reasoningEffort: reasoningEffort ?? requestedEffort ?? "medium", store: false },
        },
      });
    }

    const provider = createOpenAICompatible({
      name: "zyxgateway",
      baseURL: effectiveSettings.url.replace(/\/chat\/completions$/, ""),
      headers: gatewayHeaders,
      transformRequestBody: fixedSampling
        ? (args) => {
            const { max_tokens, temperature: _temperature, ...rest } = args;
            return {
              ...rest,
              ...(max_tokens !== undefined ? { max_completion_tokens: max_tokens } : {}),
            };
          }
        : undefined,
      fetch: Object.assign((...args: Parameters<typeof fetch>) => {
        const [url, init] = args;
        return withGatewayAlias(process.env, effectiveSettings.url, alias,
          () => fetch(url, { ...init, redirect: "error" }), generationAliasOutcome, true);
      }, { preconnect: fetch.preconnect }),
    });
    return provider.chatModel(effectiveSettings.model).doStream({
      ...options,
      abortSignal,
      ...(reasoningEffort ? {
        providerOptions: { ...options.providerOptions, zyxgateway: { ...options.providerOptions?.zyxgateway, reasoningEffort } },
      } : {}),
    });
  };

  const firstAlias = await selectGatewayCredential(effectiveSettings, process.env);
  let alias = firstAlias;
  for (;;) {
    abortSignal.throwIfAborted();
    const startedAt = Date.now();
    let emitted = false;
    try {
      const result = await streamWithAlias(alias);
      for await (const chunk of consumeCompatibleOpsStream(result.stream, { model: effectiveSettings.model, startedAt })) {
        emitted = true;
        yield chunk;
      }
      return;
    } catch (error) {
      const metadata = getOpsAiProviderErrorMetadata(error);
      console.warn("[OpsAi Compatible Stream Failure]:", {
        model: effectiveSettings.model,
        alias,
        ...metadata,
      });
      await logAiRequest({
        model: effectiveSettings.model,
        operation: "chatCompletions",
        viaGateway: true,
        latencyMs: Date.now() - startedAt,
        success: false,
        error: metadata.category,
      }).catch(() => {});

      // A confirmed HTTP rejection can try one other known alias within the
      // same deadline. Never replay a stream after anything was emitted.
      if (metadata.status !== 429 || emitted || abortSignal.aborted || alias !== firstAlias) throw error;
      const remaining = effectiveSettings.credentials.filter((key) => key !== firstAlias);
      if (remaining.length === 0) throw error;
      try {
        alias = await selectGatewayCredential({ ...effectiveSettings, credentials: remaining }, process.env);
      } catch (selectionError) {
        if (selectionError instanceof GatewayAliasCooldownError) throw error;
        throw selectionError;
      }
    }
  }
}
