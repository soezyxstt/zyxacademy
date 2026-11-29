ALTER TABLE "bukti_pdf_bundle" DROP CONSTRAINT IF EXISTS "bukti_pdf_bundle_page_count_check";
--> statement-breakpoint
ALTER TABLE "bukti_pdf_bundle" ADD CONSTRAINT "bukti_pdf_bundle_page_count_check"
  CHECK ("page_count" IS NULL OR ("page_count" >= 1 AND "page_count" <= CASE WHEN "print_profile" = 'a4-exam-review-v1' THEN 15 ELSE 4 END));
