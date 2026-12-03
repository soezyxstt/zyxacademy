/**
 * Assessment Serialization and Redaction Layer.
 * Guarantees active attempts never leak correct_indices, stored explanations, or grading feedback.
 */

import { ActionBindingSchema, VisibilityConditionSchema, type Spec } from "@json-render/core";
import { z } from "zod";
import { localizeAssessmentQuestion } from "./asesmen/english";
import { publicQuizOptionTexts } from "./asesmen/question-options";
import { assessmentJsonRenderCatalog, parseJsonRenderSpec } from "./assessment-ui-sdk/json-render-catalog";
import { parseAssessmentUiSpec, type AssessmentUiSpec } from "./assessment-ui-sdk/schema";
import type { Locale } from "./i18n/locale";
import { AnswerReleaseState } from './assessment-assistance-policy';
import { normalizeQuestionProvenance, type QuestionOrigin } from './asesmen/question-provenance';

export interface QuestionClientView {
  id: string;
  prompt: string;
  promptUi?: AssessmentUiSpec | Spec | null;
  options: string[];
  difficulty?: string;
  question_type?: string;
  questionType?: string;
  tags?: string[];
  stable_option_ids?: string[];
  origin?: QuestionOrigin;
  sourceEventName?: string | null;
  sourceReferenceId?: string | null;
  correct_indices?: number[];
  correctIndices?: number[];
  acceptable_answers?: string[];
  acceptableAnswers?: string[];
  explanation?: string;
}

export interface SerializeAttemptOptions {
  releaseState?: AnswerReleaseState;
  locale?: Locale;
}

/**
 * Sanitizes a question snapshot array based on attempt status and release policy.
 */
export function sanitizeQuestionsSnapshot(
  questions: Record<string, any>[] | null | undefined,
  attemptStatus: string,
  releaseState: AnswerReleaseState = 'released',
  locale: Locale = 'id'
): QuestionClientView[] {
  if (!Array.isArray(questions)) return [];

  const isInProgress = attemptStatus === 'in_progress' || attemptStatus === 'submitted';

  return questions.map((raw) => {
    const q = localizeAssessmentQuestion(raw, locale);
    const qType = q.question_type || q.questionType;
    const clean: QuestionClientView = {
      id: String(q.id ?? ''),
      prompt: String(q.prompt ?? ''),
      options: publicQuizOptionTexts(q.options),
      ...normalizeQuestionProvenance(q),
    };

    if (qType) {
      clean.question_type = String(qType);
      clean.questionType = String(qType);
    }
    if (q.difficulty) clean.difficulty = String(q.difficulty);
    if (Array.isArray(q.tags)) clean.tags = q.tags.map(String);
    if (Array.isArray(q.stable_option_ids)) clean.stable_option_ids = q.stable_option_ids.map(String);
    if (Array.isArray(q.stableOptionIds)) clean.stable_option_ids = q.stableOptionIds.map(String);

    if (isInProgress) {
      if ("promptUi" in q) clean.promptUi = sanitizeQuizPromptUi(q.promptUi);
      // In-progress or submitted attempts MUST NEVER reveal answers or explanations
      return clean;
    }

    // Completed attempts respect release state
    if (releaseState === 'hidden') {
      return clean;
    }

    if (releaseState === 'rationale_only') {
      if (q.explanation) clean.explanation = String(q.explanation);
      return clean;
    }

    // Released: include full solution details
    if (Array.isArray(q.correct_indices)) clean.correct_indices = q.correct_indices;
    if (Array.isArray(q.correctIndices)) clean.correctIndices = q.correctIndices;
    if (Array.isArray(q.acceptable_answers)) clean.acceptable_answers = q.acceptable_answers;
    if (Array.isArray(q.acceptableAnswers)) clean.acceptableAnswers = q.acceptableAnswers;
    if (q.explanation) clean.explanation = String(q.explanation);

    return clean;
  });
}

/**
 * Serializes a single student quiz attempt object, stripping protected fields for active attempts.
 */
export function serializeStudentQuizAttempt(
  attempt: Record<string, any>,
  options?: SerializeAttemptOptions
): Record<string, any> {
  if (!attempt || typeof attempt !== 'object') return {};

  const status = String(attempt.status ?? 'in_progress');
  const isInProgress = status === 'in_progress' || status === 'submitted';
  const releaseState: AnswerReleaseState = options?.releaseState ?? (isInProgress ? 'hidden' : 'released');

  const sanitizedQuestions = sanitizeQuestionsSnapshot(
    attempt.questionsSnapshot as Record<string, any>[],
    status,
    releaseState,
    options?.locale
  );

  if (isInProgress) {
    return {
      id: attempt.id,
      studentId: attempt.studentId,
      templateId: attempt.templateId,
      status: attempt.status,
      startedAt: attempt.startedAt,
      submittedAt: null,
      score: null,
      durationSeconds: attempt.durationSeconds ?? null,
      questionsSnapshot: sanitizedQuestions,
      answersSnapshot: attempt.answersSnapshot ?? null,
      masteryBefore: attempt.masteryBefore ?? null,
      strongAreas: null,
      weakAreas: null,
      recommendedNextSteps: null,
      feedback: [],
      remediation: null,
    };
  }

  // Completed attempt
  return {
    ...attempt,
    questionsSnapshot: sanitizedQuestions,
    feedback: releaseState === 'hidden' ? [] : (attempt.feedback ?? []),
    remediation: releaseState === 'hidden' ? null : (attempt.remediation ?? null),
  };
}

/**
 * Serializes an array of student quiz attempts.
 */
export function serializeStudentQuizAttemptList(
  attempts: Record<string, any>[],
  options?: SerializeAttemptOptions
): Record<string, any>[] {
  if (!Array.isArray(attempts)) return [];
  return attempts.map((att) => serializeStudentQuizAttempt(att, options));
}

const PROTECTED_ASSESSMENT_KEYS = new Set([
  "review",
  "feedback",
  "whywrong",
  "misconceptionname",
  "gamificationprovenance",
  "evidencemapping",
  "evidencemappings",
  "holdoutcontent",
]);

function normalizedAssessmentKey(key: string): string {
  return key.replace(/[^a-z0-9]/gi, "").toLowerCase();
}

function isProtectedAssessmentKey(key: string): boolean {
  const normalized = normalizedAssessmentKey(key);
  // Legacy 3D scenes use resolution for the number of interpolation steps.
  if (normalized === "resolution") return false;
  return PROTECTED_ASSESSMENT_KEYS.has(normalized)
    || normalized.startsWith("expected")
    || /correct|answer|solution|explanation|rubric|grading|distractor/.test(normalized);
}

export function findAssessmentLeakKeys(value: unknown, path = "root"): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => findAssessmentLeakKeys(item, `${path}[${index}]`));
  }
  if (!value || typeof value !== "object") return [];

  const record = value as Record<string, unknown>;
  const isAttemptEnvelope = (path === "root" || /^root\[\d+\]$/.test(path))
    && Array.isArray(record.questionsSnapshot)
    && record.submittedAt === null && record.score === null
    && Object.hasOwn(record, "studentId") && Object.hasOwn(record, "templateId");
  const findings: string[] = [];
  for (const [key, nested] of Object.entries(record)) {
    const nextPath = `${path}.${key}`;
    const allowedEnvelopeField = isAttemptEnvelope && (
      key === "answersSnapshot" || (key === "feedback" && Array.isArray(nested) && nested.length === 0)
    );
    if (!allowedEnvelopeField && isProtectedAssessmentKey(key)) findings.push(nextPath);
    findings.push(...findAssessmentLeakKeys(nested, nextPath));
  }
  return findings;
}

function redactPromptValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactPromptValue);
  if (!value || typeof value !== "object") return value;
  return redactPromptRecord(value as Record<string, unknown>);
}

function redactPromptRecord(record: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(record)
    .filter(([key]) => !isProtectedAssessmentKey(key))
    .map(([key, value]) => [key, redactPromptValue(value)]));
}

const visualRecordSchema = z.record(z.string(), z.unknown());

// Validate library fields with their own Zod instance before using the parsed value.
function jsonRenderField<T>(parse: (input: unknown) => { success: true; data: T } | { success: false }) {
  return z.unknown().transform((input, ctx) => {
    const result = parse(input);
    if (result.success) return result.data;
    ctx.addIssue({ code: "custom", message: "Invalid JSON Render field" });
    return z.NEVER;
  });
}

const actionBindingSchema = jsonRenderField((input) => ActionBindingSchema.safeParse(input));
const actionBindingsSchema = z.record(z.string(), z.union([actionBindingSchema, z.array(actionBindingSchema)]));
const visibilitySchema = jsonRenderField((input) => VisibilityConditionSchema.safeParse(input));
const jsonRenderPromptSchema = z.object({
  root: z.string(),
  elements: z.record(z.string(), z.object({
    type: z.enum(assessmentJsonRenderCatalog.componentNames),
    props: visualRecordSchema,
    children: z.array(z.string()).optional(),
    slots: z.record(z.string(), z.array(z.string())).optional(),
    visible: visibilitySchema.optional(),
    on: actionBindingsSchema.optional(),
    watch: actionBindingsSchema.optional(),
    repeat: z.object({
      statePath: z.union([z.string(), z.object({ $item: z.string() })]),
      key: z.string().optional(),
    }).optional(),
  })),
  state: visualRecordSchema.optional(),
}) satisfies z.ZodType<Spec>;

/** Copy student-visible prompt data before it enters a snapshot or leaves the server. */
export function sanitizeQuizPromptUi(input: unknown): AssessmentUiSpec | Spec | null {
  if (typeof input === "string") {
    try {
      input = JSON.parse(input);
    } catch {
      return null;
    }
  }

  const jsonRender = parseJsonRenderSpec(input);
  if (jsonRender) {
    const elements = Object.fromEntries(Object.entries(jsonRender.elements)
      .filter(([id]) => !isProtectedAssessmentKey(id))
      .map(([id, element]) => [id, redactPromptValue(element)]));
    const result = jsonRenderPromptSchema.safeParse({
      root: jsonRender.root,
      elements,
      ...(jsonRender.state === undefined ? {} : { state: redactPromptValue(jsonRender.state) }),
    });
    if (!result.success || !Object.hasOwn(result.data.elements, result.data.root)) return null;
    return parseJsonRenderSpec(result.data);
  }

  const spec = parseAssessmentUiSpec(redactPromptValue(input));
  return spec?.blocks.length ? spec : null;
}
