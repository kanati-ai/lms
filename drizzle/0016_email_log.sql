CREATE TABLE "email_preferences" (
	"user_id" text PRIMARY KEY NOT NULL,
	"off" text[] DEFAULT '{}'::text[] NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "email_sends" ADD COLUMN "ref" text;--> statement-breakpoint
ALTER TABLE "email_sends" ADD COLUMN "data" jsonb;--> statement-breakpoint
ALTER TABLE "email_sends" ADD COLUMN "subject" text;--> statement-breakpoint
ALTER TABLE "email_sends" ADD COLUMN "body" text;--> statement-breakpoint
ALTER TABLE "email_sends" ADD COLUMN "tries" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "email_preferences" ADD CONSTRAINT "email_preferences_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "email_sends_created_idx" ON "email_sends" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "email_sends_once" ON "email_sends" USING btree ("kind","user_id","ref");