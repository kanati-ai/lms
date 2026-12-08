-- Learners' answers to feedback forms (decision 0074): a new table, so this change only adds.
CREATE TABLE "form_responses" (
	"enrolment_id" uuid NOT NULL,
	"item_id" text NOT NULL,
	"answers" jsonb NOT NULL,
	"answered_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "form_responses_enrolment_id_item_id_pk" PRIMARY KEY("enrolment_id","item_id")
);
--> statement-breakpoint
ALTER TABLE "form_responses" ADD CONSTRAINT "form_responses_enrolment_id_enrolments_id_fk" FOREIGN KEY ("enrolment_id") REFERENCES "public"."enrolments"("id") ON DELETE cascade ON UPDATE no action;