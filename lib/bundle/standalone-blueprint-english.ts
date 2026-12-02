import { and, eq, inArray, or } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { asesmen, auditMutasi, blueprintAsesmen, itemImporBundle, mataKuliah, type imporBundle } from "@/db/schema";
import { revisionOf } from "@/lib/admin-mcp/revision";
import { productEntityHash } from "./product-bundle-v2";
import { productVersionId } from "./product-identity";
import type { ProductBundleManifest, ProductEntity } from "./product-validator";

type Import = Pick<typeof imporBundle.$inferSelect, "id" | "version" | "courseId" | "status" | "checksum">;
type Bundle = { manifest: Pick<ProductBundleManifest, "schemaVersion" | "courseId">; products: readonly ProductEntity[] };
type ProductIdentity = { id: string; version: number };

export async function standaloneBlueprintEnglishTargets(
  tx: Pick<PgDatabase<PgQueryResultHKT>, "select">,
  row: Import,
  bundle: Bundle,
  lockProduct?: ProductIdentity,
) {
  if (row.version !== 2 || bundle.manifest.schemaVersion !== "product-bundle.v2" ||
    (row.status !== "published" && row.status !== "withdrawn")) return [];
  const products = bundle.products.filter(product => product.productType === "assessment_blueprint")
    .filter(product => lockProduct === undefined || (lockProduct.id === product.id && lockProduct.version === product.version));
  if (!products.length) return [];

  const courseId = bundle.manifest.courseId;
  const courses = await tx.select({ id: mataKuliah.id, legacyId: mataKuliah.legacyCourseId })
    .from(mataKuliah).where(or(eq(mataKuliah.id, courseId), eq(mataKuliah.legacyCourseId, courseId))).limit(2);
  if (courses.length !== 1 || (courses[0].legacyId ?? courses[0].id) !== row.courseId) return [];

  const inventory = await tx.select({
    id: itemImporBundle.entityId, version: itemImporBundle.entityVersion, hash: itemImporBundle.entityHash,
  }).from(itemImporBundle).where(and(
    eq(itemImporBundle.imporBundleId, row.id),
    eq(itemImporBundle.entityType, "assessment_blueprint"),
    eq(itemImporBundle.status, row.status),
    inArray(itemImporBundle.entityId, products.map(product => product.id)),
  ));
  const admitted = products.filter(product => {
    const item = inventory.find(candidate => candidate.id === product.id && candidate.version === product.version);
    return item?.hash === productEntityHash(product);
  });
  if (!admitted.length) return [];

  const ids = admitted.map(product => productVersionId(product.id, product.version));
  const query = tx.select().from(blueprintAsesmen).where(and(
    eq(blueprintAsesmen.mataKuliahId, courses[0].id),
    eq(blueprintAsesmen.status, row.status === "published" ? "approved" : "retired"),
    inArray(blueprintAsesmen.id, ids),
  ));
  const blueprints = await (lockProduct === undefined ? query : query.for("update"));
  // Check links after locking the blueprint. A concurrent FK insert must take
  // a key-share lock on the same row before it can attach an assessment.
  const links = await tx.select({ blueprintId: asesmen.blueprintAsesmenId }).from(asesmen)
    .where(inArray(asesmen.blueprintAsesmenId, ids));
  const linkedIds = new Set(links.map(link => link.blueprintId));
  return admitted.flatMap(product => {
    const id = productVersionId(product.id, product.version);
    const blueprint = blueprints.find(candidate => candidate.id === id);
    if (!blueprint || linkedIds.has(id) || blueprint.version !== product.version ||
      blueprint.title !== product.title || blueprint.assessmentType !== product.assessmentType ||
      blueprint.generationHash !== product.generationHash) return [];
    return [{
      id,
      productId: product.id,
      productVersion: product.version,
      titleEn: blueprint.titleEn,
      revision: revisionOf({ importId: row.id, checksum: row.checksum, blueprint }),
    }];
  });
}

export async function updateStandaloneBlueprintEnglish<Result extends PgQueryResultHKT>(
  tx: Pick<PgDatabase<Result>, "select" | "insert" | "update">,
  row: Import,
  bundle: Bundle,
  request: { actorId: string; product: ProductIdentity; expectedRevision: string; titleEn: string | null },
) {
  const [target] = await standaloneBlueprintEnglishTargets(tx, row, bundle, request.product);
  if (!target) throw new Error("BLUEPRINT_ENGLISH_NOT_FOUND");
  if (target.revision !== request.expectedRevision) throw new Error("BLUEPRINT_ENGLISH_CONFLICT");
  if (request.titleEn === target.titleEn) return;
  await tx.update(blueprintAsesmen).set({ titleEn: request.titleEn }).where(eq(blueprintAsesmen.id, target.id));
  await tx.insert(auditMutasi).values({
    id: `audit-blueprint-english-${crypto.randomUUID()}`,
    actorId: request.actorId,
    entityType: "assessment_blueprint",
    entityId: target.id,
    action: "english_translation_updated",
    beforeSnapshot: { titleEn: target.titleEn },
    afterSnapshot: { titleEn: request.titleEn },
    correlationId: row.id,
    courseId: row.courseId,
    outcome: "success",
  });
}
