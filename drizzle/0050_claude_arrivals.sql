-- Each person's own record of what their AI has sent (decision 0071). Drafts discarded before this change are deleted
-- by the site's daily clean-up (app/server/activity.server.ts), so this change only adds.
CREATE TABLE "claude_arrivals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"tool" text NOT NULL,
	"what" text NOT NULL,
	"course_id" uuid,
	"course_title" text DEFAULT '' NOT NULL,
	"bytes" integer DEFAULT 0 NOT NULL,
	"outcome" text NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"draft_id" uuid,
	"proposal_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "claude_arrivals" ADD CONSTRAINT "claude_arrivals_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claude_arrivals" ADD CONSTRAINT "claude_arrivals_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "claude_arrivals_user_idx" ON "claude_arrivals" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "claude_arrivals_draft_idx" ON "claude_arrivals" USING btree ("draft_id");--> statement-breakpoint
CREATE INDEX "claude_arrivals_proposal_idx" ON "claude_arrivals" USING btree ("proposal_id");