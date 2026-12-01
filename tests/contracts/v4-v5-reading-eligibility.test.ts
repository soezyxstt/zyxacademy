import { createHash } from "node:crypto";
import { expect, test } from "bun:test";
import { zipSync } from "fflate";
import { inspectV4V5ReadingEligibility } from "@/lib/authoring/v4-v5-reading-eligibility";
import { validateProductBundleAdmission } from "@/lib/bundle/product-admission";
import {
  computeProductBundleChecksum,
  deterministicProductSerialization as serialize,
} from "@/lib/bundle/product-validator";
import type { ExamProductScope } from "@/lib/materials/exam-product-scope";
import { buildLocalVerificationFixture } from "../../scripts/authoring/local-verification-fixture";
import { chapterMigrationArchives } from "../helpers/chapter-migration-writer-archives";

const candidate = chapterMigrationArchives().next.bundle;
const earlier = buildLocalVerificationFixture().bundle;
const plainArticle = candidate.products.find((p) => p.productType === "article")!;
const plainDiktat = candidate.products.find((p) => p.productType === "diktat")!;
const oldDiktat = earlier.products.find((p) => p.productType === "diktat")!;
const encode = (v: unknown) => new TextEncoder().encode(serialize(v));
const sha = (v: Uint8Array) => createHash("sha256").update(v).digest("hex");
function rehash<T extends { generationHash: string }>(p: T): T {
  const { generationHash: _drop, ...content } = p;
  return { ...p, generationHash: sha(encode(content)) };
}
type Settings = {
  exam?: ExamProductScope;
  conflictingDiktat?: ExamProductScope;
  changedCard?: boolean;
  readingPinOnCard?: boolean;
  stale?: boolean;
  articleOnly?: boolean;
  forgedGeneration?: boolean;
  pinMutation?:
    | "missing-idea"
    | "forged-idea"
    | "missing-source"
    | "forged-source"
    | "foreign-chunk"
    | "declared-chunk";
};
async function archive(v: 4 | 5, options: Settings = {}) {
  const { exam, conflictingDiktat, changedCard, readingPinOnCard, stale, articleOnly, forgedGeneration, pinMutation } =
    options;
  const entityVersion = v === 4 || stale ? 1 : 2;
  const article = rehash({
    ...plainArticle,
    schemaVersion: `article.v${v}`,
    version: entityVersion,
    ...(exam ? { chapterId: undefined, examScope: exam } : {}),
    sections: plainArticle.sections.map((section) => ({
      ...section,
      blocks: section.blocks.filter((block) => v === 5 || block.blockType !== "guided_investigation"),
    })),
  });
  if (forgedGeneration) article.generationHash = "3".repeat(64);
  const diktat = rehash({
    ...plainDiktat,
    version: entityVersion,
    sourceArticleVersion: article.version,
    sourceArticleHash: article.generationHash,
    ...(exam ? { chapterId: undefined, examScope: conflictingDiktat ?? exam } : {}),
    ...(v === 4 ? { units: oldDiktat.units, contentMarkdown: oldDiktat.contentMarkdown } : {}),
  });
  const retained = exam
    ? []
    : candidate.products
        .filter((p) => p.productType === "flashcard" || p.productType === "flashcard_set")
        .map((p) =>
          p.productType === "flashcard" && p.id === "fc-0" && changedCard
            ? rehash({ ...p, front: "Pertanyaan berbeda" })
            : p,
        );
  const products = [article, ...(!articleOnly ? [diktat] : []), ...retained];
  const byId = new Map(products.map((p) => [p.id, p]));
  const dependencies = candidate.dependencies
    .filter(
      (edge) =>
        byId.has(edge.downstreamEntityId) &&
        !(
          edge.downstreamEntityId === article.id &&
          ((pinMutation === "missing-idea" && edge.upstreamEntityType === "idea") ||
            (pinMutation === "missing-source" && edge.upstreamEntityType === "source_material"))
        ),
    )
    .map((edge) => {
      const downstream = byId.get(edge.downstreamEntityId)!;
      return {
        ...edge,
        downstreamVersion: downstream.version,
        downstreamHash: downstream.generationHash,
        ...(edge.upstreamEntityType === "product"
          ? { upstreamVersion: article.version, upstreamHash: article.generationHash }
          : {}),
        ...(downstream.id === article.id &&
        ((pinMutation === "forged-idea" && edge.upstreamEntityType === "idea") ||
          (pinMutation === "forged-source" && edge.upstreamEntityType === "source_material"))
          ? { upstreamHash: "c".repeat(64) }
          : {}),
        ...(readingPinOnCard && downstream.id === "fc-0"
          ? {
              upstreamEntityType: "product" as const,
              upstreamEntityId: article.id,
              upstreamVersion: article.version,
              upstreamHash: article.generationHash,
            }
          : {}),
      };
    });
  if (pinMutation === "foreign-chunk" || pinMutation === "declared-chunk") {
    const ref = article.sourceRefs[0];
    dependencies.push({
      id: "test-chunk-witness",
      upstreamEntityType: "source_chunk",
      upstreamEntityId: pinMutation === "declared-chunk" ? ref.excerptIds[0] : "foreign-chunk",
      upstreamVersion: ref.version,
      upstreamHash: "a".repeat(64),
      downstreamEntityType: "article",
      downstreamEntityId: article.id,
      downstreamVersion: article.version,
      downstreamHash: article.generationHash,
      freshness: "UP_TO_DATE",
    });
  }
  const files = new Map([
    ["products.json", encode(products)],
    ["dependencies.json", encode(dependencies)],
  ]);
  const manifest = {
    ...candidate.manifest,
    bundleId: `eligibility-proof-v${v}`,
    schemaVersion: `product-bundle.v${v}` as const,
    entityFiles: candidate.manifest.entityFiles.map((file) => ({
      ...file,
      checksum: sha(files.get(file.path)!),
      stableIds: file.entityType === "products" ? products.map((p) => p.id) : dependencies.map((edge) => edge.id),
    })),
  };
  const checksum = computeProductBundleChecksum(manifest, files);
  files.set("manifest.json", encode({ ...manifest, bundleChecksum: checksum }));
  const bytes = zipSync(Object.fromEntries(files));
  return { bytes, checksum, result: await validateProductBundleAdmission(bytes) };
}
const inspect = (a: Awaited<ReturnType<typeof archive>>, b: Awaited<ReturnType<typeof archive>>) =>
  inspectV4V5ReadingEligibility({
    sourceZip: a.bytes,
    expectedSourceChecksum: a.checksum,
    candidateZip: b.bytes,
    expectedCandidateChecksum: b.checksum,
  });

test("genuine single chapter archives retain exact 14 cards, one set, and 15 pins, but cannot authorize release", async () => {
  const [old, next] = await Promise.all([archive(4), archive(5)]);
  expect(old.result.success && next.result.success).toBeTrue();
  expect(await inspect(old, next)).toMatchObject({
    scope: { kind: "chapter", chapterId: "chapter-limit" },
    courseId: "kalkulus-1",
    article: { id: plainArticle.id, source: 1, candidate: 2 },
    diktat: { id: plainDiktat.id, source: 1, candidate: 2 },
    sourceChecksum: old.checksum,
    candidateChecksum: next.checksum,
    retainedProducts: 15,
    retainedPins: 15,
    releaseAuthorized: false,
  });
  expect(await inspect(old, next)).toEqual(await inspect(old, next));
  await expect(inspect({ ...old, checksum: "0".repeat(64) }, next)).rejects.toThrow("SOURCE_CHECKSUM");
  await expect(inspect(old, old)).rejects.toThrow("ENVELOPE_PROFILE");
  const [different, pinned, stale] = await Promise.all([
    archive(5, { changedCard: true }),
    archive(4, { readingPinOnCard: true }),
    archive(5, { stale: true }),
  ]);
  expect(different.result.success && pinned.result.success && stale.result.success).toBeTrue();
  await expect(inspect(old, different)).rejects.toThrow("RETAINED_PRODUCTS_CHANGED");
  await expect(inspect(pinned, next)).rejects.toThrow("PAIR_REBIND_REQUIRED");
  await expect(inspect(old, stale)).rejects.toThrow("VERSION_NOT_ADVANCED");
  const forged = await archive(5, { forgedGeneration: true });
  expect(forged.result.success).toBeTrue();
  await expect(inspect(old, forged)).rejects.toThrow("CANDIDATE_GENERATION_HASH");
});

test("exam-summary eligibility is explicit, exact and independent of chapter eligibility", async () => {
  const exam = { exam: "uas", chapterIds: ["chapter-limit", "chapter-other"] } satisfies ExamProductScope;
  const reordered = { ...exam, chapterIds: [...exam.chapterIds].reverse() };
  const [old, next, order, wrongExam, mixed, mismatched] = await Promise.all([
    archive(4, { exam }),
    archive(5, { exam }),
    archive(5, { exam: reordered }),
    archive(5, { exam: { ...exam, exam: "uts" } }),
    archive(5),
    archive(5, { exam, conflictingDiktat: reordered }),
  ]);
  expect(old.result.success && next.result.success && order.result.success && wrongExam.result.success).toBeTrue();
  expect(await inspect(old, next)).toMatchObject({
    scope: { kind: "exam-summary", exam: "uas", chapterIds: exam.chapterIds },
    retainedProducts: 0,
    retainedPins: 0,
    releaseAuthorized: false,
  });
  await expect(inspect(old, order)).rejects.toThrow("EXAM_SCOPE_CHANGED");
  await expect(inspect(old, wrongExam)).rejects.toThrow("EXAM_SCOPE_CHANGED");
  await expect(inspect(old, mixed)).rejects.toThrow("EXAM_SCOPE_CHANGED");
  expect(mismatched.result).toMatchObject({
    success: false,
    issues: [expect.objectContaining({ code: "PRODUCT_EXAM_SCOPE_INVALID" })],
  });
  await expect(inspect(old, mismatched)).rejects.toThrow("CANDIDATE_NOT_ADMITTED");
  // The Fisika UTS/UAS inventory uses Article-only origins with separately
  // published Diktats. Never splice their frozen archives into a fake pair.
  const splitRoot = await archive(4, { exam, articleOnly: true });
  expect(splitRoot.result.success).toBeTrue();
  await expect(inspect(splitRoot, next)).rejects.toThrow("ONE_PAIR_REQUIRED");
});

test("equally broken archives cannot attest their own missing, forged, or out-of-scope provenance pins", async () => {
  for (const [pinMutation, code] of [
    ["missing-idea", "DECLARED_IDEA_PIN_MISSING"],
    ["forged-idea", "DECLARED_IDEA_PIN_MISSING"],
    ["missing-source", "DECLARED_SOURCE_PIN_MISSING"],
    ["forged-source", "DECLARED_SOURCE_PIN_MISSING"],
    ["foreign-chunk", "UNDECLARED_READING_PIN"],
  ] as const) {
    const [old, next] = await Promise.all([archive(4, { pinMutation }), archive(5, { pinMutation })]);
    expect(old.result.success && next.result.success).toBeTrue();
    await expect(inspect(old, next)).rejects.toThrow(code);
  }
  const [old, next] = await Promise.all([
    archive(4, { pinMutation: "declared-chunk" }),
    archive(5, { pinMutation: "declared-chunk" }),
  ]);
  expect(old.result.success && next.result.success).toBeTrue();
  expect(await inspect(old, next)).toMatchObject({ releaseAuthorized: false });
});
