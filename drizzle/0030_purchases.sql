CREATE TABLE "purchase_messages" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "purchases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"course_id" uuid NOT NULL,
	"course_title" text NOT NULL,
	"user_id" text,
	"buyer_email" text,
	"amount" integer NOT NULL,
	"currency" text NOT NULL,
	"vat" text NOT NULL,
	"tax_amount" integer,
	"amount_paid" integer,
	"amount_refunded" integer DEFAULT 0 NOT NULL,
	"state" text DEFAULT 'started' NOT NULL,
	"needs" text,
	"needs_why" text,
	"dispute_status" text,
	"test_mode" boolean NOT NULL,
	"signed_in" boolean NOT NULL,
	"account_made" boolean DEFAULT false NOT NULL,
	"confirmed_by" text,
	"message_at" timestamp with time zone,
	"stripe_session_id" text,
	"stripe_payment_intent" text,
	"stripe_charge_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"paid_at" timestamp with time zone,
	"enrolled_at" timestamp with time zone,
	"access_ended_at" timestamp with time zone,
	"refunded_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "purchases_session" ON "purchases" USING btree ("stripe_session_id");--> statement-breakpoint
CREATE INDEX "purchases_payment_intent" ON "purchases" USING btree ("stripe_payment_intent");--> statement-breakpoint
CREATE INDEX "purchases_user" ON "purchases" USING btree ("user_id","course_id");--> statement-breakpoint
CREATE INDEX "purchases_state" ON "purchases" USING btree ("state","created_at");