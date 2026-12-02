import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { requestJson, ApiError } from "@/lib/query/http";
import { queryKeys } from "@/lib/query/keys";
import type { Locale } from "@/lib/i18n/locale";
import { quizDiagnosisSchema } from "@/lib/student-quiz-analytics/diagnosis-schema";
import type { ComputedQuizMetrics } from "@/lib/student-quiz-analytics/types";

const mastery = z.enum(["strong", "adequate", "developing", "needs_reinforcement", "insufficient_evidence"]);
const trend = z.enum(["improving", "stable", "inconsistent", "declining", "insufficient_evidence"]);
const counts = { totalQuestions: z.number(), correctCount: z.number(), accuracyPercent: z.number() };

export const computedQuizMetricsSchema = z.object({
  quizTitle: z.string(), courseId: z.string(), templateId: z.string(), attemptId: z.string(),
  score: z.number(), correctCount: z.number(), incorrectCount: z.number(), unansweredCount: z.number(),
  totalQuestions: z.number(), durationSeconds: z.number(),
  conceptMastery: z.array(z.object({
    concept: z.string(), ...counts, incorrectCount: z.number(), status: mastery,
    previousAccuracyPercent: z.number().optional(), trend: trend.optional(), subconcepts: z.array(z.string()).optional(),
  })),
  cognitiveSkills: z.array(z.object({ skill: z.string(), ...counts, status: mastery })),
  difficultyBreakdown: z.array(z.object({ difficulty: z.string(), ...counts })),
  timeAnalysis: z.object({
    totalDurationSeconds: z.number(), avgTimePerQuestionSeconds: z.number(), fastAnswerCount: z.number(),
    fastIncorrectCount: z.number(), slowAnswerCount: z.number(),
  }),
  historicalComparison: z.object({
    totalAttemptsAnalyzed: z.number(), scoreTrend: z.array(z.number()), overallImprovementDelta: z.number(),
    consistentlyWeakConcepts: z.array(z.string()), improvedConcepts: z.array(z.string()),
  }),
}) satisfies z.ZodType<ComputedQuizMetrics>;

export { quizDiagnosisSchema };

export const quizAnalyticsSchema = z.object({
  status: z.enum(["pending", "processing", "completed", "failed", "not_available"]),
  attemptId: z.string().optional(),
  computedMetrics: computedQuizMetricsSchema.nullish(),
  aiDiagnosis: quizDiagnosisSchema.nullish(),
  errorMessage: z.string().nullish(),
});

export type QuizAnalyticsData = z.infer<typeof quizAnalyticsSchema>;

export async function fetchQuizAnalytics(attemptId: string, signal?: AbortSignal, locale?: Locale): Promise<QuizAnalyticsData> {
  const data = await requestJson(`/api/quiz/attempts/${encodeURIComponent(attemptId)}/analytics${locale ? `?locale=${locale}` : ""}`, quizAnalyticsSchema, { signal });
  if ((data.attemptId && data.attemptId !== attemptId) || (data.computedMetrics && data.computedMetrics.attemptId !== attemptId)) {
    throw new ApiError(409, "Quiz analytics identity changed");
  }
  return data;
}

export function quizAnalyticsQuery(userId: string, attemptId: string, locale?: Locale) {
  return queryOptions({
    queryKey: queryKeys.quizzes.analytics(userId, attemptId, locale),
    queryFn: ({ signal }) => fetchQuizAnalytics(attemptId, signal, locale),
    staleTime: 30_000,
    // The existing GET enqueues missing analytics. Do not replay it through retries.
    retry: false,
    refetchOnWindowFocus: false,
    refetchIntervalInBackground: false,
    refetchInterval: (query) => query.state.status !== "error" && query.state.data?.status === "processing" ? 4000 : false,
  });
}

export function recomputeQuizAnalytics(attemptId: string) {
  return requestJson(`/api/quiz/attempts/${encodeURIComponent(attemptId)}/analytics`, z.object({
    attemptId: z.literal(attemptId), status: z.literal("processing"), message: z.string(),
  }), { method: "POST" });
}
