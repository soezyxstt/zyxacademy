import { sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { artikel, diktatMateri, imporBundle, itemImporBundle, mataKuliah, publikasiBundle } from "@/db/schema";

type ChapterReadingKind = "article" | "diktat";

/**
 * Only the student catalogue projection is affected. Both edition rows must be
 * proved by a currently published Product inventory in the same course and
 * chapter. Titles, labels and apparent version suffixes are not proof.
 */
export function currentCanonicalChapterEdition(kind: ChapterReadingKind): SQL {
  const reading = kind === "article" ? artikel : diktatMateri;
  const newerArticle = alias(artikel, "edition_newer");
  const newerDiktat = alias(diktatMateri, "edition_newer");
  const newer = kind === "article" ? newerArticle : newerDiktat;
  const oldItem = alias(itemImporBundle, "edition_old_item");
  const newItem = alias(itemImporBundle, "edition_new_item");
  const oldOwner = alias(imporBundle, "edition_old_owner");
  const newOwner = alias(imporBundle, "edition_new_owner");

  // Mirrors productVersionId(entityId, entityVersion), but projects *from* a
  // published inventory record. Never strip a suffix off a requested ID.
  const projectedId = (id: SQL, version: SQL) =>
    sql`case when ${version} = 1 then ${id} else ${id} || ':v' || ${version}::text end`;
  const auditedVersion = (
    item: typeof oldItem | typeof newItem,
    owner: typeof oldOwner | typeof newOwner,
    courseId: SQL,
  ) => sql`
    ${item.entityType} = ${kind}
    and ${item.status} = 'published'
    and ${owner.bundleType} = 'product'
    and ${owner.status} = 'published'
    and (
      ${owner.courseId} = ${courseId}
      or ${owner.courseId} = (
        select ${mataKuliah.legacyCourseId}
        from ${mataKuliah}
        where ${mataKuliah.id} = ${courseId}
      )
    )
    and exists (
      select 1 from ${publikasiBundle}
      where ${publikasiBundle.imporBundleId} = ${owner.id}
        and ${publikasiBundle.status} = 'published'
    )
  `;
  const retainsReaderCapability = kind === "diktat"
    ? sql`(nullif(${diktatMateri.fileKey}, '') is null or nullif(${newerDiktat.fileKey}, '') is not null)`
    : sql`(${artikel.structureStatus} <> 'structured' or ${newerArticle.structureStatus} = 'structured')`;

  return sql`(
    ${reading.babId} is null
    or ${reading.examScope} is not null
    or not exists (
      select 1
      from ${reading} as ${sql.identifier("edition_newer")}
      join ${itemImporBundle} as ${sql.identifier("edition_new_item")}
        on ${newItem.entityVersion} = ${newer.version}
        and ${projectedId(sql`${newItem.entityId}`, sql`${newItem.entityVersion}`)} = ${newer.id}
      join ${imporBundle} as ${sql.identifier("edition_new_owner")}
        on ${newOwner.id} = ${newItem.imporBundleId}
      join ${itemImporBundle} as ${sql.identifier("edition_old_item")}
        on ${oldItem.entityId} = ${newItem.entityId}
        and ${oldItem.entityVersion} = ${reading.version}
        and ${projectedId(sql`${oldItem.entityId}`, sql`${oldItem.entityVersion}`)} = ${reading.id}
      join ${imporBundle} as ${sql.identifier("edition_old_owner")}
        on ${oldOwner.id} = ${oldItem.imporBundleId}
      where ${newer.mataKuliahId} = ${reading.mataKuliahId}
        and ${newer.babId} = ${reading.babId}
        and ${newer.examScope} is null
        and ${newer.status} = 'published'
        and ${newer.version} > ${reading.version}
        and ${retainsReaderCapability}
        and ${auditedVersion(oldItem, oldOwner, sql`${reading.mataKuliahId}`)}
        and ${auditedVersion(newItem, newOwner, sql`${newer.mataKuliahId}`)}
    )
  )`;
}
