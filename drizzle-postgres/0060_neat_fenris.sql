ALTER TABLE "solution_collections" DROP CONSTRAINT "solution_collections_status_check";--> statement-breakpoint
ALTER TABLE "solution_collections" ALTER COLUMN "import_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "solution_collections" ALTER COLUMN "published_at" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "enrollment_tokens" ADD COLUMN "token_hash" text;--> statement-breakpoint
ALTER TABLE "enrollment_tokens" ADD CONSTRAINT "enrollment_tokens_token_hash_unique" UNIQUE("token_hash");--> statement-breakpoint
ALTER TABLE "solution_collections" ADD CONSTRAINT "solution_collections_status_check" CHECK ("solution_collections"."status" IN ('draft', 'published', 'withdrawn'));