import { localizeContentPresentation } from "./content-translations";
import type { Locale } from "@/lib/i18n/locale";
import type { StudyTranslations } from "@/lib/study/presentation";
import { authoredDiktatUnitsSchema, materializeAuthoredDiktat } from "./diktat-v4";
import { materializeArticleParts } from "./article-parts";
import { encodeEmbeddedVisual } from "./embedded-visuals";

export interface CanonicalDiktatWebRecord {
  id: string;
  mataKuliahId: string;
  version: number;
  generationHash: string;
  sourceHash: string;
  contentMarkdown: string;
  translations?: StudyTranslations<"title" | "contentMarkdown"> | null;
}

export interface DiktatWebSource {
  productType: string;
  schemaVersion?: string;
  id: string;
  version: number;
  generationHash: string;
  sourceHash: string;
  contentMarkdown: string;
  units?: unknown;
  visuals?: readonly unknown[];
  sourceArticleId?: string;
  sourceArticleVersion?: number;
  sourceArticleHash?: string;
}

export interface DiktatWebArticleSource {
  productType: string;
  id: string;
  version: number;
  generationHash: string;
  visuals?: readonly unknown[];
}

/** Read projection only. Authored Markdown, PDF evidence and provenance stay unchanged. */
export function projectDiktatWebMarkdown(canonical: CanonicalDiktatWebRecord, product?: DiktatWebSource, article?: DiktatWebArticleSource, locale: Locale = "id"): string {
  if (!product || product.productType !== "diktat" || product.schemaVersion !== "diktat.v4"
    || canonical.id !== (product.version === 1 ? product.id : `${product.id}:v${product.version}`)
    || canonical.version !== product.version || canonical.generationHash !== product.generationHash
    || canonical.sourceHash !== product.sourceHash || canonical.contentMarkdown !== product.contentMarkdown) return canonical.contentMarkdown;
  const parsed = authoredDiktatUnitsSchema.safeParse(product.units);
  if (!parsed.success || materializeAuthoredDiktat(parsed.data) !== canonical.contentMarkdown) return canonical.contentMarkdown;
  const hasLineage = [product.sourceArticleId, product.sourceArticleVersion, product.sourceArticleHash].some(value => value !== undefined);
  if (hasLineage && (!article || article.productType !== "article" || article.id !== product.sourceArticleId
    || article.version !== product.sourceArticleVersion || article.generationHash !== product.sourceArticleHash)) return canonical.contentMarkdown;

  const markers = new Map<string, string>();
  const seen = new Set<string>();
  for (const value of (hasLineage ? article?.visuals : product.visuals) ?? []) {
    if (!value || typeof value !== "object" || !("id" in value) || typeof value.id !== "string" || !("kind" in value)) continue;
    if (seen.has(value.id)) return canonical.contentMarkdown;
    seen.add(value.id);
    // These data-only models need no private asset URL or document access grant.
    if (!["learning_ui", "learning_canvas", "epsilon_delta_graph", "geometry_2d", "interactive_scene"].includes(String(value.kind))) continue;
    const marker = encodeEmbeddedVisual(value, locale);
    if (marker) markers.set(value.id, marker);
  }
  return localizeContentPresentation(parsed.data, locale).map(unit => unit.parts.map(part => {
    if (part.kind === "visual_ref") return [markers.get(part.visualId), part.staticMarkdown].filter(Boolean).join("\n\n");
    return materializeArticleParts([part]).replace(/<!-- visual:([^>]+) -->/g, (match, visualId: string) => markers.get(visualId) ?? match);
  }).join("\n\n")).join("\n\n");
}
