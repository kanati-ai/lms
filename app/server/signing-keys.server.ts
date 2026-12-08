import { sql } from "drizzle-orm";
import type { Database } from "./db";

/**
 * How long the key that signs Claude connections' tokens is used before a new one replaces it (docs/security/
 * key-management.md: a private signature key, 2 years). The sign-in library makes each new key with this end date
 * and, once it has passed, makes the next one, keeping the old one only to check tokens it signed for its 30 days'
 * grace (`jwks.rotationInterval` in app/server/auth.ts).
 */
export const SIGNING_KEY_DAYS = 730;

/**
 * Keys made before the site gave them an end date have none, and the library would use them for ever: each is
 * given the end date it would have had, two years after it was made. Run by the hourly jobs; once every key has
 * one, it changes nothing. Returns how many keys it dated.
 */
export async function dateSigningKeys(db: Database): Promise<number> {
  const r = (await db.execute(
    sql`update jwks set expires_at = created_at + make_interval(days => ${SIGNING_KEY_DAYS}) where expires_at is null`,
  )) as unknown as { rowCount?: number | null };
  return r.rowCount ?? 0;
}
