CREATE TABLE "person_fields" (
	"user_id" text NOT NULL,
	"field_key" text NOT NULL,
	"value" text NOT NULL,
	"encrypted" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "person_fields_user_id_field_key_pk" PRIMARY KEY("user_id","field_key")
);
--> statement-breakpoint
ALTER TABLE "person_fields" ADD CONSTRAINT "person_fields_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "person_fields_value_idx" ON "person_fields" USING btree ("field_key","value");