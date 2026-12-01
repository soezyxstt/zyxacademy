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
};
async function archive(v: 4 | 5, options: Settings = {}) {
  const { exam, conflictingDiktat, changedCard, readingPinOnCard, stale, articleOnly, forgedGeneration } = options;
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
    .filter((edge) => byId.has(edge.downstreamEntityId))
    .map((edge) => {
      const downstream = byId.get(edge.downstreamEntityId)!;
      return {
        ...edge,
        downstreamVersion: downstream.version,
        downstreamHash: downstream.generationHash,
        ...(edge.upstreamEntityType === "product"
          ? { upstreamVersion: article.version, upstreamHash: article.generationHash }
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
