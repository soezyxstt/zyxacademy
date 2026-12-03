import { chapterProgressEvidenceSchema, type ChapterProgressEvidence } from "./chapter-progress-evidence";
import { createHash } from "node:crypto";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  artikel,
  auditMutasi,
  bab,
  diktatMateri,
  imporBundle,
  itemImporBundle,
  mataKuliah,
  publikasiBundle,
} from "@/db/schema";
import { productVersionId } from "@/lib/bundle/product-identity";
import { currentCanonicalChapterEdition } from "@/lib/student/current-canonical-chapter-edition";

const text = z.string().min(1);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const version = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const pair = z
  .object({
    kind: z.enum(["article", "diktat"]),
    logicalId: text,
    oldId: text,
    oldSlug: text.optional(),
    oldVersion: version,
    oldHash: digest,
    newId: text,
    newVersion: version,
    newHash: digest,
  })
  .strict();
const binding = z.object({
  rootId: text,
  sourceImportId: text,
  sourceChecksum: digest,
  sourceBundleVersion: z.literal(4).optional(),
  releasePlanHash: digest.optional(),
  targetImportId: text,
  targetChecksum: digest,
  courseId: text,
  chapterId: text,
});
const record = binding
  .extend({
    schema: z.literal("chapter-reading-alias.v1"),
    pair,
    progressEvidence: chapterProgressEvidenceSchema.optional(),
  })
  .strict();
const progressId = (course: string, logicalId: string) =>
  aliasId(course, "progress-v1:" + logicalId).replace("chapter-route-", "chapter-progress-");
type RecordV1 = z.infer<typeof record>;
export type ChapterReadingAliasInput = z.infer<typeof binding> & {
  actorId: string;
  pairs: z.infer<typeof pair>[];
  progressEvidence?: ChapterProgressEvidence;
};
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Reader = Pick<Tx, "select" | "execute">;
const entityType = "chapter_reading_alias";
const action = "migration_committed";
const aliasId = (course: string, route: string) =>
  "chapter-route-" +
  createHash("sha256")
    .update(JSON.stringify([course, route]))
    .digest("hex");
const aliasRoutes = (p: RecordV1["pair"]) => new Set(p.oldSlug ? [p.oldId, p.oldSlug] : [p.oldId]);

export async function hasChapterReadingAliasCollision(tx: Reader, courseId: string, pairs: ChapterReadingAliasInput["pairs"]) {
  const routes = pairs.flatMap(p => [...aliasRoutes(p)]);
  if (!routes.length) return false;
  if (new Set(routes).size !== routes.length) return true;
  const [occupied] = await tx.select({ id: auditMutasi.id }).from(auditMutasi)
    .where(inArray(auditMutasi.id, routes.map(route => aliasId(courseId, route)))).limit(1);
  if (occupied) return true;
  // The retiring editions own these routes until this release withdraws them.
  const articles = await tx.select({ id: artikel.id }).from(artikel).where(and(
    eq(artikel.mataKuliahId, courseId), eq(artikel.status, "published"),
    or(inArray(artikel.id, routes), inArray(artikel.slug, routes)),
  ));
  const diktats = await tx.select({ id: diktatMateri.id }).from(diktatMateri).where(and(
    eq(diktatMateri.mataKuliahId, courseId), eq(diktatMateri.status, "published"), inArray(diktatMateri.id, routes),
  ));
  return articles.some(({ id }) => !pairs.some(p => p.kind === "article" && p.oldId === id))
    || diktats.some(({ id }) => !pairs.some(p => p.kind === "diktat" && p.oldId === id));
}

function projected(p: RecordV1["pair"]) {
  return (
    p.newVersion > p.oldVersion &&
    p.oldHash !== p.newHash &&
    productVersionId(p.logicalId, p.oldVersion) === p.oldId &&
    productVersionId(p.logicalId, p.newVersion) === p.newId &&
    (p.kind === "article" ? !!p.oldSlug : p.oldSlug === undefined)
  );
}

/** Follow exact published lineage, not labels, course names or string suffixes. */
async function verifyOwners(tx: Reader, b: RecordV1) {
  const sourceBinding = b.releasePlanHash ? sql`
      and exists(select 1 from chain where id=${b.targetImportId} and checksum=${b.targetChecksum})
      and exists(select 1 from ${auditMutasi} release
        where release.id=${`audit-release-${b.releasePlanHash}`} and release.entity_type='authoring_release'
          and release.action='release_published' and release.entity_id=${b.releasePlanHash}
          and release.after_snapshot->'manifest'->'entries' @> ${JSON.stringify([{
            importId: b.targetImportId, revision: b.targetChecksum, rootImportId: b.rootId,
            replaces: { importId: b.sourceImportId, sha256: b.sourceChecksum, schemaVersion: "product-bundle.v3",
              aliases: [{ from: b.pair.oldId, to: b.pair.newId, kind: b.pair.kind, ...(b.pair.oldSlug ? { oldSlug: b.pair.oldSlug } : {}) }] },
          }])}::jsonb)
    ` : sql`
      and exists(select 1 from chain where id=${b.targetImportId} and checksum=${b.targetChecksum}
        and report->'revisionLineage'->>'baseImportId'=${b.sourceImportId} and report->'revisionLineage'->>'baseRevision'=${b.sourceChecksum})
      and exists(select 1 from chain where id=${b.sourceImportId} and checksum=${b.sourceChecksum})
    `;
  const { rows } = await tx.execute<{ id: string; version: number }>(sql`
    with recursive live as (
      select i.* from ${imporBundle} i join ${mataKuliah} c on c.id = ${b.courseId}
      where i.bundle_type = 'product' and i.status = 'published'
        and i.course_id in (c.id,c.legacy_course_id)
        and (i.id = ${b.rootId} or (i.validation_report->'revisionLineage'->>'schema' = 'authoring-revision.v1'
          and i.validation_report->'revisionLineage'->>'rootImportId' = ${b.rootId}))
    ), chain(id,checksum,report) as (
      select id,checksum,validation_report from live
      union
      select i.id,i.checksum,i.validation_report from chain child join ${imporBundle} i
        on i.id = child.report->'revisionLineage'->>'previousImportId'
        and i.checksum = child.report->'revisionLineage'->>'previousRevision'
      where child.report->'revisionLineage'->>'schema' = 'authoring-revision.v1'
        and child.report->'revisionLineage'->>'rootImportId' = ${b.rootId}
        and i.bundle_type = 'product'
    )
    select l.id, it.entity_version as version from live l
    join ${itemImporBundle} it on it.impor_bundle_id=l.id and it.status='published'
       and it.entity_type=${b.pair.kind} and it.entity_id=${b.pair.logicalId}
    where l.version=5 and l.validation_report->>'productProfile'='article-learning.v5' and l.validation_report->'valid'='true'::jsonb
      and (select count(*) from live)=1 and it.entity_version>=${b.pair.newVersion}
      and not exists(select 1 from ${itemImporBundle} other join ${imporBundle} o on o.id=other.impor_bundle_id
        where o.id<>l.id and o.status='published' and o.bundle_type='product' and other.status='published'
          and other.entity_type=it.entity_type and other.entity_id=it.entity_id and other.entity_version=it.entity_version)
      and exists(select 1 from ${publikasiBundle} r where r.impor_bundle_id=l.id and r.status='published')
      ${sourceBinding}
      and exists(select 1 from chain where id=${b.rootId})
      and exists(select 1 from ${imporBundle} src join ${mataKuliah} c on c.id=${b.courseId}
        join ${itemImporBundle} it on it.impor_bundle_id=src.id join ${publikasiBundle} r on r.impor_bundle_id=src.id
        where src.id=${b.sourceImportId} and src.checksum=${b.sourceChecksum} and src.bundle_type='product' and src.version=${b.sourceBundleVersion ?? 3} and src.status='withdrawn'
          and src.course_id in (c.id,c.legacy_course_id) and it.status='withdrawn' and r.status='withdrawn'
          and it.entity_type=${b.pair.kind} and it.entity_id=${b.pair.logicalId} and it.entity_version=${b.pair.oldVersion})
      and exists(select 1 from ${imporBundle} target join ${mataKuliah} c on c.id=${b.courseId}
        join ${itemImporBundle} it on it.impor_bundle_id=target.id join ${publikasiBundle} r on r.impor_bundle_id=target.id
        where target.id=${b.targetImportId} and target.checksum=${b.targetChecksum} and target.bundle_type='product' and target.version=5
          and target.validation_report->>'productProfile'='article-learning.v5' and target.validation_report->'valid'='true'::jsonb
          and target.course_id in (c.id,c.legacy_course_id) and target.status in ('published','withdrawn')
          and it.status=target.status and r.status=target.status and it.entity_type=${b.pair.kind} and it.entity_id=${b.pair.logicalId}
          and it.entity_version=${b.pair.newVersion})
      limit 2`);
  return rows.length === 1 ? { id: rows[0].id, version: Number(rows[0].version) } : null;
}

async function reading(tx: Reader, kind: RecordV1["pair"]["kind"], id: string, published: boolean) {
  const table = kind === "article" ? artikel : diktatMateri;
  const rows = await tx
    .select({
      id: table.id,
      courseId: table.mataKuliahId,
      chapterId: table.babId,
      examScope: table.examScope,
      generationHash: table.generationHash,
      version: table.version,
      slug: kind === "article" ? artikel.slug : sql<string | null>`null`,
      hasPdf: kind === "diktat" ? sql<boolean>`nullif(${diktatMateri.fileKey},'') is not null` : sql<boolean>`false`,
    })
    .from(table)
    .where(
      and(
        eq(table.id, id),
        eq(table.status, published ? "published" : "withdrawn"),
        published ? currentCanonicalChapterEdition(kind) : undefined,
      ),
    )
    .limit(1);
  return rows[0];
}

async function verify(tx: Reader, b: RecordV1, install: boolean) {
  if (!projected(b.pair)) return null;
  const current = await verifyOwners(tx, b);
  if (!current || !Number.isSafeInteger(current.version) || (install && current.id !== b.targetImportId)) return null;
  const physical = productVersionId(b.pair.logicalId, current.version);
  const old = await reading(tx, b.pair.kind, b.pair.oldId, false);
  const live = await reading(tx, b.pair.kind, physical, true);
  if (
    !old ||
    !live ||
    [old, live].some((r) => r.courseId !== b.courseId || r.chapterId !== b.chapterId || r.examScope !== null) ||
    old.version !== b.pair.oldVersion ||
    old.generationHash !== b.pair.oldHash ||
    (b.pair.kind === "article" && old.slug !== b.pair.oldSlug) ||
    (b.pair.kind === "diktat" && !live.hasPdf) ||
    live.version !== current.version ||
    (current.version === b.pair.newVersion && live.generationHash !== b.pair.newHash)
  )
    return null;
  const [articleHits, diktatHits] = await Promise.all([
    tx
      .select({ id: artikel.id })
      .from(artikel)
      .where(
        and(
          eq(artikel.status, "published"),
          eq(artikel.mataKuliahId, b.courseId),
          or(eq(artikel.id, physical), eq(artikel.slug, physical)),
        ),
      )
      .limit(2),
    tx
      .select({ id: diktatMateri.id })
      .from(diktatMateri)
      .where(
        and(
          eq(diktatMateri.status, "published"),
          eq(diktatMateri.mataKuliahId, b.courseId),
          eq(diktatMateri.id, physical),
        ),
      )
      .limit(1),
  ]);
  if (
    articleHits.length + diktatHits.length !== 1 ||
    (b.pair.kind === "article" ? articleHits : diktatHits)[0]?.id !== physical
  )
    return null;
  const [chapter] = await tx
    .select({ legacyChapterId: bab.legacyChapterId })
    .from(bab)
    .where(and(eq(bab.id, b.chapterId), eq(bab.mataKuliahId, b.courseId), eq(bab.status, "active")))
    .limit(1);
  return chapter
    ? { id: physical, kind: b.pair.kind, chapterId: b.chapterId, legacyChapterId: chapter.legacyChapterId }
    : null;
}

/** Call only from the same release transaction after successful publish AND withdrawal. */
export async function installChapterReadingMigrationAliases(tx: Tx, input: ChapterReadingAliasInput) {
  const { actorId, pairs, progressEvidence, ...ids } = input;
  const articleCount = pairs.filter(p => p.kind === "article").length;
  const uniqueProducts = new Set(pairs.map(p => p.logicalId)).size === pairs.length;
  if (!actorId || !uniqueProducts || (ids.releasePlanHash
    ? ids.sourceBundleVersion !== undefined || pairs.length === 0 || !!progressEvidence
    : articleCount !== 1 || (ids.sourceBundleVersion !== 4 && pairs.length !== 2)))
    throw new Error("CHAPTER_ALIAS_PAIR_REQUIRED");
  for (const p of pairs) {
    const b = record.parse({
      ...ids,
      schema: "chapter-reading-alias.v1",
      pair: p,
      ...(p.kind === "article" && progressEvidence ? { progressEvidence } : {}),
    });
    if (
      b.progressEvidence &&
      (b.progressEvidence.sourceChecksum !== b.sourceChecksum ||
        b.progressEvidence.targetChecksum !== b.targetChecksum ||
        new Set(b.progressEvidence.sections.map((s) => s.key)).size !== b.progressEvidence.sections.length)
    )
      throw new Error("CHAPTER_PROGRESS_EVIDENCE_IDENTITY");
    if (!(await verify(tx, b, true))) throw new Error("CHAPTER_ALIAS_INVALID_RELEASE");
    for (const route of aliasRoutes(p)) {
      const id = aliasId(b.courseId, route);
      const existingArticle = await tx
        .select({ id: artikel.id })
        .from(artikel)
        .where(
          and(
            eq(artikel.status, "published"),
            eq(artikel.mataKuliahId, b.courseId),
            or(eq(artikel.id, route), eq(artikel.slug, route)),
          ),
        )
        .limit(1);
      const existingDiktat = await tx
        .select({ id: diktatMateri.id })
        .from(diktatMateri)
        .where(
          and(
            eq(diktatMateri.status, "published"),
            eq(diktatMateri.mataKuliahId, b.courseId),
            eq(diktatMateri.id, route),
          ),
        )
        .limit(1);
      if (existingArticle.length || existingDiktat.length) throw new Error("CHAPTER_ALIAS_ROUTE_COLLISION");
      await tx
        .insert(auditMutasi)
        .values({
          id,
          actorId,
          entityType,
          entityId: route,
          action,
          afterSnapshot: b,
          courseId: b.courseId,
          correlationId: b.rootId,
          outcome: "success",
        })
        .onConflictDoNothing({ target: auditMutasi.id });
      const stored = await entry(tx, b.courseId, route);
      if (!stored || JSON.stringify(stored) !== JSON.stringify(b)) throw new Error("CHAPTER_ALIAS_ROUTE_COLLISION");
    }
    if (p.kind === "article") {
      const id = progressId(b.courseId, p.logicalId),
        provenanceType = "chapter_reading_progress";
      await tx
        .insert(auditMutasi)
        .values({
          id,
          actorId,
          entityType: provenanceType,
          entityId: p.logicalId,
          action,
          afterSnapshot: b,
          courseId: b.courseId,
          correlationId: b.rootId,
          outcome: "success",
        })
        .onConflictDoNothing({ target: auditMutasi.id });
      const stored = await readChapterProgressBinding(tx, b.courseId, p.logicalId);
      if (!stored || JSON.stringify(stored) !== JSON.stringify(b))
        throw new Error("CHAPTER_PROGRESS_BINDING_COLLISION");
    }
  }
}

async function entry(tx: Reader, courseId: string, route: string) {
  const [row] = await tx
    .select({ binding: auditMutasi.afterSnapshot })
    .from(auditMutasi)
    .where(
      and(
        eq(auditMutasi.id, aliasId(courseId, route)),
        eq(auditMutasi.entityType, entityType),
        eq(auditMutasi.entityId, route),
        eq(auditMutasi.courseId, courseId),
        eq(auditMutasi.action, action),
        eq(auditMutasi.outcome, "success"),
      ),
    )
    .limit(1);
  const parsed = record.safeParse(row?.binding);
  const b = parsed.success ? parsed.data : null;
  return b && b.courseId === courseId && (b.pair.oldId === route || b.pair.oldSlug === route) ? b : null;
}

/** Call on an exact-read miss only. The caller supplies its normal target entitlement;
 * never returns a storage key, asset grant, or writable resource alias. */
export async function resolveChapterReadingAlias(
  courseId: string,
  route: string,
  allowed: (v: { kind: "article" | "diktat"; chapterId: string; legacyChapterId: string | null }) => boolean,
  tx: Reader = db,
) {
  const b = await entry(tx, courseId, route);
  if (!b) return null;
  const target = await verify(tx, b, false);
  return target && allowed(target) ? target.id : null;
}

export async function readChapterProgressBinding(tx: Reader, courseId: string, logicalId: string) {
  const [row] = await tx
    .select({ binding: auditMutasi.afterSnapshot })
    .from(auditMutasi)
    .where(
      and(
        eq(auditMutasi.id, progressId(courseId, logicalId)),
        eq(auditMutasi.entityType, "chapter_reading_progress"),
        eq(auditMutasi.entityId, logicalId),
        eq(auditMutasi.courseId, courseId),
        eq(auditMutasi.action, action),
        eq(auditMutasi.outcome, "success"),
      ),
    )
    .limit(1);
  const parsed = record.safeParse(row?.binding);
  const b = parsed.success ? parsed.data : null;
  if (!b || b.courseId !== courseId || b.pair.kind !== "article" || b.pair.logicalId !== logicalId) return null;
  return b;
}

export async function verifyChapterProgressBinding(
  tx: Reader,
  b: NonNullable<Awaited<ReturnType<typeof readChapterProgressBinding>>>,
  currentId: string,
  chapterId: string,
) {
  const result = await verify(tx, b, false);
  return result?.id === currentId && result.chapterId === chapterId;
}
