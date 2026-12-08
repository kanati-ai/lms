-- Learners' plans and follow-up quizzes (decision 0073): a new table and two new columns, so this change only adds.
CREATE TABLE "follow_ups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"enrolment_id" uuid NOT NULL,
	"day" integer NOT NULL,
	"questions" jsonb NOT NULL,
	"results" jsonb,
	"drawn_at" timestamp with time zone DEFAULT now() NOT NULL,
	"answered_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "enrolments" ADD COLUMN "plan" jsonb;--> statement-breakpoint
ALTER TABLE "item_progress" ADD COLUMN "via" text;--> statement-breakpoint
ALTER TABLE "follow_ups" ADD CONSTRAINT "follow_ups_enrolment_id_enrolments_id_fk" FOREIGN KEY ("enrolment_id") REFERENCES "public"."enrolments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "follow_ups_enrolment_day" ON "follow_ups" USING btree ("enrolment_id","day");