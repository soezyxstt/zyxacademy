import { describe, expect, test } from "bun:test";
import { localizeAssessmentQuestion, localizedAssessmentTitle, resolveQuestionEnglish } from "@/lib/asesmen/english";
import { sanitizeQuestionsSnapshot, serializeStudentQuizAttempt } from "@/lib/assessment-serialization";
import { projectQuizReviewSnapshot } from "@/lib/quiz/review-release";
import { projectQuestion, reviewQuizQuestion, reviewTryoutQuestion } from "@/lib/student/assessment-projection";

const bank = {
  id: "same-question",
  prompt: "Pilih satu",
  optionsSnapshot: [
    { id: "option-01", text: "Air", isCorrect: true },
    { id: "option-02", text: "Minyak", isCorrect: false },
  ],
  explanation: "Penjelasan",
  english: { prompt: "Choose one", options: ["Water", null], explanation: "Explanation" },
};
const snapshot = {
  id: bank.id,
  question_type: "multiple_choice",
  prompt: bank.prompt,
  options: ["Air", "Minyak"],
  correct_indices: [0],
  acceptable_answers: [],
  stable_option_ids: ["option-01", "option-02"],
  explanation: bank.explanation,
  english: bank.english,
};

describe("assessment English overlays", () => {
  test("falls back field by field and preserves option objects, order, and IDs", () => {
    const localized = localizeAssessmentQuestion(bank, "en");
    expect(localized.prompt).toBe("Choose one");
    expect(localized.optionsSnapshot).toEqual([
      { id: "option-01", text: "Water", isCorrect: true },
      { id: "option-02", text: "Minyak", isCorrect: false },
    ]);
    expect(localizeAssessmentQuestion(bank, "id").optionsSnapshot).toEqual(bank.optionsSnapshot);
    expect(bank.optionsSnapshot[0].text).toBe("Air");
    expect(localized).not.toHaveProperty("english");
    expect(localizedAssessmentTitle("Kuis", null, "en")).toBe("Kuis");
    expect(localizedAssessmentTitle("Kuis", "Quiz", "id")).toBe("Kuis");
    expect(localizedAssessmentTitle("Kuis", "Quiz", "en")).toBe("Quiz");
  });

  test("validates option alignment and discards stale fields on legacy writes", () => {
    expect(() => resolveQuestionEnglish({ options: ["Water"] }, bank)).toThrow("ASSESSMENT_ENGLISH_OPTION_COUNT_MISMATCH");
    expect(() => resolveQuestionEnglish({ correctIndices: [1] }, bank)).toThrow();
    expect(() => resolveQuestionEnglish({ prompt: "<!--__ZYX_V4_hidden -->" }, bank)).toThrow("QUESTION_VISUAL_FORMAT_INVALID");
    expect(resolveQuestionEnglish(undefined, { ...bank, prompt: "Pilih dua" }, bank)).toEqual({
      options: ["Water", null],
      explanation: "Explanation",
    });
    expect(resolveQuestionEnglish(undefined, { ...bank, optionsSnapshot: [...bank.optionsSnapshot].reverse() }, bank)).toEqual({
      prompt: "Choose one",
      explanation: "Explanation",
    });
    expect(resolveQuestionEnglish(null, bank, bank)).toBeNull();
    expect(localizeAssessmentQuestion({ ...bank, english: { options: ["Wrong length"] } }, "en").optionsSnapshot).toEqual(bank.optionsSnapshot);
  });

  test("localized active and unreleased snapshots cannot expose answer keys or explanations", () => {
    const attempt = { id: "attempt", status: "in_progress", questionsSnapshot: [snapshot] };
    const active = serializeStudentQuizAttempt(attempt, { locale: "en", releaseState: "released" }).questionsSnapshot[0];
    expect(active).toMatchObject({ id: bank.id, prompt: "Choose one", options: ["Water", "Minyak"], stable_option_ids: snapshot.stable_option_ids });
    expect(active).not.toHaveProperty("english");
    expect(active).not.toHaveProperty("explanation");
    expect(active).not.toHaveProperty("correct_indices");
    expect(active).not.toHaveProperty("acceptable_answers");
    expect(sanitizeQuestionsSnapshot([snapshot], "completed", "hidden", "en")[0]).not.toHaveProperty("explanation");
    expect(projectQuizReviewSnapshot([snapshot], false, "en")).toEqual([]);
    expect(projectQuizReviewSnapshot([snapshot], true, "en")[0]).toMatchObject({
      id: bank.id, explanation: "Explanation", correct_indices: [0], stable_option_ids: snapshot.stable_option_ids,
    });
  });

  test("quiz and tryout reviews translate labels with identical scoring and answers", () => {
    const snapshotWithoutTranslation = { ...snapshot, english: undefined };
    expect(projectQuestion(snapshotWithoutTranslation, "en").prompt).toBe("Pilih satu");
    const quiz = reviewQuizQuestion(snapshot, "option-01", undefined, "en");
    const tryout = reviewTryoutQuestion({ ...snapshot, type: "multiple_choice", correctIndex: 0 }, { index: 0 }, "en");
    expect(quiz).toMatchObject({ id: bank.id, selected: "A. Water", expected: "A. Water", correct: true });
    expect(tryout).toMatchObject({ id: bank.id, selected: "A. Water", expected: "A. Water", correct: true });
    const short = { ...snapshot, question_type: "short_answer", options: [], acceptable_answers: ["2"] };
    expect(reviewQuizQuestion(short, "2", undefined, "en")).toMatchObject({ expected: "2", correct: true });
  });
});
