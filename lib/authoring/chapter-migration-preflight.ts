import { createHash } from "node:crypto";
import {
  deterministicProductSerialization as serialize,
  type ProductBundleValidation,
  type ProductDependency,
  type ProductEntity,
} from "@/lib/bundle/product-validator";
import { productVersionId } from "@/lib/bundle/product-identity";

type Bundle = Extract<ProductBundleValidation, { success: true }>["data"];
export type ChapterInventoryItem = {
  entityType: string;
  entityId: string;
  entityVersion: number;
  entityHash: string;
  status: string;
};
type LiveReading = {
  id: string;
  version: number;
  status: string;
  sourceHash: string;
  generationHash: string;
  mataKuliahId: string;
  babId: string | null;
  examScope: unknown;
};
type PublishedPin = Omit<ProductDependency, "id" | "downstreamEntityType" | "upstreamEntityType"> & {
  owner: string;
  downstreamEntityType: string;
  upstreamEntityType: string;
};
export type ChapterSourceSnapshot = {
  importId: string;
  rootId: string;
  checksum: string;
  courseId: string;
  chapterId: string;
  publicationHash: string;
  publishedOwners: string[];
  openDrafts: string[];
  items: ChapterInventoryItem[];
  history: { entityType: string; entityId: string; entityVersion: number }[];
  article: (LiveReading & { slug: string }) | null;
  diktat: (LiveReading & { fileKey: string | null }) | null;
  incoming: PublishedPin[];
  outgoing: Omit<PublishedPin, "owner">[];
};

const hash = (value: unknown) => createHash("sha256").update(serialize(value)).digest("hex");
function requireCondition(value: unknown, message: string): asserts value {
  if (!value) throw new Error(`CHAPTER_MIGRATION_${message}`);
}
const inventoryKey = (i: Pick<ChapterInventoryItem, "entityType" | "entityId" | "entityVersion">) =>
  JSON.stringify([i.entityType, i.entityId, i.entityVersion]);
const pinKey = (p: Omit<PublishedPin, "owner">) =>
  serialize([
    p.upstreamEntityType,
    p.upstreamEntityId,
    p.upstreamVersion,
    p.upstreamHash,
    p.downstreamEntityType,
    p.downstreamEntityId,
    p.downstreamVersion,
    p.downstreamHash,
    p.freshness,
  ]);
const sorted = (v: string[]) => [...v].sort();

/** A source compatibility report, never an approval, reservation, or authorization to publish. */
export function planChapterSource(bundle: Bundle, s: ChapterSourceSnapshot) {
  return planSource(bundle, s);
}

/** Only the standalone read-only operator supplies this additional ownership snapshot.
 * Normal staging, rehearsal and publication call the strict, original comparator. */
export type ArticleCardOwnership = { kind: string; cardId: string; version: number; owner: string; ownerStatus: string; itemStatus: string }[];
function planSource(bundle: Bundle, s: ChapterSourceSnapshot, owners?: ArticleCardOwnership) {
  requireCondition(
    bundle.manifest.schemaVersion === "product-bundle.v3" && bundle.checksum === s.checksum,
    "SOURCE_IDENTITY",
  );
  requireCondition(s.publishedOwners.length === 1 && s.publishedOwners[0] === s.importId, "LIVE_OWNER_AMBIGUOUS");
  requireCondition(
    s.publicationHash ===
      hash({ bundleChecksum: bundle.checksum, productIds: sorted(bundle.products.map((p) => `${p.id}:${p.version}`)) }),
    "PUBLICATION_RECEIPT",
  );
  const expectedItems = [
    ...bundle.products.map((p) => ({
      entityType: p.productType,
      entityId: p.id,
      entityVersion: p.version,
      entityHash: hash(p),
    })),
    ...bundle.dependencies.map((d) => ({
      entityType: "dependency",
      entityId: d.id,
      entityVersion: d.downstreamVersion,
      entityHash: hash(d),
    })),
  ];
  const expected = new Map(expectedItems.map((i) => [inventoryKey(i), i.entityHash]));
  requireCondition(
    expected.size === expectedItems.length &&
      expected.size === s.items.length &&
      s.items.every((i) => i.status === "published" && expected.get(inventoryKey(i)) === i.entityHash) &&
      new Set(s.items.map(inventoryKey)).size === expected.size,
    "INVENTORY_DRIFT",
  );
  const articles = bundle.products.filter((p) => p.productType === "article");
  const diktats = bundle.products.filter((p) => p.productType === "diktat");
  requireCondition(articles.length === 1 && diktats.length === 1, "READING_PAIR_REQUIRED");
  const [a] = articles,
    [d] = diktats;
  requireCondition(
    !a.examScope &&
      !d.examScope &&
      a.chapterId === s.chapterId &&
      d.chapterId === s.chapterId &&
      bundle.products.every(
        (p) => p.courseId === bundle.manifest.courseId && (!p.chapterId || p.chapterId === s.chapterId),
      ),
    "CHAPTER_SCOPE",
  );
  requireCondition(
    d.sourceArticleId === a.id && d.sourceArticleVersion === a.version && d.sourceArticleHash === a.generationHash,
    "ARTICLE_PIN",
  );
  const checkLive = (row: LiveReading | null, p: ProductEntity) =>
    row &&
    row.id === productVersionId(p.id, p.version) &&
    row.version === p.version &&
    row.sourceHash === p.sourceHash &&
    row.generationHash === p.generationHash &&
    row.status === "published" &&
    row.babId === s.chapterId &&
    row.mataKuliahId === s.courseId &&
    row.examScope == null;
  requireCondition(
    checkLive(s.article, a) && s.article?.slug && checkLive(s.diktat, d) && s.diktat?.fileKey,
    "CANONICAL_READING_DRIFT",
  );
  const retained = bundle.products.filter((p) => p !== a && p !== d);
  requireCondition(
    retained.every((p) => p.productType === "flashcard" || p.productType === "flashcard_set"),
    "NON_READING_PRODUCT_UNSUPPORTED",
  );
  requireCondition(new Set(bundle.products.map((p) => p.id)).size === bundle.products.length, "AMBIGUOUS_LOGICAL_ID");
  requireCondition(
    bundle.dependencies.every((e) => e.freshness === "UP_TO_DATE"),
    "STALE_SOURCE_PIN",
  );
  const outgoing = s.outgoing.filter((e) =>
    bundle.products.some(
      (p) =>
        p.id === e.downstreamEntityId && p.productType === e.downstreamEntityType && p.version === e.downstreamVersion,
    ),
  );
  requireCondition(
    serialize(sorted(outgoing.map(pinKey))) === serialize(sorted(bundle.dependencies.map(pinKey))),
    "CANONICAL_PIN_DRIFT",
  );
  const incoming = bundle.dependencies.filter(
    (e) => e.upstreamEntityType === "product" && [a.id, d.id].includes(e.upstreamEntityId),
  );
  const validPair = incoming.filter(
    (e) =>
      e.upstreamEntityId === a.id &&
      e.upstreamVersion === a.version &&
      e.upstreamHash === a.generationHash &&
      e.downstreamEntityType === "diktat" &&
      e.downstreamEntityId === d.id &&
      e.downstreamVersion === d.version &&
      e.downstreamHash === d.generationHash,
  );
  requireCondition(validPair.length === 1, "MISSING_LINEAGE_EDGE");
  const cardPins = incoming.filter(e => e !== validPair[0]);
  if (!owners) {
    requireCondition(incoming.length === 1, "DEPENDENT_PRODUCT_REBIND_REQUIRED");
    requireCondition(
      s.incoming.length === 1 && s.incoming[0].owner === s.importId && pinKey(s.incoming[0]) === pinKey(validPair[0]),
      "LIVE_DEPENDENT_PIN_DRIFT",
    );
  } else {
    // First pilot: one same-import set and its nine unchanged cards. No external or Diktat fanout.
    const sets = retained.filter(p => p.productType === "flashcard_set");
    const cards = retained.filter(p => p.productType === "flashcard");
    const set = sets[0];
    requireCondition(cardPins.length === 10 && new Set(cardPins.map(e => e.downstreamEntityId)).size === 10 &&
      sets.length === 1 && cards.length === 9 && set?.cards.length === 9 &&
      serialize(sorted(set.cards)) === serialize(sorted(cards.map(c => c.id))) &&
      cards.every(c => c.setId === set.id), "CARD_REBIND_TOPOLOGY");
    for (const e of cardPins) {
      const c = retained.find(p => p.id === e.downstreamEntityId);
      requireCondition(c && (c.productType === "flashcard" || c.productType === "flashcard_set") && e.downstreamEntityType === c.productType &&
        c.version === e.downstreamVersion && c.generationHash === e.downstreamHash &&
        e.upstreamEntityId === a.id && e.upstreamVersion === a.version && e.upstreamHash === a.generationHash,
        "CARD_REBIND_TOPOLOGY");
      const hits = owners.filter(o => o.kind === c.productType && o.cardId === c.id);
      requireCondition(hits.length === 1 && hits[0].version === c.version && hits[0].owner === s.importId && hits[0].ownerStatus === "published" &&
        hits[0].itemStatus === "published", "CARD_REBIND_OWNERSHIP");
    }
    requireCondition(s.incoming.every(e => e.owner === s.importId) &&
      serialize(sorted(s.incoming.map(pinKey))) === serialize(sorted(incoming.map(pinKey))),
      "LIVE_DEPENDENT_PIN_DRIFT");
    requireCondition(s.openDrafts.length === 0, "CARD_REBIND_OPEN_DRAFT");
  }
  const next = (p: ProductEntity) => {
    const rows = s.history.filter((i) => i.entityType === p.productType && i.entityId === p.id);
    requireCondition(
      rows.some((i) => i.entityVersion === p.version) &&
        rows.every(
          (i) =>
            Number.isSafeInteger(i.entityVersion) && i.entityVersion >= 1 && i.entityVersion < Number.MAX_SAFE_INTEGER,
        ),
      "VERSION_HISTORY",
    );
    return rows.reduce((floor, i) => Math.max(floor, i.entityVersion), 0) + 1;
  };
  const report = {
    schema: "chapter-migration-source-plan.v1",
    sourceImport: s.importId,
    root: s.rootId,
    sourceChecksum: s.checksum,
    course: s.courseId,
    chapter: s.chapterId,
    article: { id: a.id, previousPhysicalId: s.article.id, previousSlug: s.article.slug, proposedVersion: next(a) },
    diktat: {
      id: d.id,
      previousPhysicalId: s.diktat.id,
      previousObjectKeyHash: hash(s.diktat.fileKey),
      proposedVersion: next(d),
    },
    retainedProducts: sorted(retained.map((p) => serialize([p.productType, p.id, p.version, hash(p)]))),
    retainedPins: sorted(
      bundle.dependencies.filter((e) => retained.some((p) => p.id === e.downstreamEntityId)).map((e) => hash(e)),
    ),
    ...(owners ? { rebindSourcePins: sorted(cardPins.map(e => hash(e))), sourceReceipt: s.publicationHash } : {}),
    openDrafts: sorted(s.openDrafts),
    publicationAuthorized: false as const,
  };
  return { ...report, planHash: hash(report) };
}

/** Compare *admitted* archives. The staging operator admits the candidate before calling this. */
export function compareChapterMigrationCandidate(source: Bundle, proposed: Bundle, snapshot: ChapterSourceSnapshot) {
  return compare(source, proposed, snapshot);
}

export function inspectArticleCardRebindPlan(source: Bundle, proposed: Bundle, snapshot: ChapterSourceSnapshot, owners: ArticleCardOwnership) {
  return compare(source, proposed, snapshot, owners);
}

function compare(source: Bundle, proposed: Bundle, snapshot: ChapterSourceSnapshot, owners?: ArticleCardOwnership) {
  const plan = planSource(source, snapshot, owners);
  requireCondition(
    proposed.manifest.schemaVersion === "product-bundle.v5" &&
      proposed.manifest.courseId === source.manifest.courseId &&
      proposed.checksum !== source.checksum,
    "TARGET_PROFILE",
  );
  requireCondition(
    proposed.products.length === source.products.length &&
      new Set(proposed.products.map((p) => p.id)).size === proposed.products.length,
    "TARGET_INVENTORY",
  );
  const article = proposed.products.find((p) => p.productType === "article"),
    diktat = proposed.products.find((p) => p.productType === "diktat");
  requireCondition(
    article?.id === plan.article.id &&
      article.schemaVersion === "article.v5" &&
      article.version === plan.article.proposedVersion &&
      !article.examScope &&
      article.chapterId === plan.chapter,
    "TARGET_ARTICLE",
  );
  requireCondition(
    diktat?.id === plan.diktat.id &&
      diktat.schemaVersion === "diktat.v4" &&
      diktat.version === plan.diktat.proposedVersion &&
      !diktat.examScope &&
      diktat.chapterId === plan.chapter,
    "TARGET_DIKTAT",
  );
  const oldArticle = source.products.find((p) => p.productType === "article")!;
  const oldDiktat = source.products.find((p) => p.productType === "diktat")!;
  requireCondition(
    oldArticle.slug === article.slug &&
      oldArticle.sections.every((s) =>
        article.sections.some((c) => c.id === s.id && c.slug === s.slug && c.learningSectionId === s.learningSectionId),
      ),
    "TARGET_SECTIONS",
  );
  for (const [former, next] of [
    [oldArticle, article],
    [oldDiktat, diktat],
  ] as const) {
    const { generationHash, ...content } = next;
    requireCondition(
      next.courseId === former.courseId &&
        next.creatorId === former.creatorId &&
        next.curatorId === former.curatorId &&
        next.sourceHash === former.sourceHash &&
        serialize(next.ideaLinks) === serialize(former.ideaLinks) &&
        serialize(next.sourceRefs) === serialize(former.sourceRefs),
      "TARGET_PROVENANCE",
    );
    requireCondition(
      hash(content) === generationHash && generationHash !== former.generationHash,
      "TARGET_GENERATION_HASH",
    );
  }
  requireCondition(
    diktat.sourceArticleId === article.id &&
      diktat.sourceArticleVersion === article.version &&
      diktat.sourceArticleHash === article.generationHash,
    "TARGET_ARTICLE_PIN",
  );
  const retained = proposed.products.filter((p) => p !== article && p !== diktat);
  requireCondition(
    serialize(sorted(retained.map((p) => serialize([p.productType, p.id, p.version, hash(p)])))) ===
      serialize(plan.retainedProducts),
    "TARGET_PROTECTED_PRODUCT_CHANGED",
  );
  // No change to previously published cards or their dependency IDs, hashes or versions.
  const pins = proposed.dependencies.filter((e) => retained.some((p) => p.id === e.downstreamEntityId));
  const sourcePins = source.dependencies.filter(e => retained.some(p => p.id === e.downstreamEntityId));
  const moves = owners ? sourcePins.filter(e => e.upstreamEntityType === "product" && e.upstreamEntityId === oldArticle.id)
    .map(from => ({ from, to: { ...from, upstreamVersion: article.version, upstreamHash: article.generationHash } }))
    .sort((l, r) => l.from.id < r.from.id ? -1 : 1) : [];
  const projected = new Map(moves.map(m => [m.from.id, m.to]));
  const expectedPins = owners ? sorted(sourcePins.map(e => hash(projected.get(e.id) ?? e))) : plan.retainedPins;
  requireCondition(serialize(sorted(pins.map(e => hash(e)))) === serialize(expectedPins), "TARGET_PROTECTED_PIN_CHANGED");
  const bound = new Set([article.id, diktat.id]);
  const keys = (bundle: Bundle) =>
    sorted(
      bundle.dependencies
        .filter((e) => bound.has(e.downstreamEntityId))
        .map((e) => {
          // Preserve source provenance and topology. Only the paired Article -> Diktat
          // may rebind its upstream; the target of all reading pins must be the new edition.
          const to = bundle.products.find((p) => p.id === e.downstreamEntityId);
          requireCondition(
            to &&
              e.downstreamEntityType === to.productType &&
              e.downstreamVersion === to.version &&
              e.downstreamHash === to.generationHash &&
              e.freshness === "UP_TO_DATE",
            "TARGET_READING_PIN",
          );
          const paired = e.upstreamEntityType === "product" && e.upstreamEntityId === article.id && to.id === diktat.id;
          if (paired) {
            const a = bundle.products.find((p) => p.id === article.id)!;
            requireCondition(
              e.upstreamVersion === a.version && e.upstreamHash === a.generationHash,
              "TARGET_ARTICLE_PIN",
            );
          }
          return serialize([
            e.upstreamEntityType,
            e.upstreamEntityId,
            paired ? null : e.upstreamVersion,
            paired ? null : e.upstreamHash,
            e.downstreamEntityType,
            e.downstreamEntityId,
          ]);
        }),
    );
  requireCondition(serialize(keys(source)) === serialize(keys(proposed)), "TARGET_READING_PIN_TOPOLOGY");
  return {
    ...plan,
    ...(owners ? { proposal: { schema: "chapter-article-card-rebind.v1" as const, moves,
      sourceReceipt: snapshot.publicationHash, sha256: hash([snapshot.publicationHash, plan.planHash, proposed.checksum, moves]),
      writeAuthorized: false as const } } : {}),
    candidateChecksum: proposed.checksum,
    comparisonHash: hash([plan.planHash, proposed.checksum]),
    publicationAuthorized: false as const,
  };
}
