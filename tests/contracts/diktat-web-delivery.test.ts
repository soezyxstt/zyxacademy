import { afterAll, beforeEach, describe, expect, test, mock, spyOn } from "bun:test";
import { eq } from "drizzle-orm";
import * as schema from "@/db/schema";
import { createPostgresTestDb } from "../helpers/postgres";
import { productEntityHash } from "@/lib/bundle/product-bundle-v2";
import type { ProductEntity } from "@/lib/bundle/product-validator";
import { LEARNING_UI_DIKTAT_CANONICAL, LEARNING_UI_DIKTAT_SOURCE } from "@/app/visual-fixtures/learning-ui/fixture-data";

const { client, testDb } = await createPostgresTestDb();
mock.module("@/db", () => ({ db: testDb }));
mock.module("@/lib/db", () => ({ db: testDb }));
const worker = await import("@/lib/bundle/product-staged-worker");
type Bundle = Awaited<ReturnType<typeof worker.readProductBundleForDiktat>>;
const product: Extract<ProductEntity, { productType: "diktat" }> = {
  ...LEARNING_UI_DIKTAT_SOURCE, productType: "diktat", title: "Diktat", courseId: "learning-ui-legacy",
  status: "published", creatorId: "diktat-reader-author",
  ideaLinks: [{ id: "learning-ui-idea", version: 1, semanticHash: "e".repeat(64), weight: 1, role: "primary" }],
  sourceRefs: [{ sourceId: "learning-ui-source", version: 1, checksum: "f".repeat(64), excerptIds: ["learning-ui-excerpt"] }],
};
const entityHash = productEntityHash(product);
const baseBundle: Bundle = {
  manifest: {
    bundleId: "diktat-web-bundle", bundleType: "product", schemaVersion: "product-bundle.v4", courseId: "learning-ui-legacy",
    creatorId: "diktat-reader-author", createdAt: "2026-11-28T00:00:00.000Z", bundleChecksum: "c".repeat(64), conflicts: [],
    entityFiles: [
      { path: "products.jsonl", entityType: "products", checksum: "c".repeat(64), stableIds: [product.id] },
      { path: "dependencies.jsonl", entityType: "dependencies", checksum: "c".repeat(64), stableIds: [] },
    ],
  },
  products: [product], dependencies: [], files: new Map(), checksum: "c".repeat(64), publicationBlocked: false, issues: [],
};
let bundle = baseBundle;
let archiveReads = 0;
const read = spyOn(worker, "readProductBundleForDiktat").mockImplementation(async () => { archiveReads++; return bundle; });
const { getCanonicalPublishedTextProduct } = await import("@/lib/articles/structured-repository");

await testDb.insert(schema.user).values({ id: "diktat-reader-author", email: "diktat-reader@example.test", name: "Author" });
await testDb.insert(schema.pengguna).values({ id: "diktat-reader-author", status: "active" });
await testDb.insert(schema.courses).values({ id: "learning-ui-legacy", title: "Fisika", category: "Fisika" });
await testDb.insert(schema.mataKuliah).values([
  { id: "learning-ui-course", legacyCourseId: "learning-ui-legacy", code: "DWT", title: "Fisika", status: "active" },
  { id: "learning-ui-other", code: "DWO", title: "Other", status: "active" },
]);
await testDb.insert(schema.diktatMateri).values({ ...LEARNING_UI_DIKTAT_CANONICAL, title: "Diktat", status: "published", creatorId: "diktat-reader-author", fileKey: "canonical.pdf" });
await testDb.insert(schema.imporBundle).values({ id: "diktat-web-import", bundleId: "diktat-web-bundle", checksum: "c".repeat(64), bundleType: "product", courseId: "learning-ui-legacy", sourceUriOrKey: "test.zip", version: 4, status: "published", validationReport: { valid: true }, requestedBy: "diktat-reader-author" });
await testDb.insert(schema.itemImporBundle).values({ id: "diktat-web-item", imporBundleId: "diktat-web-import", entityType: "diktat", entityId: product.id, entityVersion: product.version, entityHash, status: "published" });
await testDb.insert(schema.reviewBundle).values({ id: "diktat-web-review", imporBundleId: "diktat-web-import", reviewerId: "diktat-reader-author", status: "approved" });
await testDb.insert(schema.publikasiBundle).values({ id: "diktat-web-publication", imporBundleId: "diktat-web-import", approvedReviewId: "diktat-web-review", publicationHash: "d".repeat(64), status: "published", publishedBy: "diktat-reader-author" });

beforeEach(async () => {
  bundle = structuredClone(baseBundle); archiveReads = 0;
  await testDb.update(schema.itemImporBundle).set({ status: "published", entityHash }).where(eq(schema.itemImporBundle.id, "diktat-web-item"));
  await testDb.update(schema.imporBundle).set({ status: "published" }).where(eq(schema.imporBundle.id, "diktat-web-import"));
  await testDb.update(schema.publikasiBundle).set({ status: "published" }).where(eq(schema.publikasiBundle.id, "diktat-web-publication"));
});
afterAll(async () => { read.mockRestore(); await client.close(); });

describe("Published canonical Diktat delivery", () => {
  test("canonical and legacy course routes read the admitted web body without mutating PDF or source bytes", async () => {
    for (const courseId of ["learning-ui-course", "learning-ui-legacy"]) {
      const result = await getCanonicalPublishedTextProduct(courseId, product.id);
      expect(result?.contentMarkdown).toContain("```zyx-visual");
      expect(result?.contentMarkdown).toContain('"id":"diktat-beam-reactions"');
      expect(result?.fileKey).toBe("canonical.pdf");
    }
    expect(archiveReads).toBe(2);
    const [stored] = await testDb.select().from(schema.diktatMateri).where(eq(schema.diktatMateri.id, product.id));
    expect(stored.contentMarkdown).toBe(product.contentMarkdown);
    expect(stored.generationHash).toBe(product.generationHash);
    expect(stored.sourceHash).toBe(product.sourceHash);
    expect(stored.fileKey).toBe("canonical.pdf");
  });

  test("a different course cannot resolve the canonical Diktat or read its archive", async () => {
    expect(await getCanonicalPublishedTextProduct("learning-ui-other", product.id)).toBeNull();
    expect(archiveReads).toBe(0);
  });

  test("draft or withdrawn ownership never projects the archive", async () => {
    for (const table of [schema.itemImporBundle, schema.imporBundle, schema.publikasiBundle]) {
      const id = table === schema.itemImporBundle ? "diktat-web-item" : table === schema.imporBundle ? "diktat-web-import" : "diktat-web-publication";
      await testDb.update(table).set({ status: "withdrawn" }).where(eq(table.id, id));
      expect((await getCanonicalPublishedTextProduct("learning-ui-course", product.id))?.contentMarkdown).toBe(product.contentMarkdown);
      await testDb.update(table).set({ status: "published" }).where(eq(table.id, id));
    }
    expect(archiveReads).toBe(0);
  });

  test("a stale product hash or foreign archive keeps the legacy-readable text", async () => {
    await testDb.update(schema.itemImporBundle).set({ entityHash: "0".repeat(64) }).where(eq(schema.itemImporBundle.id, "diktat-web-item"));
    expect((await getCanonicalPublishedTextProduct("learning-ui-course", product.id))?.contentMarkdown).toBe(product.contentMarkdown);
    await testDb.update(schema.itemImporBundle).set({ entityHash }).where(eq(schema.itemImporBundle.id, "diktat-web-item"));
    bundle = { ...baseBundle, manifest: { ...baseBundle.manifest, courseId: "learning-ui-other" } };
    expect((await getCanonicalPublishedTextProduct("learning-ui-course", product.id))?.contentMarkdown).toBe(product.contentMarkdown);
  });
});
