import { createHash } from "node:crypto";
import { and, eq, getTableColumns, inArray, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  artikel,
  bab,
  diktatMateri,
  flashcard,
  flashcardIde,
  setFlashcard,
  reviewBundle,
  imporBundle,
  itemImporBundle as item,
  ketergantunganProduk as edge,
  mataKuliah,
  publikasiBundle,
} from "@/db/schema";
import { deterministicProductSerialization as serialize, type ProductBundleValidation, type ProductDependency } from "@/lib/bundle/product-validator";
import { resolveBundleIdentity } from "@/lib/bundle/attribution";
import { productVersionId } from "@/lib/bundle/product-identity";
import { validateProductBundleAdmission } from "@/lib/bundle/product-admission";
import { currentCanonicalChapterEdition } from "@/lib/student/current-canonical-chapter-edition";
import { storage } from "@/lib/storage";
import { compareChapterMigrationCandidate, inspectArticleCardRebindPlan, planChapterSource } from "./chapter-migration-preflight";

/** Internal read-only operator call; no uploads, draft creation, queue, or learner table writes. */
export async function inspectChapterMigrationSource(
  importId: string,
  checksum: string,
  candidateBytes?: Uint8Array,
  ports = { database: db, store: storage },
) {
  return inspect(importId, checksum, candidateBytes, ports, false);
}

/** Separate read-only entrypoint. Nothing from this path is accepted by the migration writer. */
export async function inspectChapterCardRebindSource(importId: string, checksum: string, candidateBytes: Uint8Array, ports = {database: db, store: storage}) {
  return inspect(importId, checksum, candidateBytes, ports, true);
}

async function inspect(importId: string, checksum: string, candidateBytes: Uint8Array | undefined,
  ports: { database: typeof db; store: typeof storage }, cardDiagnostic: boolean) {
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
  return ports.database.transaction(
    async (tx) => {
      const snapshot = await readChapterMigrationSnapshot(tx, initial, archive.data);
      if (cardDiagnostic) {
        if (!candidate?.success) throw new Error("CHAPTER_MIGRATION_CARD_CANDIDATE_REQUIRED");
        const ids = archive.data.products.filter(p => p.productType === "flashcard" || p.productType === "flashcard_set").map(p => p.id);
        if (!ids.length) throw new Error("CHAPTER_MIGRATION_CARD_REBIND_TOPOLOGY");
        const owners = await tx.select({ kind:item.entityType, cardId: item.entityId, version: item.entityVersion, owner: imporBundle.id,
          ownerStatus: imporBundle.status, itemStatus: item.status }).from(item)
          .innerJoin(imporBundle, eq(imporBundle.id, item.imporBundleId)).where(and(
            inArray(item.entityType, ["flashcard","flashcard_set"]), inArray(item.entityId, ids), eq(imporBundle.bundleType, "product"),
            // Historical owners remain immutable, but cannot be silently republished with different pins.
            sql`${imporBundle.status} NOT IN ('rejected', 'withdrawn')`,
          ));
        const plan = inspectArticleCardRebindPlan(archive.data, candidate.data, snapshot, owners);
        if (!plan.proposal) throw Error("CHAPTER_MIGRATION_CARD_PROPOSAL_REQUIRED");
        const moves = plan.proposal.moves;
        const set = archive.data.products.find(p => p.productType === "flashcard_set")!;
        const physicalSetId = productVersionId(set.id,set.version);
        const [canonicalSet] = await tx.select().from(setFlashcard).where(eq(setFlashcard.id,physicalSetId));
        // Use the original receipt's reviewer/uploader, never the current operator. Legacy
        // archives may legitimately contain $UPLOADER / $APPROVING_REVIEWER sentinels.
        const witnessed = await tx.select({receiptId:publikasiBundle.id,reviewId:reviewBundle.id,uploaderId:imporBundle.requestedBy,
          approvingReviewerId:reviewBundle.reviewerId}).from(publikasiBundle)
          .innerJoin(imporBundle, eq(imporBundle.id, publikasiBundle.imporBundleId))
          .innerJoin(reviewBundle, and(eq(reviewBundle.id, publikasiBundle.approvedReviewId),
            eq(reviewBundle.imporBundleId, imporBundle.id), eq(reviewBundle.status,"approved")))
          .where(and(eq(imporBundle.id,importId),eq(publikasiBundle.status,"published"),eq(publikasiBundle.publicationHash,snapshot.publicationHash)));
        if (witnessed.length !== 1) throw Error("CHAPTER_MIGRATION_CARD_ATTRIBUTION_RECEIPT");
        const attribution = witnessed[0];
        if (canonicalSet?.generationHash !== set.generationHash || canonicalSet.version !== set.version ||
          canonicalSet.status !== "published" || canonicalSet.title !== set.title || canonicalSet.babId !== snapshot.chapterId ||
          canonicalSet.mataKuliahId !== snapshot.courseId ||
          canonicalSet.creatorId !== resolveBundleIdentity(set.creatorId,attribution) ||
          canonicalSet.curatorId !== (set.curatorId ? resolveBundleIdentity(set.curatorId,attribution) : null)) throw Error("CHAPTER_MIGRATION_CARD_SET_DRIFT");
        const canonicalMembers = await tx.select().from(flashcard).where(eq(flashcard.setFlashcardId,physicalSetId));
        const cards = archive.data.products.filter(p => p.productType === "flashcard");
        if (canonicalMembers.length !== cards.length || !cards.every(c => canonicalMembers.some(r =>
          r.id === productVersionId(c.id,c.version) && r.version === c.version && r.status === "published" &&
          r.generationHash === c.generationHash && r.front === c.front && r.back === c.back &&
          r.explanation === (c.explanation ?? null)))) throw Error("CHAPTER_MIGRATION_CARD_MEMBERSHIP_DRIFT");

        // Match the canonical publisher's card→Idea identity, membership and weight projection,
        // not just flashcard.generationHash: relational rows can drift independently of the archive.
        const declaredIdeas = cards.flatMap(card => {
          const cardId = productVersionId(card.id,card.version);
          return card.ideaLinks.map(link => ({id: "flashcard-ide-" + createHash("sha256")
            .update("flashcard-ide:" + cardId + ":" + link.id).digest("hex").slice(0,32),
            flashcardId:cardId, ideId:link.id, weight:link.weight}));
        });
        const liveIdeas = await tx.select({id:flashcardIde.id,flashcardId:flashcardIde.flashcardId,ideId:flashcardIde.ideId,
          weight:flashcardIde.weight}).from(flashcardIde).where(inArray(flashcardIde.flashcardId,canonicalMembers.map(c=>c.id)));
        const projectIdeas = (rows:typeof liveIdeas) => rows.map(row=>serialize(row)).sort();
        if (serialize(projectIdeas(declaredIdeas)) !== serialize(projectIdeas(liveIdeas)))
          throw Error("CHAPTER_MIGRATION_CARD_IDEA_DRIFT");
        const article = archive.data.products.find(p => p.productType === "article")!;
        const diktat = archive.data.products.find(p => p.productType === "diktat")!;
        const rawIncoming = await tx.select().from(edge).where(and(eq(edge.upstreamEntityType, "product"), or(
          and(eq(edge.upstreamEntityId, article.id), eq(edge.upstreamVersion, article.version)),
          and(eq(edge.upstreamEntityId, diktat.id), eq(edge.upstreamVersion, diktat.version)),
        )));
        // Earlier incoming joins enumerate owners; this separate check catches orphan edges with NO owner,
        // and nonstandard physical keys/reasons that the future exact CAS cannot use.
        const expected = archive.data.dependencies.filter(e => e.upstreamEntityType === "product" &&
          (e.upstreamEntityId === article.id || e.upstreamEntityId === diktat.id)).map(canonicalKey).sort();
        if (serialize(expected) !== serialize(rawIncoming.map(e => e.id).sort()) || rawIncoming.some(e => e.reason !== null))
          throw Error("CHAPTER_MIGRATION_CARD_CANONICAL_EDGE_DRIFT");
        const occupied = await tx.select({id: edge.id}).from(edge).where(or(inArray(edge.id, moves.map(m => canonicalKey(m.to))),
          and(eq(edge.upstreamEntityType,"product"),eq(edge.upstreamEntityId,article.id),eq(edge.upstreamVersion,plan.article.proposedVersion)))).limit(1);
        if (occupied.length) throw Error("CHAPTER_MIGRATION_CARD_TARGET_EDGE_OCCUPIED");
        const downstream = await tx.select({id:edge.id}).from(edge).where(and(eq(edge.upstreamEntityType,"product"),
          or(...moves.map(m => and(eq(edge.upstreamEntityId,m.from.downstreamEntityId),eq(edge.upstreamVersion,m.from.downstreamVersion)))))).limit(1);
        if (downstream.length) throw Error("CHAPTER_MIGRATION_CARD_FANOUT_UNSUPPORTED");
        const digest = (value: unknown) => createHash("sha256").update(serialize(value)).digest("hex");
        const witness = digest([attribution, set.cards, canonicalSet.id, canonicalSet.generationHash,
          canonicalSet.creatorId, canonicalSet.curatorId, projectIdeas(liveIdeas), ...canonicalMembers.map(c => [c.id,c.generationHash]).sort((a,b) => a[0].localeCompare(b[0]))]);
        return { ...plan, proposal: { ...plan.proposal, canonicalWitnessSha256: witness, sha256: digest([plan.proposal.sha256,witness]) } };
      }
      return candidate?.success
        ? compareChapterMigrationCandidate(archive.data, candidate.data, snapshot)
        : planChapterSource(archive.data, snapshot);
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

type Connection = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Bundle = Extract<ProductBundleValidation, { success: true }>["data"];
/** Caller must hold source and canonical locks when using this snapshot to mutate. */
export async function readChapterMigrationSnapshot(
  tx: Connection,
  initial: typeof imporBundle.$inferSelect,
  b: Bundle,
  excludeCandidateImportId?: string,
) {
  const { id: importId, checksum } = initial;
  if (b.checksum !== checksum || b.manifest.bundleId !== initial.bundleId)
    throw new Error("CHAPTER_MIGRATION_SOURCE_ARTIFACT");
  const a = b.products.find((p) => p.productType === "article"),
    d = b.products.find((p) => p.productType === "diktat");
  if (!a?.chapterId || !d) throw new Error("CHAPTER_MIGRATION_READING_PAIR_REQUIRED");
  const chapterId = a.chapterId;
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
    .where(
      and(
        inArray(item.entityId, [a.id, d.id]),
        excludeCandidateImportId ? ne(item.imporBundleId, excludeCandidateImportId) : undefined,
      ),
    );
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
    openDrafts: owners
      .filter((r) => r.id !== excludeCandidateImportId && !["published", "rejected", "withdrawn"].includes(r.status))
      .map((r) => r.id),
    article: article ?? null,
    diktat: diktat ?? null,
    items,
    history,
    incoming,
    outgoing,
  };
  return snapshot;
}

// Match the canonical publisher key, not the authored dependency ID. Hashes/freshness/reason
// are checked independently; neither the canonical key nor a comparison hash authorizes a write.
function canonicalKey(e: ProductDependency) {
  return "canonical-dependency-" + createHash("sha256").update("canonical-dependency:" + serialize([
    e.upstreamEntityType, e.upstreamEntityId, e.upstreamVersion, e.downstreamEntityType, e.downstreamEntityId, e.downstreamVersion,
  ])).digest("hex").slice(0,32);
}
