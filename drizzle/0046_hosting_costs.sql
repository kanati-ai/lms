-- Hosting costs (decision 62): one row for each hosting provider for each day, as read from the organisation's own accounts.
CREATE TABLE IF NOT EXISTS "hosting_days" (
	"day" date NOT NULL,
	"provider" text NOT NULL,
	"plan" text,
	"usage" jsonb NOT NULL,
	"charges" jsonb NOT NULL,
	"read_error" text,
	"figures_from" date NOT NULL,
	"read_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hosting_days_day_provider_pk" PRIMARY KEY("day","provider")
);
