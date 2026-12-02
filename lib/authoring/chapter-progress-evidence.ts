import { createHash } from "node:crypto";
import { z } from "zod";
import {
  deterministicProductSerialization as serialize,
  type ProductBundleValidation,
} from "@/lib/bundle/product-validator";
import { sectionReviewFingerprint } from "@/lib/bundle/product-review-preservation";

type Bundle = Extract<ProductBundleValidation, { success: true }>["data"];
type Article = Extract<Bundle["products"][number], { productType: "article" }>;
const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const chapterProgressEvidenceSchema = z
  .object({
    schema: z.literal("chapter-progress-evidence.v1"),
    sourceChecksum: digest,
    targetChecksum: digest,
    sections: z
      .array(
        z
          .object({
            key: z.string().min(1),
            semanticHash: digest,
            sourceReviewedHash: digest,
            targetReviewedHash: digest,
          })
          .strict(),
      )
      .max(256),
  })
  .strict();
export type ChapterProgressEvidence = z.infer<typeof chapterProgressEvidenceSchema>;

const digestContent = (content: string) => createHash("sha256").update(content).digest("hex");
const proseBlockTypes = new Set([
  "prior_knowledge_activation",
  "explanation",
  "summary",
  "retrieval_close",
  "markdown",
]);
const unboundMarkup = /https?:|!\[|<|\[(?:[^\]]*)\]\s*\(/iu;

// The historical V3 authoring paths emitted these two marker strings on
// real sectioned Articles. Never infer from a prefix or a suffix. The caller
// still binds the source to an officially admitted Product Bundle V3 archive.
const sectionedLegacyArticleMarkers = new Set(["product-bundle.v3", "product.v3"]);
function compatibleV3Article(a: Article) {
  return a.schemaVersion === "article.v3" ||
    (sectionedLegacyArticleMarkers.has(a.schemaVersion) && a.blocks.length === 0 && a.sections.length > 0);
}

function comparisonPayload(a: Article, section: Article["sections"][number]) {
  if (
    (a.schemaVersion !== "article.v4" && a.schemaVersion !== "article.v5" && !compatibleV3Article(a)) ||
    section.pedagogy?.visualRequirement?.status === "required" ||
    !section.blocks.length
  )
    return;
  const blocks = [];
  for (const block of section.blocks) {
    if (
      !proseBlockTypes.has(block.blockType) ||
      block.workedExamplePayload ||
      block.formativeCheckPayload ||
      block.visualIds?.length ||
      !block.contentMarkdown.trim() ||
      unboundMarkup.test(block.contentMarkdown)
    )
      return;
    if (a.schemaVersion === "article.v4" || a.schemaVersion === "article.v5") {
      const part = block.parts?.[0];
      if (block.parts?.length !== 1 || part?.kind !== "markdown" || part.markdown !== block.contentMarkdown) return;
    } else if (block.parts !== undefined) return;
    // Only remove representation and an empty visual-list projection. Keep the
    // stable IDs, roles, order, exact prose/TeX, block/section refs and pedagogy.
    const { parts: _parts, visualIds: _visualIds, ...semantics } = block;
    blocks.push(semantics);
  }
  return serialize({
    profile: "chapter-plain-section-equivalence.v1",
    courseId: a.courseId,
    chapterId: a.chapterId,
    section: { ...section, blocks },
    ideaLinks: a.ideaLinks,
    sourceRefs: a.sourceRefs,
  });
}

export function chapterSectionSemanticHashes(a: Article) {
  const result = new Map<string, string>();
  for (const section of a.sections) {
    const payload = comparisonPayload(a, section);
    if (payload) result.set(section.id, digestContent(payload));
  }
  return result;
}

function reviewedHash(article: Article, id: string) {
  const section = article.sections.find((section) => section.id === id);
  if (!section) throw new Error("CHAPTER_PROGRESS_EVIDENCE_SECTION");
  return digestContent(sectionReviewFingerprint(section, article.visuals));
}

/** Run only for exact admitted artifacts in the completed review/publication transaction. */
export function computeChapterProgressEvidence(source: Bundle, target: Bundle): ChapterProgressEvidence {
  const before = source.products.filter((p) => p.productType === "article"),
    after = target.products.filter((p) => p.productType === "article");
  const old = before[0],
    current = after[0];
  const compatibleSource = source.manifest.schemaVersion === "product-bundle.v3" ? old && compatibleV3Article(old)
    : source.manifest.schemaVersion === "product-bundle.v4" && old?.schemaVersion === "article.v4";
  if (
    !compatibleSource ||
    target.manifest.schemaVersion !== "product-bundle.v5" ||
    before.length !== 1 ||
    after.length !== 1 ||
    !old ||
    !current ||
    current.schemaVersion !== "article.v5" ||
    old.id !== current.id ||
    old.courseId !== current.courseId ||
    !old.chapterId ||
    old.chapterId !== current.chapterId ||
    old.examScope ||
    current.examScope
  )
    throw new Error("CHAPTER_PROGRESS_EVIDENCE_IDENTITY");
  const oldHashes = chapterSectionSemanticHashes(old),
    currentHashes = chapterSectionSemanticHashes(current);
  return chapterProgressEvidenceSchema.parse({
    schema: "chapter-progress-evidence.v1",
    sourceChecksum: source.checksum,
    targetChecksum: target.checksum,
    sections: [...oldHashes]
      .filter(([key, hash]) => currentHashes.get(key) === hash)
      .map(([key, semanticHash]) => ({
        key,
        semanticHash,
        sourceReviewedHash: reviewedHash(old, key),
        targetReviewedHash: reviewedHash(current, key),
      }))
      .sort((a, b) => a.key.localeCompare(b.key)),
  });
}
