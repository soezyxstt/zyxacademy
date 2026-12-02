import { checkAnswerCorrectness, questionAnswerType } from "@/lib/gamification/question-grading";
import type { QuizAttempt, ReviewQuestion } from "@/lib/quiz/client";

/** Determines whether a submitted student answer is correct during review. */
export function checkReviewAnswerCorrectness(q: ReviewQuestion, submitted: unknown): boolean {
  if (questionAnswerType(q) === "essay") {
    const text = typeof submitted === "string" ? submitted : Array.isArray(submitted) ? String(submitted[0] ?? "") : "";
    return text.trim().length > 0;
  }
  return checkAnswerCorrectness(q, submitted);
}

export function hasReleasedReviewAnswer(question: ReviewQuestion): boolean {
  return question.correct_indices !== undefined || question.correctIndices !== undefined
    || question.acceptable_answers !== undefined || question.acceptableAnswers !== undefined
    || question.explanation !== undefined;
}

/** Hidden answer keys and unfinished attempts cannot produce review feedback. */
export function needsQuizFeedback(attempt: QuizAttempt | undefined): boolean {
  if (!attempt || attempt.status !== "completed") return false;
  return attempt.questionsSnapshot.some((question, index) =>
    hasReleasedReviewAnswer(question) && !checkReviewAnswerCorrectness(question, attempt.answersSnapshot[question.id])
    && !attempt.feedback.some((feedback) => feedback.questionIndex === index));
}
