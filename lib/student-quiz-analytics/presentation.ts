import type { Locale } from "@/lib/i18n/locale";
import type { ComputedQuizMetrics, StudentQuizDiagnosis } from "./types";

const englishSkills: Record<string, string> = {
  "Mengingat Konsep": "Recall concepts",
  "Memahami Hubungan": "Understand relationships",
  "Menerapkan Rumus": "Apply formulas",
  "Menganalisis Situasi Baru": "Analyze new situations",
  "Perhitungan Multilangkah": "Multistep calculations",
};

export function projectQuizMetrics(metrics: ComputedQuizMetrics, locale: Locale): ComputedQuizMetrics {
  if (locale === "id") return metrics;
  return {
    ...metrics,
    cognitiveSkills: metrics.cognitiveSkills.map(entry => ({ ...entry, skill: englishSkills[entry.skill] ?? entry.skill })),
  };
}

export function buildFallbackDiagnosis(metrics: ComputedQuizMetrics, locale: Locale): StudentQuizDiagnosis {
  const en = locale === "en";
  const { correctCount, totalQuestions, score, conceptMastery } = metrics;
  const weakConcepts = conceptMastery.filter(c => c.status === "needs_reinforcement" || c.status === "developing");
  const strongConcepts = conceptMastery.filter(c => c.status === "strong" || c.status === "adequate");

  return {
    headline: en ? `Quiz score: ${score}%` : `Skor kuis: ${score}%`,
    overall_summary: en
      ? `You answered ${correctCount} of ${totalQuestions} questions correctly.`
      : `Kamu menjawab ${correctCount} dari ${totalQuestions} soal dengan benar.`,
    performance_level: score >= 80 ? "excellent" : score >= 65 ? "good" : "developing",
    strengths: strongConcepts.slice(0, 3).map(c => ({
      title: c.concept,
      description: en ? `Accuracy was ${c.accuracyPercent}%.` : `Akurasi mencapai ${c.accuracyPercent}%.`,
      evidence: [{
        observation: en
          ? `${c.correctCount} of ${c.totalQuestions} answers were correct.`
          : `${c.correctCount} dari ${c.totalQuestions} jawaban benar.`,
      }],
    })),
    focus_areas: weakConcepts.slice(0, 3).map(c => ({
      title: c.concept,
      description: en ? `Accuracy was ${c.accuracyPercent}%.` : `Akurasi mencapai ${c.accuracyPercent}%.`,
      importance: en ? "Focused practice can reinforce this concept." : "Latihan terfokus dapat memperkuat pemahaman konsep ini.",
      evidence: [{
        observation: en ? `${c.incorrectCount} answers were incorrect.` : `${c.incorrectCount} jawaban salah.`,
      }],
    })),
    concept_diagnostics: [],
    error_patterns: [],
    skill_diagnostics: [],
    time_insights: [],
    progress_insights: [],
    study_plan: weakConcepts.slice(0, 3).map((c, index) => ({
      priority: index + 1,
      focus: c.concept,
      reason: en ? `Accuracy was ${c.accuracyPercent}%.` : `Akurasi mencapai ${c.accuracyPercent}%.`,
      action: en
        ? "Revisit a worked example and solve a similar question."
        : "Pelajari kembali contoh soal dan kerjakan soal serupa.",
      success_check: en
        ? "Explain each step without referring to the example."
        : "Jelaskan setiap langkah tanpa melihat contoh.",
      resource_type: "material",
    })),
    encouragement: en
      ? "Use these results to choose what to practice next."
      : "Gunakan hasil ini untuk memilih latihan berikutnya.",
    limitations: [en ? "These observations come from one quiz attempt." : "Pengamatan ini berasal dari satu percobaan kuis."],
  };
}
