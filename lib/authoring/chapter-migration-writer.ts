import { assertV4OperationTarget } from "../../scripts/authoring/v4-operation-target";
import { createHash, randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { auditMutasi, imporBundle, itemImporBundle } from "@/db/schema";
import { assertAuthoringActor } from "@/lib/auth/authoring-actor";
import { validateProductBundleAdmission } from "@/lib/bundle/product-admission";
import { admittedProductProfile } from "@/lib/materials/article-v5";
import { productPedagogyFingerprint } from "@/lib/bundle/product-review-gate";
import { productPublicationLockIdentities } from "@/lib/bundle/product-publication";
import {
  deterministicProductSerialization as serialize,
  productInteractiveDocuments,
} from "@/lib/bundle/product-validator";
import {
  validateInteractiveDocumentArchive,
  stageInteractiveDocumentAssets,
} from "@/lib/materials/interactive-document-assets";
import { lockCanonicalIdentities } from "@/lib/vectorize/canonical-locks";
import { storage } from "@/lib/storage";
import { buildProductBundleKey } from "@/lib/storage/keys";
import { compareChapterMigrationCandidate } from "./chapter-migration-preflight";
import { readChapterMigrationSnapshot } from "./chapter-migration-source";

type Row = typeof imporBundle.$inferSelect;
const hash = (v: unknown) => createHash("sha256").update(serialize(v)).digest("hex");
type Inputs = {
  actorId: string;
  sourceImportId: string;
  sourceChecksum: string;
  candidateBytes: Uint8Array;
  expectedComparisonHash: string;
  supersede?: { importId: string; checksum: string };
};
function assertStaging() {
  if (assertV4OperationTarget(process.env).environment !== "staging") throw new Error("CHAPTER_MIGRATION_STAGING_ONLY");
  if (process.env.ZYX_ENVIRONMENT !== "staging" || !["https://staging.zyxacademy.com", "https://app-staging.zyxacademy.com"].includes(process.env.NEXT_PUBLIC_APP_URL ?? ""))
    throw new Error("CHAPTER_MIGRATION_STAGING_ONLY");
}
function ownedDraft(previous: Row, source: Row, root: string) {
  const l = previous.validationReport.revisionLineage;
  return (
    previous.bundleType === "product" &&
    previous.version === 3 &&
    previous.status === "draft" &&
    !!l &&
    typeof l === "object" &&
    "schema" in l &&
    l.schema === "authoring-revision.v1" &&
    "rootImportId" in l &&
    l.rootImportId === root &&
    "baseImportId" in l &&
    l.baseImportId === source.id &&
    "baseRevision" in l &&
    l.baseRevision === source.checksum
  );
}

/** CLI-only staging writer. Quarantined from publication until exact route installation is wired. */
export async function stageChapterReadingMigration(input: Inputs) {
  assertStaging();
  const { actorId, sourceImportId, sourceChecksum, expectedComparisonHash } = input;
  const admin = { roles: ["admin"] as const, error: "CHAPTER_MIGRATION_ADMIN_REQUIRED", requireLegacyAdmin: true };
  await assertAuthoringActor(db, actorId, admin);
  if (!/^[a-f0-9]{64}$/.test(sourceChecksum) || !/^[a-f0-9]{64}$/.test(expectedComparisonHash))
    throw new Error("CHAPTER_MIGRATION_EXACT_CHECKSUM_REQUIRED");
  const [source] = await db.select().from(imporBundle).where(eq(imporBundle.id, sourceImportId));
  if (
    !source ||
    source.status !== "published" ||
    source.bundleType !== "product" ||
    source.version !== 3 ||
    source.checksum !== sourceChecksum ||
    !storage.download
  )
    throw new Error("CHAPTER_MIGRATION_SOURCE_IDENTITY");
  const [raw, proposed] = await Promise.all([
    storage.download(source.sourceUriOrKey),
    validateProductBundleAdmission(input.candidateBytes),
  ]);
  const original = await validateProductBundleAdmission(raw);
  if (
    !original.success ||
    original.data.checksum !== source.checksum ||
    original.data.manifest.bundleId !== source.bundleId
  )
    throw new Error("CHAPTER_MIGRATION_SOURCE_ARTIFACT");
  if (!proposed.success)
    throw new Error("CHAPTER_MIGRATION_TARGET_ADMISSION:" + proposed.issues.map((i) => i.code).join(","));
  const b = proposed.data,
    old = original.data;
  const archiveSha256 = createHash("sha256").update(input.candidateBytes).digest("hex");
  const requestHash = hash([
    archiveSha256,
    actorId,
    sourceImportId,
    sourceChecksum,
    b.checksum,
    expectedComparisonHash,
    input.supersede ?? null,
  ]);
  const importId = "impor-chapter-migration-" + requestHash;
  const runId = "migration-" + requestHash;
  const key = buildProductBundleKey({ runId, bundleId: b.manifest.bundleId, checksum: b.checksum });
  const verifyStored = async () => {
    let storedBytes: Uint8Array;
    try {
      storedBytes = await storage.download!(key);
    } catch {
      throw new Error("CHAPTER_MIGRATION_STORED_ARTIFACT_UNAVAILABLE");
    }
    if (createHash("sha256").update(storedBytes).digest("hex") !== archiveSha256)
      throw new Error("CHAPTER_MIGRATION_STORED_ARTIFACT_MISMATCH");
    const admitted = await validateProductBundleAdmission(storedBytes);
    if (
      !admitted.success ||
      admitted.data.checksum !== b.checksum ||
      admitted.data.manifest.bundleId !== b.manifest.bundleId ||
      admittedProductProfile(admitted.data).productProfile !== "article-learning.v5"
    )
      throw new Error("CHAPTER_MIGRATION_STORED_ARTIFACT_MISMATCH");
  };
  const existing = await db.select().from(imporBundle).where(eq(imporBundle.id, importId)).limit(1);
  if (!existing.length) {
    const preflight = await db.transaction(
      async (tx) => compareChapterMigrationCandidate(old, b, await readChapterMigrationSnapshot(tx, source, old)),
      { isolationLevel: "repeatable read", accessMode: "read only" },
    );
    if (preflight.comparisonHash !== expectedComparisonHash) throw new Error("CHAPTER_MIGRATION_COMPARISON_STALE");
    if (
      preflight.openDrafts.length !== Number(Boolean(input.supersede)) ||
      (input.supersede && preflight.openDrafts[0] !== input.supersede.importId)
    )
      throw new Error("CHAPTER_MIGRATION_EXISTING_DRAFT_REQUIRES_EXACT_SELECTION");
    if (input.supersede) {
      const [existingDraft] = await db.select().from(imporBundle).where(eq(imporBundle.id, input.supersede.importId));
      if (
        !existingDraft ||
        existingDraft.checksum !== input.supersede.checksum ||
        !ownedDraft(existingDraft, source, preflight.root)
      )
        throw new Error("CHAPTER_MIGRATION_DRAFT_CONFLICT");
    }
    // Immutable content-addressed objects may survive an aborted transaction;
    // no student or review path sees them until the exact draft row commits.
    const pairs = await validateInteractiveDocumentArchive(
      productInteractiveDocuments(b.products),
      b.manifest.visualAssets ?? [],
      b.files,
    );
    if (pairs.length) await stageInteractiveDocumentAssets(pairs);
    await storage.upload(input.candidateBytes, `${importId}.zip`, "application/zip", {
      key,
      metadata: { importId, checksum: b.checksum, rootImportId: preflight.root },
    });
    await verifyStored();
  }
  const result = await db.transaction(
    async (tx) => {
      await assertAuthoringActor(tx, actorId, { ...admin, lock: true });
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"chapter-migration:" + sourceImportId}))`);
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${b.manifest.bundleId}))`);
      // Global order: bundle identity, all explicitly selected import rows by ID,
      // then canonical identities. A concurrent ordinary restage uses that order too.
      const selected = await tx
        .select()
        .from(imporBundle)
        .where(inArray(imporBundle.id, [sourceImportId, ...(input.supersede ? [input.supersede.importId] : [])]))
        .orderBy(imporBundle.id)
        .for("update");
      const locked = selected.find((r) => r.id === sourceImportId);
      if (
        !locked ||
        locked.status !== "published" ||
        locked.checksum !== source.checksum ||
        locked.sourceUriOrKey !== source.sourceUriOrKey
      )
        throw new Error("CHAPTER_MIGRATION_SOURCE_CHANGED");
      const [replay] = await tx.select().from(imporBundle).where(eq(imporBundle.id, importId));
      if (replay) {
        const proof = replay.validationReport.chapterReadingMigration as
          | { requestHash?: unknown; archiveSha256?: unknown }
          | undefined;
        if (
          replay.status !== "draft" ||
          replay.checksum !== b.checksum ||
          replay.version !== 5 ||
          replay.sourceUriOrKey !== key ||
          replay.bundleId !== b.manifest.bundleId ||
          replay.validationReport.productProfile !== "article-learning.v5" ||
          proof?.archiveSha256 !== archiveSha256 ||
          proof?.requestHash !== requestHash
        )
          throw new Error("CHAPTER_MIGRATION_REPLAY_CONFLICT");
        return { importId, checksum: b.checksum, created: false, publicationAuthorized: false as const };
      }

      const identities = await tx
        .select({ id: imporBundle.id })
        .from(imporBundle)
        .where(eq(imporBundle.bundleId, b.manifest.bundleId))
        .limit(1);
      if (identities.length) throw new Error("CHAPTER_MIGRATION_TARGET_BUNDLE_ID_TAKEN");
      await lockCanonicalIdentities(tx, [
        ...(await productPublicationLockIdentities(tx, old.products, old.dependencies)),
        ...(await productPublicationLockIdentities(tx, b.products, b.dependencies)),
      ]);
      const snapshot = await readChapterMigrationSnapshot(tx, source, old);
      const comparison = compareChapterMigrationCandidate(old, b, snapshot);
      if (comparison.comparisonHash !== expectedComparisonHash) throw new Error("CHAPTER_MIGRATION_COMPARISON_STALE");
      let previous = locked;
      if (input.supersede) {
        if (snapshot.openDrafts.length !== 1 || snapshot.openDrafts[0] !== input.supersede.importId)
          throw new Error("CHAPTER_MIGRATION_DRAFT_CONFLICT");
        const [p] = await tx
          .select()
          .from(imporBundle)
          .where(eq(imporBundle.id, input.supersede.importId))
          .for("update");
        if (!p || p.checksum !== input.supersede.checksum || !ownedDraft(p, locked, snapshot.rootId))
          throw new Error("CHAPTER_MIGRATION_DRAFT_CONFLICT");
        previous = p;
      } else if (snapshot.openDrafts.length)
        throw new Error("CHAPTER_MIGRATION_EXISTING_DRAFT_REQUIRES_EXACT_SELECTION");
      const article = b.products.find((p) => p.productType === "article")!,
        diktat = b.products.find((p) => p.productType === "diktat")!;
      const stageProof = {
        archiveSha256,
        schema: "chapter-reading-migration.v1",
        sourceImportId,
        sourceChecksum,
        candidateChecksum: b.checksum,
        expectedComparisonHash,
        requestHash,
        sourcePlanHash: comparison.planHash,
      };
      const lineage = {
        schema: "authoring-revision.v1",
        rootImportId: snapshot.rootId,
        baseImportId: locked.id,
        baseRevision: locked.checksum,
        previousImportId: previous.id,
        previousRevision: previous.checksum,
        stagingRunId: runId,
        selectedEntityIds: [article.id, diktat.id],
        requestFingerprint: requestHash,
        impact: { changed: true, structureChanged: true, provenanceChanged: false },
      };
      await tx.insert(imporBundle).values({
        id: importId,
        bundleId: b.manifest.bundleId,
        checksum: b.checksum,
        bundleType: "product",
        version: 5,
        status: "draft",
        sourceUriOrKey: key,
        courseId: source.courseId,
        requestedBy: actorId,
        validationReport: {
          valid: true,
          ...admittedProductProfile(b),
          chapterId: snapshot.chapterId,
          examScope: null,
          bundleTitle: article.title,
          publicationBlocked: true,
          productCount: b.products.length,
          dependencyCount: b.dependencies.length,
          issues: b.issues,
          articleId: article.id,
          diktatId: diktat.id,
          articleGenerationHash: article.generationHash,
          diktatGenerationHash: diktat.generationHash,
          contentFingerprint: productPedagogyFingerprint(b.products),
          chapterReadingMigration: stageProof,
          revisionLineage: lineage,
        },
      });
      const items = [
        ...b.products.map((p) => ({
          entityType: p.productType,
          entityId: p.id,
          entityVersion: p.version,
          entityHash: hash(p),
        })),
        ...b.dependencies.map((e) => ({
          entityType: "dependency",
          entityId: e.id,
          entityVersion: e.downstreamVersion,
          entityHash: hash(e),
        })),
      ];
      for (let start = 0; start < items.length; start += 100)
        await tx.insert(itemImporBundle).values(
          items.slice(start, start + 100).map((i) => ({
            ...i,
            id: "migration-item-" + randomUUID(),
            imporBundleId: importId,
            status: "draft" as const,
          })),
        );
      await tx.insert(auditMutasi).values({
        id: "audit-" + randomUUID(),
        actorId,
        entityType: "product_bundle",
        entityId: importId,
        action: "draft_created",
        correlationId: runId,
        courseId: source.courseId,
        afterSnapshot: {
          checksum: b.checksum,
          bundleId: b.manifest.bundleId,
          revisionLineage: lineage,
          chapterReadingMigration: stageProof,
        },
      });
      if (previous.id !== locked.id) {
        const updated = await tx
          .update(imporBundle)
          .set({ status: "withdrawn", updatedAt: new Date() })
          .where(
            and(
              eq(imporBundle.id, previous.id),
              eq(imporBundle.status, "draft"),
              eq(imporBundle.checksum, previous.checksum),
            ),
          )
          .returning({ id: imporBundle.id });
        if (updated.length !== 1) throw new Error("CHAPTER_MIGRATION_DRAFT_CONFLICT");
        await tx.insert(auditMutasi).values({
          id: "audit-" + randomUUID(),
          actorId,
          entityType: "authoring_revision",
          entityId: previous.id,
          action: "draft_superseded",
          correlationId: snapshot.rootId,
          afterSnapshot: { successorImportId: importId, successorRevision: b.checksum },
        });
      }
      return { importId, checksum: b.checksum, created: true, publicationAuthorized: false as const };
    },
    { isolationLevel: "read committed" },
  );
  // Do not hold database locks over a storage read. A replay never heals or
  // rewrites immutable bytes, and never reports success for an unreadable draft.
  if (!result.created) await verifyStored();
  return result;
}
