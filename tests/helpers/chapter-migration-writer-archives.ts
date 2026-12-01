import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { zipSync } from "fflate";
import { buildProductDraft } from "@/lib/authoring/product-draft-builder";
import {
  computeProductBundleChecksum,
  deterministicProductSerialization as serialize,
  productEntitySchema,
  type ProductEntity,
  type ProductDependency,
  type ProductBundleManifest,
  parseProductBundle,
} from "@/lib/bundle/product-validator";
import { requiredDocumentBlockTypes, requiredPerIdeaBlockTypes } from "@/lib/materials/article-contract";
import { buildLocalVerificationFixture } from "../../scripts/authoring/local-verification-fixture";

const h = (v: unknown) => createHash("sha256").update(serialize(v)).digest("hex");
const bytes = (v: unknown) => new TextEncoder().encode(serialize(v));
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const rehash = <T extends ProductEntity>(p: T): T => {
  const { generationHash: _skip, ...rest } = p;
  return { ...p, generationHash: h(rest) };
};
function archive(manifest: ProductBundleManifest, items: ProductEntity[], deps: ProductDependency[]) {
  const files = new Map<string, Uint8Array>([
    ["products.json", bytes(items)],
    ["dependencies.json", bytes(deps)],
  ]);
  const m = {
    ...manifest,
    entityFiles: [
      {
        path: "products.json",
        entityType: "products" as const,
        checksum: sha(files.get("products.json")!),
        stableIds: items.map((p) => p.id),
      },
      {
        path: "dependencies.json",
        entityType: "dependencies" as const,
        checksum: sha(files.get("dependencies.json")!),
        stableIds: deps.map((e) => e.id),
      },
    ],
  };
  files.set("manifest.json", bytes({ ...m, bundleChecksum: computeProductBundleChecksum(m, files) }));
  const b = parseProductBundle(files);
  if (!b.success) throw new Error("TEST_ARCHIVE_REJECTED:" + JSON.stringify(b.issues));
  return { bytes: zipSync(Object.fromEntries(files)), bundle: b.data };
}
export function chapterMigrationArchives({ structuredLegacy = false, nineArticlePins = false } = {}) {
  const original = buildLocalVerificationFixture().bundle.products.find((p) => p.productType === "article")!;
  const draft = JSON.parse(
    readFileSync(new URL("../fixtures/authoring/article-v5-mixed.json", import.meta.url), "utf8"),
  );
  const result = buildProductDraft(draft, {
    bundleId: "fixture-chapter-next",
    courseId: original.courseId,
    chapterId: original.chapterId,
    creatorId: original.creatorId,
    createdAt: "2026-11-25T12:00:00Z",
    ideas: original.ideaLinks.map(({ id, version, semanticHash }) => ({ id, version, semanticHash })),
    sources: original.sourceRefs,
  });
  if (!result.success) throw Error("TEST_DRAFT_INVALID:" + JSON.stringify(result.issues));
  const rawA = result.bundle.products.find((p) => p.productType === "article")!,
    rawD = result.bundle.products.find((p) => p.productType === "diktat")!;
  const nextA = rehash({ ...rawA, version: 2 });
  const nextD = rehash({ ...rawD, version: 2, sourceArticleVersion: 2, sourceArticleHash: nextA.generationHash });
  const oldA = rehash(
    productEntitySchema.parse({
      ...rawA,
      sections: structuredLegacy ? nextA.sections.map((section) => ({
        ...section,
        blocks: section.blocks.filter((block) => block.blockType !== "guided_investigation").map(({parts: _parts, ...block}) => block),
      })) : [],
      visuals: structuredLegacy ? nextA.visuals : [],
      schemaVersion: "article.v3",
      blocks: structuredLegacy ? [] : [...requiredDocumentBlockTypes, ...requiredPerIdeaBlockTypes].map((blockType, orderIndex) => ({
        id: blockType,
        blockType,
        orderIndex,
        content: "Limit menilai nilai yang didekati fungsi, bukan hanya nilai tepat di titik tersebut.",
      })),
    }),
  );
  const oldD = rehash(
    productEntitySchema.parse({
      ...rawD,
      units: undefined,
      schemaVersion: "diktat.v3",
      sourceArticleVersion: 1,
      sourceArticleHash: oldA.generationHash,
      contentMarkdown: "Naskah historis limit.",
    }),
  );
  const links = {
    courseId: rawA.courseId,
    chapterId: rawA.chapterId,
    creatorId: rawA.creatorId,
    version: 1,
    status: "draft",
    sourceRefs: rawA.sourceRefs,
    ideaLinks: rawA.ideaLinks,
    sourceHash: rawA.sourceHash,
    generationHash: "1".repeat(64),
  };
  const cards = Array.from({ length: nineArticlePins ? 9 : 14 }, (_, i) =>
    rehash(
      productEntitySchema.parse({
        ...links,
        productType: "flashcard",
        schemaVersion: "flashcard.v1",
        id: "fc-" + i,
        setId: "set",
        atomic: true,
        front: "Konsep " + i,
        back: "Makna " + i,
      }),
    ),
  );
  const set = rehash(
    productEntitySchema.parse({
      ...links,
      ...(nineArticlePins ? { curatorId:"$APPROVING_REVIEWER" } : {}),
      productType: "flashcard_set",
      schemaVersion: "flashcard_set.v1",
      id: "set",
      title: "Ringkasan",
      cards: cards.map((c) => c.id),
    }),
  );
  const retained = [set, ...cards];
  const cardEdges = retained.flatMap((p) =>
    p.ideaLinks.map((l) => ({
      id: "pin-" + p.id + "-" + l.id,
      upstreamEntityType: "idea" as const,
      upstreamEntityId: l.id,
      upstreamVersion: l.version,
      upstreamHash: l.semanticHash,
      downstreamEntityType: p.productType,
      downstreamEntityId: p.id,
      downstreamVersion: p.version,
      downstreamHash: p.generationHash,
      freshness: "UP_TO_DATE" as const,
    })),
  );
  const pins = (a: ProductEntity, d: ProductEntity) =>
    result.bundle.dependencies.map((e) => {
      const dst = e.downstreamEntityId === a.id ? a : d;
      return {
        ...e,
        downstreamVersion: dst.version,
        downstreamHash: dst.generationHash,
        ...(e.upstreamEntityType === "product" ? { upstreamVersion: a.version, upstreamHash: a.generationHash } : {}),
      };
    });
  const cardArticlePins = (a: ProductEntity): ProductDependency[] => !nineArticlePins ? [] : [set,...cards].map(c => ({
    id: "article-pin-" + c.id, upstreamEntityType: "product", upstreamEntityId: a.id, upstreamVersion: a.version,
    upstreamHash: a.generationHash, downstreamEntityType: c.productType, downstreamEntityId: c.id,
    downstreamVersion: c.version, downstreamHash: c.generationHash, freshness: "UP_TO_DATE",
  }));
  return {
    old: archive(
      { ...result.bundle.manifest, schemaVersion: "product-bundle.v3", bundleId: "fixture-chapter-live" },
      [oldA, oldD, ...retained],
      [...pins(oldA, oldD), ...cardEdges, ...cardArticlePins(oldA)],
    ),
    next: archive(result.bundle.manifest, [nextA, nextD, ...retained], [...pins(nextA, nextD), ...cardEdges, ...cardArticlePins(nextA)]),
  };
}
