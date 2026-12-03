import { z } from "zod";
import { parseAiResponseUiSpec } from "@/lib/ai-ui/schema";
import type { ProtectedItemPayload } from "@/lib/assessment-assistance-policy";
import { PromptExecutor } from "@/lib/prompt-executor";
import type { AiRetryDisposition } from "@/lib/ai/retry-disposition";
import {
  PedagogyPromptInputSchema,
  ZyraTeachingResponseSchema,
  type PedagogyContext,
  type PedagogySource,
  type ZyraTeachingResponse,
} from "./contracts";
import { composeSafeTeachingResponse, safeAssessmentDecision } from "./composer";
import { buildPedagogyPromptInput, codingProviderResponseSchema, codingTextProviderResponseSchema, type PedagogyEvidenceInput } from "./prompt-input";
import { isActiveAssessmentContext, selectTeachingPlan, type TeachingPlan } from "./state-machine";
import { createTeachingResponseValidator, validateTeachingResponse } from "./validators";
import { ZYRA_PEDAGOGY_V3_CONTRACT } from "@/prompts/zyra/pedagogy-v3";
import type { ProviderInputPart } from "@/lib/ai/provider/provider-adapter";
import { isZyraCanvasFeatureEnabled } from "@/lib/zyra/canvas";

export interface RunPedagogicalTurnParams {
  userId: string;
  learnerQuestion: string;
  context: PedagogyContext;
  evidence: readonly PedagogyEvidenceInput[];
  protectedAnswers?: ProtectedItemPayload;
  generate?: boolean;
  cacheKey?: string;
  cacheTtlSeconds?: number;
  idempotencyKey?: string;
  imageParts?: readonly ProviderInputPart[];
  conversation?: Array<{ role: "student" | "ai"; content: string }>;
}

export interface PedagogicalTurnResult {
  response: ZyraTeachingResponse;
  plan: TeachingPlan;
  providerCalls: number;
  usedFallback: boolean;
  outcome: "composed" | "generated" | "rejected" | "uncertain";
  violationCodes: string[];
  errors?: string[];
  retryDisposition?: AiRetryDisposition;
}

function sourceMap(sources: readonly PedagogySource[]): ReadonlyMap<string, number> {
  return new Map(sources.map((source) => [source.id, source.version]));
}

function recoverableTeachingResponseSchema(context: PedagogyContext, plan: TeachingPlan) {
  const { shape } = ZyraTeachingResponseSchema;
  return z.preprocess((candidate) => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return candidate;
    const value = candidate as Record<string, unknown>;
    const text = shape.learnerFacingText.safeParse(value.learnerFacingText);
    if (!text.success || !text.data.trim()) return candidate;

    const protectedAssessment = isActiveAssessmentContext(context);
    return {
      ...value,
      selectedState: value.selectedState === undefined ? plan.state : value.selectedState,
      teachingMove: value.teachingMove === undefined ? plan.teachingMove : value.teachingMove,
      hintLevel: value.hintLevel === undefined ? plan.hintLevel : value.hintLevel,
      nextAllowedAction: value.nextAllowedAction === undefined ? plan.nextAllowedAction : value.nextAllowedAction,
      assessmentSafety: value.assessmentSafety === undefined ? safeAssessmentDecision(context) : value.assessmentSafety,
      learningGoal: shape.learningGoal.safeParse(value.learningGoal).data ?? context.explicitTopic,
      observedFacts: shape.observedFacts.safeParse(value.observedFacts).data ?? [],
      diagnosisHypotheses: shape.diagnosisHypotheses.safeParse(value.diagnosisHypotheses).data ?? [],
      explanationBlocks: shape.explanationBlocks.safeParse(value.explanationBlocks).data
        ?? [{ kind: "concept", text: text.data.trim().slice(0, 1200) }],
      citations: value.citations === undefined ? [] : value.citations,
      checkForUnderstanding: value.checkForUnderstanding === undefined ? null : value.checkForUnderstanding,
      imageObservations: shape.imageObservations.safeParse(value.imageObservations).data ?? [],
      uncertainties: shape.uncertainties.safeParse(value.uncertainties).data ?? [],
      unreadableRegions: shape.unreadableRegions.safeParse(value.unreadableRegions).data ?? [],
      followups: shape.followups.safeParse(value.followups).data,
      ...(protectedAssessment ? {} : {
        uiSpec: parseAiResponseUiSpec(value.uiSpec) ?? undefined,
        canvasSpec: shape.canvasSpec.safeParse(value.canvasSpec).data,
        visualSpec: shape.visualSpec.safeParse(value.visualSpec).data,
      }),
    };
  }, ZyraTeachingResponseSchema);
}

function applyFeatureGates(response: ZyraTeachingResponse): ZyraTeachingResponse {
  if (isZyraCanvasFeatureEnabled()) return response;
  return response.canvasSpec ? { ...response, canvasSpec: null } : response;
}

function safeFallback(
  context: PedagogyContext,
  plan: TeachingPlan,
  input: ReturnType<typeof buildPedagogyPromptInput>,
  reasonCode: string,
): ZyraTeachingResponse {
  const response = composeSafeTeachingResponse(context, plan, input.evidence, reasonCode);
  const fallbackContext = response.selectedState === "clarify"
    ? { ...context, evidenceSufficiency: "insufficient" as const }
    : context;
  const fallbackPlan = response.selectedState === "clarify" ? selectTeachingPlan(fallbackContext) : plan;
  const check = validateTeachingResponse(response, fallbackContext, fallbackPlan, sourceMap(input.evidence));
  if (check.valid && check.response) return check.response;

  return composeSafeTeachingResponse(
    { ...context, evidenceSufficiency: "insufficient" },
    selectTeachingPlan({ ...context, evidenceSufficiency: "insufficient" }),
    [],
    "SAFE_COMPOSITION_VALIDATION_FAILED",
  );
}

export async function runPedagogicalTurn(params: RunPedagogicalTurnParams): Promise<PedagogicalTurnResult> {
  const plan = selectTeachingPlan(params.context);
  const promptInput = buildPedagogyPromptInput(
    params.context,
    plan,
    params.learnerQuestion,
    params.evidence,
    { hasImages: Boolean(params.imageParts?.length), conversation: params.conversation },
  );
  const parsedInput = PedagogyPromptInputSchema.parse(promptInput);
  const allowedSources = sourceMap(parsedInput.evidence);

  if (params.generate === false || parsedInput.evidence.length === 0 || plan.state === "clarify") {
    return {
      response: safeFallback(params.context, plan, parsedInput, parsedInput.evidence.length === 0 ? "NO_EVIDENCE" : "DETERMINISTIC_COMPOSITION"),
      plan,
      providerCalls: 0,
      usedFallback: true,
      outcome: "composed",
      violationCodes: [],
    };
  }

  const contract = {
    ...ZYRA_PEDAGOGY_V3_CONTRACT,
    stageId: params.evidence.some((source) => source.id.startsWith("coding:")) ? "playground" : ZYRA_PEDAGOGY_V3_CONTRACT.stageId,
    ...(params.evidence.some((source) => source.id.startsWith("coding:"))
      ? { responseSchema: params.context.responseModifiers.includes("flowchart") ? codingProviderResponseSchema : codingTextProviderResponseSchema } : {}),
    validators: [createTeachingResponseValidator(params.context, plan, allowedSources, params.protectedAnswers)],
  };
  const result = await PromptExecutor.run({
    userId: params.userId,
    contract,
    variables: parsedInput,
    schema: recoverableTeachingResponseSchema(params.context, plan),
    evidenceContext: {
      courseId: params.context.courseId,
      selectedState: plan.state,
      evidenceIds: parsedInput.evidence.map((source) => source.id),
      evidenceVersions: parsedInput.evidence.map((source) => source.version),
    },
    cachePolicy: params.imageParts?.length || params.conversation?.length
      ? "bypass"
      : params.context.activeAssessment ? "active_assessment" : "public_scaffold",
    cacheKey: params.imageParts?.length ? undefined : params.cacheKey,
    cacheTtlSeconds: params.imageParts?.length ? undefined : params.cacheTtlSeconds,
    idempotencyKey: params.idempotencyKey,
    providerParts: params.imageParts,
    maxAttempts: params.imageParts?.length ? 1 : undefined,
  });

  if (result.success && result.data) {
    const validated = validateTeachingResponse(result.data, params.context, plan, allowedSources, params.protectedAnswers);
    if (validated.valid && validated.response) {
      return {
        response: applyFeatureGates(validated.response),
        plan,
        providerCalls: 1,
        usedFallback: false,
        outcome: "generated",
        violationCodes: [],
      };
    }
    const codes = validated.violations.map((item) => item.code);
    return {
      response: safeFallback(params.context, plan, parsedInput, "MODEL_OUTPUT_REJECTED"),
      plan,
      providerCalls: 1,
      usedFallback: true,
      outcome: "rejected",
      violationCodes: codes,
    };
  }

  return {
    response: safeFallback(params.context, plan, parsedInput, "MODEL_OUTPUT_REJECTED"),
    plan,
    providerCalls: 1,
    usedFallback: result.outcome !== "uncertain",
    outcome: result.outcome === "uncertain" ? "uncertain" : "rejected",
    violationCodes: result.violationCodes.length > 0 ? result.violationCodes : ["MODEL_OUTPUT_REJECTED"],
    errors: result.errors,
    retryDisposition: result.retryDisposition,
  };
}
