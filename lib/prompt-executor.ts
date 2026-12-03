import { randomUUID } from "node:crypto";
import { generateContentWithFallback } from "@/lib/gemini";
import { FREE_ALLOWANCE_IDEMPOTENCY_PREFIX, UsageBudgetService } from "@/lib/usage-budget-service";
import { z } from "zod";
import { Output } from "ai";
import { repairJsonString } from "./ko-utils";
import { PromptContract } from "./ai/contracts";
import { composePolicies, POLICY_JSON_STRICT } from "./ai/policies";
import { runSemanticValidators, SemanticViolation } from "./ai/validation";
import { hashSanitizedInput, hashEvidence, recordGenerationTrace } from "./ai/provenance";
import type { ProviderInputPart } from "@/lib/ai/provider/provider-adapter";
import { providerRouterV2Enabled, type ProviderRouteRequest } from "@/lib/ai-router";
import { ProviderNotDispatchedError, RequestLifecycleError, isConfirmedHttpFailure } from "@/lib/ai/request-lifecycle";
import type { AiRetryDisposition } from "@/lib/ai/retry-disposition";

export interface SystemPrompt<TVars> {
  version: string;
  systemInstruction: string;
  userPrompt: (vars: TVars) => string;
  responseSchema?: any;
  structuredOutputMode?: "native-only" | "legacy-fallback";
  normalizeStructuredOutput?: PromptContract<TVars, unknown>["normalizeStructuredOutput"];
  repairStructuredOutput?: PromptContract<TVars, unknown>["repairStructuredOutput"];
}

export type ExecutionOutcome =
  | 'success'
  | 'rejected'
  | 'quota_exceeded'
  | 'uncertain'
  | 'provider_failure'
  | 'invalid_contract';

export interface StructuredOutputMetrics {
  structured_output_native_success: number;
  structured_output_fallback_used: number;
  structured_output_fallback_failed: number;
}

const globalStructuredOutputMetrics: StructuredOutputMetrics = {
  structured_output_native_success: 0,
  structured_output_fallback_used: 0,
  structured_output_fallback_failed: 0,
};

export function getStructuredOutputMetrics(): StructuredOutputMetrics {
  return { ...globalStructuredOutputMetrics };
}

export function resetStructuredOutputMetrics(): void {
  globalStructuredOutputMetrics.structured_output_native_success = 0;
  globalStructuredOutputMetrics.structured_output_fallback_used = 0;
  globalStructuredOutputMetrics.structured_output_fallback_failed = 0;
}

/**
 * Determines whether prompt executor or provider router owns allowance reservation.
 */
export function promptExecutorOwnsAllowance(allowanceEnabled: boolean, providerRouterEnabled: boolean): boolean {
  return allowanceEnabled && !providerRouterEnabled;
}

function isAllowanceQuotaFailure(reason?: string): boolean {
  return ["PER_MINUTE_LIMIT", "TOTAL_INTERACTION_LIMIT", "PROVIDER_TURN_LIMIT", "PROVIDER_TURNS_EXHAUSTED", "PREMIUM_LIMIT"].includes(reason ?? "");
}

function failureRetryDisposition(error: unknown, uncertain: boolean): AiRetryDisposition {
  if (error instanceof RequestLifecycleError) {
    if (error.code === "IDEMPOTENCY_IN_PROGRESS") return "same_request";
    if (error.code === "IDEMPOTENCY_REPLAY_UNAVAILABLE" || error.code === "ALLOWANCE_REJECTED") return "unavailable";
    if (uncertain) return "uncertain";
    if (["PROVIDER_CAPACITY_UNAVAILABLE", "PROVIDER_PROJECT_UNAVAILABLE", "PROVIDER_REQUEST_FAILED", "LIFECYCLE_PRE_DISPATCH_FAILURE"].includes(error.code)) return "new_request";
    return "uncertain";
  }
  return !uncertain && (error instanceof ProviderNotDispatchedError || isConfirmedHttpFailure(error)) ? "new_request" : "uncertain";
}

function structuredOutputDiagnostic(error: unknown, schema: z.ZodType): string {
  const classes: string[] = [];
  let paths: string[] = [];
  let cause = error;
  const objectSchema = schema instanceof z.ZodPipe ? schema.out : schema;
  const shape = objectSchema instanceof z.ZodObject ? objectSchema.shape : {};

  for (let depth = 0; depth < 4 && cause instanceof Error; depth++) {
    classes.push(cause instanceof z.ZodError ? "ZodError" : cause.constructor.name);
    if (cause instanceof z.ZodError) {
      paths = cause.issues.slice(0, 5).map(({ code, path }) => {
        const field = path[0];
        // Only record schema-defined keys. Record keys and issue messages can contain model output.
        const root = typeof field === "string" && Object.hasOwn(shape, field) ? `$.${field}` : "$";
        const indexes = path.slice(1, 4).filter((segment) => typeof segment === "number");
        return `${code}@${root}${indexes.map((index) => `[${index}]`).join("")}`;
      });
      break;
    }
    cause = cause.cause;
  }

  return [classes.join("/") || "UnknownError", ...paths].join(" ");
}

async function commitOwnedAllowance(
  leaseId: string,
  metadata: Parameters<typeof UsageBudgetService.commit>[1],
): Promise<void> {
  const result = await UsageBudgetService.commit(leaseId, metadata).catch((error) => {
    throw new RequestLifecycleError("LIFECYCLE_RECONCILIATION_FAILURE", "application allowance commit failed", undefined, error);
  });
  if (!result || result.status !== "committed") {
    throw new RequestLifecycleError("LIFECYCLE_RECONCILIATION_FAILURE", "application allowance commit was rejected");
  }
}

export interface PromptExecutionResult<TOutput> {
  success: boolean;
  outcome: ExecutionOutcome;
  data?: TOutput;
  errors: string[];
  violationCodes: string[];
  retryCount: number;
  traceId?: string;
  retryDisposition?: AiRetryDisposition;
}

export interface RunParams<TVars, TOutput> {
  userId: string;
  prompt?: SystemPrompt<TVars>;
  contract?: PromptContract<TVars, TOutput>;
  variables: TVars;
  schema: z.ZodType<TOutput>;
  quotaLimit?: number;
  useCase?: string;
  feature?: string;
  evidenceContext?: Record<string, any>;
  premium?: boolean;
  idempotencyKey?: string;
  cachePolicy?: "public_scaffold" | "personalized" | "active_assessment" | "bypass";
  cacheKey?: string;
  cacheTtlSeconds?: number;
  maxAttempts?: number;
  singleDispatch?: boolean;
  structuredOutputMode?: "native-only" | "legacy-fallback";
  /** Optional sanitized image parts. They bypass all shared response caches. */
  providerParts?: readonly ProviderInputPart[];
  providerRoute?: ProviderRouteRequest;
}

export class PromptExecutor {
  /**
   * Main entry point for executing AI prompts.
   * Supports both legacy `SystemPrompt` structures and versioned `PromptContract` boundaries.
   */
  static async run<TVars, TOutput>(
    params: RunParams<TVars, TOutput>
  ): Promise<PromptExecutionResult<TOutput>> {
    // 1. Normalize parameters into a typed PromptContract
    let contract: PromptContract<TVars, TOutput>;

    if (params.contract) {
      contract = params.maxAttempts === undefined
        ? params.contract
        : { ...params.contract, maxAttempts: params.maxAttempts };
    } else if (params.prompt) {
      const parts = params.prompt.version.split("/");
      contract = {
        stageId: parts[0] || "unknown",
        promptVersion: parts[1] || "1.0",
        policies: [POLICY_JSON_STRICT],
        inputSchemaVersion: "1.0",
        outputSchemaVersion: "1.0",
        validatorVersion: "none",
        systemInstruction: params.prompt.systemInstruction,
        userPrompt: params.prompt.userPrompt,
        responseSchema: params.prompt.responseSchema,
        useCase: params.useCase,
        maxAttempts: params.maxAttempts,
        structuredOutputMode: params.prompt.structuredOutputMode ?? params.structuredOutputMode ?? "legacy-fallback",
        normalizeStructuredOutput: params.prompt.normalizeStructuredOutput,
        repairStructuredOutput: params.prompt.repairStructuredOutput,
      };
    } else {
      return {
        success: false,
        outcome: "invalid_contract",
        errors: ["Neither prompt nor contract provided"],
        violationCodes: ["INVALID_CONTRACT"],
        retryCount: 0,
      };
    }

    try {
      return await this.executeContract(params.userId, contract, params.variables, params.schema, {
        quotaLimit: params.quotaLimit,
        feature: params.feature,
        evidenceContext: params.evidenceContext,
        premium: params.premium,
        idempotencyKey: params.idempotencyKey,
        cachePolicy: params.cachePolicy,
        cacheKey: params.cacheKey,
        cacheTtlSeconds: params.cacheTtlSeconds,
        structuredOutputMode: params.structuredOutputMode ?? contract.structuredOutputMode,
        providerParts: params.providerParts,
        providerRoute: params.providerRoute,
        singleDispatch: params.singleDispatch,
      });
    } catch (error) {
      if (params.singleDispatch && error instanceof RequestLifecycleError && error.code === "LIFECYCLE_RECONCILIATION_FAILURE") {
        return { success: false, outcome: "uncertain", errors: ["AI request requires reconciliation"], violationCodes: ["PROVIDER_OUTCOME_UNCERTAIN"], retryCount: 0, retryDisposition: "uncertain" };
      }
      throw error;
    }
  }

  /**
   * Executes a typed PromptContract with policy composition, semantic validation,
   * bounded field-level repair, and privacy-safe provenance tracing.
   */
  public static async executeContract<TVars, TOutput>(
    userId: string,
    contract: PromptContract<TVars, TOutput>,
    variables: TVars,
    schema: z.ZodType<TOutput>,
    options?: {
      quotaLimit?: number;
      feature?: string;
      evidenceContext?: Record<string, any>;
      premium?: boolean;
      idempotencyKey?: string;
      cachePolicy?: "public_scaffold" | "personalized" | "active_assessment" | "bypass";
      cacheKey?: string;
      cacheTtlSeconds?: number;
      structuredOutputMode?: "native-only" | "legacy-fallback";
      providerParts?: readonly ProviderInputPart[];
      providerRoute?: ProviderRouteRequest;
      singleDispatch?: boolean;
    }
  ): Promise<PromptExecutionResult<TOutput>> {
    const t0 = Date.now();
    const violationCodes: string[] = [];
    const errors: string[] = [];
    const effectiveFeature = options?.feature ?? contract.stageId;

    // 2. Compose Policies and System Instruction
    const { composedText: policyText, combinedVersion: policyVersion } = composePolicies(
      contract.policies || [],
      { isMachineOnly: contract.isMachineOnly }
    );

    const baseSysInst =
      typeof contract.systemInstruction === "function"
        ? contract.systemInstruction(variables)
        : contract.systemInstruction;

    const systemInstruction = policyText ? `${baseSysInst}\n\n[POLICIES]\n${policyText}` : baseSysInst;

    // 3. Compute Privacy-Safe Provenance Hashes
    const sanitizedInputHash = hashSanitizedInput(variables);
    const evidenceHash = hashEvidence(options?.evidenceContext);

    // 4. Reserve the authoritative application allowance when enabled.
    const allowanceEnabled = UsageBudgetService.isAllowanceEnabled();
    if (options?.singleDispatch && (!options.idempotencyKey?.trim() || !allowanceEnabled)) {
      return { success: false, outcome: "invalid_contract", errors: ["Single dispatch requires an idempotency key and application allowance"], violationCodes: ["SINGLE_DISPATCH_UNAVAILABLE"], retryCount: 0 };
    }
    const ownsAllowance = promptExecutorOwnsAllowance(allowanceEnabled, providerRouterV2Enabled());
    let allowanceLeaseId: string | undefined;
    if (ownsAllowance) {
      const reservation = await UsageBudgetService.reserve({
        userId,
        idempotencyKey: options?.idempotencyKey ?? `prompt:${randomUUID()}`,
        feature: effectiveFeature,
        requestType: `${contract.stageId}:${contract.promptVersion}`,
        premium: options?.premium ?? false,
        mode: "provider",
      });
      if (!reservation.accepted) {
        const allowanceViolation = `ALLOWANCE_${reservation.reason}`;
        const quotaFailure = isAllowanceQuotaFailure(reservation.reason);
        const quotaError = quotaFailure
          ? "DAILY_QUOTA_EXCEEDED: You have exhausted your current AI allowance."
          : "ALLOWANCE_UNAVAILABLE: AI allowance could not be reserved.";
        const traceId = await recordGenerationTrace({
          userId,
          useCase: contract.useCase,
          stageId: contract.stageId,
          promptVersion: contract.promptVersion,
          policyVersion,
          inputSchemaVersion: contract.inputSchemaVersion,
          outputSchemaVersion: contract.outputSchemaVersion,
          validatorVersion: contract.validatorVersion || "none",
          sanitizedInputHash,
          evidenceHash,
          model: "none",
          inputTokens: 0,
          outputTokens: 0,
          retryCount: 0,
          terminalOutcome: quotaFailure ? "quota_exceeded" : "provider_failure",
          violationCodes: [allowanceViolation],
          latencyMs: Date.now() - t0,
        });
        return {
          success: false,
          outcome: quotaFailure ? "quota_exceeded" : "provider_failure",
          errors: [quotaError],
          violationCodes: [allowanceViolation],
          retryCount: 0,
          traceId,
          retryDisposition: "unavailable",
        };
      }
      if (reservation.idempotent || reservation.lease.status !== "reserved") {
        const code = reservation.lease.status === "reserved" || reservation.lease.status === "dispatched"
          ? "IDEMPOTENCY_IN_PROGRESS"
          : "IDEMPOTENCY_REPLAY_UNAVAILABLE";
        return {
          success: false,
          outcome: options?.singleDispatch ? "uncertain" : "provider_failure",
          errors: ["AI request has already been submitted"],
          violationCodes: [code],
          retryCount: 0,
          retryDisposition: code === "IDEMPOTENCY_IN_PROGRESS" ? "same_request" : "unavailable",
        };
      }
      allowanceLeaseId = reservation.lease.id;
    } else if (!allowanceEnabled) {
      const canUse = await UsageBudgetService.canUseFeature(userId, options?.quotaLimit ?? 30);
      if (!canUse) {
      const quotaError = "DAILY_QUOTA_EXCEEDED: You have exhausted your daily limit of AI operations. Please try again tomorrow.";
      const traceId = await recordGenerationTrace({
        userId,
        useCase: contract.useCase,
        stageId: contract.stageId,
        promptVersion: contract.promptVersion,
        policyVersion,
        inputSchemaVersion: contract.inputSchemaVersion,
        outputSchemaVersion: contract.outputSchemaVersion,
        validatorVersion: contract.validatorVersion || "none",
        sanitizedInputHash,
        evidenceHash,
        model: "none",
        inputTokens: 0,
        outputTokens: 0,
        retryCount: 0,
        terminalOutcome: "quota_exceeded",
        violationCodes: ["DAILY_QUOTA_EXCEEDED"],
        latencyMs: Date.now() - t0,
      });

      return {
        success: false,
        outcome: "quota_exceeded",
        errors: [quotaError],
        violationCodes: ["DAILY_QUOTA_EXCEEDED"],
        retryCount: 0,
        traceId,
      };
      }
    }

    let userInstruction: string;
    try {
      userInstruction = contract.userPrompt(variables);
    } catch {
      if (allowanceLeaseId) await UsageBudgetService.refund(allowanceLeaseId);
      return {
        success: false,
        outcome: "invalid_contract",
        errors: ["Prompt input preparation failed"],
        violationCodes: ["PROMPT_INPUT_ERROR"],
        retryCount: 0,
      };
    }
    const modelConfig: any = {
      systemInstruction,
      responseMimeType: "application/json",
    };
    if (contract.responseSchema) {
      modelConfig.responseSchema = contract.responseSchema;
    }

    let modelUsedName = "mock-model";
    let rawText = "";
    let inputTokens = 0;
    let outputTokens = 0;
    let outputLimitReached = false;

    // 5. Initial AI Router Execution
    if (allowanceLeaseId) {
      const dispatch = await UsageBudgetService.markDispatched(allowanceLeaseId).catch(() => null);
      if (!dispatch || dispatch.status !== "dispatched" || !dispatch.changed) {
        return {
          success: false,
          outcome: options?.singleDispatch ? "uncertain" : "provider_failure",
          errors: ["AI allowance dispatch could not be persisted"],
          violationCodes: ["ALLOWANCE_DISPATCH_FAILURE"],
          retryCount: 0,
          retryDisposition: "uncertain",
        };
      }
    }
    try {
      const providerContents = options?.providerParts && options.providerParts.length > 0
        ? [
            { text: userInstruction },
            ...options.providerParts.map((part) => part.type === "image"
              ? { inlineData: { mimeType: part.mimeType, data: part.data } }
              : { text: part.text }),
          ]
        : userInstruction;
      const result = await generateContentWithFallback({
        contents: providerContents,
        config: modelConfig,
        useCase: contract.useCase,
        userId,
        requestId: options?.idempotencyKey,
        feature: effectiveFeature,
        route: options?.providerRoute ?? (options?.providerParts?.length ? { multimodal: true, visualMode: true } : undefined),
        cachePolicy: options?.singleDispatch || options?.providerParts?.length ? "bypass" : options?.cachePolicy,
        cacheKey: options?.singleDispatch || options?.providerParts?.length ? undefined : options?.cacheKey,
        cacheTtlSeconds: options?.singleDispatch || options?.providerParts?.length ? undefined : options?.cacheTtlSeconds,
        singleDispatch: options?.singleDispatch,
      });

      modelUsedName = result.modelUsed;
      rawText = result.response?.text || "";
      inputTokens = result.promptTokenCount ?? 0;
      outputTokens = result.candidatesTokenCount ?? 0;
      outputLimitReached = ["length", "max_tokens"].includes(String(result.response?.finishReason).toLowerCase());
    } catch (err: any) {
      const providerNotDispatched = err instanceof ProviderNotDispatchedError;
      const confirmedLegacyFailure = !!allowanceLeaseId && !options?.singleDispatch && isConfirmedHttpFailure(err);
      if (allowanceLeaseId && (providerNotDispatched || confirmedLegacyFailure)) {
        const refund = await UsageBudgetService.refund(allowanceLeaseId).catch(() => null);
        if (!refund || refund.status !== "refunded") {
          throw new RequestLifecycleError("LIFECYCLE_RECONCILIATION_FAILURE", "allowance failure settlement failed");
        }
      }
      const lifecycleAllowanceFailure = err instanceof RequestLifecycleError && err.code === "ALLOWANCE_REJECTED";
      const lifecycleReason = lifecycleAllowanceFailure ? err.reason ?? "UNKNOWN" : null;
      const lifecycleQuotaFailure = lifecycleAllowanceFailure && isAllowanceQuotaFailure(lifecycleReason ?? undefined);
      const uncertain = !providerNotDispatched && !lifecycleAllowanceFailure && (
        (!!allowanceLeaseId && !confirmedLegacyFailure) ||
        (err instanceof RequestLifecycleError && ["PROVIDER_OUTCOME_UNCERTAIN", "LIFECYCLE_RECONCILIATION_FAILURE", "IDEMPOTENCY_IN_PROGRESS", "IDEMPOTENCY_REPLAY_UNAVAILABLE"].includes(err.code)) ||
        (options?.singleDispatch && (!(err instanceof RequestLifecycleError) || ["LIFECYCLE_RECONCILIATION_FAILURE", "IDEMPOTENCY_IN_PROGRESS", "IDEMPOTENCY_REPLAY_UNAVAILABLE"].includes(err.code)))
      );
      const failureCode = uncertain ? "PROVIDER_OUTCOME_UNCERTAIN" : lifecycleAllowanceFailure ? `ALLOWANCE_${lifecycleReason}` : err instanceof RequestLifecycleError ? err.code : "PROVIDER_ERROR";
      const providerError = uncertain
        ? "Provider outcome requires reconciliation"
        : lifecycleAllowanceFailure
        ? "AI allowance could not be reserved"
        : `Gemini generation failed: ${err?.message || err}`;
      const traceId = await recordGenerationTrace({
        userId,
        useCase: contract.useCase,
        stageId: contract.stageId,
        promptVersion: contract.promptVersion,
        policyVersion,
        inputSchemaVersion: contract.inputSchemaVersion,
        outputSchemaVersion: contract.outputSchemaVersion,
        validatorVersion: contract.validatorVersion || "none",
        sanitizedInputHash,
        evidenceHash,
        model: "unknown",
        inputTokens: 0,
        outputTokens: 0,
        retryCount: 0,
        terminalOutcome: lifecycleQuotaFailure ? "quota_exceeded" : "provider_failure",
        violationCodes: [failureCode],
        latencyMs: Date.now() - t0,
      });

      return {
        success: false,
        outcome: lifecycleQuotaFailure ? "quota_exceeded" : uncertain ? "uncertain" : "provider_failure",
        errors: [lifecycleQuotaFailure
          ? "DAILY_QUOTA_EXCEEDED: You have exhausted your current AI allowance."
          : providerError],
        violationCodes: [failureCode],
        retryCount: 0,
        traceId,
        retryDisposition: failureRetryDisposition(err, Boolean(uncertain)),
      };
    }

    if (!rawText.trim()) {
      if (allowanceLeaseId) {
        await commitOwnedAllowance(allowanceLeaseId, {
          model: modelUsedName,
          inputTokens,
          outputTokens,
        });
      }
      const emptyError = "Gemini returned empty text response";
      const traceId = await recordGenerationTrace({
        userId,
        useCase: contract.useCase,
        stageId: contract.stageId,
        promptVersion: contract.promptVersion,
        policyVersion,
        inputSchemaVersion: contract.inputSchemaVersion,
        outputSchemaVersion: contract.outputSchemaVersion,
        validatorVersion: contract.validatorVersion || "none",
        sanitizedInputHash,
        evidenceHash,
        model: modelUsedName,
        inputTokens,
        outputTokens,
        retryCount: 0,
        terminalOutcome: "provider_failure",
        violationCodes: ["EMPTY_RESPONSE"],
        latencyMs: Date.now() - t0,
      });

      return {
        success: false,
        outcome: "provider_failure",
        errors: [emptyError],
        violationCodes: ["EMPTY_RESPONSE"],
        retryCount: 0,
        traceId,
        retryDisposition: "new_request",
      };
    }

    // 6. Initial Parse & Validation (Structured Output via Output.object with fallback)
    let candidateJSON: any = null;
    let jsonParseOk = false;
    let zodData: TOutput | undefined;
    const structuredOutputMode = contract.structuredOutputMode ?? options?.structuredOutputMode ?? "native-only";

    // Structured Output: Try AI SDK Output.object parser first
    if (schema) {
      const outputText = contract.normalizeStructuredOutput?.(rawText) ?? rawText;
      try {
        const objectDef = Output.object({ schema });
        zodData = (await (objectDef as any).parseCompleteOutput(
          { text: outputText },
          {
            response: { id: "res-0", timestamp: new Date(), modelId: modelUsedName },
            usage: { promptTokens: inputTokens, completionTokens: outputTokens, totalTokens: inputTokens + outputTokens },
            finishReason: outputLimitReached ? "length" : "stop",
          }
        )) as TOutput;
        candidateJSON = zodData;
        jsonParseOk = true;
        globalStructuredOutputMetrics.structured_output_native_success++;
      } catch (nativeErr) {
        const nativeDiagnostic = structuredOutputDiagnostic(nativeErr, schema);
        if (structuredOutputMode === "legacy-fallback") {
          try {
            const cleanJSON = (contract.repairStructuredOutput ?? repairJsonString)(outputText);
            candidateJSON = JSON.parse(cleanJSON);
            jsonParseOk = true;
          } catch (err) {
            violationCodes.push("JSON_PARSE_ERROR");
            errors.push(`Structured output parsing failed: ${nativeDiagnostic}; fallback: ${structuredOutputDiagnostic(err, schema)}`);
          }

          if (jsonParseOk) {
            const zodResult = schema.safeParse(candidateJSON);
            if (zodResult.success) {
              zodData = zodResult.data;
              globalStructuredOutputMetrics.structured_output_fallback_used++;
            } else {
              globalStructuredOutputMetrics.structured_output_fallback_failed++;
              violationCodes.push("ZOD_SCHEMA_MISMATCH");
              errors.push(`Structured output schema validation failed: ${structuredOutputDiagnostic(zodResult.error, schema)}`);
            }
          } else {
            globalStructuredOutputMetrics.structured_output_fallback_failed++;
          }
        } else {
          globalStructuredOutputMetrics.structured_output_fallback_failed++;
          violationCodes.push("JSON_PARSE_ERROR");
          errors.push(`Native structured output parsing failed: ${nativeDiagnostic}`);
        }
        if (errors.length) {
          console.warn("[PromptExecutor] Structured output rejected", {
            stage: contract.stageId,
            native: nativeDiagnostic,
            failure: errors[0],
            outputLimitReached,
            outputTokens,
          });
        }
      }
    }

    let semanticViolations: SemanticViolation[] = [];
    let validatorVersion = contract.validatorVersion || "none";
    if (zodData) {
      const semResult = await runSemanticValidators(contract.validators, zodData, {
        input: variables,
        trustedContext: options?.evidenceContext,
      });
      validatorVersion = semResult.combinedVersion;

      if (!semResult.valid) {
        semanticViolations = semResult.violations;
        for (const v of semanticViolations) {
          if (v.severity === "error") {
            violationCodes.push(v.code);
            errors.push(`[${v.path}]: ${v.message}`);
          }
        }
      }
    }

    // 7. Check if Initial Output is Valid
    if (errors.length === 0 && zodData !== undefined) {
      if (allowanceLeaseId) {
        await commitOwnedAllowance(allowanceLeaseId, {
          model: modelUsedName,
          inputTokens,
          outputTokens,
        });
      } else if (!allowanceEnabled) {
        await UsageBudgetService.recordUsage({
          userId,
          feature: effectiveFeature,
          model: modelUsedName,
          tokens: inputTokens + outputTokens,
          inputTokens,
          outputTokens,
          requestType: `${contract.stageId}:${contract.promptVersion}`,
        });
      }

      const traceId = await recordGenerationTrace({
        userId,
        useCase: contract.useCase,
        stageId: contract.stageId,
        promptVersion: contract.promptVersion,
        policyVersion,
        inputSchemaVersion: contract.inputSchemaVersion,
        outputSchemaVersion: contract.outputSchemaVersion,
        validatorVersion,
        sanitizedInputHash,
        evidenceHash,
        model: modelUsedName,
        inputTokens,
        outputTokens,
        retryCount: 0,
        terminalOutcome: "success",
        latencyMs: Date.now() - t0,
      });

      return {
        success: true,
        outcome: "success",
        data: zodData,
        errors: [],
        violationCodes: [],
        retryCount: 0,
        traceId,
      };
    }

    // 8. Bounded Self-Repair Loop
    // A Free Zyra question has one allowance interaction. Do not start a
    // second provider request for structured-output repair under that same
    // request, because the repair path has its own lifecycle entry point.
    const isFreeAllowanceRequest = options?.idempotencyKey?.startsWith(FREE_ALLOWANCE_IDEMPOTENCY_PREFIX) === true;
    const maxRepairs = options?.singleDispatch || isFreeAllowanceRequest
      ? 0
      : contract.maxAttempts !== undefined ? Math.max(0, contract.maxAttempts - 1) : 1;
    if (maxRepairs <= 0) {
      if (allowanceLeaseId) {
        await commitOwnedAllowance(allowanceLeaseId, {
          model: modelUsedName,
          inputTokens,
          outputTokens,
        });
      }
      const traceId = await recordGenerationTrace({
        userId,
        useCase: contract.useCase,
        stageId: contract.stageId,
        promptVersion: contract.promptVersion,
        policyVersion,
        inputSchemaVersion: contract.inputSchemaVersion,
        outputSchemaVersion: contract.outputSchemaVersion,
        validatorVersion,
        sanitizedInputHash,
        evidenceHash,
        model: modelUsedName,
        inputTokens,
        outputTokens,
        retryCount: 0,
        terminalOutcome: "rejected",
        violationCodes,
        latencyMs: Date.now() - t0,
      });

      return {
        success: false,
        outcome: "rejected",
        errors,
        violationCodes,
        retryCount: 0,
        traceId,
        retryDisposition: "new_request",
      };
    }

    // Perform 1x Bounded Repair
    return await this.performBoundedRepair({
      userId,
      feature: effectiveFeature,
      idempotencyKey: options?.idempotencyKey,
      contract,
      variables,
      schema,
      originalModel: modelUsedName,
      badText: rawText,
      candidateJSON,
      initialErrors: errors,
      initialViolationCodes: violationCodes,
      initialInputTokens: inputTokens,
      initialOutputTokens: outputTokens,
      policyVersion,
      validatorVersion,
      sanitizedInputHash,
      evidenceHash,
      t0,
      evidenceContext: options?.evidenceContext,
      allowanceLeaseId,
      legacyUsage: !allowanceEnabled,
    });
  }

  /**
   * Performs bounded self-repair by feeding specific error codes, allowed field paths,
   * and previous output to the LLM, preserving the native response schema.
   */
  private static async performBoundedRepair<TVars, TOutput>(params: {
    userId: string;
    feature: string;
    idempotencyKey?: string;
    contract: PromptContract<TVars, TOutput>;
    variables: TVars;
    schema: z.ZodType<TOutput>;
    originalModel: string;
    badText: string;
    candidateJSON: any;
    initialErrors: string[];
    initialViolationCodes: string[];
    initialInputTokens: number;
    initialOutputTokens: number;
    policyVersion: string;
    validatorVersion: string;
    sanitizedInputHash: string;
    evidenceHash?: string;
    t0: number;
    evidenceContext?: Record<string, any>;
    allowanceLeaseId?: string;
    legacyUsage: boolean;
  }): Promise<PromptExecutionResult<TOutput>> {
    const repairableFields = params.contract.repairableFields;
    if (repairableFields !== undefined && repairableFields.length === 0) {
      if (params.allowanceLeaseId) {
        await commitOwnedAllowance(params.allowanceLeaseId, {
          model: params.originalModel,
          inputTokens: params.initialInputTokens,
          outputTokens: params.initialOutputTokens,
        });
      }
      console.warn(`[PromptExecutor] Repair rejected for stage "${params.contract.stageId}": empty repairableFields allowlist`);
      return {
        success: false,
        outcome: "rejected",
        errors: [...params.initialErrors, "Unbounded repair disallowed when repairableFields is empty"],
        violationCodes: [...new Set([...params.initialViolationCodes, "UNBOUNDED_REPAIR_DISALLOWED"])],
        retryCount: 0,
        retryDisposition: "new_request",
      };
    }

    const allowedFieldsStr = repairableFields && repairableFields.length > 0 ? repairableFields.join(", ") : "All invalid fields";

    const repairPrompt = `[BOUNDED REPAIR REQUEST]
The previous output produced validation errors. Correct ONLY the invalid fields specified below.

Allowed Repairable Fields: ${allowedFieldsStr}

Violation Codes:
${params.initialViolationCodes.map((c) => `- ${c}`).join("\n")}

Validation Errors:
${params.initialErrors.map((e) => `- ${e}`).join("\n")}

Previous Response:
${params.badText}

Instructions:
1. Fix ONLY the validation errors listed above.
2. Do NOT change values of fields outside the allowed repairable fields list.
3. Return a complete, valid JSON object matching the requested schema.`;

    const { composedText: policyText } = composePolicies(
      params.contract.policies || [],
      { isMachineOnly: params.contract.isMachineOnly }
    );
    const baseSysInst =
      typeof params.contract.systemInstruction === "function"
        ? params.contract.systemInstruction(params.variables)
        : params.contract.systemInstruction;
    const systemInstruction = policyText ? `${baseSysInst}\n\n[POLICIES]\n${policyText}` : baseSysInst;

    const modelConfig: any = {
      systemInstruction,
      responseMimeType: "application/json",
    };
    // Preserve original response schema on repair!
    if (params.contract.responseSchema) {
      modelConfig.responseSchema = params.contract.responseSchema;
    }

    let repairModelUsed = params.originalModel;
    let repairText = "";
    let repairInputTokens = 0;
    let repairOutputTokens = 0;

    try {
      const result = await generateContentWithFallback({
        contents: repairPrompt,
        config: modelConfig,
        useCase: params.contract.useCase,
        userId: params.userId,
        feature: params.feature,
        requestId: params.idempotencyKey ? `${params.idempotencyKey}:repair` : undefined,
      });

      repairModelUsed = result.modelUsed;
      repairText = result.response?.text || "";
      repairInputTokens = result.promptTokenCount ?? 0;
      repairOutputTokens = result.candidatesTokenCount ?? 0;
    } catch (err: any) {
      const repairErr = `Gemini repair generation failed: ${err?.message || err}`;
      const uncertain = err instanceof RequestLifecycleError
        ? ["PROVIDER_OUTCOME_UNCERTAIN", "LIFECYCLE_RECONCILIATION_FAILURE", "IDEMPOTENCY_IN_PROGRESS", "IDEMPOTENCY_REPLAY_UNAVAILABLE"].includes(err.code)
        : !(err instanceof ProviderNotDispatchedError) && !isConfirmedHttpFailure(err);
      const failureCode = uncertain ? "PROVIDER_OUTCOME_UNCERTAIN" : "PROVIDER_ERROR";
      const cumulativeInputTokens = params.initialInputTokens + repairInputTokens;
      const cumulativeOutputTokens = params.initialOutputTokens + repairOutputTokens;
      if (params.allowanceLeaseId) {
        await commitOwnedAllowance(params.allowanceLeaseId, {
          model: repairModelUsed,
          inputTokens: cumulativeInputTokens,
          outputTokens: cumulativeOutputTokens,
          requestType: `${params.contract.stageId}:${params.contract.promptVersion}:repaired`,
        });
      }

      const traceId = await recordGenerationTrace({
        userId: params.userId,
        useCase: params.contract.useCase,
        stageId: params.contract.stageId,
        promptVersion: params.contract.promptVersion,
        policyVersion: params.policyVersion,
        inputSchemaVersion: params.contract.inputSchemaVersion,
        outputSchemaVersion: params.contract.outputSchemaVersion,
        validatorVersion: params.validatorVersion,
        sanitizedInputHash: params.sanitizedInputHash,
        evidenceHash: params.evidenceHash,
        model: repairModelUsed,
        inputTokens: cumulativeInputTokens,
        outputTokens: cumulativeOutputTokens,
        retryCount: 1,
        terminalOutcome: "provider_failure",
        violationCodes: [...params.initialViolationCodes, failureCode],
        latencyMs: Date.now() - params.t0,
      });

      return {
        success: false,
        outcome: uncertain ? "uncertain" : "provider_failure",
        errors: [...params.initialErrors, repairErr],
        violationCodes: [...params.initialViolationCodes, failureCode],
        retryCount: 1,
        traceId,
        retryDisposition: failureRetryDisposition(err, uncertain),
      };
    }

    const cumulativeInputTokens = params.initialInputTokens + repairInputTokens;
    const cumulativeOutputTokens = params.initialOutputTokens + repairOutputTokens;

    // Parse & validate repaired response (Structured Output via Output.object with fallback)
    let repairedJSON: any = null;
    let repairJsonOk = false;
    let repairedData: TOutput | undefined;
    const repairViolationCodes: string[] = [];
    const repairErrors: string[] = [];

    // Structured Output: Try AI SDK Output.object parser first
    const repairStructuredOutputMode = params.contract.structuredOutputMode ?? "native-only";
    if (params.schema) {
      const outputText = params.contract.normalizeStructuredOutput?.(repairText) ?? repairText;
      try {
        const objectDef = Output.object({ schema: params.schema });
        repairedData = (await (objectDef as any).parseCompleteOutput(
          { text: outputText },
          {
            response: { id: "res-repair", timestamp: new Date(), modelId: repairModelUsed },
            usage: { promptTokens: repairInputTokens, completionTokens: repairOutputTokens, totalTokens: repairInputTokens + repairOutputTokens },
            finishReason: "stop",
          }
        )) as TOutput;
        repairedJSON = repairedData;
        repairJsonOk = true;
        globalStructuredOutputMetrics.structured_output_native_success++;
      } catch (nativeErr) {
        if (repairStructuredOutputMode === "legacy-fallback") {
          try {
            const cleanJSON = (params.contract.repairStructuredOutput ?? repairJsonString)(outputText);
            repairedJSON = JSON.parse(cleanJSON);
            repairJsonOk = true;
            globalStructuredOutputMetrics.structured_output_fallback_used++;
          } catch (err) {
            globalStructuredOutputMetrics.structured_output_fallback_failed++;
            repairViolationCodes.push("JSON_PARSE_ERROR");
            repairErrors.push(`Repair JSON parse error: ${structuredOutputDiagnostic(err, params.schema)}`);
          }
        } else {
          globalStructuredOutputMetrics.structured_output_fallback_failed++;
          repairViolationCodes.push("JSON_PARSE_ERROR");
          repairErrors.push(`Native structured output repair parsing failed: ${structuredOutputDiagnostic(nativeErr, params.schema)}`);
        }
      }
    }

    // Check for forbidden cross-field mutations
    if (
      repairJsonOk &&
      params.candidateJSON &&
      repairableFields &&
      repairableFields.length > 0
    ) {
      const unallowedMutation = this.detectCrossFieldMutation(
        params.candidateJSON,
        repairedJSON,
        repairableFields
      );
      if (unallowedMutation) {
        repairViolationCodes.push("CROSS_FIELD_MUTATION");
        repairErrors.push(
          `UNALLOWED_FIELD_MUTATION: Repair modified fields outside allowlist: ${unallowedMutation}`
        );
        repairedData = undefined;
      }
    }

    if (repairJsonOk && repairErrors.length === 0 && repairedData === undefined) {
      const zodResult = params.schema.safeParse(repairedJSON);
      if (zodResult.success) {
        repairedData = zodResult.data;
      } else {
        repairViolationCodes.push("ZOD_SCHEMA_MISMATCH");
        const zodMsg = structuredOutputDiagnostic(zodResult.error, params.schema);
        repairErrors.push(`Repair schema validation failed: ${zodMsg}`);
      }
    }

    if (repairedData !== undefined && repairErrors.length === 0) {
      const semResult = await runSemanticValidators(
        params.contract.validators,
        repairedData,
        {
          input: params.variables,
          trustedContext: params.evidenceContext,
        }
      );

      if (!semResult.valid) {
        for (const v of semResult.violations) {
          if (v.severity === "error") {
            repairViolationCodes.push(v.code);
            repairErrors.push(`[${v.path}]: ${v.message}`);
          }
        }
      }
    }

    if (repairedData !== undefined && repairErrors.length === 0) {
      if (params.allowanceLeaseId) {
        await commitOwnedAllowance(params.allowanceLeaseId, {
          model: repairModelUsed,
          inputTokens: cumulativeInputTokens,
          outputTokens: cumulativeOutputTokens,
          requestType: `${params.contract.stageId}:${params.contract.promptVersion}:repaired`,
        });
      } else if (params.legacyUsage) {
        await UsageBudgetService.recordUsage({
          userId: params.userId,
          feature: params.feature,
          model: repairModelUsed,
          tokens: cumulativeInputTokens + cumulativeOutputTokens,
          inputTokens: cumulativeInputTokens,
          outputTokens: cumulativeOutputTokens,
          requestType: `${params.contract.stageId}:${params.contract.promptVersion}:repaired`,
        });
      }

      const traceId = await recordGenerationTrace({
        userId: params.userId,
        useCase: params.contract.useCase,
        stageId: params.contract.stageId,
        promptVersion: params.contract.promptVersion,
        policyVersion: params.policyVersion,
        inputSchemaVersion: params.contract.inputSchemaVersion,
        outputSchemaVersion: params.contract.outputSchemaVersion,
        validatorVersion: params.validatorVersion,
        sanitizedInputHash: params.sanitizedInputHash,
        evidenceHash: params.evidenceHash,
        model: repairModelUsed,
        inputTokens: cumulativeInputTokens,
        outputTokens: cumulativeOutputTokens,
        retryCount: 1,
        terminalOutcome: "success",
        latencyMs: Date.now() - params.t0,
      });

      return {
        success: true,
        outcome: "success",
        data: repairedData,
        errors: [],
        violationCodes: [],
        retryCount: 1,
        traceId,
      };
    }

    // Terminal rejection after repair attempt
    const finalViolationCodes = [...new Set([...params.initialViolationCodes, ...repairViolationCodes])];
    if (params.allowanceLeaseId) {
      await commitOwnedAllowance(params.allowanceLeaseId, {
        model: repairModelUsed,
        inputTokens: cumulativeInputTokens,
        outputTokens: cumulativeOutputTokens,
        requestType: `${params.contract.stageId}:${params.contract.promptVersion}:repaired`,
      });
    }
    const traceId = await recordGenerationTrace({
      userId: params.userId,
      useCase: params.contract.useCase,
      stageId: params.contract.stageId,
      promptVersion: params.contract.promptVersion,
      policyVersion: params.policyVersion,
      inputSchemaVersion: params.contract.inputSchemaVersion,
      outputSchemaVersion: params.contract.outputSchemaVersion,
      validatorVersion: params.validatorVersion,
      sanitizedInputHash: params.sanitizedInputHash,
      evidenceHash: params.evidenceHash,
      model: repairModelUsed,
      inputTokens: cumulativeInputTokens,
      outputTokens: cumulativeOutputTokens,
      retryCount: 1,
      terminalOutcome: "rejected",
      violationCodes: finalViolationCodes,
      latencyMs: Date.now() - params.t0,
    });

    return {
      success: false,
      outcome: "rejected",
      errors: [...params.initialErrors, ...repairErrors],
      violationCodes: finalViolationCodes,
      retryCount: 1,
      traceId,
      retryDisposition: "new_request",
    };
  }

  /**
   * Compares candidate (before) JSON and repaired JSON to verify no fields outside
   * the repairable allowlist were modified. Returns path of violated field or null if valid.
   */
  private static detectCrossFieldMutation(
    original: any,
    repaired: any,
    allowlist: string[]
  ): string | null {
    if (typeof original !== "object" || original === null || typeof repaired !== "object" || repaired === null) {
      return null;
    }

    const allKeys = new Set([...Object.keys(original), ...Object.keys(repaired)]);

    for (const key of allKeys) {
      const isAllowed = allowlist.some(
        (field) => field === key || field.startsWith(`${key}.`) || field.startsWith(`${key}[`)
      );

      if (!isAllowed) {
        const origVal = JSON.stringify(original[key]);
        const repVal = JSON.stringify(repaired[key]);
        if (origVal !== repVal) {
          return key;
        }
      }
    }

    return null;
  }
}
