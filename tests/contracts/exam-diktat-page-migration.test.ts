import { expect, test } from "bun:test";
import { PGlite } from "@electric-sql/pglite";
import {
  diktatPdfPageLimit,
  PRODUCT_DIKTAT_ENGLISH_PROFILE,
  PRODUCT_DIKTAT_PRINT_PROFILE,
  PRODUCT_EXAM_DIKTAT_ENGLISH_PROFILE,
  PRODUCT_EXAM_DIKTAT_PRINT_PROFILE,
} from "@/lib/materials/diktat-renderer-policy";

test("exam PDF migration permits fifteen pages without widening legacy Diktat rows", async () => {
  const db = new PGlite();
  try {
    await db.exec(`CREATE TABLE "bukti_pdf_bundle" ("print_profile" text NOT NULL, "page_count" bigint, CONSTRAINT "bukti_pdf_bundle_page_count_check"
      CHECK ("page_count" IS NULL OR ("page_count" >= 1 AND "page_count" <= 4))); INSERT INTO "bukti_pdf_bundle" VALUES ('a4-self-study-readable-v3', 4);`);
    const migration = await Bun.file("drizzle-postgres/0050_exam_diktat_page_limits.sql").text();
    await db.exec(migration);
    await expect(db.exec("INSERT INTO bukti_pdf_bundle VALUES ('a4-exam-review-v1', 15)")).resolves.toBeDefined();
    await expect(db.exec("INSERT INTO bukti_pdf_bundle VALUES ('a4-exam-review-v1', 16)")).rejects.toThrow("bukti_pdf_bundle_page_count_check");
    await expect(db.exec("INSERT INTO bukti_pdf_bundle VALUES ('a4-self-study-readable-v3', 5)")).rejects.toThrow("bukti_pdf_bundle_page_count_check");
    await expect(db.exec("INSERT INTO bukti_pdf_bundle VALUES ('unknown', 15)")).rejects.toThrow("bukti_pdf_bundle_page_count_check");
    await expect(db.exec("UPDATE bukti_pdf_bundle SET print_profile = 'a4-self-study-readable-v3' WHERE page_count = 15")).rejects.toThrow("bukti_pdf_bundle_page_count_check");
    const rows = await db.query("SELECT page_count FROM bukti_pdf_bundle ORDER BY page_count");
    expect(rows.rows).toEqual([{ page_count: 4 }, { page_count: 15 }]);
  } finally { await db.close(); }
});

test("bilingual exam evidence uses the same page budget in PostgreSQL and the renderer policy", async () => {
  const db = new PGlite();
  const constraint = "bukti_pdf_bundle_page_count_check";
  const insert = (profile: string, pageCount: number | null) =>
    db.query("INSERT INTO bukti_pdf_bundle VALUES ($1, $2)", [profile, pageCount]);
  try {
    await db.exec(`CREATE TABLE bukti_pdf_bundle (print_profile text NOT NULL, page_count bigint)`);
    await db.exec(await Bun.file("drizzle-postgres/0050_exam_diktat_page_limits.sql").text());
    await insert(PRODUCT_EXAM_DIKTAT_PRINT_PROFILE, 15);
    await expect(insert(PRODUCT_EXAM_DIKTAT_ENGLISH_PROFILE, 11)).rejects.toThrow(constraint);

    await db.exec(await Bun.file("drizzle-postgres/0058_exam_review_en_pdf_budget.sql").text());
    await insert(PRODUCT_EXAM_DIKTAT_ENGLISH_PROFILE, 11);
    await insert(PRODUCT_EXAM_DIKTAT_ENGLISH_PROFILE, null);
    await expect(insert(PRODUCT_EXAM_DIKTAT_ENGLISH_PROFILE, 0)).rejects.toThrow(constraint);
    const profiles = [
      [PRODUCT_EXAM_DIKTAT_PRINT_PROFILE, 15],
      [PRODUCT_EXAM_DIKTAT_ENGLISH_PROFILE, 15],
      [PRODUCT_DIKTAT_PRINT_PROFILE, 4],
      [PRODUCT_DIKTAT_ENGLISH_PROFILE, 4],
      ["a4-compact-v1", 4],
      ["a4-compact-v1-en", 4],
      ["a4-future-exam-v1-en", 4],
    ] as const;
    for (const [profile, limit] of profiles) {
      expect(diktatPdfPageLimit(profile)).toBe(limit);
      await expect(insert(profile, limit)).resolves.toBeDefined();
      await expect(insert(profile, limit + 1)).rejects.toThrow(constraint);
    }
  } finally {
    await db.close();
  }
});
