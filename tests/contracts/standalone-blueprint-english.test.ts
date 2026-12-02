import { expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { asesmen, auditMutasi, blueprintAsesmen, courses, imporBundle, itemImporBundle, mataKuliah, pengguna, user } from "@/db/schema";
import { productEntityHash } from "@/lib/bundle/product-bundle-v2";
import { productVersionId } from "@/lib/bundle/product-identity";
import type { ProductEntity } from "@/lib/bundle/product-validator";
import { standaloneBlueprintEnglishTargets, updateStandaloneBlueprintEnglish } from "@/lib/bundle/standalone-blueprint-english";
import { createPostgresTestDb } from "../helpers/postgres";

test("V2 blueprint title edits require the admitted standalone course record and current revision", async () => {
  const { client, testDb } = await createPostgresTestDb();
  const hash = "b".repeat(64);
  const actorId = "admin-blueprint";
  const row = { id: "import-blueprint", courseId: "legacy-course", version: 2, status: "published", checksum: hash } as const;
  const product: Extract<ProductEntity, { productType: "assessment_blueprint" }> = {
    id: "original-blueprint", productType: "assessment_blueprint", courseId: "canonical-course",
    title: "Kisi-kisi kimia", assessmentType: "quiz", questionIds: ["original-question"], chapterIds: ["chapter"],
    version: 3, status: "published", ideaLinks: [], sourceRefs: [], schemaVersion: "1",
    sourceHash: hash, generationHash: hash, creatorId: actorId,
  };
  const bundle = { manifest: { schemaVersion: "product-bundle.v2", courseId: product.courseId }, products: [product] } as const;
  const id = productVersionId(product.id, product.version);
  const blueprint = { chapterIds: product.chapterIds, questionIds: product.questionIds };
  const targets = () => testDb.transaction(tx => standaloneBlueprintEnglishTargets(tx, row, bundle));
  const save = (titleEn: string | null, expectedRevision: string) =>
    testDb.transaction(tx => updateStandaloneBlueprintEnglish(tx, row, bundle, { actorId, product, expectedRevision, titleEn }));

  try {
    await testDb.insert(user).values({ id: actorId, name: "Admin", email: "blueprint@example.test", role: "admin" });
    await testDb.insert(pengguna).values({ id: actorId });
    await testDb.insert(courses).values({ id: row.courseId, title: "Kimia", category: "Kimia" });
    await testDb.insert(mataKuliah).values({ id: product.courseId, code: "KIM", title: "Kimia", legacyCourseId: row.courseId });
    await testDb.insert(imporBundle).values({ ...row, bundleId: "prior-release", bundleType: "product", sourceUriOrKey: "old.zip", requestedBy: actorId });
    await testDb.insert(blueprintAsesmen).values({ id, mataKuliahId: product.courseId, title: product.title,
      assessmentType: product.assessmentType, blueprint, status: "approved", version: product.version, generationHash: hash, creatorId: actorId });
    expect(await targets()).toEqual([]);
    await testDb.insert(itemImporBundle).values({ id: "original-item", imporBundleId: row.id, entityType: product.productType,
      entityId: product.id, entityVersion: product.version, entityHash: productEntityHash(product), status: "published" });

    const [original] = await targets();
    expect(original).toMatchObject({ id, productId: product.id, productVersion: product.version, titleEn: null });
    await save("Chemistry blueprint", original.revision);
    const [saved] = await testDb.select().from(blueprintAsesmen).where(eq(blueprintAsesmen.id, id));
    expect(saved).toMatchObject({ id, title: product.title, titleEn: "Chemistry blueprint", blueprint, version: product.version, status: "approved", generationHash: hash });
    const [archive] = await testDb.select().from(imporBundle).where(eq(imporBundle.id, row.id));
    expect(archive).toMatchObject({ ...row, sourceUriOrKey: "old.zip" });
    await expect(save(null, original.revision)).rejects.toThrow("BLUEPRINT_ENGLISH_CONFLICT");
    const [updated] = await targets();
    await save(null, updated.revision);
    const [cleared] = await targets();
    expect(cleared.titleEn).toBeNull();

    await testDb.insert(asesmen).values({ id: "linked-quiz", blueprintAsesmenId: id, mataKuliahId: product.courseId,
      title: "Linked quiz", assessmentType: "quiz", generationHash: hash, creatorId: actorId });
    expect(await targets()).toEqual([]);
    await expect(save("Later title", cleared.revision)).rejects.toThrow("BLUEPRINT_ENGLISH_NOT_FOUND");
    expect(await testDb.select().from(auditMutasi).where(eq(auditMutasi.entityId, id))).toHaveLength(2);
  } finally {
    await client.close();
  }
}, 60_000);
