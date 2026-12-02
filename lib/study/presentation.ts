import { z } from "zod";
import type { Locale } from "@/lib/i18n/locale";

export type StudyTranslations<Fields extends string> = {
  en: Partial<Record<Fields, string>>;
};

const translatedText = (limit: number) => z.string().trim().min(1).max(limit)
  .refine((value) => !value.includes("\u0000"));

function translationSchema<Shape extends z.ZodRawShape>(shape: Shape) {
  return z.object({ en: z.object(shape).strict() }).strict().nullable().optional()
    .describe("Optional English presentation. Omit to preserve the stored translation or send null to clear it.");
}

export const titleTranslationsSchema = translationSchema({ title: translatedText(500).optional() });
export const catalogTranslationsSchema = translationSchema({
  title: translatedText(500).optional(),
  description: translatedText(20_000).optional(),
});
export const documentTranslationsSchema = translationSchema({
  title: translatedText(500).optional(),
  contentMarkdown: translatedText(300_000).optional(),
});
export const flashcardTranslationsSchema = translationSchema({
  front: translatedText(10_000).optional(),
  back: translatedText(10_000).optional(),
  explanation: translatedText(20_000).optional(),
});

export function studyText<T extends string | null | undefined>(
  locale: Locale,
  canonical: T,
  translations: StudyTranslations<string> | null | undefined,
  field: string,
): string | T {
  const value = locale === "en" ? translations?.en?.[field] : undefined;
  return typeof value === "string" && value.trim() ? value : canonical;
}

/** Require the same destination inventory for raw Markdown stored in a daily edit. */
export function validStudyMarkdownTranslation(canonical: string, english: string): boolean {
  const protectedMarkup = /<!--\s*(?:__ZYX|visual:)|(?:`{3,}|~{3,})\s*(?:zyx-|python-terminal)/i;
  if (protectedMarkup.test(canonical) || protectedMarkup.test(english)
    || /<\/?[a-z][\w-]*(?=[\s/>])[^<>]*>/i.test(english)
    || /<(?:img|picture|video|audio|source|object|embed|iframe|a)\b/i.test(canonical)) return false;
  const references = (value: string) => Array.from(value.matchAll(
    /(!?)\[[^\[\]\n]*\]\(\s*<?([^\s)>]+)|(!?)\[([^\[\]\n]+)\]\[([^\[\]\n]*)\]|^[ \t]*\[([^\[\]\n]+)\]:\s*<?([^\s)>]+)|((?:https?|data|blob|javascript|vbscript|file):[^\s<>"')\]]+)|((?:^|\s)\/\/[^\s<>"')\]]+)|\\(includegraphics|href|url)\{([^}]+)\}/gim,
  ), ([, image, target, referenceImage, label, reference, definition, definitionTarget, url, relative, math, mathTarget]) => {
    if (target) return [image ? "image" : "link", target].join(":");
    if (label) return [referenceImage ? "image-ref" : "link-ref", (reference || label).toLowerCase()].join(":");
    if (definition) return ["definition", definition.toLowerCase(), definitionTarget].join(":");
    if (math) return [math, mathTarget].join(":");
    return ["url", (url || relative).trim()].join(":");
  }).sort();
  return JSON.stringify(references(canonical)) === JSON.stringify(references(english));
}

export function studyMarkdown(
  locale: Locale,
  canonical: string,
  translations: StudyTranslations<string> | null | undefined,
  field: string,
): string {
  const english = studyText(locale, canonical, translations, field);
  return english !== canonical && validStudyMarkdownTranslation(canonical, english) ? english : canonical;
}

export function presentFlashcard<T extends { front: string; back: string; explanation: string | null; translations?: StudyTranslations<"front" | "back" | "explanation"> | null }>(
  { translations, front, back, explanation, ...card }: T,
  locale: Locale,
) {
  return {
    ...card,
    front: studyMarkdown(locale, front, translations, "front"),
    back: studyMarkdown(locale, back, translations, "back"),
    explanation: studyMarkdown(locale, explanation ?? "", translations, "explanation") || explanation,
  };
}
