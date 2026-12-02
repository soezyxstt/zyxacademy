import { z } from "zod";
import { DEFAULT_LOCALE, type Locale } from "../i18n/locale";
import type {
  FormativeCheckOption,
  FormativeTextNormalization,
} from "./pedagogy-contract";

export const formativeLearnerResponseSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("choice"),
    optionId: z.string().trim().min(1),
  }).strict(),
  z.object({
    kind: z.literal("text"),
    text: z.string().trim().min(1).max(2000),
  }).strict(),
  z.object({
    kind: z.literal("numeric"),
    value: z.string().trim().min(1).max(200),
  }).strict(),
  z.object({
    kind: z.literal("conceptual"),
    text: z.string().trim().min(1).max(6000),
  }).strict(),
]);

export type FormativeLearnerResponse = z.infer<typeof formativeLearnerResponseSchema>;
export type FormativeEvaluationVerdict = "correct" | "partial" | "incorrect" | "ungradable";

export interface FormativeEvaluationResult {
  verdict: FormativeEvaluationVerdict;
  feedback: string;
}

export interface TextExactEvaluationConfig {
  acceptableAnswers: readonly string[];
  normalization: FormativeTextNormalization;
}

export interface NumericEvaluationConfig {
  target: number;
  absoluteTolerance: number;
  unit?: string;
}

const NUMERIC_INPUT_PATTERN = /^[+-]?(?:(?:\d+(?:\.\d*)?)|(?:\.\d+))(?:[eE][+-]?\d+)?$/;

const feedbackByLocale = {
  id: {
    wrongKind: "Respons belum sesuai dengan jenis cek ini.",
    ungradable: "Respons belum dapat dinilai.",
    choiceCorrect: "Pilihanmu benar.",
    choiceIncorrect: "Pilihanmu belum tepat. Periksa kembali konsep yang sedang diuji.",
    textCorrect: "Jawabanmu benar.",
    textIncorrect: "Jawabanmu belum tepat. Periksa kembali istilah atau langkah utamanya.",
    invalidNumber: "Masukkan satu nilai angka yang valid.",
    numericCorrect: "Nilai jawabanmu benar.",
    numericCorrectWithUnit: (unit: string) => `Nilai benar dalam satuan ${unit}.`,
    numericIncorrect: "Nilai jawabanmu belum tepat. Periksa kembali perhitungan dan satuannya.",
  },
  en: {
    wrongKind: "The response type does not match this check.",
    ungradable: "This response could not be graded.",
    choiceCorrect: "You chose the correct answer.",
    choiceIncorrect: "Your choice is incorrect. Review the concept being tested.",
    textCorrect: "Your answer is correct.",
    textIncorrect: "Your answer is incorrect. Check the key term or step.",
    invalidNumber: "Enter a single valid number.",
    numericCorrect: "Your numeric answer is correct.",
    numericCorrectWithUnit: (unit: string) => `Your answer is correct in ${unit}.`,
    numericIncorrect: "Your numeric answer is incorrect. Check your calculation and units.",
  },
} satisfies Record<Locale, Record<string, string | ((unit: string) => string)>>;

export function normalizeFormativeText(value: string, normalization: FormativeTextNormalization): string {
  const folded = value.trim().toLocaleLowerCase("id-ID");
  return normalization === "trim_casefold_collapse_whitespace"
    ? folded.replace(/\s+/g, " ")
    : folded;
}

export function evaluateChoiceResponse(
  response: FormativeLearnerResponse,
  options: readonly FormativeCheckOption[],
  locale: Locale = DEFAULT_LOCALE,
): FormativeEvaluationResult {
  const feedback = feedbackByLocale[locale];
  if (response.kind !== "choice") return { verdict: "ungradable", feedback: feedback.wrongKind };

  const selected = options.find((option) => option.id === response.optionId);
  const correctOptions = options.filter((option) => option.isCorrect);
  if (!selected || correctOptions.length !== 1) {
    return { verdict: "ungradable", feedback: feedback.ungradable };
  }

  return selected.isCorrect
    ? { verdict: "correct", feedback: feedback.choiceCorrect }
    : { verdict: "incorrect", feedback: feedback.choiceIncorrect };
}

export function evaluateTextExactResponse(
  response: FormativeLearnerResponse,
  config: TextExactEvaluationConfig,
  locale: Locale = DEFAULT_LOCALE,
): FormativeEvaluationResult {
  const feedback = feedbackByLocale[locale];
  if (response.kind !== "text") return { verdict: "ungradable", feedback: feedback.wrongKind };
  const normalizedResponse = normalizeFormativeText(response.text, config.normalization);
  if (!normalizedResponse) return { verdict: "ungradable", feedback: feedback.ungradable };

  const matched = config.acceptableAnswers.some(
    (answer) => normalizeFormativeText(answer, config.normalization) === normalizedResponse,
  );
  return matched
    ? { verdict: "correct", feedback: feedback.textCorrect }
    : { verdict: "incorrect", feedback: feedback.textIncorrect };
}

export function evaluateNumericResponse(
  response: FormativeLearnerResponse,
  config: NumericEvaluationConfig,
  locale: Locale = DEFAULT_LOCALE,
): FormativeEvaluationResult {
  const feedback = feedbackByLocale[locale];
  if (response.kind !== "numeric") return { verdict: "ungradable", feedback: feedback.wrongKind };
  const value = response.value.trim();
  const normalizedValue = value.includes(",") && !value.includes(".") ? value.replace(",", ".") : value;
  if (!NUMERIC_INPUT_PATTERN.test(normalizedValue)) {
    return { verdict: "ungradable", feedback: feedback.invalidNumber };
  }

  const numericValue = Number(normalizedValue);
  if (!Number.isFinite(numericValue) || !Number.isFinite(config.target) || !Number.isFinite(config.absoluteTolerance) || config.absoluteTolerance < 0) {
    return { verdict: "ungradable", feedback: feedback.ungradable };
  }

  const withinTolerance = Math.abs(numericValue - config.target) <= config.absoluteTolerance;
  return withinTolerance
    ? { verdict: "correct", feedback: config.unit ? feedback.numericCorrectWithUnit(config.unit) : feedback.numericCorrect }
    : { verdict: "incorrect", feedback: feedback.numericIncorrect };
}
