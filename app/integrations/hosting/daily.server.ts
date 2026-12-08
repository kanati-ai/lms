import { and, desc, eq, gte, isNull, lt } from "drizzle-orm";
import type { Database } from "~/server/db";
import { logError } from "~/server/log";
import { readCloudflare } from "./cloudflare";
import { type Fetch, KEEP_MONTHS, type Provider, READ_HOUR, type ReadResult, SITE_TIME_ZONE } from "./config";
import type { DayFigures } from "./costs";
import { readPlanetScale } from "./planetscale";
import { hostingDays } from "./schema";
import { readKeys, type Saved } from "./secrets.server";

/**
 * Hosting costs' daily read (decision 62): from the hourly jobs, at the first run after 06:00 in the site's time
 * zone, each provider with keys saved is read once and its figures kept as that day's row. A read that fails keeps
 * the last good figures, copied into the day's row with the reason, and is tried again the next day. Saving new
 * keys reads that provider straight away, so the panel fills in without waiting for the morning.
 */

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Db = Database | Tx;

let standIn: Fetch | null = null;

/** The automated tests' recorded answers in place of the providers; null puts the network back. */
export function useFetchForTests(f: Fetch | null) {
  standIn = f;
}

/** The fetch the readers use: the network, or the tests' recorded answers. */
export const hostingFetch = (): Fetch => standIn ?? ((input, init) => fetch(input, init));

/** The day and hour in the site's time zone. */
export function siteDay(now: Date): { day: string; hour: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: SITE_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { day: `${get("year")}-${get("month")}-${get("day")}`, hour: Number(get("hour")) };
}

/** Reads one provider with its saved keys. */
export function readProvider(
  provider: Provider,
  keys: Saved,
  options: { fetch: Fetch; now: Date },
): Promise<ReadResult> | null {
  if (provider === "cloudflare") return keys.cloudflare ? readCloudflare(keys.cloudflare, options) : null;
  return keys.planetscale ? readPlanetScale(keys.planetscale, options) : null;
}

/** Keeps a read as the day's row: its figures, or the last good figures with the reason it failed. */
export async function keepReading(db: Db, provider: Provider, day: string, result: ReadResult, now: Date) {
  if (result.ok) {
    const r = result.reading;
    const values = {
      plan: r.plan,
      usage: { figures: r.usage, estimated: r.estimated },
      charges: { charges: r.charges, invoices: r.invoices, problems: r.problems },
      readError: null,
      figuresFrom: day,
      readAt: now,
    };
    await db
      .insert(hostingDays)
      .values({ day, provider, ...values })
      .onConflictDoUpdate({ target: [hostingDays.day, hostingDays.provider], set: values });
    return;
  }
  const [last] = await db
    .select()
    .from(hostingDays)
    .where(and(eq(hostingDays.provider, provider), lt(hostingDays.day, day), isNull(hostingDays.readError)))
    .orderBy(desc(hostingDays.day))
    .limit(1);
  const [lastAny] = last
    ? [last]
    : await db
        .select()
        .from(hostingDays)
        .where(and(eq(hostingDays.provider, provider), lt(hostingDays.day, day)))
        .orderBy(desc(hostingDays.day))
        .limit(1);
  const values = {
    plan: lastAny?.plan ?? null,
    usage: lastAny?.usage ?? { figures: {}, estimated: [] },
    charges: lastAny?.charges ?? { charges: null, invoices: [], problems: [] },
    readError: result.reason,
    figuresFrom: lastAny?.figuresFrom ?? day,
    readAt: now,
  };
  await db
    .insert(hostingDays)
    .values({ day, provider, ...values })
    .onConflictDoUpdate({ target: [hostingDays.day, hostingDays.provider], set: values });
}

/**
 * The hourly job's part: once the site's day has reached 06:00, each provider with keys and no row for today yet is
 * read and kept. Returns the providers read.
 */
export async function readIfDue(
  db: Database,
  secret: string,
  now: Date,
  fetch: Fetch = hostingFetch(),
): Promise<Provider[]> {
  const { day, hour } = siteDay(now);
  if (hour < READ_HOUR) return [];
  const keys = await readKeys(db, secret);
  const done: Provider[] = [];
  for (const provider of ["cloudflare", "planetscale"] as const) {
    const [today] = await db
      .select({ day: hostingDays.day })
      .from(hostingDays)
      .where(and(eq(hostingDays.day, day), eq(hostingDays.provider, provider)))
      .limit(1);
    if (today) continue;
    const reading = readProvider(provider, keys, { fetch, now });
    if (!reading) continue;
    try {
      await keepReading(db, provider, day, await reading, now);
      done.push(provider);
    } catch (error) {
      logError("hosting.read", error, { provider });
    }
  }
  return done;
}

/** Reads one provider now, after its keys are saved, and keeps it as today's row. */
export async function readNow(
  db: Database,
  secret: string,
  provider: Provider,
  now: Date,
  fetch: Fetch = hostingFetch(),
) {
  const reading = readProvider(provider, await readKeys(db, secret), { fetch, now });
  if (!reading) return null;
  const result = await reading;
  await keepReading(db, provider, siteDay(now).day, result, now);
  return result;
}

/** The stored row as the panel reads it. */
export function figuresOf(row: typeof hostingDays.$inferSelect): DayFigures {
  return {
    day: row.day,
    provider: row.provider as Provider,
    plan: row.plan,
    usage: row.usage?.figures ?? {},
    estimated: row.usage?.estimated ?? [],
    charges: row.charges?.charges ?? null,
    invoices: row.charges?.invoices ?? [],
    problems: row.charges?.problems ?? [],
    error: row.readError,
    figuresFrom: row.figuresFrom,
    readAt: row.readAt,
  };
}

/** The latest row of each provider given, and the rows of the last thirteen months for the past months. */
export async function storedFigures(db: Db, providers: readonly Provider[], now: Date) {
  const latest: DayFigures[] = [];
  for (const provider of providers) {
    const [row] = await db
      .select()
      .from(hostingDays)
      .where(eq(hostingDays.provider, provider))
      .orderBy(desc(hostingDays.day))
      .limit(1);
    if (row) latest.push(figuresOf(row));
  }
  const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 13, 1))
    .toISOString()
    .slice(0, 10);
  const rows = await db.select().from(hostingDays).where(gte(hostingDays.day, since));
  const history = rows.map(figuresOf).filter((r) => providers.includes(r.provider));
  return { latest, history };
}

/** Deletes the rows past their keeping period; how many went. */
export async function clearOutDays(db: Db, now: Date): Promise<number> {
  const before = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - KEEP_MONTHS, 1))
    .toISOString()
    .slice(0, 10);
  const gone = await db
    .delete(hostingDays)
    .where(lt(hostingDays.day, before))
    .returning({ day: hostingDays.day });
  return gone.length;
}
