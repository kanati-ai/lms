-- Evidence tasks and live sessions for learners (decision 0077): three new tables and a trigger, so this change only adds.
CREATE TABLE "evidence_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"submission_id" uuid NOT NULL,
	"owner_id" text NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"content_type" text NOT NULL,
	"size" integer NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "evidence_submissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"enrolment_id" uuid NOT NULL,
	"item_id" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"handed_in_at" timestamp with time zone,
	"decided_at" timestamp with time zone,
	"decided_by" text,
	"comment" text DEFAULT '' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "live_bookings" (
	"enrolment_id" uuid NOT NULL,
	"item_id" text NOT NULL,
	"booked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"attended" text,
	"marked_at" timestamp with time zone,
	"marked_by" text,
	CONSTRAINT "live_bookings_enrolment_id_item_id_pk" PRIMARY KEY("enrolment_id","item_id")
);
--> statement-breakpoint
ALTER TABLE "evidence_files" ADD CONSTRAINT "evidence_files_submission_id_evidence_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."evidence_submissions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_submissions" ADD CONSTRAINT "evidence_submissions_enrolment_id_enrolments_id_fk" FOREIGN KEY ("enrolment_id") REFERENCES "public"."enrolments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_submissions" ADD CONSTRAINT "evidence_submissions_decided_by_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_bookings" ADD CONSTRAINT "live_bookings_enrolment_id_enrolments_id_fk" FOREIGN KEY ("enrolment_id") REFERENCES "public"."enrolments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_bookings" ADD CONSTRAINT "live_bookings_marked_by_user_id_fk" FOREIGN KEY ("marked_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "evidence_files_submission_idx" ON "evidence_files" USING btree ("submission_id");--> statement-breakpoint
CREATE UNIQUE INDEX "evidence_submissions_place_idx" ON "evidence_submissions" USING btree ("enrolment_id","item_id");--> statement-breakpoint
CREATE INDEX "evidence_submissions_status_idx" ON "evidence_submissions" USING btree ("status","handed_in_at");--> statement-breakpoint
CREATE INDEX "live_bookings_item_idx" ON "live_bookings" USING btree ("item_id");--> statement-breakpoint
-- An evidence file removed in any way (by the learner, or with its place on the course, its course or its person)
-- has its stored file queued for deletion, as the database cannot reach storage itself.
CREATE OR REPLACE FUNCTION "evidence_file_gone"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "storage_deletions" ("key") VALUES (OLD."key") ON CONFLICT DO NOTHING;
  RETURN OLD;
END $$;--> statement-breakpoint
CREATE TRIGGER "evidence_file_gone" AFTER DELETE ON "evidence_files" FOR EACH ROW EXECUTE FUNCTION "evidence_file_gone"();