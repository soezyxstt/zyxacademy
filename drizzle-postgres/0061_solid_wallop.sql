CREATE TABLE "quiz_submission_outbox" (
	"id" text PRIMARY KEY NOT NULL,
	"attempt_id" text NOT NULL,
	"event_name" text NOT NULL,
	"payload" jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"dispatched_at" timestamp with time zone,
	CONSTRAINT "quiz_submission_outbox_attempt_event_unique" UNIQUE("attempt_id","event_name"),
	CONSTRAINT "quiz_submission_outbox_status_check" CHECK ("quiz_submission_outbox"."status" in ('pending', 'claimed', 'dispatched') and "quiz_submission_outbox"."attempts" >= 0),
	CONSTRAINT "quiz_submission_outbox_event_check" CHECK ("quiz_submission_outbox"."event_name" in ('quiz/feedback.requested', 'quiz/analytics.requested', 'mastery/recompute.requested'))
);
--> statement-breakpoint
ALTER TABLE "quiz_submission_outbox" ADD CONSTRAINT "quiz_submission_outbox_attempt_id_student_quiz_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."student_quiz_attempts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "quiz_submission_outbox_pending_idx" ON "quiz_submission_outbox" USING btree ("status","created_at","id");