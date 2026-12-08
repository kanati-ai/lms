/**
 * How fast the email queue sends, and when a queue of emails will have gone (decision 0063). Pure arithmetic, so the
 * pages, the timed runs and the tests all use the same figures.
 *
 * Each timed run sends as many queued emails as it can, and stops at the first of: the queue is empty; the run's
 * time allowance is used; the run's own most (`maxPerRun`, or less after the email service said "too fast"); the
 * site's daily limit (Notifications, Daily limit); or the email service saying it is sending too fast or that its
 * daily quota is used.
 *
 * Why these allowances. On Cloudflare a scheduled run may take 15 minutes of wall time, and 30 seconds of CPU time by
 * default for a schedule more often than hourly (5 minutes at most, 15 minutes for hourly ones); each run may make
 * 10,000 subrequests on the Workers Paid plan (50 on Free), and calls to Cloudflare services such as R2 count among
 * them (https://developers.cloudflare.com/workers/platform/limits/, read 1 December 2026). Cloudflare's Email Service
 * gives no fixed rate: rate and burst limits apply per zone and a new account's daily quota starts low and grows,
 * answered with E_RATE_LIMIT_EXCEEDED and E_DAILY_LIMIT_EXCEEDED
 * (https://developers.cloudflare.com/email-service/platform/limits/ and .../api/send-emails/workers-api/, read
 * 1 December 2026). So a run sends for at most 60 seconds (a fifteenth of the wall time; sending is mostly waiting,
 * a few milliseconds of CPU an email, so well inside 30 seconds of CPU) and at most 1,000 emails (with a certificate's
 * file read for each, about 2,000 subrequests: a fifth of the 10,000), and slows itself down when the service asks.
 */

export type HostPace = {
  /** Most time a run spends sending, in milliseconds. */
  budgetMs: number;
  /** Most emails one run sends. */
  maxPerRun: number;
};

/** Cloudflare's scheduled runs: see above. */
export const CLOUDFLARE_PACE: HostPace = { budgetMs: 60_000, maxPerRun: 1_000 };
/** A Node.js server runs the queue every 20 seconds, so each run stops well before the next is due. */
export const NODE_PACE: HostPace = { budgetMs: 15_000, maxPerRun: 1_000 };
export const NODE_RUNS_PER_HOUR = 180;
/** An installed Cloudflare site runs its timer every 15 minutes (`npm run install:site`), when nothing says otherwise. */
export const DEFAULT_RUNS_PER_HOUR = 4;
/** The fewest a run sends after slowing down, so sending never stops altogether. */
export const MIN_PER_RUN = 10;
/** Each run claims and sends this many at a time, so a claim never outlives its two minutes (decision 0009). */
export const CHUNK = 25;

/** Why a run stopped. */
export type RunStop =
  /** Nothing more was due. */
  | "empty"
  /** The run's time allowance was used. */
  | "time"
  /** The run's own most was reached. */
  | "cap"
  /** The site's own daily limit was reached. */
  | "limit"
  /** The email service said it was sending too fast. */
  | "rate"
  /** The email service said its daily quota was used. */
  | "daily"
  /** Sending was already paused until tomorrow by the service's daily quota. */
  | "paused";

export type PaceState = {
  /** Most emails a timed run may send now; null for the host's full amount. */
  perRun: number | null;
  /** When the email service's daily quota was used: sending waits until this time (ISO). */
  pausedUntil: string | null;
  /** The last time the email service said "too fast" or "quota used". */
  lastLimit: { kind: "rate" | "daily"; at: string } | null;
  /** The last timed run. */
  lastRun: { at: string; sent: number; stopped: RunStop; maxPerRun: number; runsPerHour: number } | null;
};

export const NO_PACE: PaceState = { perRun: null, pausedUntil: null, lastLimit: null, lastRun: null };

/**
 * The next run's most, after this one: halved when the service said "too fast" (from what this run managed, if
 * less), never below MIN_PER_RUN; doubled after a run that sent its reduced most without complaint, back to the
 * host's full amount; otherwise unchanged.
 */
export function nextPerRun(
  current: number | null,
  maxPerRun: number,
  run: { stopped: RunStop; sent: number },
): number | null {
  const base = Math.min(current ?? maxPerRun, maxPerRun);
  if (run.stopped === "rate") {
    const managed = run.sent > 0 ? Math.min(base, run.sent) : base;
    return Math.max(MIN_PER_RUN, Math.floor(managed / 2));
  }
  if (current !== null && run.stopped === "cap") {
    const doubled = current * 2;
    return doubled >= maxPerRun ? null : doubled;
  }
  return current === null || current >= maxPerRun ? null : current;
}

/** How many runs a Cloudflare schedule ("*\/15 * * * *") makes an hour, from its minute field. */
export function runsPerHourOf(cron: string | undefined): number {
  const minute = (cron ?? "").trim().split(/\s+/)[0] ?? "";
  if (minute === "*") return 60;
  const every = /^\*\/(\d+)$/.exec(minute);
  if (every) return Math.max(1, Math.floor(60 / Math.max(1, Number(every[1]))));
  if (/^\d+(,\d+)*$/.test(minute)) return minute.split(",").length;
  return DEFAULT_RUNS_PER_HOUR;
}

/**
 * Emails an hour at the current pace: the most a run may send (less if the last run ran out of time first) times
 * the runs an hour the last run reported.
 */
export function perHourAt(state: PaceState, host: HostPace = CLOUDFLARE_PACE): number {
  const max = state.lastRun?.maxPerRun ?? host.maxPerRun;
  let perRun = Math.min(state.perRun ?? max, max);
  if (state.lastRun?.stopped === "time") perRun = Math.min(perRun, Math.max(state.lastRun.sent, MIN_PER_RUN));
  return perRun * (state.lastRun?.runsPerHour ?? DEFAULT_RUNS_PER_HOUR);
}

const HOUR = 3_600_000;
const nextMidnightUTC = (t: number) => {
  const d = new Date(t);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
};

/**
 * When `waiting` emails will all have gone, sending `perHour` an hour and no more than `perDay` a day (the daily
 * limit counts from midnight UTC, with `sentToday` already gone today), starting no earlier than `pausedUntil`.
 * Null when nothing is waiting or nothing can be sent.
 */
export function finishTime(input: {
  waiting: number;
  perHour: number;
  perDay: number;
  sentToday: number;
  now: Date;
  pausedUntil?: Date | null;
}): Date | null {
  const { perHour, perDay } = input;
  let left = input.waiting;
  if (left <= 0 || perHour <= 0 || perDay <= 0) return null;
  let t = input.now.getTime();
  let room = Math.max(0, perDay - input.sentToday);
  if (input.pausedUntil && input.pausedUntil.getTime() > t) {
    // A pause runs to the next day, whose limit starts afresh.
    if (nextMidnightUTC(t) <= input.pausedUntil.getTime()) room = perDay;
    t = input.pausedUntil.getTime();
  }
  // At most ten years of days, so a tiny pace can never loop for ever.
  for (let day = 0; day < 3_660; day++) {
    const midnight = nextMidnightUTC(t);
    const today = Math.min(room, Math.floor((perHour * (midnight - t)) / HOUR));
    if (left <= today) return new Date(t + Math.ceil((left / perHour) * HOUR));
    left -= today;
    t = midnight;
    room = perDay;
  }
  return null;
}

const n = (v: number) => v.toLocaleString("en-GB");

/** How long until `at`, in plain words: "a few minutes", "about 40 minutes", "about 3 hours". */
function within(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 10) return "a few minutes";
  if (minutes < 60) return `about ${Math.round(minutes / 5) * 5} minutes`;
  const hours = Math.round(minutes / 60);
  return `about ${hours} ${hours === 1 ? "hour" : "hours"}`;
}

/** A day as people read it in the UK: 3 December 2026. */
const longDay = (d: Date) =>
  d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/London",
  });

/**
 * When the waiting emails will have gone, in a sentence: "At the current pace (about 4,000 an hour) they will all
 * have gone in about 3 hours." or, past today's limit, "... and the daily limit of 1,000, they will all have gone by
 * about 12 December 2026."
 */
export function finishWords(input: {
  waiting: number;
  perHour: number;
  perDay: number;
  sentToday: number;
  now: Date;
  pausedUntil?: Date | null;
}): string {
  if (input.waiting <= 0) return "";
  const at = finishTime(input);
  const pace = `about ${n(input.perHour)} an hour`;
  if (!at) return "They will go as soon as the site can send them.";
  // The daily limit is named only when it is what holds them back.
  const unlimited = finishTime({ ...input, perDay: Number.MAX_SAFE_INTEGER, sentToday: 0 });
  const limitHolds = unlimited !== null && at.getTime() > unlimited.getTime();
  const pacePart = limitHolds ? `(${pace}) and the daily limit of ${n(input.perDay)},` : `(${pace})`;
  const ms = at.getTime() - input.now.getTime();
  if (ms < 20 * HOUR) return `At the current pace ${pacePart} they will all have gone in ${within(ms)}.`;
  return `At the current pace ${pacePart} they will all have gone by about ${longDay(at)}.`;
}
