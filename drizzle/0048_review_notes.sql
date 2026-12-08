-- Review notes on a test site, and the developer's reply (decision 0065). Used only where the hosting sets KANATI_REVIEW_NOTES=on.
CREATE TABLE "review_notes" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "review_notes_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"user_id" text NOT NULL,
	"path" text NOT NULL,
	"title" text DEFAULT '' NOT NULL,
	"selector" text DEFAULT '' NOT NULL,
	"element_text" text DEFAULT '' NOT NULL,
	"viewport" integer DEFAULT 0 NOT NULL,
	"scheme" text DEFAULT 'light' NOT NULL,
	"text" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"reply" text,
	"replied_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "review_notes" ADD CONSTRAINT "review_notes_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "review_notes_status_idx" ON "review_notes" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "review_notes_path_idx" ON "review_notes" USING btree ("path");--> statement-breakpoint
CREATE INDEX "review_notes_user_idx" ON "review_notes" USING btree ("user_id");