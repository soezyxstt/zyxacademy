import "server-only";
import { unstable_cache } from "next/cache";
import { generateContentWithFallback } from "@/lib/gemini";
import { USE_CASES } from "@/lib/ai-router";
import type { Locale } from "@/lib/i18n/locale";

/** Generic reusable teaching scaffolds. Locale is the ONLY variable input to
 * this provider boundary. No student, attempt, course or item data enter it. */
export const getReviewScaffold = unstable_cache(async (locale: Locale) => {
  try {
    const { response } = await generateContentWithFallback({
      feature: USE_CASES.WEAK_CONCEPT_GUIDANCE, useCase: USE_CASES.WEAK_CONCEPT_GUIDANCE,
      singleDispatch: true,
      contents: "As Zyra, write a self-check strategy for each question format: choice (compare alternatives), multi (verify each option independently), short (check meaning, units and notation). Return a JSON object with keys choice, multi, short. Each value should be one actionable short sentence, no markdown, grades or links. Language: " + (locale === "en" ? "English" : "Indonesian"),
      config: { maxOutputTokens: 512, responseMimeType: "application/json" },
    });
    const parsed = JSON.parse(response.text ?? "{}");
    const safe = (s: unknown) => typeof s === "string" && s.length <= 300 && s.trim() && !/[<>]|https?:\/\//i.test(s) ? s.trim() : null;
    return { choice: safe(parsed.choice), multi: safe(parsed.multi), short: safe(parsed.short) };
  } catch { return null; }
}, ["zyra-public-study-scaffolds-v1"], { revalidate: 86400 });
