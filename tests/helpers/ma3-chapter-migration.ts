import { createHash } from "node:crypto";
import { type ChapterSourceSnapshot } from "@/lib/authoring/chapter-migration-preflight";
import {
  computeProductBundleChecksum,
  deterministicProductSerialization as serialize,
  parseProductBundle,
  productEntitySchema,
  type ProductDependency,
} from "@/lib/bundle/product-validator";
import { requiredDocumentBlockTypes, requiredPerIdeaBlockTypes } from "@/lib/materials/article-contract";
const h = (v: unknown) => createHash("sha256").update(serialize(v)).digest("hex");
const raw = (v: unknown) => new TextEncoder().encode(serialize(v));
const sha = (v: Uint8Array) => createHash("sha256").update(v).digest("hex");
const common = {
  courseId: "course",
  chapterId: "ch3",
  version: 1,
  status: "draft",
  schemaVersion: "1.0",
  sourceHash: "a".repeat(64),
  generationHash: "b".repeat(64),
  creatorId: "author",
  ideaLinks: [{ id: "idea", version: 1, semanticHash: "a".repeat(64), weight: 1, role: "primary" }],
  sourceRefs: [{ sourceId: "source", version: 1, checksum: "a".repeat(64), excerptIds: ["excerpt"] }],
};

export function ma3() {
  const article = productEntitySchema.parse({
    ...common,
    id: "a",
    productType: "article",
    schemaVersion: "article.v3",
    title: "Turunan",
    slug: "turunan",
    blocks: [...requiredDocumentBlockTypes, ...requiredPerIdeaBlockTypes].map((blockType, orderIndex) => ({
      id: blockType,
      blockType,
      orderIndex,
      content: "Grafik menghubungkan perubahan posisi dengan laju sesaat melalui kemiringan garis singgung.",
    })),
  });
  const diktat = productEntitySchema.parse({
    ...common,
    id: "d",
    productType: "diktat",
    schemaVersion: "diktat.v3",
    title: "Diktat Turunan",
    contentMarkdown: "Bacaan cetak lama.",
    sourceArticleId: "a",
    sourceArticleVersion: 1,
    sourceArticleHash: article.generationHash,
  });
  const cards = Array.from({ length: 14 }, (_, i) =>
    productEntitySchema.parse({
      ...common,
      id: `card-${i}`,
      productType: "flashcard",
      setId: "set",
      front: `Soal ${i}`,
      back: `Jawab ${i}`,
      atomic: true,
    }),
  );
  const set = productEntitySchema.parse({
    ...common,
    id: "set",
    productType: "flashcard_set",
    title: "Turunan",
    cards: cards.map((c) => c.id),
  });
  const products = [article, diktat, set, ...cards];
  const pair: ProductDependency = {
    id: "a-to-d",
    upstreamEntityType: "product",
    upstreamEntityId: "a",
    upstreamVersion: 1,
    upstreamHash: article.generationHash,
    downstreamEntityType: "diktat",
    downstreamEntityId: "d",
    downstreamVersion: 1,
    downstreamHash: diktat.generationHash,
    freshness: "UP_TO_DATE",
  };
  const deps: ProductDependency[] = [
    pair,
    ...[set, ...cards].map((p) => ({
      ...pair,
      id: `idea-to-${p.id}`,
      upstreamEntityType: "idea" as const,
      upstreamEntityId: "idea",
      upstreamHash: "a".repeat(64),
      downstreamEntityType: p.productType,
      downstreamEntityId: p.id,
      downstreamHash: p.generationHash,
    })),
  ];
  const files = new Map([
    ["products.json", raw(products)],
    ["dependencies.json", raw(deps)],
  ]);
  const manifest = {
    bundleId: "ma3",
    bundleType: "product" as const,
    schemaVersion: "product-bundle.v3" as const,
    courseId: "course",
    creatorId: "author",
    createdAt: "2026-11-01T00:00:00.000Z",
    conflicts: [],
    entityFiles: [
      {
        path: "products.json",
        entityType: "products" as const,
        checksum: sha(files.get("products.json")!),
        stableIds: products.map((p) => p.id),
      },
      {
        path: "dependencies.json",
        entityType: "dependencies" as const,
        checksum: sha(files.get("dependencies.json")!),
        stableIds: deps.map((d) => d.id),
      },
    ],
  };
  files.set("manifest.json", raw({ ...manifest, bundleChecksum: computeProductBundleChecksum(manifest, files) }));
  const admitted = parseProductBundle(files);
  if (!admitted.success) throw new Error(JSON.stringify(admitted.issues));
  const { data: b } = admitted;
  const canonical = {
    mataKuliahId: "canon",
    babId: "ch3",
    version: 1,
    status: "published",
    sourceHash: common.sourceHash,
    generationHash: common.generationHash,
    examScope: null,
  };
  const s: ChapterSourceSnapshot = {
    importId: "live",
    rootId: "live",
    checksum: b.checksum,
    courseId: "canon",
    chapterId: "ch3",
    publicationHash: h({ bundleChecksum: b.checksum, productIds: products.map((p) => p.id + ":1").sort() }),
    publishedOwners: ["live"],
    openDrafts: ["existing-draft"],
    article: { ...canonical, id: "a", slug: "turunan-v1" },
    diktat: { ...canonical, id: "d", fileKey: "exact-pdf-old" },
    items: [
      ...b.products.map((p) => ({
        entityType: p.productType,
        entityId: p.id,
        entityVersion: p.version,
        entityHash: h(p),
        status: "published",
      })),
      ...b.dependencies.map((e) => ({
        entityType: "dependency",
        entityId: e.id,
        entityVersion: e.downstreamVersion,
        entityHash: h(e),
        status: "published",
      })),
    ],
    history: [
      { entityType: "article", entityId: "a", entityVersion: 1 },
      { entityType: "article", entityId: "a", entityVersion: 8 },
      { entityType: "diktat", entityId: "d", entityVersion: 1 },
    ],
    outgoing: [...deps],
    incoming: [{ ...pair, owner: "live" }],
  };
  return { b, s };
}
