import { sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { artikel, diktatMateri, imporBundle, itemImporBundle, mataKuliah, publikasiBundle } from "@/db/schema";

type Kind = "article" | "diktat";
type Successor = {
  id: string;
  chapterId: string | null;
  examScope: { exam: "uts" | "uas"; chapterIds: string[] } | null;
};

type ReadingRevisionConnection = {
  execute<Row extends Record<string, unknown>>(query: SQL): PromiseLike<{ rows: Row[] }>;
};

async function publishedSuccessor(kind: Kind, courseId: string, route: string, connection: ReadingRevisionConnection) {
  const table = kind === "article" ? artikel : diktatMateri;
  const locator = kind === "article" ? sql`(p.id = ${route} or p.slug = ${route})` : sql`p.id = ${route}`;
  // Compute physical IDs from the stored Product inventory. A similar ID,
  // a manually recreated document, or an abandoned draft cannot establish lineage.
  const { rows } = await connection.execute<Successor>(sql`
    with recursive scope as (
      select id, legacy_course_id from ${mataKuliah}
      where id = ${courseId} and status = 'active'
    ), prior as (
      select p.version, p.bab_id, p.exam_scope,
        item.entity_id, owner.id as import_id, owner.checksum
      from ${table} p join scope c on c.id = p.mata_kuliah_id
      join ${itemImporBundle} item on item.entity_type = ${kind} and item.entity_version = p.version
        and p.id = case when item.entity_version = 1 then item.entity_id else item.entity_id || ':v' || item.entity_version::text end
      join ${imporBundle} owner on owner.id = item.impor_bundle_id and owner.course_id in (c.id, c.legacy_course_id)
      join ${publikasiBundle} release on release.impor_bundle_id = owner.id
      where ${locator} and p.status = 'withdrawn' and item.status = 'withdrawn'
        and owner.bundle_type = 'product' and owner.status = 'withdrawn' and release.status = 'withdrawn'
    ), live as (
      select distinct current.id, current.bab_id, current.exam_scope,
        owner.id as import_id, owner.checksum, owner.validation_report
      from prior join ${itemImporBundle} item on item.entity_type = ${kind} and item.entity_id = prior.entity_id
        and item.entity_version > prior.version and item.status = 'published'
      join ${table} current on current.version = item.entity_version and current.status = 'published'
        and current.id = item.entity_id || ':v' || item.entity_version::text
        and current.bab_id is not distinct from prior.bab_id
        and current.exam_scope is not distinct from prior.exam_scope
      join scope c on c.id = current.mata_kuliah_id
      join ${imporBundle} owner on owner.id = item.impor_bundle_id and owner.course_id in (c.id, c.legacy_course_id)
      join ${publikasiBundle} release on release.impor_bundle_id = owner.id
      where owner.bundle_type = 'product' and owner.status = 'published' and release.status = 'published'
    ), chain (id, import_id, checksum, report) as (
      select id, import_id, checksum, validation_report from live
      union
      select chain.id, previous.id, previous.checksum, previous.validation_report
      from chain join ${imporBundle} previous on previous.id = chain.report->'revisionLineage'->>'previousImportId'
        and previous.checksum = chain.report->'revisionLineage'->>'previousRevision'
      join scope c on previous.course_id in (c.id, c.legacy_course_id)
      where chain.report->'revisionLineage'->>'schema' = 'authoring-revision.v1'
        and previous.bundle_type = 'product'
    )
    select distinct live.id, live.bab_id as "chapterId", live.exam_scope as "examScope" from live
    where exists (
      select 1 from chain join prior on prior.import_id = chain.import_id and prior.checksum = chain.checksum
      where chain.id = live.id
    )
    limit 2
  `);
  return rows.map(row => ({ ...row, kind }));
}

/** Old reading links resolve only to a current edition authorized for the learner. */
export async function resolveCanonicalReadingRevision(
  courseId: string,
  route: string,
  allowed: (kind: Kind, chapterIds: (string | null)[]) => boolean,
  connection: ReadingRevisionConnection = db,
) {
  const candidates = (await Promise.all([
    publishedSuccessor("article", courseId, route, connection),
    publishedSuccessor("diktat", courseId, route, connection),
  ])).flat();
  const [current] = candidates;
  return candidates.length === 1 && allowed(current.kind, current.examScope?.chapterIds ?? [current.chapterId])
    ? current.id
    : null;
}
