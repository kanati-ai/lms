CREATE TABLE "exam_attempt_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"attempt_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"question_id" text,
	"seconds" real
);
--> statement-breakpoint
CREATE TABLE "exam_integrity_flags" (
	"attempt_id" uuid PRIMARY KEY NOT NULL,
	"course_id" uuid NOT NULL,
	"item_id" text NOT NULL,
	"user_id" text NOT NULL,
	"reasons" jsonb NOT NULL,
	"status" text DEFAULT 'review' NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"reviewed_by" text,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "question_exposure" (
	"question_id" uuid PRIMARY KEY NOT NULL,
	"shown" integer DEFAULT 0 NOT NULL,
	"since" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "exam_attempt_events" ADD CONSTRAINT "exam_attempt_events_attempt_id_exam_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."exam_attempts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_integrity_flags" ADD CONSTRAINT "exam_integrity_flags_attempt_id_exam_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."exam_attempts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "exam_attempt_events_attempt_idx" ON "exam_attempt_events" USING btree ("attempt_id","at");--> statement-breakpoint
CREATE INDEX "exam_integrity_flags_status_idx" ON "exam_integrity_flags" USING btree ("status","created_at");