ALTER TABLE "artikel" ADD COLUMN IF NOT EXISTS "exam_scope" jsonb;
--> statement-breakpoint
ALTER TABLE "diktat_materi" ADD COLUMN IF NOT EXISTS "exam_scope" jsonb;
