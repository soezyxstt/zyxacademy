import { z } from "zod";
import type { Locale } from "@/lib/i18n/locale";

export const linkTranslationsSchema = z.object({
  en: z.object({
    title: z.string().trim().min(1).max(500).optional(),
    description: z.string().trim().min(1).max(2000).optional(),
  }).strict(),
}).strict().nullable().optional();

export type LinkTranslations = NonNullable<z.infer<typeof linkTranslationsSchema>>;

export function presentPublicLink<T extends { title: string; description: string | null; translations?: LinkTranslations | null }>(
  { translations, ...link }: T,
  locale: Locale,
) {
  const english = locale === "en" ? translations?.en : undefined;
  return {
    ...link,
    title: english?.title || link.title,
    description: english?.description || link.description,
  };
}
