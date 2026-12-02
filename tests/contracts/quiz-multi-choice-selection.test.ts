import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { isMultipleChoiceQuestion, isQuizAnswerComplete, selectQuizOption } from "@/lib/quiz/player-state";
import { checkAnswerCorrectness } from "@/lib/gamification/question-grading";
import { projectQuizReviewSnapshot } from "@/lib/quiz/review-release";
import { projectQuestion, readQuizAnswers } from "@/lib/student/assessment-projection";

describe("Quiz Multi-Choice and Option Indicator Invariants", () => {
  const normalize = (s: string) => s.replace(/\r\n/g, "\n");
  const quizPlayerCode = ["components/course/quiz-player.tsx", "features/student-assessment/ui/shared/quiz-player-parts.tsx", "hooks/use-quiz-player.ts", "lib/quiz/player-state.ts"].map(path => normalize(readFileSync(path, "utf8"))).join("\n");
  const quizOptionStylesCode = normalize(readFileSync("components/course/quiz-option-styles.ts", "utf8"));
  const studentQuizPageCode = normalize(readFileSync("app/(student)/courses/[id]/quiz/[quizId]/page.tsx", "utf8"));
  const studentQuizReviewCode = normalize(readFileSync("components/course/student-quiz-review.tsx", "utf8"));
  const attemptReviewCode = ["components/course/attempt-review.tsx", "lib/quiz/review.ts"].map(path => normalize(readFileSync(path, "utf8"))).join("\n");
  const pkaPageCode = normalize(readFileSync("app/(student)/courses/tutorial-pka/simulasi/[subject]/[stage]/page.tsx", "utf8"));
  const submitRouteCode = normalize(readFileSync("app/api/quiz/attempts/[id]/route.ts", "utf8"));

  it("ensures quiz-option-styles exports QuizChoiceControl and quizOptionIndicatorClasses", () => {
    expect(quizOptionStylesCode).toContain('export type QuizChoiceControl = "single" | "multiple";');
    expect(quizOptionStylesCode).toContain("export function quizOptionIndicatorClasses(");
    expect(quizOptionStylesCode).toContain('const shape = isCircle ? "rounded-full" : "rounded-md";');
  });

  it("supports multi-choice toggle and preserves array selection", () => {
    expect(isMultipleChoiceQuestion("multiple_choices")).toBe(true);
    expect(isMultipleChoiceQuestion("multi_select")).toBe(true);
    expect(isMultipleChoiceQuestion("multiple_choice")).toBe(false);
    expect(selectQuizOption([2, 0], 1, true)).toEqual([0, 1, 2]);
    expect(selectQuizOption([0, 1, 2], 1, true)).toEqual([0, 2]);
    expect(selectQuizOption(2, 1, true)).toEqual([1, 2]);
    expect(selectQuizOption([0, 2], 1, false)).toBe(1);
  });

  it("counts only non-empty multi-choice answers", () => {
    expect(isQuizAnswerComplete([])).toBe(false);
    expect(isQuizAnswerComplete([0, 2])).toBe(true);
    expect(isQuizAnswerComplete(0)).toBe(true);
  });

  it("ensures QuizPlayer renders distinct instructions for single and multiple choices", () => {
    expect(quizPlayerCode).toContain('t("quiz.chooseAllCorrect")');
    expect(quizPlayerCode).toContain('t("quiz.chooseOne")');
    const quizMessages = JSON.parse(readFileSync("messages/id/learning.json", "utf8")).quiz;
    expect(quizMessages.multipleChoice).toBe("Pilihan jamak");
    expect(quizMessages.singleChoice).toBe("Pilihan tunggal");
    expect(quizMessages.chooseAllCorrect).toBe("Pilih semua jawaban yang benar");
    expect(quizMessages.chooseOne).toBe("Pilih satu jawaban");
  });

  it("ensures QuizPlayer renders circle vs boxie checkbox option indicators", () => {
    expect(quizPlayerCode).toContain("quizOptionIndicatorClasses(");
    expect(quizPlayerCode).toContain('role={isMultiple ? "checkbox" : "radio"}');
    expect(quizPlayerCode).toContain("aria-checked={selected}");
  });

  it("ensures student quiz page maps multiple_choices type and preserves array answers", () => {
    expect(studentQuizPageCode).toContain('isMultiple ? "multiple_choices" :');
    expect(studentQuizPageCode).toContain("initialAnswers[qId] = sel.filter((item) => typeof item === \"number\");");
  });

  it("ensures completed review scoring in pages and submit route treats multiple correct indices as multi-select", () => {
    expect(studentQuizReviewCode).toContain('checkAnswerCorrectness(q, rawSubmitted)');

    expect(pkaPageCode).toContain("checkAnswerCorrectness(q, rawSel)");

    expect(submitRouteCode).toContain("checkAnswerCorrectness(q, submitted)");
    expect(checkAnswerCorrectness({ question_type: "multiple_choice", correct_indices: [0, 2] }, [2, 0])).toBe(true);
    expect(checkAnswerCorrectness({ question_type: "multiple_choice", correct_indices: [0, 2] }, [0])).toBe(false);
    expect(checkAnswerCorrectness({ question_type: "multiple_choice", correct_indices: [0] }, [0, 1])).toBe(false);

    expect(attemptReviewCode).toContain('const isMultiple = qType === "multiple_choices" || correct.length > 1;');
    expect(attemptReviewCode).toContain('if (!isMultiple && (qType === "multiple_choice" || !qType)) {');
  });

  it("localizes PKA active and completed snapshots while preserving answer positions", () => {
    expect(pkaPageCode).toContain("localizedAssessmentTitle(template.title, template.titleEn, locale)");
    expect(pkaPageCode).toContain("projectQuestion(raw, locale)");
    expect(pkaPageCode).toContain("projectQuizReviewSnapshot(attempt.questionsSnapshot, true, locale)");
    const snapshot = {
      id: "pka-item", prompt: "Manakah jawabannya?",
      options: [{ text: "Satu", isCorrect: true }, { text: "Dua", isCorrect: false }, { text: "Tiga", isCorrect: true }],
      correct_indices: [0, 2], stable_option_ids: ["one", "two", "three"], explanation: "Alasan dalam bahasa Indonesia.",
      english: { prompt: "Which answers are correct?", options: ["One", null, "Three"], explanation: "The English explanation." },
    };
    const active = projectQuestion(snapshot, "en");
    expect(active).toMatchObject({ type: "multiple_choices", prompt: "Which answers are correct?", options: ["One", "Dua", "Three"] });
    expect(active).not.toHaveProperty("correct_indices");
    expect(active).not.toHaveProperty("explanation");
    const answers = { "pka-item": ["three", "one"] };
    expect(readQuizAnswers(answers, [snapshot])).toEqual({ "pka-item": [2, 0] });
    const [completed] = projectQuizReviewSnapshot([snapshot], true, "en");
    expect(completed).toMatchObject({ options: active.options, explanation: "The English explanation." });
    expect(checkAnswerCorrectness(completed, answers["pka-item"])).toBe(true);
  });

  it("uses localized choice labels in attempt review when a question has multiple correct indices", () => {
    expect(attemptReviewCode).toContain("const isQuestionMultiple = qType === \"multiple_choices\" || (Array.isArray(q.correct_indices) && q.correct_indices.length > 1)");
    expect(attemptReviewCode).toContain('t("attemptReview.multipleAnswer")');
    expect(attemptReviewCode).toContain('t("attemptReview.singleAnswer")');
    const indonesian = JSON.parse(readFileSync("messages/id/studentCourse.json", "utf8")).attemptReview;
    const english = JSON.parse(readFileSync("messages/en/studentCourse.json", "utf8")).attemptReview;
    expect(indonesian).toMatchObject({ multipleAnswer: "Pilihan jamak", singleAnswer: "Pilihan tunggal" });
    expect(english).toMatchObject({ multipleAnswer: "Multiple answer", singleAnswer: "Single answer" });
  });

  it("ensures JSDoc docstrings exist on touched functions", () => {
    expect(quizOptionStylesCode).toContain("Returns class names for styling option letter badges");
    expect(quizOptionStylesCode).toContain("Returns class names for styling choice indicator controls");
    expect(quizPlayerCode).toContain("Checks whether a question allows selecting multiple answers");
    expect(quizPlayerCode).toContain("Checks whether a specific question has an existing valid answer");
    expect(quizPlayerCode).toContain("Updates answer state for an option, supporting multi-select toggle");
    expect(attemptReviewCode).toContain("Determines whether a submitted student answer is correct during review");
  });
});
