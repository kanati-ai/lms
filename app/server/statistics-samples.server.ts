/**
 * The figures "Share more" adds to the weekly report (decision 32): how quickly pages answered and how many errors of
 * each kind there were. Each request is counted into a band of times as it finishes, in memory, and the bands are
 * added to the database every minute or so, and only while Share more is on. Nothing about a request is kept but its
 * band: no address, no page, no words of any error.
 */
import { eq, sql } from "drizzle-orm";
import { loadSettings } from "~/config/store.server";
import { siteState } from "~/db/schema";
import type { Database } from "~/server/db";

/** The upper edge of each band, in milliseconds; the last band holds everything slower. */
export const TIME_BANDS = [25, 50, 100, 200, 300, 500, 750, 1000, 1500, 2000, 3000, 5000, 10_000] as const;

export type Samples = { since: string; times: number[]; errors: Record<string, number> };

const KEY = "statistics.samples";
const FLUSH_MS = 60_000;
const FLUSH_COUNT = 200;

const empty = (now: Date): Samples => ({
  since: now.toISOString(),
  times: TIME_BANDS.map(() => 0).concat(0),
  errors: {},
});

let held: Samples | null = null;
let heldCount = 0;
let firstAt = 0;

/** The kinds of error counted: an answer the site could not give, by its code, and an error in a browser. */
export const errorKind = (status: number) => (status >= 500 && status <= 599 ? `http-${status}` : null);

function hold(now: number) {
  if (!held) {
    held = empty(new Date(now));
    firstAt = now;
  }
  return held;
}

/** Counts one finished request: the band its time falls in, and its kind of error if it failed. */
export function noteRequest(ms: number, status: number, now = Date.now()) {
  const h = hold(now);
  const i = TIME_BANDS.findIndex((edge) => ms <= edge);
  const at = i < 0 ? TIME_BANDS.length : i;
  h.times[at] = (h.times[at] ?? 0) + 1;
  const kind = errorKind(status);
  if (kind) h.errors[kind] = (h.errors[kind] ?? 0) + 1;
  heldCount++;
}

/** Counts one error reported by a browser. Its words are never read. */
export function noteBrowserError(now = Date.now()) {
  const h = hold(now);
  h.errors.browser = (h.errors.browser ?? 0) + 1;
  heldCount++;
}

/** Forgets what is held in memory (the tests, and a site where Share more is off). */
export function dropHeld() {
  held = null;
  heldCount = 0;
}

export async function readSamples(db: Database): Promise<Samples | null> {
  const [row] = await db
    .select({ value: siteState.value })
    .from(siteState)
    .where(eq(siteState.key, KEY))
    .limit(1);
  return (row?.value as Samples) ?? null;
}

/** Starts a new week's figures: after each report is sent, and when Share more is switched off. */
export async function clearSamples(db: Database) {
  await db.delete(siteState).where(eq(siteState.key, KEY));
}

/**
 * Adds what is held in memory to the database, once a minute has passed or enough requests are held (or at once
 * when `force`). Only while statistics and Share more are on and the hosting has not switched statistics off;
 * otherwise what is held is dropped.
 */
export async function flushSamples(
  db: Database,
  options: { off?: boolean; siteName?: string; now?: number; force?: boolean } = {},
) {
  if (!held) return false;
  const now = options.now ?? Date.now();
  if (!options.force && now - firstAt < FLUSH_MS && heldCount < FLUSH_COUNT) return false;
  const adding = held;
  dropHeld();
  if (options.off) return false;
  const s = (await loadSettings(db, options.siteName)).statistics;
  if (!s.on || !s.more) return false;
  const before = await readSamples(db);
  const merged: Samples = before
    ? {
        since: before.since,
        times: adding.times.map((n, i) => n + (before.times[i] ?? 0)),
        errors: { ...before.errors },
      }
    : adding;
  if (before)
    for (const [k, n] of Object.entries(adding.errors)) merged.errors[k] = (merged.errors[k] ?? 0) + n;
  await db
    .insert(siteState)
    .values({ key: KEY, value: merged })
    .onConflictDoUpdate({ target: siteState.key, set: { value: merged, updatedAt: sql`now()` } });
  return true;
}

/** The time within which the given share of requests answered: the upper edge of its band. */
export function within(times: readonly number[], share: number): number {
  const total = times.reduce((a, b) => a + b, 0);
  if (total === 0) return 0;
  let seen = 0;
  for (let i = 0; i < times.length; i++) {
    seen += times[i] ?? 0;
    if (seen >= share * total) return TIME_BANDS[Math.min(i, TIME_BANDS.length - 1)] as number;
  }
  return TIME_BANDS[TIME_BANDS.length - 1] as number;
}
