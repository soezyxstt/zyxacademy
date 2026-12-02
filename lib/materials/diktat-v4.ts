import { z } from "zod";
import { articlePartSchema, type ArticlePart, materializeArticleParts, flattenArticleParts, collectArticlePartIds, validateArticlePartReferences } from "./article-parts";
import { inspectPayloadSecurity, type VisualSpec } from "./visual-contract";
import { buildDiktatVisualSnapshot, matchesDiktatVisualSnapshot } from "./diktat-visual-snapshot";
import { englishPresentationSchema, hasEnglishPresentation, validatePresentationNotation } from "./content-translations";

const text = z.string().trim().min(1);
const staticSnapshotSchema = z.object({ rendererVersion: text, visualHash: text, stateHash: text }).strict();
const printablePartSchema = z.union([
  articlePartSchema.options[0],
  articlePartSchema.options[1],
  articlePartSchema.options[3],
  z.object({ id: text, kind: z.literal("visual_ref"), visualId: text, staticMarkdown: text,
    translations: englishPresentationSchema("staticMarkdown"),
    staticSnapshot: staticSnapshotSchema.optional(),
  }).strict(),
]);
export const authoredDiktatUnitsSchema = z.array(z.object({
  id: text,
  sourceElementRefs: z.array(text).optional(),
  ideaIds: z.array(text).min(1),
  parts: z.array(printablePartSchema).min(1),
}).strict()).min(1).max(100).superRefine((units, ctx) => {
  const ids = units.flatMap((unit) => [unit.id, ...collectArticlePartIds(unit.parts)]);
  if (new Set(ids).size !== ids.length) ctx.addIssue({ code: "custom", message: "DIKTAT_UNIT_ID_DUPLICATE" });
  if (!inspectPayloadSecurity(units).safe || /https?:|data:image|<script|<iframe/i.test(JSON.stringify(units))) {
    ctx.addIssue({ code: "custom", message: "DIKTAT_UNIT_UNSAFE" });
  }
  if (hasEnglishPresentation(units)) validatePresentationNotation(units, ctx);
});
export type AuthoredDiktatUnits = z.infer<typeof authoredDiktatUnitsSchema>;

type SnapshotValidation = { allowHistoricalRenderer?: boolean };

export class DiktatVisualReferenceError extends Error {
  constructor(
    readonly code: "DIKTAT_VISUAL_SOURCE_MISSING" | "DIKTAT_VISUAL_SNAPSHOT_STALE",
    readonly unitIndex: number,
    readonly partIndex: number,
  ) {
    super(code);
  }
}

export function prepareAuthoredDiktatVisuals(units: AuthoredDiktatUnits, visuals: readonly VisualSpec[], options: SnapshotValidation = {}): AuthoredDiktatUnits {
  return authoredDiktatUnitsSchema.parse(units).map((unit, unitIndex) => ({ ...unit, parts: unit.parts.map((part, partIndex) => {
    if (part.kind !== "visual_ref") return part;
    const visual = visuals.find((visual) => visual.id === part.visualId);
    if (!visual) throw new DiktatVisualReferenceError("DIKTAT_VISUAL_SOURCE_MISSING", unitIndex, partIndex);
    const staticSnapshot = buildDiktatVisualSnapshot(visual);
    if (part.staticSnapshot && !matchesDiktatVisualSnapshot(part.staticSnapshot, staticSnapshot, options.allowHistoricalRenderer)) {
      throw new DiktatVisualReferenceError("DIKTAT_VISUAL_SNAPSHOT_STALE", unitIndex, partIndex);
    }
    return { ...part, staticSnapshot: part.staticSnapshot ?? staticSnapshot };
  }) }));
}

interface SourceArticle {
  id: string;
  version: number;
  generationHash: string;
  sections: readonly { blocks: readonly { parts?: readonly ArticlePart[] }[] }[];
  ideaLinks: readonly { id: string }[];
  visuals?: readonly VisualSpec[];
}
interface AuthoredDiktat {
  sourceArticleId?: string;
  sourceArticleVersion?: number;
  sourceArticleHash?: string;
  ideaLinks?: readonly { id: string }[];
  visuals?: readonly VisualSpec[];
  units?: AuthoredDiktatUnits;
}

/** Checks lineage and structural coverage; semantic preservation still needs review. */
export function validateAuthoredDiktat(article: SourceArticle | undefined, diktat: AuthoredDiktat, options: SnapshotValidation = {}): string[] {
  const errors: string[] = [];
  if (article
    ? diktat.sourceArticleId !== article.id || diktat.sourceArticleVersion !== article.version || diktat.sourceArticleHash !== article.generationHash
    : diktat.sourceArticleId !== undefined || diktat.sourceArticleVersion !== undefined || diktat.sourceArticleHash !== undefined) errors.push("DIKTAT_LINEAGE_MISMATCH");
  const parsed = authoredDiktatUnitsSchema.safeParse(diktat.units);
  if (!parsed.success) return [...errors, "DIKTAT_UNITS_INVALID"];
  const units = parsed.data;
  const visuals = article?.visuals ?? diktat.visuals ?? [];
  const visualIds = visuals.map(visual => visual.id);
  if (new Set(visualIds).size !== visualIds.length) errors.push("DIKTAT_VISUAL_ID_DUPLICATE");
  const ideas = new Set(units.flatMap(unit => unit.ideaIds));
  const sourceIdeas = new Set((article?.ideaLinks ?? diktat.ideaLinks ?? []).map(link => link.id));
  if ([...sourceIdeas].some(id => !ideas.has(id)) || [...ideas].some(id => !sourceIdeas.has(id))) errors.push("DIKTAT_IDEA_COVERAGE_INVALID");
  const summary = units.flatMap(unit => unit.parts);
  for (const part of flattenArticleParts(summary)) {
    if (part.kind !== "visual_ref") continue;
    const visual = visuals.find(visual => visual.id === part.visualId);
    if (!visual) {
      errors.push("DIKTAT_VISUAL_SOURCE_MISSING");
    } else if ("staticSnapshot" in part && part.staticSnapshot !== undefined) {
      const snapshot = staticSnapshotSchema.safeParse(part.staticSnapshot);
      if (!snapshot.success || !matchesDiktatVisualSnapshot(snapshot.data, buildDiktatVisualSnapshot(visual), options.allowHistoricalRenderer)) {
        errors.push("DIKTAT_VISUAL_SNAPSHOT_STALE");
      }
    }
  }
  if (!article) {
    if (units.some(unit => unit.sourceElementRefs?.length)) errors.push("DIKTAT_SOURCE_ELEMENT_MISSING");
    return [...new Set([...errors, ...validateArticlePartReferences(summary, visualIds)])];
  }
  if (units.some(unit => !unit.sourceElementRefs?.length)) errors.push("DIKTAT_SOURCE_ELEMENT_MISSING");
  const parts = flattenArticleParts(article.sections.flatMap((section) => section.blocks.flatMap((block) => block.parts ?? [])));
  const source = new Map(parts.map((part) => [part.id, part]));
  if (source.size !== parts.length) errors.push("DIKTAT_SOURCE_PART_ID_DUPLICATE");
  for (const part of parts) {
    if (part.kind === "math_unit") part.relations?.forEach((relation) => source.set(relation.id, part));
    if (part.kind === "worked_example") part.steps.forEach((step) => source.set(step.id, part));
  }
  const covered = new Set(parsed.data.flatMap((unit) => unit.sourceElementRefs ?? []));
  for (const part of parts) {
    if (part.kind === "worked_example") for (const step of part.steps) {
      if (covered.has(part.id) || covered.has(step.id)) flattenArticleParts(step.parts).forEach((child) => covered.add(child.id));
    }
  }
  if ([...covered].some((id) => !source.has(id))) errors.push("DIKTAT_SOURCE_ELEMENT_MISSING");
  if (parts.some((part) => part.kind === "math_unit" && !covered.has(part.id) && !part.relations?.every((relation) => covered.has(relation.id)))) errors.push("DIKTAT_FORMULA_COVERAGE_MISSING");
  for (const unit of parsed.data) {
    const refs = flattenArticleParts((unit.sourceElementRefs ?? []).flatMap((id) => source.get(id) ? [source.get(id)!] : []));
    const summaryParts = flattenArticleParts(unit.parts);
    const available = new Set(source.keys());
    for (const part of unit.parts) {
      if (part.kind === "worked_example") for (const step of part.steps) {
        if (step.sourceElementRefs.some((id) => !available.has(id))) errors.push("DIKTAT_STEP_SOURCE_REF_MISSING");
        available.add(step.id);
        collectArticlePartIds(step.parts).forEach((id) => available.add(id));
      }
      available.add(part.id);
    }
    if (refs.some((part) => part?.kind === "math_unit") && !summaryParts.some((part) => part.kind === "math_unit")) errors.push("DIKTAT_FORMULA_SUMMARY_MISSING");
    if (refs.some((part) => part?.kind === "math_unit" && (part.conditionsMarkdown || part.relations?.some((relation) => relation.conditionsMarkdown))) && !summaryParts.some((part) => part.kind === "math_unit" && (part.conditionsMarkdown || part.relations?.some((relation) => relation.conditionsMarkdown)))) errors.push("DIKTAT_CONDITIONS_MISSING");
    for (const part of summaryParts) {
      if (part.kind === "visual_ref" && !refs.some((ref) => ref?.kind === "visual_ref" && ref.visualId === part.visualId)) errors.push("DIKTAT_VISUAL_LINEAGE_MISSING");

    }
  }
  return [...new Set(errors)];
}

export function materializeAuthoredDiktat(units: AuthoredDiktatUnits): string {
  return authoredDiktatUnitsSchema.parse(units).map((unit) => unit.parts.map((part) => part.kind === "visual_ref" ? part.staticMarkdown : materializeArticleParts([part])).join("\n\n")).join("\n\n");
}
