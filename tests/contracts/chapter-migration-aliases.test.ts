import { expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import * as t from "@/db/schema";
import {
  installChapterReadingMigrationAliases as install,
  resolveChapterReadingAlias as resolve,
  type ChapterReadingAliasInput,
} from "@/lib/authoring/chapter-migration-aliases";
import { createPostgresTestDb } from "../helpers/postgres";

test("only an attested, authorized retired reader key follows the one live descendant; publication and aliases roll back together", async () => {
  const { testDb, client } = await createPostgresTestDb();
  try {
    const connection = testDb as unknown as typeof db;
    const old = "a".repeat(64),
      next = "b".repeat(64),
      last = "c".repeat(64);
    const src = "1".repeat(64),
      dst = "2".repeat(64),
      third = "3".repeat(64);
    const live = {
      mataKuliahId: "canon",
      babId: "bab",
      title: "Title",
      creatorId: "person",
      contentMarkdown: "Text",
      sourceHash: old,
    };
    await testDb.insert(t.user).values({ id: "person", name: "Person", email: "person@example.test" });
    await testDb.insert(t.pengguna).values({ id: "person" });
    await testDb.insert(t.courses).values({ id: "course", title: "MA", category: "MA" });
    await testDb.insert(t.mataKuliah).values({ id: "canon", legacyCourseId: "course", title: "MA", code: "MA" });
    await testDb.insert(t.bab).values({ id: "bab", mataKuliahId: "canon", title: "Turunan", code: "T", orderIndex: 1 });
    const episode = async (
      id: string,
      checksum: string,
      version: number,
      physical: number,
      generationHash: string,
      previous?: { id: string; checksum: string },
    ) => {
      const status = previous ? "published" : "withdrawn";
      const validationReport = previous
        ? {
            valid: true,
            productProfile: "article-learning.v5",
            revisionLineage: {
              schema: "authoring-revision.v1",
              rootImportId: "root",
              baseImportId: previous.id,
              baseRevision: previous.checksum,
              previousImportId: previous.id,
              previousRevision: previous.checksum,
            },
          }
        : { valid: true };
      await testDb.insert(t.imporBundle).values({
        id,
        bundleId: id,
        bundleType: "product",
        version,
        checksum,
        requestedBy: "person",
        courseId: "course",
        sourceUriOrKey: id,
        status,
        validationReport,
      });
      await testDb
        .insert(t.reviewBundle)
        .values({ id: "review-" + id, imporBundleId: id, reviewerId: "person", status: "approved" });
      await testDb.insert(t.publikasiBundle).values({
        id: "receipt-" + id,
        imporBundleId: id,
        approvedReviewId: "review-" + id,
        publishedBy: "person",
        status,
        publicationHash: checksum,
      });
      await testDb.insert(t.itemImporBundle).values(
        (["article", "diktat"] as const).map((kind) => ({
          id: id + "-" + kind,
          entityId: kind,
          entityType: kind,
          entityVersion: physical,
          entityHash: generationHash,
          status,
          imporBundleId: id,
        })),
      );
      const suffix = physical === 1 ? "" : ":v" + physical;
      await testDb.insert(t.artikel).values({
        ...live,
        status,
        version: physical,
        id: "article" + suffix,
        slug: "old-link-v" + physical,
        generationHash,
      });
      await testDb
        .insert(t.diktatMateri)
        .values({ ...live, status, version: physical, id: "diktat" + suffix, fileKey: "pdf-" + id, generationHash });
    };
    await episode("root", src, 3, 1, old);
    await episode("edition", dst, 5, 2, next, { id: "root", checksum: src });
    const input: ChapterReadingAliasInput = {
      actorId: "person",
      rootId: "root",
      sourceImportId: "root",
      sourceChecksum: src,
      targetImportId: "edition",
      targetChecksum: dst,
      courseId: "canon",
      chapterId: "bab",
      pairs: (["article", "diktat"] as const).map((kind) => ({
        kind,
        logicalId: kind,
        oldId: kind,
        ...(kind === "article" ? { oldSlug: "old-link-v1" } : {}),
        oldVersion: 1,
        oldHash: old,
        newId: kind + ":v2",
        newVersion: 2,
        newHash: next,
      })),
    };
    const read = (route: string, permit = true, course = "canon") =>
      resolve(course, route, (r) => permit && r.chapterId === "bab", connection);
    expect(await read("old-link-v1")).toBeNull();
    for (const invalid of [
      { ...input, sourceChecksum: third },
      { ...input, rootId: "foreign" },
      { ...input, chapterId: "foreign" },
      { ...input, pairs: input.pairs.map((p) => ({ ...p, newHash: last })) },
    ]) {
      await expect(connection.transaction((tx) => install(tx, invalid))).rejects.toThrow(
        "CHAPTER_ALIAS_INVALID_RELEASE",
      );
    }
    const [editionRow] = await testDb.select().from(t.imporBundle).where(eq(t.imporBundle.id, "edition"));
    for (const badProfile of [undefined, "solution-collection.v5", "unknown"]) {
      await testDb
        .update(t.imporBundle)
        .set({ validationReport: { ...editionRow.validationReport, productProfile: badProfile } })
        .where(eq(t.imporBundle.id, "edition"));
      await expect(connection.transaction((tx) => install(tx, input))).rejects.toThrow("CHAPTER_ALIAS_INVALID_RELEASE");
    }
    await testDb
      .update(t.imporBundle)
      .set({ validationReport: editionRow.validationReport })
      .where(eq(t.imporBundle.id, "edition"));
    await expect(
      connection.transaction(async (tx) => {
        await install(tx, input);
        throw new Error("rollback");
      }),
    ).rejects.toThrow("rollback");
    expect(await read("article")).toBeNull();
    await testDb
      .insert(t.artikel)
      .values({ ...live, status: "published", version: 1, id: "another", slug: "diktat", generationHash: next });
    await expect(connection.transaction((tx) => install(tx, input))).rejects.toThrow("CHAPTER_ALIAS_ROUTE_COLLISION");
    expect(await testDb.select().from(t.auditMutasi)).toHaveLength(0);
    await testDb.delete(t.artikel).where(eq(t.artikel.id, "another"));
    await connection.transaction((tx) => install(tx, input));
    await connection.transaction((tx) => install(tx, input));
    expect(await testDb.select().from(t.auditMutasi)).toHaveLength(3);
    expect(await read("old-link-v1")).toBe("article:v2");
    expect(await read("article")).toBe("article:v2");
    expect(await read("diktat")).toBe("diktat:v2");
    expect(await read("old-link-v1", false)).toBeNull();
    expect(await read("old-link-v1", true, "other")).toBeNull();
    expect(await read("guessed:v1")).toBeNull();
    await testDb.update(t.imporBundle).set({ status: "withdrawn" }).where(eq(t.imporBundle.id, "edition"));
    await testDb
      .update(t.publikasiBundle)
      .set({ status: "withdrawn" })
      .where(eq(t.publikasiBundle.imporBundleId, "edition"));
    await testDb
      .update(t.itemImporBundle)
      .set({ status: "withdrawn" })
      .where(eq(t.itemImporBundle.imporBundleId, "edition"));
    await testDb.update(t.artikel).set({ status: "withdrawn" }).where(eq(t.artikel.id, "article:v2"));
    await testDb.update(t.diktatMateri).set({ status: "withdrawn" }).where(eq(t.diktatMateri.id, "diktat:v2"));
    expect(await read("old-link-v1")).toBeNull();
    await episode("next", third, 5, 3, last, { id: "edition", checksum: dst });
    expect(await read("old-link-v1")).toBe("article:v3");
    const [latestRow] = await testDb.select().from(t.imporBundle).where(eq(t.imporBundle.id, "next"));
    for (const badProfile of [undefined, "solution-collection.v5", "unknown"]) {
      await testDb
        .update(t.imporBundle)
        .set({ validationReport: { ...latestRow.validationReport, productProfile: badProfile } })
        .where(eq(t.imporBundle.id, "next"));
      expect(await read("old-link-v1")).toBeNull();
    }
    await testDb
      .update(t.imporBundle)
      .set({ version: 4, validationReport: latestRow.validationReport })
      .where(eq(t.imporBundle.id, "next"));
    expect(await read("old-link-v1")).toBeNull();
    await testDb.update(t.imporBundle).set({ version: 5 }).where(eq(t.imporBundle.id, "next"));

    await testDb
      .update(t.imporBundle)
      .set({
        validationReport: {
          valid: true,
          productProfile: "article-learning.v5",
          revisionLineage: {
            schema: "authoring-revision.v1",
            rootImportId: "root",
            previousImportId: "edition",
            previousRevision: src,
          },
        },
      })
      .where(eq(t.imporBundle.id, "next"));
    expect(await read("old-link-v1")).toBeNull();
  } finally {
    await client.close();
  }
}, 60000);
