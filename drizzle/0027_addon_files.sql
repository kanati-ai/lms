CREATE TABLE "addon_files" (
	"addon_id" text NOT NULL,
	"name" text NOT NULL,
	"storage_key" text NOT NULL,
	"type" text NOT NULL,
	"size" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "addon_files_addon_id_name_pk" PRIMARY KEY("addon_id","name")
);
