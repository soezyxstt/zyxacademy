import { expect, mock, test } from "bun:test";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import * as t from "@/db/schema";
import {
  installChapterReadingMigrationAliases as install,
  resolveChapterReadingAlias as resolve,
  type ChapterReadingAliasInput,
} from "@/lib/authoring/chapter-migration-aliases";
import { readChapterReadingHistory } from "@/lib/articles/chapter-reading-history";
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
    await testDb.insert(t.courses).values({ id: "course", title: "MA", category: "Matematika" });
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
      const status: "published" | "withdrawn" = previous ? "published" : "withdrawn";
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
      progressEvidence: {
        schema: "chapter-progress-evidence.v1",
        sourceChecksum: src,
        targetChecksum: dst,
        sections: [{ key: "key0", semanticHash: old, sourceReviewedHash: old, targetReviewedHash: next }],
      },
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
    await expect(connection.transaction((tx) => install(tx, { ...input, sourceChecksum: third }))).rejects.toThrow(
      "CHAPTER_PROGRESS_EVIDENCE_IDENTITY",
    );
    for (const invalid of [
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
    expect(await testDb.select().from(t.auditMutasi)).toHaveLength(4);
    expect(await read("old-link-v1")).toBe("article:v2");
    expect(await read("article")).toBe("article:v2");
    expect(await read("diktat")).toBe("diktat:v2");
    expect(await read("old-link-v1", false)).toBeNull();
    expect(await read("old-link-v1", true, "other")).toBeNull();
    expect(await read("guessed:v1")).toBeNull();
    await testDb.insert(t.user).values({ id: "second", name: "Other", email: "second@example.test" });
    await testDb.insert(t.pengguna).values({ id: "second" });
    for (let i = 0; i < 15; i++) {
      const section = {
        sectionKey: "key" + i,
        sectionKind: "topic" as const,
        slug: "section-" + i,
        title: "Section",
        learningObjective: "Learn",
        orderIndex: i,
        estimatedReadingMinutes: 1,
      };
      await testDb.insert(t.bagianArtikel).values([
        { ...section, id: "previous-" + i, artikelId: "article", version: 1, status: "withdrawn" },
        { ...section, id: "current-" + i, artikelId: "article:v2", version: 2, status: "published" },
      ]);
      await testDb.insert(t.kemajuanBacaArtikel).values({
        id: "progress-" + i,
        penggunaId: "person",
        artikelId: "article",
        artikelVersion: 1,
        bagianArtikelId: "previous-" + i,
        maxReadPercent: 100,
        timeSpentSeconds: 180,
        completedAt: new Date("2026-01-01T00:00:00Z"),
      });
    }
    const rowsBefore = await testDb.select().from(t.kemajuanBacaArtikel);
    const hist = (
      articleId: string,
      version: number,
      student = "person",
      permissions: () => Promise<boolean> = async () => true,
      courseId = "canon",
    ) =>
      readChapterReadingHistory(student, { id: articleId, version, courseId, chapterId: "bab" }, permissions, {
        database: connection,
        store: {},
      });
    const redirected = await read("old-link-v1");
    expect(await hist(redirected!, 2)).toMatchObject({
      sourceVersion: 1,
      completedSections: 15,
      unchangedCompletedSections: 1,
      sections: {
        "current-0": { relation: "unchanged", completed: true, timeSpentSeconds: 180 },
        "current-1": { relation: "historic", completed: true, timeSpentSeconds: 180 },
      },
    });
    expect(await hist("article:v2", 2)).toEqual(await hist(redirected!, 2));
    expect(await hist("article", 1)).toBeUndefined();
    expect(await hist("article:v2", 2, "second")).toBeUndefined();
    expect(await hist("article:v2", 2, "person", async () => true, "foreign")).toBeUndefined();
    let auth = 0;
    expect(await hist("article:v2", 2, "person", async () => ++auth === 1)).toBeUndefined();
    expect(await testDb.select().from(t.kemajuanBacaArtikel)).toEqual(rowsBefore);
    await testDb.insert(t.kemajuanBacaArtikel).values({
      id: "new-completion",
      penggunaId: "person",
      artikelId: "article:v2",
      artikelVersion: 2,
      bagianArtikelId: "current-1",
      maxReadPercent: 100,
      timeSpentSeconds: 20,
    });
    expect(await hist("article:v2", 2)).toMatchObject({
      sections: { "current-1": { relation: "historic", timeSpentSeconds: 180 } },
    });
    expect(
      (await testDb.select().from(t.kemajuanBacaArtikel).where(eq(t.kemajuanBacaArtikel.artikelId, "article:v2")))[0]
        .timeSpentSeconds,
    ).toBe(20);

    const modules = {
      db: { ...(await import("@/db")) },
      auth: { ...(await import("@/lib/auth")) },
      headers: { ...(await import("next/headers")) },
      course: { ...(await import("@/lib/course-utils")) },
      nativeSession: { ...(await import("@/app/api/native/student/_session")) },
      read: { ...(await import("@/lib/student/native-published-reading")) },
    };
    let readSession = (): string | null => "person";
    const resolveSession = () => {
      const id = readSession();
      return id ? { user: { id } } : null;
    };
    const policy = {
      tier: "enrolled",
      hasFullContentAccess: true,
      hasCourseAccess: true,
      capabilities: { canReadArticle: true },
      scopedChapterIds: ["bab"],
    };
    mock.module("@/db", () => ({ ...modules.db, db: connection }));
    mock.module("@/lib/auth", () => ({ ...modules.auth, auth: { api: { getSession: resolveSession } } }));
    mock.module("next/headers", () => ({ ...modules.headers, headers: async () => new Headers() }));
    mock.module("@/lib/course-utils", () => ({
      ...modules.course,
      getStudentCourseAccess: async () => ({ tier: "standard", policy }),
    }));
    mock.module("@/app/api/native/student/_session", () => ({
      ...modules.nativeSession,
      requireNativeStudent: async () => ({ userId: "person" }),
    }));
    mock.module("@/lib/student/native-published-reading", () => ({
      ...modules.read,
      loadNativePublishedReading: async (_: string, target: { materialId: string }) => ({
        id: target.materialId,
        revision: old,
        structured: true,
        data: { sections: [], version: 2 },
      }),
    }));
    try {
      const { NextRequest } = await import("next/server");
      const { GET, PUT } = await import("@/app/api/student/articles/[articleId]/progress/route");
      const { GET: nativeGET } = await import("@/app/api/native/student/reading/learning/route");
      const get = (id: string, expected = "person", version = 2) =>
        GET(
          new NextRequest("https://staging.zyxacademy.com/api/progress?version=" + version, {
            headers: { "x-student-id": expected },
          }),
          { params: Promise.resolve({ articleId: id }) },
        );
      expect((await get("old-link-v1")).status).toBe(404);
      const fromOld = await get(redirected!);
      expect(fromOld.status).toBe(200);
      expect(fromOld.headers.get("cache-control")).toBe("private, no-store");
      const body = await fromOld.json();
      expect(body).toMatchObject({
        articleId: "article:v2",
        history: { completedSections: 15, unchangedCompletedSections: 1 },
        sectionProgress: { "current-1": { completed: true, timeSpentSeconds: 20 } },
      });
      expect(body.sectionProgress).not.toHaveProperty("current-0");
      const beforeInherited = await testDb.select().from(t.kemajuanBacaArtikel);
      const rejected = await PUT(new NextRequest("https://staging.zyxacademy.com/api/progress", {
        method: "PUT",
        body: JSON.stringify({ sectionId: "current-0", articleVersion: 2, completed: true, percent: 100, timeSpentSeconds: 180 }),
        headers: { "Content-Type": "application/json", "x-student-id": "person" },
      }), { params: Promise.resolve({ articleId: "article:v2" }) });
      expect(rejected.status).toBe(409);
      expect(await rejected.json()).toEqual({ error: "INHERITED_COMPLETION_READ_ONLY" });
      expect(await testDb.select().from(t.kemajuanBacaArtikel)).toEqual(beforeInherited);
      expect(await testDb.select().from(t.gamificationArticleCompletions)).toHaveLength(0);
      expect(await (await get("article:v2")).json()).toEqual(body);
      expect((await get("article:v2", "second")).status).toBe(409);
      expect((await get("article:v2", "person", 1)).status).toBe(409);
      const fromNative = await nativeGET(
        new Request(
          "https://staging.zyxacademy.com/api/native/student/reading/learning?" +
            new URLSearchParams({ courseId: "canon", materialId: "article:v2", revision: old }),
        ),
      );
      expect(await fromNative.json()).toEqual(body);
      let authenticated = 0;
      readSession = () => (++authenticated === 1 ? "person" : "second");
      expect(await (await get("article:v2")).json()).not.toHaveProperty("history");
      readSession = () => null;
      expect((await get("article:v2")).status).toBe(401);
    } finally {
      mock.module("@/db", () => modules.db);
      mock.module("@/lib/auth", () => modules.auth);
      mock.module("next/headers", () => modules.headers);
      mock.module("@/lib/course-utils", () => modules.course);
      mock.module("@/app/api/native/student/_session", () => modules.nativeSession);
      mock.module("@/lib/student/native-published-reading", () => modules.read);
    }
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
    expect(await hist("article:v3", 3)).toMatchObject({
      sourceVersion: 1,
      completedSections: 15,
      unchangedCompletedSections: 0,
    });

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
