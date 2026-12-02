import { z } from "zod";
import type { Locale } from "@/lib/i18n/locale";

export const FEEDBACK_VERSION = 2;
const text = z.string().trim().min(1);
export const feedbackTextSchema = z.object({
  whyWrong: text,
  misconceptionName: text.nullish(),
  correctApproach: z.array(text).max(3),
});

export const generatedFeedbackSchema = feedbackTextSchema.extend({
  questionId: text,
  translations: z.object({ en: feedbackTextSchema }),
});

const feedbackPayloadSchema = feedbackTextSchema.extend({ reviewHref: z.string() });
export const localizedFeedbackSchema = feedbackPayloadSchema.extend({
  version: z.literal(FEEDBACK_VERSION),
  translations: generatedFeedbackSchema.shape.translations,
});
export type LocalizedFeedback = z.infer<typeof localizedFeedbackSchema>;

export function projectMistakeFeedback(stored: unknown, locale: Locale) {
  if (stored && typeof stored === "object" && "version" in stored) {
    const result = localizedFeedbackSchema.safeParse(stored);
    if (!result.success) return null;
    const { whyWrong, misconceptionName, correctApproach, reviewHref, translations } = result.data;
    const copy = locale === "en" ? translations.en : { whyWrong, misconceptionName, correctApproach };
    return { ...copy, reviewHref };
  }
  const legacy = feedbackPayloadSchema.extend({ correctApproach: z.array(z.string()) }).safeParse(stored);
  return locale === "id" ? legacy.data ?? null : null;
}

export function fallbackFeedbackText(locale: Locale) {
  return locale === "en"
    ? { whyWrong: "Review the underlying concept before trying a similar question.", misconceptionName: null, correctApproach: [] }
    : { whyWrong: "Tinjau konsep dasarnya sebelum mencoba soal serupa.", misconceptionName: null, correctApproach: [] };
}
