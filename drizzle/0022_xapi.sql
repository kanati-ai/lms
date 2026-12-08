CREATE TABLE "xapi_connections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"key" text NOT NULL,
	"secret_hash" text NOT NULL,
	"can_write" boolean DEFAULT true NOT NULL,
	"can_read" boolean DEFAULT false NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "xapi_connections_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "xapi_documents" (
	"kind" text NOT NULL,
	"activity_id" text DEFAULT '' NOT NULL,
	"agent_key" text DEFAULT '' NOT NULL,
	"registration" text DEFAULT '' NOT NULL,
	"doc_id" text NOT NULL,
	"content_type" text NOT NULL,
	"body" text NOT NULL,
	"base64" boolean DEFAULT false NOT NULL,
	"etag" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "xapi_documents_kind_activity_id_agent_key_registration_doc_id_pk" PRIMARY KEY("kind","activity_id","agent_key","registration","doc_id")
);
--> statement-breakpoint
CREATE TABLE "xapi_forwarding" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"on" boolean DEFAULT false NOT NULL,
	"endpoint" text NOT NULL,
	"key" text NOT NULL,
	"secret_encrypted" text NOT NULL,
	"last_ok_at" timestamp with time zone,
	"last_error" text,
	"last_error_at" timestamp with time zone,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "xapi_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"package_id" uuid NOT NULL,
	"attempt_id" uuid,
	"registration" uuid NOT NULL,
	"activity_id" text NOT NULL,
	"actor" jsonb NOT NULL,
	"kind" text NOT NULL,
	"launch_mode" text DEFAULT 'Normal' NOT NULL,
	"token_hash" text NOT NULL,
	"fetch_hash" text,
	"fetched_at" timestamp with time zone,
	"launched_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"initialized_at" timestamp with time zone,
	"terminated_at" timestamp with time zone,
	"abandoned_at" timestamp with time zone,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"statements" integer DEFAULT 0 NOT NULL,
	"satisfied_at" timestamp with time zone,
	"refused" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "xapi_statements" (
	"id" uuid PRIMARY KEY NOT NULL,
	"stored" timestamp with time zone DEFAULT now() NOT NULL,
	"timestamp" timestamp with time zone NOT NULL,
	"actor_key" text NOT NULL,
	"verb_id" text NOT NULL,
	"object_id" text DEFAULT '' NOT NULL,
	"registration" uuid,
	"statement" jsonb NOT NULL,
	"voided" boolean DEFAULT false NOT NULL,
	"session_id" uuid,
	"connection_id" uuid,
	"user_id" text,
	"preview" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE INDEX "xapi_sessions_registration_idx" ON "xapi_sessions" USING btree ("registration");--> statement-breakpoint
CREATE INDEX "xapi_statements_stored_idx" ON "xapi_statements" USING btree ("stored");--> statement-breakpoint
CREATE INDEX "xapi_statements_actor_idx" ON "xapi_statements" USING btree ("actor_key");--> statement-breakpoint
CREATE INDEX "xapi_statements_verb_idx" ON "xapi_statements" USING btree ("verb_id");--> statement-breakpoint
CREATE INDEX "xapi_statements_object_idx" ON "xapi_statements" USING btree ("object_id");--> statement-breakpoint
CREATE INDEX "xapi_statements_registration_idx" ON "xapi_statements" USING btree ("registration");--> statement-breakpoint
CREATE INDEX "xapi_statements_user_idx" ON "xapi_statements" USING btree ("user_id");