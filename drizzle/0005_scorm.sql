CREATE TABLE "scorm_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"course_id" uuid NOT NULL,
	"item_id" text NOT NULL,
	"user_id" text NOT NULL,
	"package_id" uuid NOT NULL,
	"package_rev" integer NOT NULL,
	"number" integer NOT NULL,
	"data" jsonb NOT NULL,
	"completion" text DEFAULT 'not attempted' NOT NULL,
	"success" text DEFAULT 'unknown' NOT NULL,
	"score_percent" real,
	"earlier_seconds" real DEFAULT 0 NOT NULL,
	"session_seconds" real DEFAULT 0 NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "scorm_package_files" (
	"package_id" uuid NOT NULL,
	"path" text NOT NULL,
	"size" integer NOT NULL,
	CONSTRAINT "scorm_package_files_package_id_path_pk" PRIMARY KEY("package_id","path")
);
--> statement-breakpoint
CREATE TABLE "scorm_packages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"course_id" uuid,
	"state" text DEFAULT 'uploading' NOT NULL,
	"version" text NOT NULL,
	"title" text NOT NULL,
	"launch" text NOT NULL,
	"file_name" text NOT NULL,
	"info" jsonb NOT NULL,
	"files" jsonb NOT NULL,
	"file_count" integer NOT NULL,
	"total_bytes" integer NOT NULL,
	"uploaded_by" text,
	"uploaded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ready_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "scorm_attempts" ADD CONSTRAINT "scorm_attempts_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scorm_package_files" ADD CONSTRAINT "scorm_package_files_package_id_scorm_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "public"."scorm_packages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scorm_packages" ADD CONSTRAINT "scorm_packages_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "scorm_attempts_person_idx" ON "scorm_attempts" USING btree ("course_id","item_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "scorm_attempts_number" ON "scorm_attempts" USING btree ("course_id","item_id","user_id","package_rev","number");--> statement-breakpoint
CREATE INDEX "scorm_packages_course_idx" ON "scorm_packages" USING btree ("course_id");