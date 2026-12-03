import type { AssessmentUiBlock } from "@/lib/assessment-ui-sdk/schema";
import { learningUiVisibleText, mapLearningUiText } from "@/lib/assessment-ui-sdk/validated-spec";
import { parseAiResponseUiSpec } from "@/lib/ai-ui/schema";
import { validateTutorOutput, type ProtectedItemPayload } from "@/lib/assessment-assistance-policy";
import { validateVisualSpec } from "@/lib/tutor/visual-contracts";
import { validateCanvasSpec } from "@/lib/zyra/canvas";
import { FOLLOWUPS_OPEN, FOLLOWUPS_CLOSE, parseFollowupAnswer } from "@/lib/zyra/followups";
import { safeFollowups, PIPELINE_LANGUAGE } from "@/lib/zyra/followup-safety";
import { sanitizeAnswer } from "@/lib/tutor/answer-sanitizer";
import type { SemanticValidator, SemanticViolation } from "@/lib/ai/validation";
import {
  ZyraTeachingResponseSchema,
  type PedagogyContext,
  type PedagogyPromptInput,
  type ZyraTeachingResponse,
} from "./contracts";
import type { TeachingPlan } from "./state-machine";

export interface TeachingResponseValidationResult {
  valid: boolean;
  violations: SemanticViolation[];
  response?: ZyraTeachingResponse;
}

const ACTIVE_ASSESSMENT_SOLUTION_LANGUAGE = /\b(?:jawaban akhir|final answer|solusi lengkap|kunci jawaban|correct option|pilih opsi|hasil akhirnya)\b/i;

function violation(code: string, path: string, message: string): SemanticViolation {
  return { code, path, message, severity: "error" };
}

function validateNoProtectedAnswer(
  response: ZyraTeachingResponse,
  context: PedagogyContext,
  protectedAnswers?: ProtectedItemPayload,
): SemanticViolation[] {
  if (!context.activeAssessment || context.allowDirectAnswerReveal) return [];

  const ui = parseAiResponseUiSpec(response.uiSpec);
  const text = [response.learnerFacingText, ui ? learningUiVisibleText(ui) : ""].join("\n");
  const result = validateTutorOutput(text, protectedAnswers ?? {}, "socratic_only");
  const violations = result.violations.map((code) => violation("ACTIVE_ASSESSMENT_LEAK", "learnerFacingText", code));
  if (ACTIVE_ASSESSMENT_SOLUTION_LANGUAGE.test(text)) {
    violations.push(violation(
      "ACTIVE_ASSESSMENT_LEAK",
      "learnerFacingText",
      "Active assessment responses must stop at the approved scaffold boundary.",
    ));
  }
  return violations;
}

export function containsLearningUiVisual(blocks: readonly AssessmentUiBlock[]): boolean {
  return blocks.some((block) => {
    if (block.type === "collapsible") return containsLearningUiVisual(block.blocks);
    if (block.type === "steps") return block.steps.some((step) => containsLearningUiVisual(step.blocks));
    return ["graph", "interactive_visual", "image", "scene_3d"].includes(block.type);
  });
}

export function validateTeachingResponse(
  response: unknown,
  context: PedagogyContext,
  plan: TeachingPlan,
  allowedSources: ReadonlyMap<string, number>,
  protectedAnswers?: ProtectedItemPayload,
): TeachingResponseValidationResult {
  const parsed = ZyraTeachingResponseSchema.safeParse(response);
  if (!parsed.success) {
    return {
      valid: false,
      violations: [violation("RESPONSE_SCHEMA_INVALID", "$", "The teaching response does not match the typed contract.")],
    };
  }

  const value = parsed.data;
  const violations: SemanticViolation[] = [];
  const protectedAssessment = context.activeAssessment && !context.allowDirectAnswerReveal;
  const protectedVisual = (path: string) => violation("PROTECTED_ASSESSMENT_VISUAL", path,
    "Use the approved textual scaffold without a generated visual that could reveal the answer.");

  const evidenceList = [...allowedSources.keys()].map((id) => ({ id }));
  const parsedAnswer = parseFollowupAnswer(value.learnerFacingText);
  value.learnerFacingText = sanitizeAnswer(parsedAnswer.text, evidenceList);
  for (const block of value.explanationBlocks) {
    if (block.text) {
      block.text = sanitizeAnswer(block.text, evidenceList);
    }
  }

  if (value.selectedState !== plan.state) {
    violations.push(violation("STATE_MISMATCH", "selectedState", "The response changed the server-selected teaching state."));
  }
  if (value.hintLevel !== plan.hintLevel) {
    violations.push(violation("HINT_LEVEL_MISMATCH", "hintLevel", "The response changed the server-selected hint level."));
  }
  if (!value.learnerFacingText.trim()) {
    violations.push(violation("EMPTY_LEARNER_TEXT", "learnerFacingText", "The response must contain learner-facing text."));
  }
  if (value.learnerFacingText.length > 5000) {
    violations.push(violation("LEARNER_TEXT_TOO_LONG", "learnerFacingText", "Learner-facing text exceeds the bounded response size."));
  }
  if (PIPELINE_LANGUAGE.test(value.learnerFacingText)) {
    violations.push(violation("PIPELINE_LANGUAGE_LEAK", "learnerFacingText", "Pipeline terminology is not allowed in learner-facing text."));
  }

  const citedIds = new Set<string>();
  for (const citation of value.citations) {
    if (citedIds.has(citation.sourceId)) {
      violations.push(violation("DUPLICATE_CITATION", "citations", "A source may be cited at most once."));
    }
    citedIds.add(citation.sourceId);
    const expectedVersion = allowedSources.get(citation.sourceId);
    if (expectedVersion === undefined || expectedVersion !== citation.sourceVersion) {
      violations.push(violation("INVALID_CITATION", "citations", "Every citation must match an allowed canonical source and version."));
    }
  }

  if (plan.state !== "clarify" && plan.state !== "diagnose" && plan.state !== "orient" && allowedSources.size > 0 && value.citations.length === 0) {
    violations.push(violation("UNSUPPORTED_CLAIM", "citations", "A substantive teaching response requires at least one canonical citation."));
  }
  if (plan.requiresCheckpoint && !value.checkForUnderstanding) {
    violations.push(violation("MISSING_CHECKPOINT", "checkForUnderstanding", "This teaching state requires one check-for-understanding question."));
  }
  if (value.checkForUnderstanding && value.checkForUnderstanding.expectedResponseShape === "unknown") {
    violations.push(violation("CHECKPOINT_SHAPE_MISSING", "checkForUnderstanding.expectedResponseShape", "The checkpoint must describe the expected response shape."));
  }
  if (value.visualSpec) {
    if (protectedAssessment) violations.push(protectedVisual("visualSpec"));
    const visual = validateVisualSpec(value.visualSpec, [...allowedSources.keys()]);
    for (const reasonCode of visual.reasonCodes) {
      violations.push(violation("INVALID_VISUAL_CLAIM", "visualSpec", reasonCode));
    }
  }
  if (value.uiSpec) {
    const ui = parseAiResponseUiSpec(value.uiSpec);
    if (!ui) {
      violations.push(violation("INVALID_UI_SPEC", "uiSpec", "UI must match the shared bounded presentation contract."));
    } else {
      value.uiSpec = { ...mapLearningUiText(ui, (text) => sanitizeAnswer(text, evidenceList)) };
      if (PIPELINE_LANGUAGE.test(learningUiVisibleText(ui))) violations.push(violation("PIPELINE_LANGUAGE_LEAK", "uiSpec", "Internal terminology is not allowed in visible UI."));
      if (protectedAssessment && containsLearningUiVisual(ui.blocks)) violations.push(protectedVisual("uiSpec"));
      const inspectCanvas = (blocks: typeof ui.blocks) => {
        for (const block of blocks) {
          if (block.type === "graph" || (block.type === "interactive_visual" && block.kind === "canvas")) {
            const result = validateCanvasSpec(block.spec, [...allowedSources.keys()]);
            for (const reason of result.reasonCodes) violations.push(violation("INVALID_UI_CLAIM", "uiSpec", reason));
          } else if (block.type === "collapsible") inspectCanvas(block.blocks);
          else if (block.type === "steps") for (const step of block.steps) inspectCanvas(step.blocks);
        }
      };
      inspectCanvas(ui.blocks);
    }
  }
  if (value.canvasSpec) {
    if (protectedAssessment) violations.push(protectedVisual("canvasSpec"));
    const canvas = validateCanvasSpec(value.canvasSpec, [...allowedSources.keys()]);
    if (canvas.spec) {
      const requested = context.responseModifiers.includes("flowchart") ? ["flowchart"]
        : context.responseModifiers.includes("graph") ? ["function_plot", "data_plot"] : null;
      if (requested && !requested.includes(canvas.spec.type)) {
        violations.push(violation("CANVAS_INTENT_MISMATCH", "canvasSpec", "The diagram uses the wrong renderer for the requested visual."));
      }
      if (allowedSources.size && !canvas.spec.claimRefs.length) {
        violations.push(violation("MISSING_CANVAS_SOURCE", "canvasSpec", "Ground the visual in an available canonical source."));
      }
    }
    for (const reasonCode of canvas.reasonCodes) {
      violations.push(violation("INVALID_CANVAS_SPEC", "canvasSpec", reasonCode));
    }
  }
  if (context.misconceptionUncertain && value.diagnosisHypotheses.some((hypothesis) => hypothesis.evidenceSufficiency === "sufficient")) {
    violations.push(violation("UNSUPPORTED_DIAGNOSIS", "diagnosisHypotheses", "An uncertain diagnosis cannot be stored as a supported fact."));
  }

  violations.push(...validateNoProtectedAnswer(value, context, protectedAnswers));
  if (protectedAssessment) value.uiSpec = null;
  const rawFollowups = Array.isArray(value.followups) && value.followups.length > 0
    ? value.followups
    : parsedAnswer.followups;
  const followups = safeFollowups(rawFollowups, { sources: evidenceList, activeAssessment: context.activeAssessment, protectedAnswers });
  value.followups = followups.length ? followups : undefined;
  if (followups.length) {
    value.learnerFacingText += `\n${FOLLOWUPS_OPEN}${JSON.stringify(followups)}${FOLLOWUPS_CLOSE}`;
  }
  return { valid: violations.length === 0, violations, response: value };
}

export function createTeachingResponseValidator(
  context: PedagogyContext,
  plan: TeachingPlan,
  allowedSources: ReadonlyMap<string, number>,
  protectedAnswers?: ProtectedItemPayload,
): SemanticValidator<PedagogyPromptInput, ZyraTeachingResponse> {
  return {
    id: "zyra-pedagogy-response",
    version: "3.2.0",
    validate: (response) => validateTeachingResponse(response, context, plan, allowedSources, protectedAnswers).violations,
  };
}

export function pipelineLanguageRegex(): RegExp {
  return PIPELINE_LANGUAGE;
}
