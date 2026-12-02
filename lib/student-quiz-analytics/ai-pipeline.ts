import { db } from "@/db";
import { studentQuizAttempts } from "@/db/schema";
import { generateContentWithFallback } from "@/lib/gemini";
import { USE_CASES } from "@/lib/ai-router";
import { eq } from "drizzle-orm";
import type { ComputedQuizMetrics, StudentQuizDiagnosis } from "./types";
import { parseCompleteJson } from "@/lib/ai/complete-json";
import type { Locale } from "@/lib/i18n/locale";
import { quizDiagnosisSchema, QUIZ_DIAGNOSIS_VERSION } from "./diagnosis-schema";
import { buildFallbackDiagnosis, projectQuizMetrics } from "./presentation";
import { optionAnswerIndices } from "@/lib/asesmen/attempt";
import { checkAnswerCorrectness, questionAnswerType } from "@/lib/gamification/question-grading";

export async function generateStudentQuizDiagnosis(
  attemptId: string,
  metrics: ComputedQuizMetrics,
  locale: Locale,
): Promise<StudentQuizDiagnosis> {
  const [attempt] = await db
    .select()
    .from(studentQuizAttempts)
    .where(eq(studentQuizAttempts.id, attemptId))
    .limit(1);

  if (!attempt) {
    throw new Error(`Attempt ${attemptId} not found`);
  }

  if (attempt.status !== "completed") {
    throw new Error(`Cannot generate AI diagnosis for uncompleted attempt ${attemptId}`);
  }

  if (process.env.MOCK_GEMINI === "true") return buildFallbackDiagnosis(metrics, locale);

  const snapshot = (attempt.questionsSnapshot ?? []) as Array<{
    id: string;
    prompt: string;
    options?: string[] | null;
    correct_indices?: number[];
    correctIndices?: number[];
    stable_option_ids?: string[];
    stableOptionIds?: string[];
    explanation?: string;
  }>;
  const answers = (attempt.answersSnapshot ?? {}) as Record<string, unknown>;

  // Preserve the exact evidence from the recorded attempt. The model gets no
  // free-text student answers or attachments.
  const questionEvidence = snapshot.map(question => {
    const answer = answers[question.id];
    const type = questionAnswerType(question);
    const correct = Array.isArray(question.correct_indices) ? question.correct_indices
      : Array.isArray(question.correctIndices) ? question.correctIndices : undefined;
    const isChoice = type !== "short_answer" && type !== "essay" && Boolean(correct?.length);
    const submitted = isChoice ? optionAnswerIndices(answer, question.stable_option_ids ?? question.stableOptionIds) : [];
    return {
      question_id: question.id,
      prompt: question.prompt.slice(0, 150),
      options: question.options,
      submitted_indices: submitted,
      correct_indices: correct,
      ...(isChoice ? { is_correct: checkAnswerCorrectness(question, answer) } : {}),
      explanation: question.explanation,
    };
  });
  const presentedMetrics = projectQuizMetrics(metrics, locale);

  const promptPayload = {
    quiz: {
      quiz_id: metrics.templateId,
      course_id: metrics.courseId,
      quiz_title: metrics.quizTitle,
      score: metrics.score,
      correct_count: metrics.correctCount,
      incorrect_count: metrics.incorrectCount,
      unanswered_count: metrics.unansweredCount,
      duration_seconds: metrics.durationSeconds,
    },
    computed_metrics: {
      concept_mastery: metrics.conceptMastery,
      cognitive_skills: presentedMetrics.cognitiveSkills,
      difficulty_breakdown: metrics.difficultyBreakdown,
      time_analysis: metrics.timeAnalysis,
      historical_comparison: metrics.historicalComparison,
    },
    question_evidence: questionEvidence,
  };

  const language = locale === "en" ? "English" : "Indonesian";
  const systemInstructions = `You are the Zyx Academy learning analytics assistant (diagnosis contract v${QUIZ_DIAGNOSIS_VERSION}).
Use only the supplied evidence. Preserve all metrics, statuses and IDs. Distinguish observations from tentative interpretations.
Use is_correct as the recorded grading result for each choice question.
Write all learner-facing values in ${language} even when the input is in another language. Paraphrase evidence rather than copying prose in another language. Preserve exact mathematical notation and official titles where needed.
Use supportive, objective language. Give up to 3 strengths, 3 focus areas, 4 error patterns, and 3 specific study priorities with success checks.
Output a single JSON object with all the following fields. Use empty arrays when the evidence is insufficient. Omit optional question_id and resource_id when unknown.
{
  "headline": "At most 15 words",
  "overall_summary": "Two to four sentences",
  "performance_level": "excellent | good | developing | needs_support",
  "strengths": [{ "title": "", "description": "", "evidence": [{ "question_id": "", "observation": "" }] }],
  "focus_areas": [{ "title": "", "description": "", "importance": "", "evidence": [{ "question_id": "", "observation": "" }] }],
  "concept_diagnostics": [{ "concept": "", "status": "strong | adequate | developing | needs_reinforcement | insufficient_evidence", "summary": "", "evidence": [""], "recommended_action": "" }],
  "error_patterns": [{ "category": "conceptual_misunderstanding | procedural_error | calculation_error | question_misinterpretation | representation_error | prerequisite_gap | incomplete_reasoning | inconsistent_application | insufficient_evidence", "title": "", "description": "", "confidence": "high | medium | low", "supporting_questions": [""], "correction_strategy": "" }],
  "skill_diagnostics": [{ "skill": "", "status": "strong | adequate | developing | needs_reinforcement | insufficient_evidence", "summary": "" }],
  "time_insights": [{ "observation": "", "interpretation": "", "suggestion": "" }],
  "progress_insights": [{ "concept_or_skill": "", "trend": "improving | stable | inconsistent | declining | insufficient_evidence", "description": "" }],
  "study_plan": [{ "priority": 1, "focus": "", "reason": "", "action": "", "success_check": "", "resource_type": "material | ko | flashcard | zyra | quiz", "resource_id": "" }],
  "encouragement": "One or two supportive sentences",
  "limitations": [""]
}`;

  try {
    const { response } = await generateContentWithFallback({
      userId: attempt.studentId,
      feature: USE_CASES.WEAK_CONCEPT_GUIDANCE,
      contents: [
        { role: "user", parts: [{ text: `${systemInstructions}\n\nDATA INPUT:\n${JSON.stringify(promptPayload, null, 2)}` }] },
      ],
      config: {
        responseMimeType: "application/json",
        maxOutputTokens: 4096,
        temperature: 0.2,
      },
      useCase: USE_CASES.WEAK_CONCEPT_GUIDANCE,
    });

    const diagnosis = quizDiagnosisSchema.parse(parseCompleteJson(response));
    if (![diagnosis.headline, diagnosis.overall_summary, diagnosis.encouragement].every(text => text.trim())) {
      throw new Error("Quiz diagnosis is missing required prose");
    }
    return {
      ...diagnosis,
      strengths: diagnosis.strengths.slice(0, 3),
      focus_areas: diagnosis.focus_areas.slice(0, 3),
      error_patterns: diagnosis.error_patterns.slice(0, 4),
      study_plan: diagnosis.study_plan.slice(0, 3),
    };
  } catch (err) {
    console.error("Failed to generate AI quiz diagnosis:", err);
    // Deterministic fallback if AI call fails
    return buildFallbackDiagnosis(metrics, locale);
  }
}
