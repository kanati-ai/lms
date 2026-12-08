-- The Review stage (decision 0075): two new tables and new columns with defaults, so this change only adds.
CREATE TABLE "review_drafts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"course_id" uuid NOT NULL,
	"round_id" uuid NOT NULL,
	"author_id" text NOT NULL,
	"anchor" jsonb NOT NULL,
	"text" text NOT NULL,
	"label" text DEFAULT '' NOT NULL,
	"severity" text DEFAULT 'suggestion' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "review_left" (
	"round_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"replaced_by" text,
	"left_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "review_left_round_id_user_id_pk" PRIMARY KEY("round_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "review_comments" ADD COLUMN "held" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "review_comments" ADD COLUMN "resolved_how" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "review_reviewers" ADD COLUMN "handed_from" text;--> statement-breakpoint
ALTER TABLE "review_reviewers" ADD COLUMN "reminded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "review_reviewers" ADD COLUMN "claude" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "review_rounds" ADD COLUMN "approver_id" text;--> statement-breakpoint
ALTER TABLE "review_rounds" ADD COLUMN "approver_brief" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "review_rounds" ADD COLUMN "signoff" text;--> statement-breakpoint
ALTER TABLE "review_rounds" ADD COLUMN "signoff_note" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "review_rounds" ADD COLUMN "signoff_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "review_rounds" ADD COLUMN "summary_on" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "review_rounds" ADD COLUMN "summary" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "review_rounds" ADD COLUMN "approver_claude" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "review_drafts" ADD CONSTRAINT "review_drafts_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_drafts" ADD CONSTRAINT "review_drafts_round_id_review_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."review_rounds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_left" ADD CONSTRAINT "review_left_round_id_review_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."review_rounds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "review_drafts_author_idx" ON "review_drafts" USING btree ("author_id","course_id");