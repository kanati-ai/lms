import { and, eq, sql } from "drizzle-orm";
import { emailSends, siteState } from "~/db/schema";
import { finishTime, finishWords, NO_PACE, type PaceState, perHourAt } from "~/lib/email-pace";
import type { Database } from "~/server/db";
import type { ProviderLimit } from "~/server/email/limits";

/**
 * The email queue's pace between runs (decision 0063): how many a run may send now, any pause the email service's
 * daily quota caused, and the last run. Kept in `site_state`, written by the site only.
 */
const KEY = "email.pace";

export async function readPace(db: Database): Promise<PaceState> {
  const [row] = await db
    .select({ value: siteState.value })
    .from(siteState)
    .where(eq(siteState.key, KEY))
    .limit(1);
  return { ...NO_PACE, ...((row?.value as Partial<PaceState> | undefined) ?? {}) };
}

export async function writePace(db: Database, value: PaceState) {
  await db
    .insert(siteState)
    .values({ key: KEY, value })
    .onConflictDoUpdate({ target: siteState.key, set: { value, updatedAt: sql`now()` } });
}

/** True while the email service's daily quota holds sending back. */
export const pausedNow = (state: PaceState, now = new Date()) =>
  state.pausedUntil !== null && new Date(state.pausedUntil).getTime() > now.getTime();

/**
 * Records the email service's answer that it is sending too fast, or that its daily quota is used. The quota pauses
 * sending until midnight UTC, when the site's own daily count starts again too.
 */
export async function recordProviderLimit(db: Database, kind: ProviderLimit, now = new Date()) {
  const state = await readPace(db);
  const midnight = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  await writePace(db, {
    ...state,
    lastLimit: { kind, at: now.toISOString() },
    ...(kind === "daily" ? { pausedUntil: midnight.toISOString() } : {}),
  });
}

const n = (v: number) => v.toLocaleString("en-GB");
const time = (d: Date) =>
  d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });

/**
 * Where sending stands, for the administrator: how many are waiting, when they will have gone at the current pace
 * and daily limit, and any pause with its reason, in plain words.
 */
export async function sendingStatus(
  db: Database,
  input: { perDay: number; sentToday: number },
  now = new Date(),
) {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(emailSends)
    .where(and(eq(emailSends.status, "queued"), sql`${emailSends.kind} <> 'signIn'`));
  const waiting = row?.n ?? 0;
  const state = await readPace(db);
  const perHour = perHourAt(state);
  const paused = pausedNow(state, now);
  const pausedUntil = paused && state.pausedUntil ? new Date(state.pausedUntil) : null;
  // The site's own daily limit holds them back until midnight UTC as well.
  const limitReached = input.sentToday >= input.perDay;
  let pause = "";
  let pauseKind: "service" | "limit" | "slower" | null = null;
  if (paused) {
    pauseKind = "service";
    pause =
      "Sending is paused until tomorrow: the email service says today's sending allowance on its account is used. The waiting emails go from midnight (UTC).";
  } else if (limitReached) {
    pauseKind = "limit";
    pause = `Sending is paused until tomorrow: today's limit of ${n(input.perDay)} automatic emails is reached. The waiting emails go from midnight (UTC).`;
  } else if (
    state.lastLimit?.kind === "rate" &&
    now.getTime() - new Date(state.lastLimit.at).getTime() < 3_600_000
  ) {
    pauseKind = "slower";
    pause = `The email service asked the site to send more slowly at ${time(new Date(state.lastLimit.at))}, so it is sending fewer at a time and building back up.`;
  }
  const pace = { waiting, perHour, perDay: input.perDay, sentToday: input.sentToday, now, pausedUntil };
  return {
    waiting,
    perHour,
    sentToday: input.sentToday,
    perDay: input.perDay,
    paused: paused || limitReached,
    pause,
    pauseKind,
    finishAt: finishTime(pace)?.toISOString() ?? null,
    finish: finishWords(pace),
  };
}

export type SendingStatus = Awaited<ReturnType<typeof sendingStatus>>;

/**
 * For a send an administrator has just queued (`count` emails): nothing when everything waiting will have gone
 * within the hour; otherwise how many are waiting, any pause and when they will all have gone, in plain words.
 */
export async function queuedNote(
  db: Database,
  input: { perDay: number; sentToday: number },
  count: number,
  now = new Date(),
): Promise<string> {
  const s = await sendingStatus(db, input, now);
  if (!s.paused && s.finishAt && new Date(s.finishAt).getTime() - now.getTime() <= 3_600_000) return "";
  const earlier = Math.max(0, s.waiting - count);
  return [
    `${n(s.waiting)} ${s.waiting === 1 ? "email is" : "emails are"} waiting to go${earlier ? `, ${n(earlier)} of them queued before these` : ""}.`,
    s.pause,
    s.finish,
    "The email log, under Notifications, shows how far sending has got.",
  ]
    .filter(Boolean)
    .join(" ");
}
