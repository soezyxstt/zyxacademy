import { z } from "zod";
import type { Locale } from "@/lib/i18n/locale";

export const blogTranslationsSchema = z.object({
  en: z.object({
    title: z.string().trim().min(1).max(500).optional(),
    summary: z.string().trim().min(1).max(2000).optional(),
    content: z.string().trim().min(1).max(200_000).optional(),
    tags: z.array(z.string().trim().min(1).max(100)).max(30).optional(),
  }).strict(),
}).strict().nullable().optional();

export type BlogTranslations = NonNullable<z.infer<typeof blogTranslationsSchema>>;

export function blogReadMinutes(content: string) {
  return Math.max(1, Math.ceil(content.trim().split(/\s+/).length / 200));
}

export function normalizeBlogTranslations(value: BlogTranslations | null | undefined) {
  if (!value) return value;
  const en = { ...value.en };
  if (en.content && en.title) {
    const heading = /^#\s+([^\r\n]+)(?:\r?\n|$)/.exec(en.content);
    if (heading?.[1].trim() === en.title) {
      en.content = en.content.slice(heading[0].length).trim() || undefined;
    }
  }
  if (en.tags) en.tags = [...new Set(en.tags)];
  const populated = Object.values(en).some(field => field !== undefined);
  return populated ? { en } : null;
}

type BlogPresentation = {
  title: string;
  summary: string;
  content?: string;
  tags?: string[] | null;
  readMinutes: number;
  translations?: BlogTranslations | null;
};

export function presentBlogArticle<T extends BlogPresentation>(row: T, locale: Locale) {
  const { translations, ...original } = row;
  const english = locale === "en" ? translations?.en : undefined;
  if (!english) return original;
  return {
    ...original,
    title: english.title || original.title,
    summary: english.summary || original.summary,
    ...(original.content !== undefined ? { content: english.content || original.content } : {}),
    ...(original.tags !== undefined ? { tags: english.tags ?? original.tags } : {}),
    readMinutes: english.content ? blogReadMinutes(english.content) : original.readMinutes,
  };
}
