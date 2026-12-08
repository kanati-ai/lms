-- not additive: the sign-in library's times are stored with their time zone, as every other time the site stores (ASVS 7.3.4); the type of each column changes. They were written in UTC, so each is read as UTC.
-- A column already holding its time zone is left as it is, so this can run again without harm.
DO $$
DECLARE c record;
BEGIN
  FOR c IN SELECT * FROM (VALUES
    ('account', 'access_token_expires_at'),
    ('account', 'created_at'),
    ('account', 'refresh_token_expires_at'),
    ('account', 'updated_at'),
    ('jwks', 'created_at'),
    ('jwks', 'expires_at'),
    ('oauth_access_token', 'created_at'),
    ('oauth_access_token', 'expires_at'),
    ('oauth_access_token', 'revoked'),
    ('oauth_client', 'created_at'),
    ('oauth_client', 'updated_at'),
    ('oauth_client_assertion', 'expires_at'),
    ('oauth_client_resource', 'created_at'),
    ('oauth_consent', 'created_at'),
    ('oauth_consent', 'updated_at'),
    ('oauth_refresh_token', 'auth_time'),
    ('oauth_refresh_token', 'created_at'),
    ('oauth_refresh_token', 'expires_at'),
    ('oauth_refresh_token', 'revoked'),
    ('oauth_refresh_token', 'rotated_at'),
    ('oauth_refresh_token', 'rotation_replay_expires_at'),
    ('oauth_resource', 'created_at'),
    ('oauth_resource', 'updated_at'),
    ('session', 'created_at'),
    ('session', 'expires_at'),
    ('session', 'updated_at'),
    ('user', 'ban_expires'),
    ('user', 'created_at'),
    ('user', 'updated_at'),
    ('verification', 'created_at'),
    ('verification', 'expires_at'),
    ('verification', 'updated_at')
  ) AS v(t, col) LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = c.t AND column_name = c.col
        AND data_type = 'timestamp without time zone'
    ) THEN
      EXECUTE format('ALTER TABLE %I ALTER COLUMN %I SET DATA TYPE timestamp with time zone USING %I AT TIME ZONE ''UTC''', c.t, c.col, c.col);
    END IF;
  END LOOP;
END $$;--> statement-breakpoint
ALTER TABLE "account" ALTER COLUMN "created_at" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "session" ALTER COLUMN "created_at" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "user" ALTER COLUMN "created_at" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "user" ALTER COLUMN "updated_at" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "verification" ALTER COLUMN "created_at" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "verification" ALTER COLUMN "updated_at" SET DEFAULT now();
