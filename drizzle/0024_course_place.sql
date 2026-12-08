ALTER TABLE "enrolments" ADD COLUMN "place_item_id" text;--> statement-breakpoint
ALTER TABLE "enrolments" ADD COLUMN "place_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "enrolments" ADD COLUMN "place_device" text;