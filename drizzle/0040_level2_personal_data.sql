-- not additive: from this version people's names and email addresses are stored encrypted (decision 0059), which earlier versions cannot read, so going back past it is refused.
-- Every statement can run again without harm.
CREATE TABLE IF NOT EXISTS "person_search" (
	"user_id" text NOT NULL,
	"hash" text NOT NULL,
	CONSTRAINT "person_search_user_id_hash_pk" PRIMARY KEY("user_id","hash")
);
--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "email_hash" text;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "person_search" ADD CONSTRAINT "person_search_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "person_search_hash_idx" ON "person_search" USING btree ("hash");--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "user" ADD CONSTRAINT "user_email_hash_unique" UNIQUE("email_hash");
EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL;
END $$;
