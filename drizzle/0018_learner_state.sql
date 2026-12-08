CREATE TABLE "learner_state" (
	"user_id" text PRIMARY KEY NOT NULL,
	"notifications_read_at" timestamp with time zone,
	"tour_done_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "learner_state" ADD CONSTRAINT "learner_state_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;