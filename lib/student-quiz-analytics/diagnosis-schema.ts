import { z } from "zod";
import type { Locale } from "@/lib/i18n/locale";
import type { StudentQuizDiagnosis } from "./types";

const mastery = z.enum(["strong", "adequate", "developing", "needs_reinforcement", "insufficient_evidence"]);
const trend = z.enum(["improving", "stable", "inconsistent", "declining", "insufficient_evidence"]);
const evidence = z.array(z.object({ question_id: z.string().optional(), observation: z.string() }));
const insight = z.object({ observation: z.string(), interpretation: z.string(), suggestion: z.string() });

export const quizDiagnosisSchema = z.object({
  headline: z.string(), overall_summary: z.string(), performance_level: z.enum(["excellent", "good", "developing", "needs_support"]),
  strengths: z.array(z.object({ title: z.string(), description: z.string(), evidence })),
  focus_areas: z.array(z.object({ title: z.string(), description: z.string(), importance: z.string(), evidence })),
  concept_diagnostics: z.array(z.object({
    concept: z.string(), status: mastery, summary: z.string(), evidence: z.array(z.string()), recommended_action: z.string(),
  })),
  error_patterns: z.array(z.object({
    category: z.enum(["conceptual_misunderstanding", "procedural_error", "calculation_error", "question_misinterpretation", "representation_error", "prerequisite_gap", "incomplete_reasoning", "inconsistent_application", "insufficient_evidence"]),
    title: z.string(), description: z.string(), confidence: z.enum(["high", "medium", "low"]),
    supporting_questions: z.array(z.string()), correction_strategy: z.string(),
  })),
  skill_diagnostics: z.array(z.object({ skill: z.string(), status: mastery, summary: z.string() })),
  time_insights: z.array(insight), confidence_insights: z.array(insight).optional(),
  progress_insights: z.array(z.object({ concept_or_skill: z.string(), trend, description: z.string() })),
  study_plan: z.array(z.object({
    priority: z.number(), focus: z.string(), reason: z.string(), action: z.string(), success_check: z.string(),
    resource_type: z.enum(["material", "ko", "flashcard", "zyra", "quiz"]).optional(), resource_id: z.string().optional(), resource_url: z.string().optional(),
  })),
  encouragement: z.string(), limitations: z.array(z.string()),
}) satisfies z.ZodType<StudentQuizDiagnosis>;

export const QUIZ_DIAGNOSIS_VERSION = 2;

export const localizedQuizDiagnosesSchema = z.object({
  version: z.literal(QUIZ_DIAGNOSIS_VERSION),
  diagnoses: z.object({ id: quizDiagnosisSchema, en: quizDiagnosisSchema }),
});

export function projectQuizDiagnosis(stored: unknown, locale: Locale): StudentQuizDiagnosis | null {
  if (stored && typeof stored === "object" && "version" in stored) {
    const current = localizedQuizDiagnosesSchema.safeParse(stored);
    return current.success ? current.data.diagnoses[locale] : null;
  }
  // Legacy jobs used Indonesian. Keep the recorded diagnosis available in that locale.
  return locale === "id" ? quizDiagnosisSchema.safeParse(stored).data ?? null : null;
}
