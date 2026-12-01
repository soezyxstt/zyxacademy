import { expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { zipSync } from "fflate";
import { db } from "@/db";
import * as t from "@/db/schema";
import { storage } from "@/lib/storage";
import { inspectChapterMigrationSource } from "@/lib/authoring/chapter-migration-source";
import { createPostgresTestDb } from "../helpers/postgres";
import { ma3 } from "../helpers/ma3-chapter-migration";

test("operator binds real archive, DB receipt, reader selection, retained pin inventory and existing draft without changing 15 synthetic progress rows", async () => {
  const { client, testDb } = await createPostgresTestDb();
  try {
    const { b, s } = ma3(),
      bytes = zipSync(Object.fromEntries(b.files));
    const store = {
      ...storage,
      download: async (key: string) => {
        expect(key).toBe("source-zip");
        return bytes;
      },
    };
    const ports = { database: testDb as unknown as typeof db, store };
    await testDb.insert(t.user).values({ id: "author", name: "A", email: "a@example.test" });
    await testDb.insert(t.pengguna).values({ id: "author" });
    await testDb.insert(t.courses).values({ id: "course", title: "MA", category: "Matematika" });
    await testDb.insert(t.mataKuliah).values({ id: "canon", legacyCourseId: "course", title: "MA", code: "MA" });
    await testDb.insert(t.bab).values({ id: "ch3", mataKuliahId: "canon", title: "Turunan", code: "T", orderIndex: 3 });
    const base = {
      bundleType: "product" as const,
      version: 3,
      checksum: b.checksum,
      courseId: "course",
      sourceUriOrKey: "source-zip",
      requestedBy: "author",
    };
    await testDb
      .insert(t.imporBundle)
      .values({
        id: "live",
        bundleId: b.manifest.bundleId,
        ...base,
        status: "published",
        validationReport: { valid: true },
      });
    await testDb
      .insert(t.imporBundle)
      .values({
        id: "existing-draft",
        bundleId: "draft",
        ...base,
        status: "draft",
        validationReport: { valid: true, revisionLineage: { schema: "authoring-revision.v1", rootImportId: "live" } },
      });
    const { id: aid, slug, ...a } = s.article!;
    await testDb
      .insert(t.artikel)
      .values({
        ...a,
        id: aid,
        slug,
        examScope: null,
        status: "published",
        title: "Turunan",
        creatorId: "author",
        contentMarkdown: "Semula",
      });
    const { id: did, fileKey, ...d } = s.diktat!;
    await testDb
      .insert(t.diktatMateri)
      .values({
        ...d,
        id: did,
        fileKey,
        examScope: null,
        status: "published",
        title: "Diktat",
        creatorId: "author",
        contentMarkdown: "Cetak",
      });
    await testDb
      .insert(t.reviewBundle)
      .values({ id: "review", imporBundleId: "live", reviewerId: "author", status: "approved" });
    await testDb
      .insert(t.publikasiBundle)
      .values({
        id: "receipt",
        imporBundleId: "live",
        approvedReviewId: "review",
        publishedBy: "author",
        status: "published",
        publicationHash: s.publicationHash,
      });
    await testDb
      .insert(t.itemImporBundle)
      .values(s.items.map((r, i) => ({ ...r, status: "published" as const, id: "item-" + i, imporBundleId: "live" })));
    await testDb
      .insert(t.itemImporBundle)
      .values({
        id: "history",
        imporBundleId: "existing-draft",
        entityId: "a",
        entityType: "article",
        entityVersion: 8,
        entityHash: "2".repeat(64),
        status: "draft",
      });
    await testDb.insert(t.ketergantunganProduk).values(b.dependencies.map((e) => ({ ...e })));
    for (let n = 0; n < 15; n++) {
      await testDb
        .insert(t.bagianArtikel)
        .values({
          id: "sec" + n,
          artikelId: "a",
          sectionKey: "key" + n,
          sectionKind: "topic",
          slug: "s" + n,
          title: "T",
          learningObjective: "Tujuan",
          orderIndex: n,
          estimatedReadingMinutes: 1,
        });
      await testDb
        .insert(t.kemajuanBacaArtikel)
        .values({
          id: "read" + n,
          penggunaId: "author",
          artikelId: "a",
          artikelVersion: 1,
          bagianArtikelId: "sec" + n,
          maxReadPercent: 100,
          completedAt: new Date("2026-01-01T00:00:00Z"),
        });
    }
    const before = await testDb.select().from(t.kemajuanBacaArtikel).orderBy(t.kemajuanBacaArtikel.id);
    const r = await inspectChapterMigrationSource("live", b.checksum, undefined, ports);
    expect(r).toMatchObject({
      article: { proposedVersion: 9 },
      openDrafts: ["existing-draft"],
      publicationAuthorized: false,
    });
    expect(r.retainedProducts).toHaveLength(15);
    expect(await inspectChapterMigrationSource("live", b.checksum, undefined, ports)).toEqual(r);
    expect(await testDb.select().from(t.kemajuanBacaArtikel).orderBy(t.kemajuanBacaArtikel.id)).toEqual(before);
    await expect(inspectChapterMigrationSource("live", "0".repeat(64), undefined, ports)).rejects.toThrow(
      "CHAPTER_MIGRATION_SOURCE_IDENTITY",
    );
    await testDb
      .update(t.imporBundle)
      .set({ status: "published", validationReport: { valid: true } })
      .where(eq(t.imporBundle.id, "existing-draft"));
    await testDb
      .insert(t.reviewBundle)
      .values({ id: "other-review", imporBundleId: "existing-draft", reviewerId: "author", status: "approved" });
    await testDb
      .insert(t.publikasiBundle)
      .values({
        id: "other-receipt",
        imporBundleId: "existing-draft",
        approvedReviewId: "other-review",
        publishedBy: "author",
        status: "published",
        publicationHash: "1".repeat(64),
      });
    await testDb.update(t.itemImporBundle).set({ status: "published" }).where(eq(t.itemImporBundle.id, "history"));
    await testDb
      .insert(t.artikel)
      .values({
        ...a,
        id: "a:v8",
        version: 8,
        slug: "new-slug",
        examScope: null,
        status: "published",
        title: "New",
        creatorId: "author",
        contentMarkdown: "New",
      });
    await expect(inspectChapterMigrationSource("live", b.checksum, undefined, ports)).rejects.toThrow(
      "CHAPTER_MIGRATION_CANONICAL_READING_DRIFT",
    );
  } finally {
    await client.close();
  }
}, 60000);
