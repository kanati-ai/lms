import { sql } from "drizzle-orm";
import { searchHash, siteSecretIfSet } from "./crypto.server";
import type { Database } from "./db";

/**
 * How long the site's secret has been in use, so the dashboard can remind the people who look after the site to
 * change it each year (docs/security/key-management.md; guide ADM-SEC-EX-02). The site never stores the secret or
 * anything it could be worked out from: it keeps a keyed fingerprint (a hash under a key derived from the secret,
 * which nobody without the secret can check a guess against) and the date it first saw that fingerprint.
 */

const KEY = "secret-since";
/** A year, after which the secret is due to be changed. */
export const SECRET_YEAR_DAYS = 365;

const fingerprint = (secret: string) => searchHash(secret, "kanati:site-secret-fingerprint");

/**
 * Notes the day the current secret was first seen; a new secret starts a new year. Run by the hourly jobs. On a site
 * that ran before this was kept, the year starts the first time it runs.
 */
export async function noteSecret(db: Database, now = new Date(), secret = siteSecretIfSet()): Promise<void> {
  if (!secret) return;
  const mark = await fingerprint(secret);
  const r = (await db.execute(sql`select value from site_state where key = ${KEY}`)) as unknown as {
    rows: { value: { mark?: string; since?: string } }[];
  };
  if (r.rows[0]?.value.mark === mark) return;
  await db.execute(
    sql`insert into site_state (key, value, updated_at)
        values (${KEY}, ${JSON.stringify({ mark, since: now.toISOString() })}::jsonb, now())
        on conflict (key) do update set value = excluded.value, updated_at = now()`,
  );
}

/** The day the current secret was first seen, when it is more than a year ago; otherwise null. */
export async function secretDue(
  db: Database,
  now = new Date(),
  secret = siteSecretIfSet(),
): Promise<Date | null> {
  if (!secret) return null;
  const r = (await db.execute(sql`select value from site_state where key = ${KEY}`)) as unknown as {
    rows: { value: { mark?: string; since?: string } }[];
  };
  const v = r.rows[0]?.value;
  if (!v?.since || v.mark !== (await fingerprint(secret))) return null;
  const since = new Date(v.since);
  return now.getTime() - since.getTime() > SECRET_YEAR_DAYS * 86_400_000 ? since : null;
}
