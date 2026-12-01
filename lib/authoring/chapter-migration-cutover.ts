import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { auditMutasi, imporBundle, itemImporBundle } from "@/db/schema";
import { productVersionId } from "@/lib/bundle/product-identity";
import {
  deterministicProductSerialization as serialize,
  type ProductBundleValidation,
} from "@/lib/bundle/product-validator";
import { validateProductBundleAdmission } from "@/lib/bundle/product-admission";
import { admittedProductProfile } from "@/lib/materials/article-v5";
import { storage } from "@/lib/storage";
import { assertV4OperationTarget } from "../../scripts/authoring/v4-operation-target";
import { compareChapterMigrationCandidate } from "./chapter-migration-preflight";
import { readChapterMigrationSnapshot } from "./chapter-migration-source";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Row = typeof imporBundle.$inferSelect;
type Bundle = Extract<ProductBundleValidation, { success: true }>["data"];
const digest = z.string().regex(/^[a-f0-9]{64}$/),
  id = z.string().min(1);
const marker = z.object({
  schema: z.literal("chapter-reading-migration.v1"),
  archiveSha256: digest,
  sourceImportId: id,
  sourceChecksum: digest,
  candidateChecksum: digest,
  expectedComparisonHash: digest,
  requestHash: digest,
  sourcePlanHash: digest,
});
const lineage = z.object({
  schema: z.literal("authoring-revision.v1"),
  rootImportId: id,
  baseImportId: id,
  baseRevision: digest,
  previousImportId: id,
  previousRevision: digest,
  requestFingerprint: digest,
});
const hash = (v: unknown) => createHash("sha256").update(serialize(v)).digest("hex");
function requireValue(value: unknown, code: string): asserts value {
  if (!value) throw Error("CHAPTER_MIGRATION_CUTOVER_" + code);
}

/** Nested in the eventual release transaction only AFTER acquiring the union of canonical locks;
 * for rehearsal use a read-only repeatable snapshot. Never grants permission to publish. */
export async function checkChapterMigrationCutover(
  tx: Tx, source: Row, target: Row, old: Bundle, next: Bundle, admittedCandidateArchiveSha256: string,
) {
  const m = marker.parse(target.validationReport.chapterReadingMigration),
    l = lineage.parse(target.validationReport.revisionLineage);
  requireValue(
    source.status === "published" &&
      source.version === 3 &&
      source.bundleType === "product" &&
      source.checksum === old.checksum &&
      source.bundleId === old.manifest.bundleId,
    "LIVE_BASE",
  );
  requireValue(
    target.status === "draft" &&
      target.version === 5 &&
      target.bundleType === "product" &&
      target.checksum === next.checksum &&
      target.bundleId === next.manifest.bundleId &&
      target.courseId === source.courseId &&
      target.validationReport.valid === true &&
      target.validationReport.productProfile === "article-learning.v5" &&
      admittedProductProfile(next).productProfile === "article-learning.v5",
    "TARGET_IDENTITY",
  );
  requireValue(m.archiveSha256 === admittedCandidateArchiveSha256, "STORED_ARCHIVE");
  requireValue(
    m.sourceImportId === source.id &&
      m.sourceChecksum === source.checksum &&
      m.candidateChecksum === target.checksum &&
      l.baseImportId === source.id &&
      l.baseRevision === source.checksum &&
      l.requestFingerprint === m.requestHash,
    "SOURCE_LINEAGE",
  );
  const snapshot = await readChapterMigrationSnapshot(tx, source, old, target.id);
  requireValue(snapshot.rootId === l.rootImportId && snapshot.openDrafts.length === 0, "COMPETING_DRAFT");
  // Reconstruct the exact set of open drafts at staging, but only from a proved
  // receipt. The newly staged target is not its own historic version floor.
  const previous: string[] = [];
  if (l.previousImportId !== source.id) {
    const [prior] = await tx.select().from(imporBundle).where(eq(imporBundle.id, l.previousImportId));
    const priorLineage = prior?.validationReport.revisionLineage;
    requireValue(
      prior?.status === "withdrawn" &&
        prior.bundleType === "product" &&
        prior.version === 3 &&
        prior.courseId === source.courseId &&
        prior.checksum === l.previousRevision &&
        priorLineage &&
        typeof priorLineage === "object" &&
        "rootImportId" in priorLineage &&
        priorLineage.rootImportId === l.rootImportId &&
        "baseRevision" in priorLineage &&
        priorLineage.baseRevision === source.checksum,
      "PREDECESSOR",
    );
    const events = await tx
      .select({ after: auditMutasi.afterSnapshot })
      .from(auditMutasi)
      .where(
        and(
          eq(auditMutasi.entityType, "authoring_revision"),
          eq(auditMutasi.entityId, prior.id),
          eq(auditMutasi.action, "draft_superseded"),
          eq(auditMutasi.correlationId, snapshot.rootId),
        ),
      );
    requireValue(
      events.length === 1 &&
        events[0].after?.successorImportId === target.id &&
        events[0].after?.successorRevision === target.checksum,
      "PREDECESSOR_RECEIPT",
    );
    // The route resolver follows all previousImportId/checksum links. A
    // selected legacy draft may have multiple earlier withdrawals; a dangling
    // or ambiguous edge cannot be declared safe for a later cutover.
    const visited = new Set([target.id]);
    let hop = prior;
    for (;;) {
      requireValue(!visited.has(hop.id) && visited.size < 100, "PREDECESSOR_CHAIN");
      visited.add(hop.id);
      const link = lineage.safeParse(hop.validationReport.revisionLineage);
      requireValue(
        link.success &&
          link.data.rootImportId === snapshot.rootId &&
          link.data.baseImportId === source.id &&
          link.data.baseRevision === source.checksum,
        "PREDECESSOR_CHAIN",
      );
      if (link.data.previousImportId === source.id) {
        requireValue(link.data.previousRevision === source.checksum, "PREDECESSOR_CHAIN");
        break;
      }
      const [older] = await tx.select().from(imporBundle).where(eq(imporBundle.id, link.data.previousImportId));
      requireValue(
        older?.status === "withdrawn" &&
          older.bundleType === "product" &&
          older.version === 3 &&
          older.courseId === source.courseId &&
          older.checksum === link.data.previousRevision,
        "PREDECESSOR_CHAIN",
      );
      hop = older;
    }
    previous.push(prior.id);
  } else requireValue(l.previousRevision === source.checksum, "PREDECESSOR");
  // The alias reader requires the new receipt to reach the historical root,
  // not just the immediate published source. Some sources are V3 revisions.
  const historySeen = new Set([target.id]);
  let revision = source;
  while (revision.id !== snapshot.rootId) {
    requireValue(!historySeen.has(revision.id) && historySeen.size < 100, "PUBLISHED_ANCESTRY");
    historySeen.add(revision.id);
    const link = lineage.safeParse(revision.validationReport.revisionLineage);
    requireValue(link.success && link.data.rootImportId === snapshot.rootId, "PUBLISHED_ANCESTRY");
    const [parent] = await tx.select().from(imporBundle).where(eq(imporBundle.id, link.data.previousImportId));
    requireValue(
      parent?.status === "withdrawn" &&
        parent.bundleType === "product" &&
        parent.version === 3 &&
        parent.courseId === source.courseId &&
        parent.checksum === link.data.previousRevision,
      "PUBLISHED_ANCESTRY",
    );
    revision = parent;
  }
  const match = compareChapterMigrationCandidate(old, next, { ...snapshot, openDrafts: previous });
  requireValue(
    match.planHash === m.sourcePlanHash && match.comparisonHash === m.expectedComparisonHash,
    "STALE_COMPARISON",
  );
  const k = (type: string, id: string, v: number, h: string) => serialize([type, id, v, h]);
  const items = await tx.select().from(itemImporBundle).where(eq(itemImporBundle.imporBundleId, target.id));
  const want = [
    ...next.products.map((p) => k(p.productType, p.id, p.version, hash(p))),
    ...next.dependencies.map((e) => k("dependency", e.id, e.downstreamVersion, hash(e))),
  ].sort();
  const got = items.map((i) => k(i.entityType, i.entityId, i.entityVersion, i.entityHash)).sort();
  requireValue(items.every((i) => i.status === "draft") && serialize(want) === serialize(got), "CANDIDATE_INVENTORY");
  const pairs = (["article", "diktat"] as const).map((kind) => {
    const from = old.products.find((p) => p.productType === kind)!,
      to = next.products.find((p) => p.productType === kind)!;
    return {
      kind,
      logicalId: from.id,
      oldId: productVersionId(from.id, from.version),
      ...(kind === "article" ? { oldSlug: match.article.previousSlug } : {}),
      oldVersion: from.version,
      oldHash: from.generationHash,
      newId: productVersionId(to.id, to.version),
      newVersion: to.version,
      newHash: to.generationHash,
    };
  });
  return {
    rootId: snapshot.rootId,
    sourceImportId: source.id,
    sourceChecksum: source.checksum,
    targetImportId: target.id,
    targetChecksum: target.checksum,
    courseId: snapshot.courseId,
    chapterId: snapshot.chapterId,
    pairs,
  };
}

/** No authorization to publish, even when every lineage check passes. */
export async function rehearseChapterMigrationCutover(targetId: string, targetSha: string) {
  if (assertV4OperationTarget(process.env).environment !== "staging") throw Error("CHAPTER_MIGRATION_STAGING_ONLY");
  const [target] = await db.select().from(imporBundle).where(eq(imporBundle.id, targetId));
  requireValue(
    target?.checksum === targetSha &&
      target.status === "draft" &&
      target.bundleType === "product" &&
      target.version === 5 &&
      storage.download,
    "TARGET_IDENTITY",
  );
  const m = marker.parse(target.validationReport.chapterReadingMigration);
  const [base] = await db.select().from(imporBundle).where(eq(imporBundle.id, m.sourceImportId));
  requireValue(base?.checksum === m.sourceChecksum && base.status === "published", "LIVE_BASE");
  const [oldBytes, nextBytes] = await Promise.all([
    storage.download(base.sourceUriOrKey),
    storage.download(target.sourceUriOrKey),
  ]);
  const rawCandidateSha256 = createHash("sha256").update(nextBytes).digest("hex");
  requireValue(rawCandidateSha256 === m.archiveSha256, "STORED_ARCHIVE");
  const [old, next] = await Promise.all([
    validateProductBundleAdmission(oldBytes),
    validateProductBundleAdmission(nextBytes),
  ]);
  requireValue(old.success && next.success, "ARCHIVE_ADMISSION");
  const binding = await db.transaction(
    async (tx) => {
      const [current] = await tx.select().from(imporBundle).where(eq(imporBundle.id, target.id));
      const [live] = await tx.select().from(imporBundle).where(eq(imporBundle.id, base.id));
      requireValue(current?.sourceUriOrKey === target.sourceUriOrKey, "TARGET_IDENTITY");
      requireValue(live?.sourceUriOrKey === base.sourceUriOrKey && live.courseId === base.courseId, "LIVE_BASE");
      return checkChapterMigrationCutover(tx, live, current, old.data, next.data, rawCandidateSha256);
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
  return { binding, publicationAuthorized: false as const };
}
