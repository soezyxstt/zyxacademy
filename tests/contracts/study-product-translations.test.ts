import { afterAll, beforeAll, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import {
  artikel, bab, courses, imporBundle, itemImporBundle, mataKuliah, pengguna, publikasiBundle, reviewBundle, user,
} from "@/db/schema";
import { readCourseDocumentTranslation, writeCourseDocumentTranslation } from "@/lib/academic/course-text-document";
import { resolveCanonicalReadingRevision } from "@/lib/student/canonical-reading-revision";
import { asAppTestExecutor, asAppTestTransaction, createPostgresTestDb } from "../helpers/postgres";

const { testDb, client } = await createPostgresTestDb();
afterAll(() => client.close());

const courseId = "study-course";
const chapterId = "study-chapter";
const canonicalMarkdown = "Amati ![gambar](/api/courses/study-course/figure).";
const legacy = {
  id: "legacy-reading",
  slug: "legacy-notes",
  title: "Catatan",
  contentMarkdown: canonicalMarkdown,
  mataKuliahId: courseId, babId: chapterId,
  status: "published" as const, sourceHash: "source", generationHash: "reading", creatorId: "author",
};

beforeAll(async () => {
  await testDb.insert(user).values({ id: "author", name: "Author", email: "study-author@example.test", role: "admin" });
  await testDb.insert(pengguna).values({ id: "author" });
  await testDb.insert(courses).values({ id: courseId, title: "Mata kuliah", category: "Matematika" });
  await testDb.insert(mataKuliah).values({ id: courseId, code: courseId, title: "Mata kuliah", legacyCourseId: courseId });
  await testDb.insert(bab).values({ id: chapterId, code: chapterId, title: "Bab", mataKuliahId: courseId, orderIndex: 1 });
  await testDb.insert(artikel).values(legacy);
});

test("direct translation keeps Indonesian body, exact ID, version and publication", async () => {
  const target = { id: legacy.id, source: "canonical-article", courseIds: [courseId] };
  expect(await readCourseDocumentTranslation(testDb, { ...target, courseIds: ["foreign"] })).toBeNull();
  const edit = await readCourseDocumentTranslation(testDb, target);
  expect(edit?.canTranslateBody).toBe(true);
  const en = { en: { title: "Notes", contentMarkdown: "See the ![figure](/api/courses/study-course/figure)." } };
  expect(await testDb.transaction(tx => writeCourseDocumentTranslation(asAppTestTransaction(tx), target, {
    en: { contentMarkdown: "See ![a different figure](/api/courses/foreign/figure)." },
  }, edit!.revision))).toBe(false);
  expect(await testDb.transaction(tx => writeCourseDocumentTranslation(asAppTestTransaction(tx), target, en, edit!.revision))).toBe(true);
  expect(await testDb.transaction(tx => writeCourseDocumentTranslation(asAppTestTransaction(tx), target, null, edit!.revision))).toBe(false);
  const [record] = await testDb.select().from(artikel).where(eq(artikel.id, legacy.id));
  expect(record.title).toBe(legacy.title);
  expect(record.contentMarkdown).toBe(canonicalMarkdown);
  expect(record.status).toBe("published");
  expect(record.version).toBe(1);
  expect(record.translations).toEqual(en);
});

test("a historical reading link resolves to the exact released revision within its course grant", async () => {
  const imports = [
    { id: "old", version: 1, status: "withdrawn" as const, validationReport: {} },
    { id: "active", version: 2, status: "published" as const, validationReport: {
      revisionLineage: { schema: "authoring-revision.v1", previousImportId: "old", previousRevision: "old-checksum" },
    } },
  ];
  await testDb.insert(artikel).values([
    { ...legacy, id: "edition", slug: "edition-notes", status: "withdrawn" },
    { ...legacy, id: "edition:v2", slug: "edition-notes-v2", version: 2, translations: { en: { title: "Notes" } } },
  ]);
  for (const entry of imports) {
    const checksum = entry.id + "-checksum";
    await testDb.insert(imporBundle).values({
      id: entry.id, bundleId: "bundle", checksum, bundleType: "product", courseId, version: 4, status: entry.status,
      sourceUriOrKey: "test", requestedBy: "author", validationReport: entry.validationReport,
    });
    await testDb.insert(itemImporBundle).values({
      id: entry.id + "-item", imporBundleId: entry.id, entityType: "article", entityId: "edition",
      entityVersion: entry.version, entityHash: checksum, status: entry.status,
    });
    await testDb.insert(reviewBundle).values({ id: entry.id + "-review", imporBundleId: entry.id, reviewerId: "author", status: "approved" });
    await testDb.insert(publikasiBundle).values({
      id: entry.id + "-publication", imporBundleId: entry.id, approvedReviewId: entry.id + "-review",
      publishedBy: "author", publicationHash: checksum, status: entry.status,
    });
  }
  const readingDb = asAppTestExecutor(testDb);
  expect(await resolveCanonicalReadingRevision(courseId, "edition-notes",
    (kind, chapters) => kind === "article" && chapters[0] === chapterId, readingDb)).toBe("edition:v2");
  expect(await resolveCanonicalReadingRevision(courseId, "edition", () => false, readingDb)).toBeNull();
  expect(await resolveCanonicalReadingRevision("foreign", "edition", () => true, readingDb)).toBeNull();
  await testDb.update(imporBundle).set({ validationReport: {} }).where(eq(imporBundle.id, "active"));
  expect(await resolveCanonicalReadingRevision(courseId, "edition", () => true, readingDb)).toBeNull();
});
