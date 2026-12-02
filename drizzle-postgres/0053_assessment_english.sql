ALTER TABLE "ai_question_bank" ADD COLUMN "english" jsonb;--> statement-breakpoint
ALTER TABLE "soal" ADD COLUMN "english" jsonb;--> statement-breakpoint
ALTER TABLE "pembahasan_soal" ADD COLUMN "english" jsonb;--> statement-breakpoint
ALTER TABLE "quiz_templates" ADD COLUMN "title_en" text;--> statement-breakpoint
ALTER TABLE "blueprint_asesmen" ADD COLUMN "title_en" text;--> statement-breakpoint
ALTER TABLE "asesmen" ADD COLUMN "title_en" text;--> statement-breakpoint
ALTER TABLE "exams" ADD COLUMN "title_en" text;
