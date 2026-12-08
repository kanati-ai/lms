CREATE TABLE "addon_records" (
	"addon_id" text NOT NULL,
	"key" text NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "addon_records_addon_id_key_pk" PRIMARY KEY("addon_id","key")
);
