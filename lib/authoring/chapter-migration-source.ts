import { and, eq, getTableColumns, inArray, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  artikel,
  bab,
  diktatMateri,
  imporBundle,
  itemImporBundle as item,
  ketergantunganProduk as edge,
  mataKuliah,
  publikasiBundle,
} from "@/db/schema";
import type {ProductBundleValidation} from "@/lib/bundle/product-validator";
import { productVersionId } from "@/lib/bundle/product-identity";
import { validateProductBundleAdmission } from "@/lib/bundle/product-admission";
import { currentCanonicalChapterEdition } from "@/lib/student/current-canonical-chapter-edition";
import { storage } from "@/lib/storage";
import { compareChapterMigrationCandidate, planChapterSource } from "./chapter-migration-preflight";

/** Internal read-only operator call; no uploads, draft creation, queue, or learner table writes. */
export async function inspectChapterMigrationSource(
  importId: string,
  checksum: string,
  candidateBytes?: Uint8Array,
  ports = { database: db, store: storage },
) {
  if (!importId || !/^[a-f0-9]{64}$/.test(checksum)) throw new Error("CHAPTER_MIGRATION_EXACT_SOURCE_REQUIRED");
  const [initial] = await ports.database.select().from(imporBundle).where(eq(imporBundle.id, importId)).limit(1);
  if (
    initial?.status !== "published" ||
    initial.bundleType !== "product" ||
    initial.version !== 3 ||
    initial.checksum !== checksum ||
    initial.validationReport.valid !== true ||
    !ports.store.download
  )
    throw new Error("CHAPTER_MIGRATION_SOURCE_IDENTITY");
  const archive = await validateProductBundleAdmission(await ports.store.download(initial.sourceUriOrKey));
  if (!archive.success || archive.data.checksum !== checksum || archive.data.manifest.bundleId !== initial.bundleId)
    throw new Error("CHAPTER_MIGRATION_SOURCE_ARTIFACT");
  const candidate = candidateBytes ? await validateProductBundleAdmission(candidateBytes) : null;
  if (candidate && !candidate.success)
    throw new Error("CHAPTER_MIGRATION_TARGET_ADMISSION:" + candidate.issues.map((issue) => issue.code).join(","));
  return ports.database.transaction(async tx => {
    const snapshot = await readChapterMigrationSnapshot(tx,initial,archive.data);
    return candidate?.success ? compareChapterMigrationCandidate(archive.data,candidate.data,snapshot) : planChapterSource(archive.data,snapshot);
  },{isolationLevel:"repeatable read", accessMode:"read only"});
}

type Connection = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Bundle = Extract<ProductBundleValidation,{success:true}>["data"];
/** Caller must hold source and canonical locks when using this snapshot to mutate. */
export async function readChapterMigrationSnapshot(tx:Connection,initial:typeof imporBundle.$inferSelect,b:Bundle,excludeCandidateImportId?:string){
  const { id:importId,checksum }=initial;
  if (b.checksum!==checksum || b.manifest.bundleId!==initial.bundleId) throw new Error("CHAPTER_MIGRATION_SOURCE_ARTIFACT");
  const a=b.products.find(p=>p.productType==="article"), d=b.products.find(p=>p.productType==="diktat");
  if (!a?.chapterId || !d) throw new Error("CHAPTER_MIGRATION_READING_PAIR_REQUIRED");
  const chapterId=a.chapterId;
      const [source] = await tx.select().from(imporBundle).where(eq(imporBundle.id, importId));
      if (
        !source ||
        source.checksum !== checksum ||
        source.sourceUriOrKey !== initial.sourceUriOrKey ||
        source.status !== "published" ||
        source.bundleId !== initial.bundleId ||
        source.bundleType !== "product" ||
        source.version !== 3 ||
        source.validationReport.valid !== true
      )
        throw new Error("CHAPTER_MIGRATION_SOURCE_CHANGED");
      const lineage = source.validationReport.revisionLineage;
      if (
        lineage != null &&
        !(
          typeof lineage === "object" &&
          "schema" in lineage &&
          lineage.schema === "authoring-revision.v1" &&
          "rootImportId" in lineage &&
          typeof lineage.rootImportId === "string" &&
          lineage.rootImportId
        )
      )
        throw new Error("CHAPTER_MIGRATION_SOURCE_LINEAGE");
      const rootId =
        lineage && typeof lineage === "object" && "rootImportId" in lineage ? String(lineage.rootImportId) : importId;
      const owners = await tx
        .select({ id: imporBundle.id, status: imporBundle.status })
        .from(imporBundle)
        .where(
          and(
            eq(imporBundle.bundleType, "product"),
            or(
              eq(imporBundle.id, rootId),
              sql`${imporBundle.validationReport}->'revisionLineage'->>'rootImportId' = ${rootId}`,
            ),
          ),
        );
      if (!owners.some((row) => row.id === rootId)) throw new Error("CHAPTER_MIGRATION_SOURCE_LINEAGE");
      const courses = await tx
        .select()
        .from(mataKuliah)
        .where(or(eq(mataKuliah.id, b.manifest.courseId), eq(mataKuliah.legacyCourseId, b.manifest.courseId)))
        .limit(2);
      if (courses.length !== 1 || !courses[0].legacyCourseId || source.courseId !== courses[0].legacyCourseId)
        throw new Error("CHAPTER_MIGRATION_COURSE_IDENTITY");
      const courseId = courses[0].id;
      const [chapter] = await tx
        .select({ id: bab.id })
        .from(bab)
        .where(and(eq(bab.id, chapterId), eq(bab.mataKuliahId, courseId), eq(bab.status, "active")));
      if (!chapter) throw new Error("CHAPTER_MIGRATION_CHAPTER_SCOPE");
      const receipts = await tx
        .select({ hash: publikasiBundle.publicationHash })
        .from(publikasiBundle)
        .where(and(eq(publikasiBundle.imporBundleId, importId), eq(publikasiBundle.status, "published")))
        .limit(2);
      if (receipts.length !== 1) throw new Error("CHAPTER_MIGRATION_PUBLICATION_RECEIPT");
      const [article] = await tx
        .select()
        .from(artikel)
        .where(and(eq(artikel.id, productVersionId(a.id, a.version)), currentCanonicalChapterEdition("article")));
      const [diktat] = await tx
        .select()
        .from(diktatMateri)
        .where(and(eq(diktatMateri.id, productVersionId(d.id, d.version)), currentCanonicalChapterEdition("diktat")));
      const items = await tx.select().from(item).where(eq(item.imporBundleId, importId));
      const sameEditionOwners = await tx
        .select({ id: imporBundle.id })
        .from(item)
        .innerJoin(
          imporBundle,
          and(
            eq(imporBundle.id, item.imporBundleId),
            eq(imporBundle.status, "published"),
            eq(imporBundle.bundleType, "product"),
          ),
        )
        .where(
          and(
            eq(item.status, "published"),
            or(
              and(eq(item.entityType, "article"), eq(item.entityId, a.id), eq(item.entityVersion, a.version)),
              and(eq(item.entityType, "diktat"), eq(item.entityId, d.id), eq(item.entityVersion, d.version)),
            ),
          ),
        );
      if (sameEditionOwners.some((owner) => owner.id !== importId))
        throw new Error("CHAPTER_MIGRATION_SHARED_READING_OWNER");
      const history = await tx
        .select({ entityId: item.entityId, entityType: item.entityType, entityVersion: item.entityVersion })
        .from(item)
        .where(and(inArray(item.entityId, [a.id, d.id]),excludeCandidateImportId ? ne(item.imporBundleId,excludeCandidateImportId) : undefined));
      // An exact published downstream owned by any other root is a blocker, including
      // another owner of an identically named Diktat. Never infer ownership by slug.
      const incoming = await tx
        .select({ ...getTableColumns(edge), owner: imporBundle.id })
        .from(edge)
        .innerJoin(
          item,
          and(
            eq(item.entityType, edge.downstreamEntityType),
            eq(item.entityId, edge.downstreamEntityId),
            eq(item.entityVersion, edge.downstreamVersion),
            eq(item.status, "published"),
          ),
        )
        .innerJoin(
          imporBundle,
          and(
            eq(imporBundle.id, item.imporBundleId),
            eq(imporBundle.status, "published"),
            eq(imporBundle.bundleType, "product"),
          ),
        )
        .where(
          and(
            eq(edge.upstreamEntityType, "product"),
            or(
              and(eq(edge.upstreamEntityId, a.id), eq(edge.upstreamVersion, a.version)),
              and(eq(edge.upstreamEntityId, d.id), eq(edge.upstreamVersion, d.version)),
            ),
          ),
        );
      const outgoing = await tx
        .select()
        .from(edge)
        .where(
          inArray(
            edge.downstreamEntityId,
            b.products.map((p) => p.id),
          ),
        );
      const snapshot = {
        importId,
        rootId,
        checksum,
        courseId,
        chapterId,
        publicationHash: receipts[0].hash,
        publishedOwners: owners.filter((r) => r.status === "published").map((r) => r.id),
        openDrafts: owners.filter((r) => r.id !== excludeCandidateImportId && !["published", "rejected", "withdrawn"].includes(r.status)).map((r) => r.id),
        article: article ?? null,
        diktat: diktat ?? null,
        items,
        history,
        incoming,
        outgoing,
      };
 return snapshot;
}
