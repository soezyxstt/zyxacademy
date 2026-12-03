ALTER TABLE "bukti_pdf_bundle"
  DROP CONSTRAINT "bukti_pdf_bundle_page_count_check",
  ADD CONSTRAINT "bukti_pdf_bundle_page_count_check"
    CHECK ("page_count" IS NULL OR ("page_count" >= 1 AND "page_count" <= CASE WHEN "print_profile" IN ('a4-exam-review-v1', 'a4-exam-review-v1-en') THEN 15 ELSE 4 END));
