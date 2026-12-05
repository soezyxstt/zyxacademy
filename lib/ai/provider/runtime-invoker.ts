import { prepareCompatibleText } from "./compatible-text";
import { prepareGoogleGatewayClient } from "./google-gateway-client";
import { buildAiGatewayHeaders } from "@/lib/ai/gateway-metadata";
import { classifyProviderError, ProviderAdapterError } from "@/lib/ai/provider/errors";
import { createGeminiGenerateAdapter } from "@/lib/ai/provider/gemini-generate-adapter";
import { createGeminiInteractionsAdapter } from "@/lib/ai/provider/gemini-interactions-adapter";
import { getModelEntry, getProjectAliases } from "@/lib/ai/provider/model-registry";
import { geminiByokSlots } from "@/lib/ai/provider/gateway";
import { resolveProviderDeadlineMs } from "@/lib/ai/provider/deadline";
import { zyraLiveProgress } from "@/lib/zyra/live-progress";
import type { ProviderGenerationResult, ProviderInputPart } from "@/lib/ai/provider/provider-adapter";
import type { RequestLifecycleDependencies } from "@/lib/ai/request-lifecycle";

type RuntimeEnvironment = Readonly<Record<string, string | undefined>>;

function runtimeConfigurationError(message: string): ProviderAdapterError {
  return new ProviderAdapterError({
    code: "PROVIDER_ERROR",
    message,
    retryClassification: "unknown",
  });
}

function providerSlots(environment: RuntimeEnvironment) {
  const groups = getProjectAliases(environment);
  const slots = new Map<string, string[]>();
  for (const { slotIndex, byokAlias } of geminiByokSlots(environment)) {
    const group = groups[slotIndex];
    slots.set(group, [...(slots.get(group) ?? []), byokAlias]);
  }
  return slots;
}

export type ProcessEnvProviderInvokerOptions = {
  readonly environment?: RuntimeEnvironment;
};

export function createProviderPreparerFromEnvironment(
  options: ProcessEnvProviderInvokerOptions = {},
): NonNullable<RequestLifecycleDependencies["prepareProvider"]> {
  const environment = options.environment ?? process.env;
  let slots: ReturnType<typeof providerSlots> | undefined;
  const gatewayUrl = environment.CF_AI_GATEWAY_URL?.trim();
  const gatewayToken = environment.CF_AI_GATEWAY_TOKEN?.trim();

  if (!gatewayUrl || !gatewayToken) {
    throw runtimeConfigurationError("AI Gateway URL and token must be configured together");
  }

  return async (input) => {
    if (getModelEntry(input.modelId).family === "chat-completions") return prepareCompatibleText(input, environment);
    slots ??= providerSlots(environment);
    const slot = slots.get(input.projectAlias);
    if (!slot) {
      throw new ProviderAdapterError({
        code: "PROVIDER_ERROR",
        message: "selected provider project is not configured",
        retryClassification: "unknown",
        modelId: input.modelId,
      });
    }

    const entry = getModelEntry(input.modelId);
    const viaGateway = true;
    const gatewayDeadlineMs = resolveProviderDeadlineMs(entry.deadlineMs, "registry-only");
    const gatewayHeaders = buildAiGatewayHeaders({ ...input, deadlineMs: gatewayDeadlineMs });

    const byokAlias = slot[Math.floor(Math.random() * slot.length)];
    const client = await prepareGoogleGatewayClient(byokAlias, environment, gatewayDeadlineMs, gatewayHeaders, {
      modelId: input.modelId,
    });
    const adapter = entry.family === "interactions"
      ? createGeminiInteractionsAdapter({ interactions: client.interactions })
      : createGeminiGenerateAdapter({ models: client.models });
    const declaredDeadlineMs = entry.family === "interactions"
      ? resolveProviderDeadlineMs(entry.deadlineMs, "registry-only")
      : resolveProviderDeadlineMs(entry.deadlineMs, "live-floor", { liveProgress: Boolean(zyraLiveProgress.getStore()) });
    const prepared = async (): Promise<ProviderGenerationResult> => {
      try {
        const result = await adapter.generate({
          modelId: input.modelId,
          parts: input.parts as readonly ProviderInputPart[],
          config: input.config,
        });
        return { ...result, providerRequestId: result.providerRequestId ?? input.requestId, viaGateway };
      } catch (error) {
        throw classifyProviderError(error, input.modelId);
      }
    };
    return Object.assign(prepared, { deadlineMs: declaredDeadlineMs });
  };
}

export function createProviderInvokerFromEnvironment(options: ProcessEnvProviderInvokerOptions = {}): RequestLifecycleDependencies["invokeProvider"] {
  const prepare = createProviderPreparerFromEnvironment(options);
  return async input => (await prepare(input))();
}
