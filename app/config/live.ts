import type { Course, Item } from "./course-model";

/**
 * Live sessions (decision 0077; docs/features/course-view.md, section 12): when one starts as a moment in time, and
 * the calendar file a learner adds it to their calendar with. A session's date and time are written as the
 * organisation's clock shows them, which is UK time, as every other date the site gives.
 */

export type LiveItem = Extract<Item, { kind: "live" }>;

export const SITE_ZONE = "Europe/London";

/** Minutes the UK clock is ahead of UTC at this moment (0 or 60). */
function zoneOffsetMinutes(at: Date): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: SITE_ZONE,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(at);
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const shown = Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"));
  return Math.round((shown - Math.floor(at.getTime() / 60_000) * 60_000) / 60_000);
}

/** The moment a session starts, from its date and time on the UK clock ("2027-02-01T09:30"); null when unset. */
export function sessionStart(startsAt: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(startsAt);
  if (!m) return null;
  const asUtc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  // The offset at that time is found from a first guess, then checked once (the clocks change at 1am UTC).
  const first = asUtc - zoneOffsetMinutes(new Date(asUtc)) * 60_000;
  return new Date(asUtc - zoneOffsetMinutes(new Date(first)) * 60_000);
}

/**
 * "Tuesday 8 December at 10:00 (UK time)": a session's date and time as the site writes dates, with the year only when
 * it is not this year (`now`'s), and no comma. Every screen, email and the builder say it so. The raw value when it
 * is not a date.
 */
export function sessionWhen(startsAt: string, now: Date = new Date()): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})$/.exec(startsAt);
  if (!m) return startsAt;
  const d = new Date(`${m[1]}-${m[2]}-${m[3]}T12:00:00Z`);
  const part = (o: Intl.DateTimeFormatOptions) => d.toLocaleDateString("en-GB", { ...o, timeZone: "UTC" });
  const thisYear = new Intl.DateTimeFormat("en-GB", { timeZone: SITE_ZONE, year: "numeric" }).format(now);
  const year = m[1] === thisYear ? "" : ` ${m[1]}`;
  return `${part({ weekday: "long" })} ${Number(m[3])} ${part({ month: "long" })}${year} at ${m[4]} (UK time)`;
}

/**
 * What a learner is told about a session that is full, with what to do next: the page and the plan put Ask for help
 * beside it (decision 0081).
 */
export const FULL_WORDS = "This session is full. Ask for help to be offered a place, or another date.";

/** What a learner marked as not attending is told on the session, with Ask for help beside it (decision 0081). */
export const NOT_ATTENDED_WORDS =
  "You were marked as not attending. Ask for help to be offered another date.";

/** True once a session has started: booking and cancelling close then. */
export function hasStarted(item: LiveItem, now: Date): boolean {
  const start = sessionStart(item.startsAt);
  return start !== null && start.getTime() <= now.getTime();
}

/** Why attendance cannot be marked yet: marking someone as attended completes the session, so not before it starts. */
export const ATTENDANCE_LATER = "Attendance can be marked once the session has started.";

/** Places left on a session, or null when it has no limit. */
export function placesLeft(item: LiveItem, booked: number): number | null {
  return item.capacity ? Math.max(0, item.capacity - booked) : null;
}

const stamp = (d: Date) =>
  d
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");

/**
 * One rule for when and where a session is held, whichever version of the course a learner is on: as the course's
 * published version sets it, as a session is one event for everyone (places are counted across versions, and staff
 * list and mark bookings under it). A learner on an earlier version therefore sees the date a newer version moved
 * the session to. A session the published version no longer has keeps its own.
 */
export function sessionsAsPublished(doc: Course, published: Course): Course {
  const now = new Map(
    published.modules.flatMap((m) => m.items).flatMap((i) => (i.kind === "live" ? [[i.id, i] as const] : [])),
  );
  return {
    ...doc,
    modules: doc.modules.map((m) => ({
      ...m,
      items: m.items.map((it) => {
        const p = it.kind === "live" ? now.get(it.id) : undefined;
        return it.kind === "live" && p
          ? {
              ...it,
              startsAt: p.startsAt,
              minutes: p.minutes,
              place: p.place,
              joinLink: p.joinLink,
              details: p.details,
              capacity: p.capacity,
            }
          : it;
      }),
    })),
  };
}

/** Text for a calendar file: commas, semicolons and backslashes escaped, lines joined as the format asks. */
const icsText = (s: string) =>
  s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** Folds a line longer than 75 octets, as calendar files require. */
function fold(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out: string[] = [];
  let current = "";
  for (const ch of line) {
    if (new TextEncoder().encode(current + ch).length > (out.length ? 74 : 75)) {
      out.push(current);
      current = "";
    }
    current += ch;
  }
  out.push(current);
  return out.join("\r\n ");
}

/**
 * A calendar file (iCalendar, RFC 5545) for one session, to add it to a calendar: its title, start and end in UTC,
 * where it is, the link to join and the course's address. Null when the session has no date.
 */
export function sessionCalendar(
  item: LiveItem,
  opts: { courseTitle: string; courseUrl: string; site: string; uid: string; now: Date },
): string | null {
  const start = sessionStart(item.startsAt);
  if (!start) return null;
  const end = new Date(start.getTime() + (item.minutes || 60) * 60_000);
  const where = [item.place.trim(), item.joinLink].filter(Boolean).join(" ");
  const about = [
    item.details.trim(),
    item.joinLink ? `Join online: ${item.joinLink}` : "",
    `Part of ${opts.courseTitle}: ${opts.courseUrl}`,
  ]
    .filter(Boolean)
    .join("\n\n");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${icsText(opts.site)}//Kanati LMS//EN`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${opts.uid}`,
    `DTSTAMP:${stamp(opts.now)}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${icsText(item.title)}`,
    ...(where ? [`LOCATION:${icsText(where)}`] : []),
    `DESCRIPTION:${icsText(about)}`,
    ...(item.joinLink ? [`URL:${item.joinLink}`] : []),
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return `${lines.map(fold).join("\r\n")}\r\n`;
}
