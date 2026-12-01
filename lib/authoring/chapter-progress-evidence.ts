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
    sections: z.array(z.object({ key: z.string().min(1), semanticHash: digest }).strict()).max(256),
  })
  .strict();
export type ChapterProgressEvidence = z.infer<typeof chapterProgressEvidenceSchema>;

export function chapterSectionSemanticHashes(a: Article) {
  const result = new Map<string, string>();
  for (const s of a.sections) {
    // Reviewed snapshot includes the exact section, authored math/answers and
    // all of its own visual references. A visual elsewhere must not alter credit.
    const fingerprint = sectionReviewFingerprint(s, a.visuals);
    const payload = serialize({
      fingerprint,
      ideaLinks: a.ideaLinks,
      sourceRefs: a.sourceRefs,
    });
    // Never assume bytes from a mutable external embed or an unbound markdown
    // image are unchanged. This intentionally favors false negatives.
    if (!/https?:|!\[|<\s*(?:img|iframe)\b/i.test(fingerprint)) {
      result.set(s.id, createHash("sha256").update(payload).digest("hex"));
    }
  }
  return result;
}

/** Run only for exact admitted artifacts in the completed review/publication transaction. */
export function computeChapterProgressEvidence(source: Bundle, target: Bundle): ChapterProgressEvidence {
  const before = source.products.filter((p) => p.productType === "article"),
    after = target.products.filter((p) => p.productType === "article");
  const old = before[0],
    current = after[0];
  if (
    source.manifest.schemaVersion !== "product-bundle.v3" ||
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
      .map(([key, semanticHash]) => ({ key, semanticHash }))
      .sort((a, b) => a.key.localeCompare(b.key)),
  });
}
