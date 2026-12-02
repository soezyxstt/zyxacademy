import { z } from "zod";
import { inspectInteractiveDocumentsInMarkdown } from "@/lib/materials/interactive-document-markdown";
import type { Locale } from "@/lib/i18n/locale";
import type { QuestionEnglish } from "@/packages/native-parity/academic/assessment/model";

const optionalText = (max: number) => z.string().trim().min(1).max(max).optional();

export const questionEnglishSchema = z.strictObject({
  prompt: optionalText(32_000),
  options: z.array(z.string().trim().min(1).max(8_000).nullable()).max(100).optional(),
  explanation: optionalText(64_000),
}).nullable().optional();

export type { QuestionEnglish };

export const assessmentTitleEnSchema = z.string().trim().min(1).max(255).nullable().optional();

type QuestionText = {
  prompt?: unknown;
  promptUi?: unknown;
  prompt_ui?: unknown;
  options?: unknown;
  optionsSnapshot?: unknown;
  explanation?: unknown;
  explanationUi?: unknown;
  explanation_ui?: unknown;
  english?: unknown;
};

function optionText(option: unknown): unknown {
  if (!option || typeof option !== "object" || Array.isArray(option)) return option;
  const value = option as Record<string, unknown>;
  return [value.text, value.label, value.value, value.content].find((entry) => typeof entry === "string");
}

function optionList(base: QuestionText): unknown[] {
  const raw = base.options ?? base.optionsSnapshot;
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== "string") return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function compactEnglish(english: QuestionEnglish): QuestionEnglish | null {
  const { prompt, options, explanation } = english;
  const translatedOptions = options?.some((option) => option !== null) ? options : undefined;
  if (!prompt && !translatedOptions && !explanation) return null;
  return {
    ...(prompt ? { prompt } : {}),
    ...(translatedOptions ? { options: translatedOptions } : {}),
    ...(explanation ? { explanation } : {}),
  };
}

function validateTranslatedVisuals(translation: string | null | undefined, source: unknown) {
  if (!translation) return;
  if (translation.includes("<!--__ZYX_V4_")) throw new Error("QUESTION_VISUAL_FORMAT_INVALID");
  const translated = inspectInteractiveDocumentsInMarkdown(translation);
  if (translated.invalid) throw new Error("QUESTION_VISUAL_FORMAT_INVALID");
  if (!translated.specs.length) return;
  const original = inspectInteractiveDocumentsInMarkdown(source);
  const existing = new Set(original.specs.map((spec) => JSON.stringify(spec)));
  if (translated.specs.some((spec) => !existing.has(JSON.stringify(spec)))) {
    throw new Error("QUESTION_VISUAL_ASSETS_REQUIRED");
  }
}

/** Preserve translations only for unchanged base fields when an older client omits the overlay. */
export function resolveQuestionEnglish(input: unknown, base: QuestionText, previous?: QuestionText | null): QuestionEnglish | null {
  const english = questionEnglishSchema.parse(input);
  const options = optionList(base);
  if (english === null) return null;
  if (english) {
    if (english.options && english.options.length !== options.length) {
      throw new Error("ASSESSMENT_ENGLISH_OPTION_COUNT_MISMATCH");
    }
    validateTranslatedVisuals(english.prompt, base.prompt);
    validateTranslatedVisuals(english.explanation, base.explanation);
    english.options?.forEach((option, index) => validateTranslatedVisuals(option, optionText(options[index])));
    return compactEnglish(english);
  }
  const priorResult = questionEnglishSchema.safeParse(previous?.english);
  const prior = priorResult.success ? priorResult.data : null;
  if (!prior || !previous) return null;
  const priorOptions = optionList(previous);
  return compactEnglish({
    prompt: base.prompt === previous.prompt ? prior.prompt : undefined,
    explanation: base.explanation === previous.explanation ? prior.explanation : undefined,
    options: prior.options?.length === priorOptions.length
      ? options.map((option, index) => optionText(option) === optionText(priorOptions[index]) ? prior.options?.[index] ?? null : null)
      : undefined,
  });
}

export function readQuestionEnglish(value: unknown): QuestionEnglish | null {
  const parsed = questionEnglishSchema.safeParse(value);
  return parsed.success && parsed.data ? parsed.data : null;
}

export function localizedAssessmentTitle(title: string, titleEn: string | null | undefined, locale: Locale) {
  return locale === "en" && titleEn?.trim() ? titleEn : title;
}

function replaceOptionText(option: unknown, translation: string | null) {
  if (!translation) return option;
  if (typeof option === "string") return translation;
  if (!option || typeof option !== "object" || Array.isArray(option)) return option;
  const value = option as Record<string, unknown>;
  const field = ["text", "label", "value", "content"].find((key) => typeof value[key] === "string");
  return field ? { ...value, [field]: translation } : option;
}

/** Localize display text at the read boundary. Grading and option identity stay in the base record. */
export function localizeAssessmentQuestion<T extends QuestionText>(question: T, locale: Locale): Omit<T, "english"> {
  const { english: rawEnglish, ...base } = question;
  if (locale !== "en" || !rawEnglish) return base;
  const english = readQuestionEnglish(rawEnglish);
  if (!english) return base;
  const { prompt, options, explanation } = english;
  const baseOptions = optionList(question);
  const translatedOptions = options?.length === baseOptions.length
    ? baseOptions.map((option, index) => replaceOptionText(option, options[index]))
    : undefined;
  return {
    ...base,
    ...(prompt ? {
      prompt, ...("promptUi" in question ? { promptUi: null } : {}), ...("prompt_ui" in question ? { prompt_ui: null } : {}),
    } : {}),
    ...(explanation ? {
      explanation, ...("explanationUi" in question ? { explanationUi: null } : {}), ...("explanation_ui" in question ? { explanation_ui: null } : {}),
    } : {}),
    ...(translatedOptions ? question.options == null && question.optionsSnapshot != null
      ? { optionsSnapshot: translatedOptions }
      : { options: translatedOptions } : {}),
  };
}
