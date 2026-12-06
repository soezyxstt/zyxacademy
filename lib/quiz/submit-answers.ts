import { z } from "zod";
import { questionAnswerType } from "@/lib/gamification/question-grading";

// Existing native student assessment contract for this same submit operation
// (app/api/native/student/assessment/[courseId]/[...segments]/route.ts):
// boundedJson reads at most 512 * 1024 bytes and quizAnswerSchema caps the
// answer values below. Reused here so direct web submits cannot bypass the
// bounds that already apply when the native route delegates to this handler.
export const QUIZ_SUBMIT_MAX_BYTES = 512 * 1024;

// Numeric answers stay any JSON number: existing fixtures submit malformed
// objective selections such as 99 and [-1, 99], which grading tolerates as
// wrong and stores verbatim. Bounds come from the array caps here and the
// total body limit, not from rejecting those historical shapes.
export const quizAnswerValueSchema = z.union([
  z.number(),
  z.string().max(20_000),
  z.array(z.number()).max(100),
  z.array(z.string().max(240)).max(100),
  z.object({
    text: z.string().max(20_000).optional().default(""),
    fileName: z.string().max(512).nullable().optional(),
    fileSize: z.string().max(64).optional(),
    fileKey: z.string().max(512).nullable().optional(),
  }),
]);

export const quizSubmitSchema = z.object({
  answers: z.record(z.string(), quizAnswerValueSchema),
  durationSeconds: z.number().int().min(0).optional(),
});

export type QuizSubmitSnapshotQuestion = {
  id: string;
  question_type?: string;
  questionType?: string;
  type?: string;
  options?: unknown[];
  stable_option_ids?: string[];
  stableOptionIds?: string[];
  correct_indices?: number[];
  correctIndices?: number[];
  acceptable_answers?: string[];
  acceptableAnswers?: string[];
};

/**
 * Reject answer keys and container shapes that the snapshot definition
 * cannot produce. Grading-tolerated historical shapes stay valid: objective
 * answers may be a number, a stable option id string, or an array of either;
 * essay and short answers may be text or an essay object. Essay file keys
 * keep their separate prefix and registration check in the submit handler.
 * Returns the first offending question id, or null when every key is known
 * and bounded by its snapshot question.
 */
export function validateQuizSubmitAnswers(
  answers: Record<string, unknown>,
  snapshot: readonly QuizSubmitSnapshotQuestion[],
): string | null {
  const byId = new Map<string, QuizSubmitSnapshotQuestion>();
  for (const question of snapshot) {
    if (question && typeof question.id === "string" && !byId.has(question.id)) byId.set(question.id, question);
  }
  for (const [questionId, value] of Object.entries(answers)) {
    const question = byId.get(questionId);
    if (!question) return questionId;
    const type = questionAnswerType(question);
    const isObject = !!value && typeof value === "object" && !Array.isArray(value);
    const optionsLength = Array.isArray(question.options) && question.options.length > 0 ? question.options.length : null;
    if (type === "essay" || type === "short_answer") {
      if (typeof value !== "string" && !isObject) return questionId;
      continue;
    }
    if (type === "multiple_choice" || type === "multiple_choices" || type === "checkbox" || type === "multi_select") {
      if (isObject) return questionId;
      if (optionsLength !== null && Array.isArray(value) && value.length > optionsLength) return questionId;
      continue;
    }
    if (optionsLength !== null && Array.isArray(value) && value.length > optionsLength) return questionId;
  }
  return null;
}
