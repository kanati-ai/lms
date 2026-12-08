-- The recycle bin for courses, templates and question banks: when each was put there, and by whom (decision 0066).
ALTER TABLE "courses" ADD COLUMN "binned_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "courses" ADD COLUMN "binned_by" text;--> statement-breakpoint
ALTER TABLE "question_banks" ADD COLUMN "binned_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "question_banks" ADD COLUMN "binned_by" text;
