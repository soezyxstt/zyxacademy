ALTER TABLE "solution_collections"
  ALTER COLUMN "import_id" DROP NOT NULL,
  ALTER COLUMN "published_at" DROP NOT NULL,
  DROP CONSTRAINT "solution_collections_status_check",
  ADD CONSTRAINT "solution_collections_status_check"
    CHECK ("status" IN ('draft', 'published', 'withdrawn'));
