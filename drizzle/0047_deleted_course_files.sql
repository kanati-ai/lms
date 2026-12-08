-- The stored files of a deleted course, held while the deletion can be undone and then deleted by the hourly clean-up (decision 0063).
CREATE TABLE "deleted_course_files" (
	"key" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"course_id" uuid NOT NULL,
	"deleted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "deleted_course_files_due_idx" ON "deleted_course_files" USING btree ("deleted_at");--> statement-breakpoint
CREATE INDEX "deleted_course_files_course_idx" ON "deleted_course_files" USING btree ("course_id");