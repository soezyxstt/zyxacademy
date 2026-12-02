import { flattenArticleParts } from "./article-parts";
import { hasEnglishPresentation } from "./content-translations";
import type { AuthoredDiktatUnits } from "./diktat-v4";
import type { VisualSpec } from "./visual-contract";

export type DiktatPrintLanguage = "id" | "en";

/** A translated print edition needs authored printable copy for this source. */
export function hasEnglishDiktatPrint(
  diktat: { title: string; translations?: { en: { title?: string } }; units?: AuthoredDiktatUnits; visuals?: readonly VisualSpec[] },
  article?: { visuals?: readonly VisualSpec[] },
): boolean {
  if (!diktat.units) return false;
  const englishTitle = diktat.translations?.en.title;
  if ((englishTitle && englishTitle !== diktat.title) || hasEnglishPresentation(diktat.units)) return true;
  const referenced = new Set(flattenArticleParts(diktat.units.flatMap(unit => unit.parts))
    .flatMap(part => part.kind === "visual_ref" ? [part.visualId] : []));
  return (article?.visuals ?? diktat.visuals ?? []).some(visual => referenced.has(visual.id) && hasEnglishPresentation(visual));
}
