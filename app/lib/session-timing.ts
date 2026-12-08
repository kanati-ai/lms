/**
 * When to warn before a timed sign-out (WCAG 2.2 2.2.1, timing adjustable; app/components/session-warning.tsx).
 * Pure rules, so they can be tested without a clock.
 */

/** How long before a sign-out the warning shows: well over the 20 seconds the standard asks for. */
export const WARN_MS = 120_000;

/** The longest a page waits before asking again, so a long sign-in never needs a timer longer than browsers allow. */
export const LONGEST_WAIT_MS = 3_600_000;

/** The server marks a sign-in as active at most once a minute, so its end for inactivity can be a minute earlier. */
export const ACTIVITY_SLACK_MS = 60_000;

export type SessionEnds = { idleEndsAt: string | null; endsAt: string };

export type NextEnd = {
  /** Which end comes first: for inactivity, which staying signed in moves on, or overall, which nothing moves. */
  kind: "idle" | "overall";
  at: number;
  warnAt: number;
};

/** The end that comes first, and when to warn about it. */
export function nextEnd(ends: SessionEnds): NextEnd {
  const overall = Date.parse(ends.endsAt);
  const idle = ends.idleEndsAt === null ? Number.POSITIVE_INFINITY : Date.parse(ends.idleEndsAt);
  const kind = idle < overall ? "idle" : "overall";
  const at = Math.min(idle, overall);
  return { kind, at, warnAt: at - WARN_MS };
}

/** Whether to warn now, or how long to wait before asking the server again. */
export function plan(ends: SessionEnds, now: number): { warn: NextEnd } | { waitMs: number } {
  const next = nextEnd(ends);
  if (next.warnAt - now <= 2_000) return { warn: next };
  return { waitMs: Math.min(next.warnAt - now, LONGEST_WAIT_MS) };
}

/**
 * The ends as the page can estimate them after a request it made (a page opened or a form sent): the end for
 * inactivity counted from then, less the server's minute of slack. The page asks the server before it warns, so an
 * estimate only decides when to ask.
 */
export function estimate(
  limits: { idleMinutes: number | null; endsAt: string },
  activeAt: number,
): SessionEnds {
  return {
    idleEndsAt:
      limits.idleMinutes === null
        ? null
        : new Date(activeAt + limits.idleMinutes * 60_000 - ACTIVITY_SLACK_MS).toISOString(),
    endsAt: limits.endsAt,
  };
}

/** Minutes and seconds left, as "1:05". */
export function left(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
