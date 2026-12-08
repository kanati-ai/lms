-- not additive: from this version the copies of people's names and email addresses kept by other records (the audit log, the email log, help, reviews, changes, purchases, other systems' references and answers) are stored encrypted (decision 0059), which earlier versions cannot read, so going back past it is refused.
-- Every statement can run again without harm.
DROP INDEX IF EXISTS "integration_people_ref";--> statement-breakpoint
ALTER TABLE "email_sends" ADD COLUMN IF NOT EXISTS "to_hash" text;--> statement-breakpoint
ALTER TABLE "integration_people" ADD COLUMN IF NOT EXISTS "ref_hash" text;--> statement-breakpoint
ALTER TABLE "purchases" ADD COLUMN IF NOT EXISTS "buyer_hash" text;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "email_sends_to_idx" ON "email_sends" USING btree ("to_hash");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "purchases_buyer" ON "purchases" USING btree ("buyer_hash");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "integration_people_ref" ON "integration_people" USING btree ("connection_id","ref_hash");
