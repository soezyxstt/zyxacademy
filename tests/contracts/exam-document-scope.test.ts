import { expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { artikel, diktatMateri, mataKuliah, pengguna, user } from "@/db/schema";
import { canAccessDiktatPdf } from "@/lib/student/diktat-pdf";
import type { CourseAccessResult } from "@/lib/student/course-access";
import { createPostgresTestDb } from "../helpers/postgres";

test("an exam diktat requires access to all chapters, unlike single-chapter aliases", () => {
  const enrolled = {
    hasCourseAccess: true,
    hasFullContentAccess: true,
    tier: "enrolled",
    scopedChapterIds: ["bab-1", "bab-2"],
    freeChapterIds: ["bab-1"],
    capabilities: { canReadDiktat: true },
  } as CourseAccessResult;
  const exam = { kind: "canonical-exam", chapterIds: ["bab-1", "bab-2"] } as const;
  expect(canAccessDiktatPdf(enrolled, exam)).toBe(true);
  expect(canAccessDiktatPdf({ ...enrolled, scopedChapterIds: ["bab-1"] }, exam)).toBe(false);
  expect(canAccessDiktatPdf({ ...enrolled, tier: "free", hasFullContentAccess: false }, exam)).toBe(false);
  expect(canAccessDiktatPdf(enrolled, { kind: "canonical-exam", chapterIds: [] })).toBe(false);
  expect(canAccessDiktatPdf(enrolled, { kind: "canonical", chapterIds: ["bab-1", "legacy-1"] })).toBe(true);
});

test("nullable exam scope round-trips for both published document types", async () => {
  const { testDb, client } = await createPostgresTestDb();
  try {
    await testDb.insert(user).values({ id: "owner", name: "Owner", email: "owner@fixture.test" });
    await testDb.insert(pengguna).values({ id: "owner" });
    await testDb.insert(mataKuliah).values({ id: "course", code: "COURSE", title: "Fixture" });
    const examScope = { exam: "uas" as const, chapterIds: ["bab-1", "bab-2"] };
    const base = { mataKuliahId: "course", title: "Ringkasan UAS", contentMarkdown: "Ringkasan", creatorId: "owner", status: "published" as const, sourceHash: "source", generationHash: "content" };
    await testDb.insert(artikel).values([{ ...base, id: "exam-article", slug: "exam-article", examScope }, { ...base, id: "plain-article", slug: "plain-article" }]);
    await testDb.insert(diktatMateri).values([{ ...base, id: "exam-diktat", examScope }, { ...base, id: "plain-diktat" }]);

    const [article] = await testDb.select().from(artikel).where(eq(artikel.id, "exam-article"));
    const [diktat] = await testDb.select().from(diktatMateri).where(eq(diktatMateri.id, "exam-diktat"));
    expect(article).toMatchObject({ examScope, babId: null });
    expect(diktat).toMatchObject({ examScope, babId: null });
    expect((await testDb.select().from(artikel).where(eq(artikel.id, "plain-article")))[0].examScope).toBeNull();
    expect((await testDb.select().from(diktatMateri).where(eq(diktatMateri.id, "plain-diktat")))[0].examScope).toBeNull();
  } finally {
    await client.close();
  }
}, 60_000);
