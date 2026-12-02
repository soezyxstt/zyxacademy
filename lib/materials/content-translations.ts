import { z } from "zod";
import { splitScientificText } from "../math/text-segments";
import { inspectPayloadSecurity } from "./visual-payload-security";

export const englishPresentationText = z.string().trim().min(1).refine((value) =>
  inspectPayloadSecurity(value).safe
  && !/<!--\s*(?:__ZYX_|visual:)|(?:`{3,}|~{3,})\s*zyx-visual\b|!\s*\[|data:|<\s*\/?(?:img|picture|audio|video|source|style)\b/i.test(value),
  "English presentation must use safe text or Markdown without embedded assets or payloads");

export const englishPresentationFields = [
  "title", "text", "content", "contentMarkdown", "markdown", "front", "back", "explanation", "prompt",
  "learningObjective", "meaningMarkdown", "conditionsMarkdown", "problemMarkdown", "verificationMarkdown",
  "operationMarkdown", "reasonMarkdown", "staticMarkdown", "misconceptionMarkdown", "correctionMarkdown",
  "hintMarkdown", "label", "reason", "verification", "description", "meaning", "condition",
  "canonicalStatement", "conciseExplanation", "rationale",
  "actionLabel", "altText", "captionMarkdown", "printCaption", "purpose", "summary",
] as const;
export type EnglishPresentationField = (typeof englishPresentationFields)[number];
const presentationFieldSet = new Set<string>(englishPresentationFields);

export function englishPresentationSchema<const Field extends EnglishPresentationField>(...fields: Field[]) {
  const shape = Object.fromEntries(fields.map((field) => [field, englishPresentationText.optional()])) as Record<Field, z.ZodOptional<typeof englishPresentationText>>;
  return z.object({ en: z.object(shape).strict().refine((value) => Object.values(value).some((text) => text !== undefined), "Supply at least one English field") }).strict().optional();
}

export function englishVisualPresentationSchema<const Field extends EnglishPresentationField>(...fields: Field[]) {
  return englishPresentationSchema(...fields).refine(value => !value || Object.values(value.en).every(text =>
    typeof text !== "string" || (text.length <= 2000 && !/https?:|data:|<\s*\/?[a-z][\w-]*[\s/>]|\[[^\]\n]*\]\s*[([]/i.test(text))
  ), "Visual translations must be bounded text without markup or asset references.");
}

/** Keep executable code and the written mathematics bound to their source prose. */
export function preservesPresentationNotation(canonical: string, english: string): boolean {
  const notation = (text: string) => splitScientificText(text)
    .flatMap(segment => segment.type === "text" ? [] : [[segment.type, segment.display, segment.value]]);
  return JSON.stringify(notation(canonical)) === JSON.stringify(notation(english));
}

export function validatePresentationNotation(value: unknown, ctx: z.RefinementCtx, path: (string | number)[] = []): void {
  if (!value || typeof value !== "object") return;
  const { translations, ...canonical } = value as Record<string, unknown>;
  const english = (translations as { en?: Record<string, unknown> } | undefined)?.en;
  for (const [key, field] of Object.entries(english ?? {})) {
    const original = canonical[key];
    if (typeof field === "string" && !preservesPresentationNotation(typeof original === "string" ? original : "", field)) {
      ctx.addIssue({ code: "custom", path: [...path, "translations", "en", key], message: "English text must preserve source math and code." });
    }
  }
  for (const [key, entry] of Object.entries(canonical)) {
    validatePresentationNotation(entry, ctx, [...path, Array.isArray(value) ? Number(key) : key]);
  }
}

export function hasEnglishPresentation(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const { translations, ...canonical } = value as Record<string, unknown>;
  const english = (translations as { en?: Record<string, unknown> } | undefined)?.en;
  return Object.entries(english ?? {}).some(([key, text]) => typeof text === "string" && text !== canonical[key])
    || Object.values(canonical).some(hasEnglishPresentation);
}

/** Projects already validated authoring data into a learner-facing locale. */
export function localizeContentPresentation<T>(value: T, locale: string): T {
  if (Array.isArray(value)) return value.map((entry) => localizeContentPresentation(entry, locale)) as T;
  if (!value || typeof value !== "object") return value;

  const { translations, ...canonical } = value as Record<string, unknown>;
  const english = (translations as { en?: Record<string, unknown> } | undefined)?.en;
  const localized = Object.fromEntries(Object.entries(canonical).map(([key, field]) => [key, localizeContentPresentation(field, locale)]));
  if (locale === "en" && english) {
    for (const [key, field] of Object.entries(english)) {
      if (!presentationFieldSet.has(key) || (canonical[key] != null && typeof canonical[key] !== "string")) continue;
      const parsed = englishPresentationText.safeParse(field);
      if (parsed.success) localized[key] = parsed.data;
    }
  }
  return localized as T;
}

/** English overlays are deliberately excluded from canonical comparisons. */
export function canonicalContentPresentation<T>(value: T): T {
  return localizeContentPresentation(value, "id");
}
