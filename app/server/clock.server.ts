import { sql } from "drizzle-orm";
import type { Database } from "./db";
import { logWarning } from "./log";

/**
 * Whether the database's clock agrees with the server's (ASVS 7.3.4). Each sets the times it is responsible for:
 * the database its defaults (`now()`), the server the times it writes and every expiry it checks. Both are kept
 * to the right time by the hosting (docs/it/time.md); this check notices when one has drifted, so a sign-in link,
 * a session or an exam's time limit is never judged by a wrong clock without anyone knowing.
 */

/** How far apart the two clocks may be before the site says so: well above the time a query takes. */
export const CLOCK_TOLERANCE_SECONDS = 30;

export type ClockCheck = { ok: boolean; driftSeconds: number };

/**
 * The difference between the database's clock and the server's, in seconds (positive when the database is ahead),
 * measured against the middle of the query so the time it takes does not count.
 */
export async function checkClock(db: Database, serverNow: () => number = Date.now): Promise<ClockCheck> {
  const before = serverNow();
  const r = (await db.execute(sql`select extract(epoch from clock_timestamp()) * 1000 as at`)) as unknown as {
    rows: { at: string | number }[];
  };
  const after = serverNow();
  const databaseAt = Number(r.rows[0]?.at);
  const driftSeconds = Math.round((databaseAt - (before + after) / 2) / 100) / 10;
  const ok = Number.isFinite(driftSeconds) && Math.abs(driftSeconds) <= CLOCK_TOLERANCE_SECONDS;
  if (!ok) logWarning("clock.drift", { driftSeconds, toleranceSeconds: CLOCK_TOLERANCE_SECONDS });
  return { ok, driftSeconds };
}
