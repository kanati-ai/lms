-- A certificate whose course was taken back is kept and marked withdrawn, with when and why (decision 0081); this change only adds.
ALTER TABLE "certificates" ADD COLUMN "withdrawn_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "certificates" ADD COLUMN "withdrawn_reason" text;