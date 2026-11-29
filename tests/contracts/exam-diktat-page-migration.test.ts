import { expect, test } from "bun:test";
import { PGlite } from "@electric-sql/pglite";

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
