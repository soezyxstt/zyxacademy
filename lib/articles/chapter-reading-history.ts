import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { artikel, bagianArtikel, imporBundle, itemImporBundle, kemajuanBacaArtikel } from "@/db/schema";
import { readChapterProgressBinding, verifyChapterProgressBinding } from "@/lib/authoring/chapter-migration-aliases";
import { chapterSectionSemanticHashes } from "@/lib/authoring/chapter-progress-evidence";
import { parseAdmittedProductBundle } from "@/lib/bundle/product-staged-worker";
import { storage } from "@/lib/storage";
import type { ArticleReadingHistory } from "./progress-contract";

type Target = { id: string; version: number; courseId: string; chapterId: string | null };
type Ports = { database: typeof db; store: Pick<typeof storage, "download"> };
/** Separately attributed history, never an input to progress writes or rewards. */
export async function readChapterReadingHistory(
  studentId: string,
  target: Target,
  allows: () => Promise<boolean>,
  ports: Ports = { database: db, store: storage },
): Promise<ArticleReadingHistory | undefined> {
  const { database, store } = ports,
    chapterId = target.chapterId;
  if (!studentId || !chapterId || !(await allows())) return;
  const owner = await database
    .select({
      logicalId: itemImporBundle.entityId,
      importId: imporBundle.id,
      checksum: imporBundle.checksum,
      bundleId: imporBundle.bundleId,
      key: imporBundle.sourceUriOrKey,
      profile: imporBundle.version,
      generationHash: artikel.generationHash,
    })
    .from(artikel)
    .innerJoin(
      itemImporBundle,
      and(
        eq(itemImporBundle.entityType, "article"),
        eq(itemImporBundle.status, "published"),
        eq(itemImporBundle.entityVersion, artikel.version),
        sql`(case when ${itemImporBundle.entityVersion}=1 then ${itemImporBundle.entityId} else ${itemImporBundle.entityId}||':v'||${itemImporBundle.entityVersion}::text end)=${artikel.id}`,
      ),
    )
    .innerJoin(
      imporBundle,
      and(
        eq(imporBundle.id, itemImporBundle.imporBundleId),
        eq(imporBundle.bundleType, "product"),
        eq(imporBundle.status, "published"),
        eq(imporBundle.version, 5),
        sql`${imporBundle.validationReport}->>'productProfile'='article-learning.v5'`,
      ),
    )
    .where(
      and(
        eq(artikel.id, target.id),
        eq(artikel.mataKuliahId, target.courseId),
        eq(artikel.babId, chapterId),
        eq(artikel.status, "published"),
        eq(artikel.version, target.version),
      ),
    )
    .limit(2);
  if (owner.length !== 1) return;
  const [current] = owner;
  const provenance = await readChapterProgressBinding(database, target.courseId, current.logicalId);
  if (!provenance || !(await verifyChapterProgressBinding(database, provenance, target.id, chapterId))) return;
  const { pair, evidence } = { pair: provenance.pair, evidence: provenance.progressEvidence };
  const old = await database
    .select({
      key: bagianArtikel.sectionKey,
      title: bagianArtikel.title,
      percent: kemajuanBacaArtikel.maxReadPercent,
      completedAt: kemajuanBacaArtikel.completedAt,
      seconds: kemajuanBacaArtikel.timeSpentSeconds,
      lastReadAt: kemajuanBacaArtikel.lastReadAt,
    })
    .from(kemajuanBacaArtikel)
    .innerJoin(
      bagianArtikel,
      and(
        eq(bagianArtikel.id, kemajuanBacaArtikel.bagianArtikelId),
        eq(bagianArtikel.artikelId, pair.oldId),
        eq(bagianArtikel.version, pair.oldVersion),
      ),
    )
    .where(
      and(
        eq(kemajuanBacaArtikel.penggunaId, studentId),
        eq(kemajuanBacaArtikel.artikelId, pair.oldId),
        eq(kemajuanBacaArtikel.artikelVersion, pair.oldVersion),
      ),
    )
    .limit(257);
  if (!old.length || old.length > 256) return;
  const mapped = await database
    .select({ id: bagianArtikel.id, key: bagianArtikel.sectionKey })
    .from(bagianArtikel)
    .where(
      and(
        eq(bagianArtikel.artikelId, target.id),
        eq(bagianArtikel.version, target.version),
        eq(bagianArtikel.status, "published"),
      ),
    )
    .limit(257);
  if (mapped.length > 256) return;
  let reviewed = new Map<string, string>();
  const uncertain = new Set<string>();
  if (
    evidence &&
    evidence.sourceChecksum === provenance.sourceChecksum &&
    evidence.targetChecksum === provenance.targetChecksum
  ) {
    reviewed = new Map(evidence.sections.map((s) => [s.key, s.semanticHash]));
    if (current.importId !== provenance.targetImportId || current.checksum !== provenance.targetChecksum) {
      // Later revisions re-prove against their current admitted immutable archive;
      // unavailability of that archive downgrades to labeled history, not credit.
      try {
        const bundle = store.download && parseAdmittedProductBundle(await store.download(current.key), current);
        const a =
          bundle &&
          bundle.manifest.schemaVersion === "product-bundle.v5" &&
          bundle.products.filter((p) => p.productType === "article").find((p) => p.id === current.logicalId);
        if (!a || a.schemaVersion !== "article.v5" || a.version !== target.version ||
          a.generationHash !== current.generationHash || a.chapterId !== chapterId || a.examScope)
          throw new Error("ARTICLE_HISTORY_ARCHIVE_UNAVAILABLE");
        const hashes = chapterSectionSemanticHashes(a);
        reviewed = new Map([...reviewed].filter(([key, hash]) => hashes.get(key) === hash));
      } catch {
        for (const key of reviewed.keys()) uncertain.add(key);
        reviewed.clear();
      }
    }
  }
  if (!(await allows()) || !(await verifyChapterProgressBinding(database, provenance, target.id, chapterId))) return;
  const idsByKey = new Map(mapped.map((s) => [s.key, s.id]));
  const rows = old.map((row) => ({
    id: idsByKey.get(row.key),
    same: reviewed.has(row.key),
    blocked: uncertain.has(row.key),
    key: row.key,
    title: row.title,
    completed: Boolean(row.completedAt) || row.percent >= 90,
    seconds: row.seconds,
    percent: row.percent,
    lastReadAt: row.lastReadAt.toISOString(),
  }));
  return {
    sourceVersion: pair.oldVersion,
    completedSections: rows.filter((row) => row.completed).length,
    unchangedCompletedSections: rows.filter((row) => row.id && row.same && row.completed).length,
    blockedSectionIds: rows.flatMap((row) => row.id && row.completed && row.blocked ? [row.id] : []),
    retiredSections: rows
      .filter((row) => !row.id)
      .map((row) => ({
        key: row.key,
        title: row.title,
        completed: row.completed,
        maxReadPercent: row.percent,
        timeSpentSeconds: row.seconds,
        lastReadAt: row.lastReadAt,
      })),
    sections: Object.fromEntries(
      rows.flatMap(({ id, same, completed, seconds, percent, lastReadAt }) =>
        id
          ? [
              [
                id,
                {
                  relation: same ? "unchanged" : "historic",
                  completed,
                  maxReadPercent: percent,
                  timeSpentSeconds: seconds,
                  lastReadAt,
                },
              ],
            ]
          : [],
      ),
    ),
  };
}
