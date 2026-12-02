import { createHash } from "node:crypto";
import { strToU8, zipSync } from "fflate";
import { ideaSchema, ideaProvenanceSchema, ideaRelationSchema, type Idea, type IdeaProvenance, type IdeaRelation } from "@/lib/ide/contracts";
import { canonicalContentPresentation } from "@/lib/materials/content-translations";
import { sha256Bytes } from "@/lib/bundle/validator";
import {
  computeIdeaBundleChecksum,
  learningSectionSchema,
  serializeDeterministically,
  validateIdeaBundle,
  type IdeaBundleEntityType,
  type LearningSection,
  type ValidatedIdeaBundle,
} from "@/lib/bundle/idea-bundle-v2";

export type IdeaBundleDraft = {
  ideas: Idea[];
  provenance: IdeaProvenance[];
  relations: IdeaRelation[];
  learningSections: LearningSection[];
};

export type FinalizedIdeaBundleDraft = {
  bytes: Uint8Array;
  bundle: ValidatedIdeaBundle;
};

function hash(value: unknown): string {
  return createHash("sha256").update(serializeDeterministically(value), "utf8").digest("hex");
}

function editableIdea(original: Idea, submitted: Idea): Idea {
  const contentOf = (idea: Idea) => ({
    code: idea.code,
    canonicalStatement: idea.canonicalStatement,
    conciseExplanation: idea.conciseExplanation,
    latex: idea.latex,
    knowledgeKind: idea.knowledgeKind,
    instructionalRole: idea.instructionalRole,
    difficultyMetadata: idea.difficultyMetadata,
  });
  const content = {
    ...contentOf(submitted),
    code: submitted.code.trim(),
    canonicalStatement: submitted.canonicalStatement.trim(),
    conciseExplanation: submitted.conciseExplanation.trim(),
    latex: submitted.latex?.trim() || undefined,
  };
  const canonical = canonicalContentPresentation(content);
  const merged = { ...original, ...content, translations: submitted.translations ?? original.translations };
  if (serializeDeterministically(canonical) === serializeDeterministically(canonicalContentPresentation(contentOf(original)))) return ideaSchema.parse(merged);
  const semanticHash = hash(canonical);
  const generationHash = hash(canonicalContentPresentation({ ...merged, semanticHash, generationHash: undefined }));
  return ideaSchema.parse({ ...merged, semanticHash, generationHash });
}

function byExactIds<T extends { id: string }>(original: readonly T[], submitted: readonly T[], code: string): Map<string, T> {
  if (original.length !== submitted.length) throw new Error(code);
  const submittedById = new Map(submitted.map((item) => [item.id, item]));
  if (submittedById.size !== submitted.length || original.some((item) => !submittedById.has(item.id))) throw new Error(code);
  return submittedById;
}

export function createIdeaBundleDraft(bundle: ValidatedIdeaBundle): IdeaBundleDraft {
  return JSON.parse(JSON.stringify({
    ideas: bundle.entities.ideas,
    provenance: bundle.entities.provenance,
    relations: bundle.entities.relations,
    learningSections: bundle.entities.learningSections,
  })) as IdeaBundleDraft;
}

export function finalizeIdeaBundleDraft(original: ValidatedIdeaBundle, draft: IdeaBundleDraft): FinalizedIdeaBundleDraft {
  const submittedIdeas = byExactIds(original.entities.ideas, draft.ideas, "IDEA_DRAFT_IDENTITY_CHANGED");
  const submittedProvenance = byExactIds(original.entities.provenance, draft.provenance, "IDEA_DRAFT_PROVENANCE_CHANGED");
  const submittedRelations = byExactIds(original.entities.relations, draft.relations, "IDEA_DRAFT_RELATION_CHANGED");
  const submittedSections = byExactIds(original.entities.learningSections, draft.learningSections ?? [], "IDEA_DRAFT_SECTION_CHANGED");

  const ideas = original.entities.ideas.map((idea) => editableIdea(idea, submittedIdeas.get(idea.id)!));
  const provenance = original.entities.provenance.map((item) => {
    const submitted = submittedProvenance.get(item.id)!;
    return ideaProvenanceSchema.parse({
      ...item,
      provenanceRole: submitted.provenanceRole,
      note: submitted.note?.trim() || undefined,
    });
  });
  const relations = original.entities.relations.map((item) => {
    const submitted = submittedRelations.get(item.id)!;
    return ideaRelationSchema.parse({
      ...item,
      relationType: submitted.relationType,
      explanation: submitted.explanation?.trim() || undefined,
      translations: submitted.translations ?? item.translations,
    });
  });
  const learningSections = original.entities.learningSections.map((item) => {
    const submitted = submittedSections.get(item.id)!;
    if (
      submitted.courseId !== item.courseId ||
      submitted.chapterId !== item.chapterId ||
      submitted.stableKey !== item.stableKey ||
      submitted.slug !== item.slug ||
      JSON.stringify(submitted.primaryIdeaIds) !== JSON.stringify(item.primaryIdeaIds) ||
      JSON.stringify(submitted.supportingIdeaIds ?? []) !== JSON.stringify(item.supportingIdeaIds ?? []) ||
      JSON.stringify(submitted.sourceChunkIds) !== JSON.stringify(item.sourceChunkIds)
    ) {
      throw new Error("IDEA_DRAFT_SECTION_LOCKED_FIELD_CHANGED");
    }
    return learningSectionSchema.parse({
      ...item,
      title: submitted.title.trim(),
      learningObjective: submitted.learningObjective.trim(),
      translations: submitted.translations ?? item.translations,
      parentSectionId: submitted.parentSectionId ? submitted.parentSectionId.trim() : undefined,
      orderIndex: submitted.orderIndex,
    });
  });

  const entityValues: Record<IdeaBundleEntityType, readonly unknown[]> = {
    source_materials: original.entities.sourceMaterials,
    source_chunks: original.entities.sourceChunks,
    ideas,
    provenance,
    relations,
    learning_sections: learningSections,
  };
  const files = new Map(original.files);
  const entityFiles = original.manifest.entityFiles.map((file) => {
    const bytes = strToU8(`${serializeDeterministically(entityValues[file.entityType])}\n`);
    files.set(file.path, bytes);
    return { ...file, checksum: sha256Bytes(bytes) };
  });
  const manifestBase = { ...original.manifest, entityFiles, bundleChecksum: undefined };
  const bundleChecksum = computeIdeaBundleChecksum(manifestBase as Omit<typeof original.manifest, "bundleChecksum">, files);
  const manifest = { ...original.manifest, entityFiles, bundleChecksum };
  files.set("manifest.json", strToU8(`${serializeDeterministically(manifest)}\n`));

  const validation = validateIdeaBundle(files);
  if (!validation.success) throw new Error(`${validation.issues[0]?.code ?? "IDEA_DRAFT_INVALID"}:${validation.issues[0]?.message ?? "Draft tidak valid"}`);
  const entries = Object.fromEntries([...files.entries()].sort(([left], [right]) => left.localeCompare(right)));
  return { bytes: zipSync(entries, { level: 6 }), bundle: validation.data };
}
