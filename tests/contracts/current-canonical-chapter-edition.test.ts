import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";

import { artikel, diktatMateri } from "@/db/schema";
import { productVersionId } from "@/lib/bundle/product-identity";
import { currentCanonicalChapterEdition } from "@/lib/student/current-canonical-chapter-edition";

const pg = new PGlite();
const dialect = new PgDialect();
type Kind = "article" | "diktat";
const courseId = "course-canonical";
const chapterId = "chapter-one";

beforeAll(async () => {
  await pg.exec(`
    create table mata_kuliah (id text primary key, legacy_course_id text);
    create table artikel (
      id text primary key, mata_kuliah_id text not null, bab_id text,
      version bigint not null, status text not null, exam_scope jsonb,
      structure_status text not null, title text not null
    );
    create table diktat_materi (
      id text primary key, mata_kuliah_id text not null, bab_id text,
      version bigint not null, status text not null, exam_scope jsonb,
      file_key text, title text not null
    );
    create table impor_bundle (id text primary key, course_id text, bundle_type text, status text);
    create table item_impor_bundle (impor_bundle_id text, entity_id text, entity_type text, entity_version integer, status text);
    create table publikasi_bundle (impor_bundle_id text, status text);
    create table progress_fixture (edition_id text primary key, completion_percent int);
    insert into mata_kuliah values ('course-canonical', 'course-legacy'), ('course-other', 'course-other-legacy');
  `);
});
afterAll(async () => { await pg.close(); });

type Reading = {
  logicalId: string; version: number; kind?: Kind; actualId?: string;
  course?: string; chapter?: string | null; exam?: string; state?: string;
  owned?: boolean; ownerCourse?: string; ownerState?: string;
  publicationState?: string; itemState?: string; itemKind?: Kind;
  fileKey?: string | null; structure?: string;
};

async function add(r: Reading) {
  const kind = r.kind ?? "article";
  const table = kind === "article" ? "artikel" : "diktat_materi";
  const id = r.actualId ?? productVersionId(r.logicalId, r.version);
  const course = r.course ?? courseId;
  await pg.query(
    `insert into ${table} values ($1, $2, $3, $4, $5, $6, $7, 'Same title')`,
    [id, course, r.chapter === undefined ? chapterId : r.chapter, r.version,
      r.state ?? "published", r.exam ? { exam: r.exam, chapterIds: [chapterId] } : null,
      kind === "article" ? r.structure ?? "structured" : r.fileKey ?? null],
  );
  if (r.owned !== false) {
    const owner = `${kind}:${id}`;
    await pg.query("insert into impor_bundle values ($1, $2, 'product', $3)", [owner, r.ownerCourse ?? course, r.ownerState ?? "published"]);
    await pg.query("insert into item_impor_bundle values ($1, $2, $3, $4, $5)", [owner, r.logicalId, r.itemKind ?? kind, r.version, r.itemState ?? "published"]);
    await pg.query("insert into publikasi_bundle values ($1, $2)", [owner, r.publicationState ?? "published"]);
  }
  return id;
}

async function displayed(kind: Kind, prefix: string) {
  const table = kind === "article" ? artikel : diktatMateri;
  const query = dialect.sqlToQuery(sql`
    select ${table.id} as id
    from ${table}
    where ${table.mataKuliahId} = ${courseId} and ${table.status} = 'published'
      and ${table.id} like ${prefix + "%"}
      and ${currentCanonicalChapterEdition(kind)}
    order by ${table.id}
  `);
  return (await pg.query<{ id: string }>(query.sql, query.params)).rows.map(row => row.id);
}

describe("current canonical chapter edition in a student list", () => {
  test("selects newest attested cross-root chapter edition and never transfers old completion", async () => {
    const oldId = await add({ logicalId: "current", version: 3, ownerCourse: "course-legacy" });
    const newId = await add({ logicalId: "current", version: 13 });
    await pg.query("insert into progress_fixture values ($1, 100)", [oldId]);
    expect(await displayed("article", "current")).toEqual([newId]);
    expect((await pg.query("select id from artikel where id = $1 and status = 'published'", [oldId])).rows).toEqual([{ id: oldId }]);
    expect((await pg.query("select completion_percent from progress_fixture where edition_id = $1", [oldId])).rows).toEqual([{ completion_percent: 100 }]);
    expect((await pg.query("select completion_percent from progress_fixture where edition_id = $1", [newId])).rows).toEqual([]);
  });

  test("recognizes the canonical v1 bare ID and compatible Diktat PDF routes", async () => {
    const oldId = await add({ kind: "diktat", logicalId: "pdf", version: 1, fileKey: "old-pdf" });
    const newId = await add({ kind: "diktat", logicalId: "pdf", version: 20, fileKey: "new-pdf" });
    expect(oldId).toBe("pdf");
    expect(await displayed("diktat", "pdf")).toEqual([newId]);
    expect((await pg.query("select file_key from diktat_materi where id = $1", [oldId])).rows).toEqual([{ file_key: "old-pdf" }]);
    expect((await pg.query("select file_key from diktat_materi where id = $1", [newId])).rows).toEqual([{ file_key: "new-pdf" }]);
  });

  test("keeps distinct IDs, different chapters, exam products and unscoped materials", async () => {
    const records = [
      { logicalId: "scope-one", version: 3 },
      { logicalId: "scope-enrichment", version: 20 },
      { logicalId: "scope-one", version: 19, chapter: "chapter-two" },
      { logicalId: "scope-one", version: 21, course: "course-other" },
      { logicalId: "scope-one", version: 23, exam: "uts" },
      { logicalId: "scope-one", version: 24, exam: "uas" },
      { logicalId: "scope-one", version: 25, chapter: null },
    ];
    const ids = await Promise.all(records.map(add));
    expect(await displayed("article", "scope-")).toEqual(ids.filter((_, i) => i !== 3).sort());
  });

  test("never substitutes a draft, foreign, withdrawn or invented matching-looking row", async () => {
    const ids = await Promise.all([
      add({ logicalId: "proof", version: 1 }),
      add({ logicalId: "proof", version: 4, owned: false }),
      add({ logicalId: "proof", version: 5, itemState: "draft" }),
      add({ logicalId: "proof", version: 6, ownerState: "withdrawn" }),
      add({ logicalId: "proof", version: 7, ownerCourse: "course-other" }),
      add({ logicalId: "other-proof", actualId: "proof:v8", version: 8 }),
      add({ logicalId: "proof", version: 9, state: "withdrawn" }),
      add({ logicalId: "proof", version: 10, itemKind: "diktat" }),
      add({ logicalId: "proof", version: 11, publicationState: "withdrawn" }),
    ]);
    expect(await displayed("article", "proof")).toEqual(ids.filter((_, i) => i !== 6).sort());
  });

  test("retains an older PDF or structured reader if the newer one lacks it", async () => {
    const oldPdf = await add({ kind: "diktat", logicalId: "reader-pdf", version: 3, fileKey: "retained-pdf" });
    const newPdf = await add({ kind: "diktat", logicalId: "reader-pdf", version: 4, fileKey: "" });
    const oldReader = await add({ logicalId: "reader-article", version: 3 });
    const newReader = await add({ logicalId: "reader-article", version: 4, structure: "legacy_unreviewed" });
    expect(await displayed("diktat", "reader-pdf")).toEqual([oldPdf, newPdf]);
    expect(await displayed("article", "reader-article")).toEqual([oldReader, newReader]);
  });
});
