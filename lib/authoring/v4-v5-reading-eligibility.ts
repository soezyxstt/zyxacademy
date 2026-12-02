import { createHash } from "node:crypto";
import { validateProductBundleAdmission } from "@/lib/bundle/product-admission";
import {
  deterministicProductSerialization as serialize,
  type ProductBundleValidation,
  type ProductEntity,
} from "@/lib/bundle/product-validator";
import { isV5Learning } from "@/lib/materials/article-v5";
import { readExamProductScope, sameExamProductScope } from "@/lib/materials/exam-product-scope";

type Bundle = Extract<ProductBundleValidation, { success: true }>["data"];
type Reading = Extract<ProductEntity, { productType: "article" | "diktat" }>;
const sha = (value: unknown) => createHash("sha256").update(serialize(value)).digest("hex");
const HEX = /^[a-f0-9]{64}$/;

function requireEvidence(condition: unknown, code: string): asserts condition {
  if (!condition) throw new Error(`V4_V5_READING_${code}`);
}

async function admit(bytes: Uint8Array, expected: string, side: "SOURCE" | "CANDIDATE") {
  requireEvidence(HEX.test(expected), "EXACT_CHECKSUM_REQUIRED");
  const result = await validateProductBundleAdmission(bytes);
  requireEvidence(result.success, side + "_NOT_ADMITTED");
  requireEvidence(result.data.checksum === expected, side + "_CHECKSUM");
  return result.data;
}

function pair(bundle: Bundle, articleSchema: "article.v4" | "article.v5") {
  requireEvidence(new Set(bundle.products.map((p) => p.id)).size === bundle.products.length, "DUPLICATE_LOGICAL_ID");
  const articles = bundle.products.filter((p) => p.productType === "article");
  const diktats = bundle.products.filter((p) => p.productType === "diktat");
  requireEvidence(articles.length === 1 && diktats.length === 1, "ONE_PAIR_REQUIRED");
  const [article] = articles,
    [diktat] = diktats;
  requireEvidence(article.schemaVersion === articleSchema && diktat.schemaVersion === "diktat.v4", "ENTITY_PROFILE");
  requireEvidence(
    diktat.sourceArticleId === article.id &&
      diktat.sourceArticleVersion === article.version &&
      diktat.sourceArticleHash === article.generationHash,
    "PAIR_BINDING",
  );
  const retained = bundle.products.filter((p) => p.id !== article.id && p.id !== diktat.id);
  requireEvidence(
    retained.every((p) => p.productType === "flashcard" || p.productType === "flashcard_set"),
    "UNSUPPORTED_PRODUCT",
  );
  return { article, diktat, retained };
}

function allChapterIds(bundle: Bundle) {
  requireEvidence(
    bundle.products.every((p) => p.courseId === bundle.manifest.courseId),
    "ARTIFACT_COURSE",
  );
  return new Set(bundle.products.flatMap((p) => ("chapterId" in p && p.chapterId ? [p.chapterId] : [])));
}

function matchReading(original: Reading, next: Reading) {
  requireEvidence(
    original.id === next.id && original.productType === next.productType && original.courseId === next.courseId,
    "READING_IDENTITY",
  );
  requireEvidence(next.version > original.version && Number.isSafeInteger(next.version), "VERSION_NOT_ADVANCED");
  const { generationHash, ...currentAuthored } = next;
  requireEvidence(
    sha(currentAuthored) === generationHash && generationHash !== original.generationHash,
    "CANDIDATE_GENERATION_HASH",
  );
  requireEvidence(
    serialize([
      original.creatorId,
      original.curatorId,
      original.ideaLinks,
      original.sourceRefs,
      original.sourceHash,
    ]) === serialize([next.creatorId, next.curatorId, next.ideaLinks, next.sourceRefs, next.sourceHash]),
    "READING_PROVENANCE",
  );
}

function pins(b: Bundle, { article, diktat, retained }: ReturnType<typeof pair>) {
  const docs = new Set([article.id, diktat.id]),
    kept = new Set(retained.map((p) => p.id));
  requireEvidence(
    b.dependencies.every((edge) => edge.freshness === "UP_TO_DATE"),
    "STALE_PIN",
  );
  const incoming = b.dependencies.filter(
    (edge) => edge.upstreamEntityType === "product" && docs.has(edge.upstreamEntityId),
  );
  requireEvidence(
    incoming.length === 1 &&
      incoming[0].upstreamEntityId === article.id &&
      incoming[0].upstreamVersion === article.version &&
      incoming[0].upstreamHash === article.generationHash &&
      incoming[0].downstreamEntityType === "diktat" &&
      incoming[0].downstreamEntityId === diktat.id &&
      incoming[0].downstreamVersion === diktat.version &&
      incoming[0].downstreamHash === diktat.generationHash,
    "PAIR_REBIND_REQUIRED",
  );
  const readingEdges = b.dependencies.filter((edge) => docs.has(edge.downstreamEntityId) && edge !== incoming[0]);
  for (const doc of [article, diktat]) {
    const edges = readingEdges.filter((edge) => edge.downstreamEntityId === doc.id);
    const ideaMatches = (edge: (typeof edges)[number], link: (typeof doc.ideaLinks)[number]) =>
      edge.upstreamEntityType === "idea" &&
      edge.upstreamEntityId === link.id &&
      edge.upstreamVersion === link.version &&
      edge.upstreamHash === link.semanticHash;
    const sourceMatches = (edge: (typeof edges)[number], ref: (typeof doc.sourceRefs)[number]) =>
      edge.upstreamEntityType === "source_material" &&
      edge.upstreamEntityId === ref.sourceId &&
      edge.upstreamVersion === ref.version &&
      edge.upstreamHash === ref.checksum;
    requireEvidence(
      doc.ideaLinks.every((link) => edges.some((edge) => ideaMatches(edge, link))),
      "DECLARED_IDEA_PIN_MISSING",
    );
    requireEvidence(
      doc.sourceRefs.every((ref) => edges.some((edge) => sourceMatches(edge, ref))),
      "DECLARED_SOURCE_PIN_MISSING",
    );
    // A chunk must be an explicitly declared excerpt of exactly one pinned
    // source at that version. Only live provenance can verify its own hash.
    const chunkInScope = (edge: (typeof edges)[number]) =>
      edge.upstreamEntityType === "source_chunk" &&
      doc.sourceRefs.filter(
        (ref) => ref.version === edge.upstreamVersion && ref.excerptIds.includes(edge.upstreamEntityId),
      ).length === 1;
    requireEvidence(
      edges.every(
        (edge) =>
          doc.ideaLinks.some((link) => ideaMatches(edge, link)) ||
          doc.sourceRefs.some((ref) => sourceMatches(edge, ref)) ||
          chunkInScope(edge),
      ),
      "UNDECLARED_READING_PIN",
    );
  }
  return {
    retained: b.dependencies
      .filter((edge) => kept.has(edge.downstreamEntityId))
      .map(sha)
      .sort(),
    reading: readingEdges
      .map((edge) =>
        sha([
          edge.upstreamEntityType,
          edge.upstreamEntityId,
          edge.upstreamVersion,
          edge.upstreamHash,
          edge.downstreamEntityType,
          edge.downstreamEntityId,
        ]),
      )
      .sort(),
  };
}

/**
 * Pure archive eligibility for staging review. There is no route, connector, DB,
 * publication, alias, or progress writer. Exact DB lineage and live pins are a
 * separate check; these results can never authorize a release.
 */
export async function inspectV4V5ReadingEligibility(input: {
  sourceZip: Uint8Array;
  expectedSourceChecksum: string;
  candidateZip: Uint8Array;
  expectedCandidateChecksum: string;
}) {
  const [source, candidate] = await Promise.all([
    admit(input.sourceZip, input.expectedSourceChecksum, "SOURCE"),
    admit(input.candidateZip, input.expectedCandidateChecksum, "CANDIDATE"),
  ]);
  requireEvidence(
    source.manifest.schemaVersion === "product-bundle.v4" &&
      candidate.manifest.schemaVersion === "product-bundle.v5" &&
      isV5Learning(candidate.products),
    "ENVELOPE_PROFILE",
  );
  requireEvidence(source.manifest.courseId === candidate.manifest.courseId, "COURSE_CHANGED");
  const previous = pair(source, "article.v4"),
    next = pair(candidate, "article.v5");
  const oldExam = readExamProductScope(source.products, source.manifest.schemaVersion);
  const newExam = readExamProductScope(candidate.products, candidate.manifest.schemaVersion);
  const oldChapters = allChapterIds(source),
    newChapters = allChapterIds(candidate);
  let scope:
    | { kind: "exam-summary"; exam: "uts" | "uas"; chapterIds: string[] }
    | { kind: "chapter"; chapterId: string };
  if (oldExam || newExam) {
    requireEvidence(
      oldExam &&
        newExam &&
        sameExamProductScope(oldExam, newExam) &&
        !oldChapters.size &&
        !newChapters.size &&
        !previous.retained.length &&
        !next.retained.length,
      "EXAM_SCOPE_CHANGED",
    );
    scope = { kind: "exam-summary", exam: oldExam.exam, chapterIds: [...oldExam.chapterIds] };
  } else {
    const chapterId = previous.article.chapterId;
    requireEvidence(
      chapterId &&
        oldChapters.size === 1 &&
        newChapters.size === 1 &&
        next.article.chapterId === chapterId &&
        previous.diktat.chapterId === chapterId &&
        next.diktat.chapterId === chapterId,
      "CHAPTER_SCOPE_CHANGED",
    );
    scope = { kind: "chapter", chapterId };
  }
  matchReading(previous.article, next.article);
  matchReading(previous.diktat, next.diktat);
  requireEvidence(
    previous.article.slug === next.article.slug &&
      previous.article.sections.every((section) =>
        next.article.sections.some(
          (dest) =>
            dest.id === section.id &&
            dest.slug === section.slug &&
            dest.learningSectionId === section.learningSectionId,
        ),
      ),
    "READER_KEY_CHANGED",
  );
  requireEvidence(
    serialize(previous.retained.map(sha).sort()) === serialize(next.retained.map(sha).sort()),
    "RETAINED_PRODUCTS_CHANGED",
  );
  const oldPins = pins(source, previous),
    nextPins = pins(candidate, next);
  requireEvidence(serialize(oldPins) === serialize(nextPins), "PROTECTED_PINS_CHANGED");

  const proof = {
    schema: "v4-v5-reading-archive-eligibility.v1",
    courseId: source.manifest.courseId,
    scope,
    sourceChecksum: source.checksum,
    candidateChecksum: candidate.checksum,
    article: { id: previous.article.id, source: previous.article.version, candidate: next.article.version },
    diktat: { id: previous.diktat.id, source: previous.diktat.version, candidate: next.diktat.version },
    retainedProducts: previous.retained.length,
    retainedPins: oldPins.retained.length,
    releaseAuthorized: false as const,
  };
  return { ...proof, evidenceHash: sha(proof) };
}
