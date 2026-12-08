-- Every record store connection's secret has an end date (key policy, docs/security/key-management.md); the hourly jobs give each made before one, two years after it was made.
ALTER TABLE "xapi_connections" ADD COLUMN IF NOT EXISTS "expires_at" timestamp with time zone;
