CREATE TABLE "course_claude_drafts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"course_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"job_id" uuid,
	"kind" text NOT NULL,
	"stage" text NOT NULL,
	"item_id" text,
	"block_id" text,
	"title" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"payload" jsonb NOT NULL,
	"basis" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'waiting' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone,
	"change_id" uuid,
	"extra_change_id" uuid
);
--> statement-breakpoint
CREATE TABLE "course_claude_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"course_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"stage" text NOT NULL,
	"action" text NOT NULL,
	"where_label" text DEFAULT '' NOT NULL,
	"detail" text DEFAULT '' NOT NULL,
	"item_id" text,
	"block_id" text,
	"status" text DEFAULT 'waiting' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"handed_over_at" timestamp with time zone,
	"collected_at" timestamp with time zone,
	"done_at" timestamp with time zone,
	"removed_at" timestamp with time zone,
	"done_note" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "course_source_texts" (
	"source_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"reader" integer NOT NULL,
	"readable" boolean NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"units" integer,
	"unit_name" text DEFAULT '' NOT NULL,
	"content" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "course_source_texts_source_id_version_pk" PRIMARY KEY("source_id","version")
);
--> statement-breakpoint
ALTER TABLE "course_claude_drafts" ADD CONSTRAINT "course_claude_drafts_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_claude_drafts" ADD CONSTRAINT "course_claude_drafts_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_claude_drafts" ADD CONSTRAINT "course_claude_drafts_job_id_course_claude_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."course_claude_jobs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_claude_jobs" ADD CONSTRAINT "course_claude_jobs_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_claude_jobs" ADD CONSTRAINT "course_claude_jobs_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_source_texts" ADD CONSTRAINT "course_source_texts_source_id_course_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."course_sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "course_claude_drafts_course_idx" ON "course_claude_drafts" USING btree ("course_id","user_id","status");--> statement-breakpoint
CREATE INDEX "course_claude_jobs_course_idx" ON "course_claude_jobs" USING btree ("course_id","user_id","status");