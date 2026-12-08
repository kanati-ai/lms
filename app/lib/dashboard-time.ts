/**
 * The sums behind the dashboard's time line (docs/features/dashboard.md, "The site in time"): where a day sits
 * along the line, which lane a deadline's chip goes in so that no two overlap, the steps of the scale and the
 * curve through the daily figures. Nothing here measures the screen: places are shares of the line's width, so the
 * picture is drawn the same on the server and at any width or size of text.
 */

const DAY = 86_400_000;
const at = (day: string) => Date.parse(`${day}T12:00:00Z`);

/** Whole days from one day to another ("2026-11-01" to "2026-11-08" is 7). */
export const daysBetween = (from: string, to: string) => Math.round((at(to) - at(from)) / DAY);

/** The day a number of days after a day. */
export const addDays = (day: string, days: number) =>
  new Date(at(day) + days * DAY).toISOString().slice(0, 10);

/**
 * The time ranges the line can cover (decision 61): this week (from Monday), this month, this quarter or this year,
 * each up to today. Month is the one shown first.
 */
export const RANGES = ["week", "month", "quarter", "year"] as const;
export type Range = (typeof RANGES)[number];
export const RANGE_WORDS: Record<Range, { label: string; this: string; last: string; ahead: number }> = {
  week: { label: "Week", this: "this week", last: "last week", ahead: 7 },
  month: { label: "Month", this: "this month", last: "last month", ahead: 28 },
  quarter: { label: "Quarter", this: "this quarter", last: "last quarter", ahead: 28 },
  year: { label: "Year", this: "this year", last: "last year", ahead: 28 },
};
/** The range an address asks for: month unless it names another. */
export const rangeOf = (asked: string | null | undefined): Range =>
  RANGES.find((r) => r === asked) ?? "month";

/** The day a month count from a day's month starts on ("2026-11-20" and -1 give "2026-10-01"). */
function monthStart(day: string, months: number): string {
  const y = Number(day.slice(0, 4));
  const m = Number(day.slice(5, 7)) - 1 + months;
  const d = new Date(Date.UTC(y, m, 1));
  return d.toISOString().slice(0, 10);
}

/** The first day of the range that holds `today`: its Monday, the 1st of its month, quarter or year. */
export function rangeStart(today: string, range: Range): string {
  if (range === "week") return addDays(today, -((new Date(at(today)).getUTCDay() + 6) % 7));
  if (range === "month") return monthStart(today, 0);
  if (range === "quarter") return monthStart(today, -((Number(today.slice(5, 7)) - 1) % 3));
  return `${today.slice(0, 4)}-01-01`;
}

/**
 * The range before the one that holds `today`, up to the same point: its first day and the day as far into it as
 * today is into this one (never past its end). "Up 12% on last week" compares this week so far with these days.
 */
export function rangeBefore(today: string, range: Range): { from: string; same: string } {
  const start = rangeStart(today, range);
  const from =
    range === "week"
      ? addDays(start, -7)
      : range === "month"
        ? monthStart(start, -1)
        : range === "quarter"
          ? monthStart(start, -3)
          : `${Number(today.slice(0, 4)) - 1}-01-01`;
  const same = addDays(from, daysBetween(start, today));
  return { from, same: same < start ? same : addDays(start, -1) };
}

/** How a figure compares with the one before, in words: "+12% on last week", "-3% on last month", "same as last year". */
export function changeWords(now: number, before: number, last: string, unit: (n: number) => string = String) {
  if (now === before)
    return { words: now === 0 ? `none ${last} either` : `same as ${last}`, dir: "same" as const };
  if (before === 0) return { words: `+${unit(now)} on ${last}`, dir: "up" as const };
  const pct = Math.round(((now - before) / before) * 100);
  if (pct === 0) return { words: `about the same as ${last}`, dir: "same" as const };
  return {
    words: `${pct > 0 ? "+" : "-"}${Math.abs(pct)}% on ${last}`,
    dir: pct > 0 ? ("up" as const) : ("down" as const),
  };
}

/** Where a day sits along a line from `from` to `to`: 0 at its start, 1 at its end, never outside them. */
export function placeOf(day: string, from: string, to: string): number {
  const span = Math.max(1, daysBetween(from, to));
  return Math.min(1, Math.max(0, daysBetween(from, day) / span));
}

/** The share of the line's width a chip may take, and the share kept for each so that two never touch. */
export const CHIP_WIDTH = 0.27;
const CHIP_ROOM = 0.3;
/** Chips this far along the line are drawn leftwards from their day, so they never run off its end. */
export const CHIP_TURNS = 0.7;

/**
 * The lane for each chip on the time line, given where each sits (0 to 1). A chip takes the first lane in which
 * its room is free; one with no free lane gets null and is listed under the picture instead of drawn on it.
 */
export function chipLanes(places: readonly number[], lanes = 3): (number | null)[] {
  const taken: [number, number][][] = Array.from({ length: lanes }, () => []);
  return places.map((p) => {
    const room: [number, number] = p > CHIP_TURNS ? [p - CHIP_ROOM, p] : [p, p + CHIP_ROOM];
    const lane = taken.findIndex((spans) => spans.every(([a, b]) => room[1] <= a || room[0] >= b));
    if (lane < 0) return null;
    taken[lane]?.push(room);
    return lane;
  });
}

/** A round step for the lines of a scale that reaches `max`: about three lines, each on 1, 2 or 5 times a power of ten. */
export function scaleStep(max: number, whole = true): number {
  if (max <= 0) return 1;
  const rough = max / 3;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough) ?? 10 * power;
  return whole ? Math.max(1, Math.round(step)) : step;
}

/** The lines of the scale under `top`, lowest first. */
export function scaleLines(max: number, whole = true): number[] {
  const step = scaleStep(max, whole);
  const lines: number[] = [];
  for (let v = step; v < max * 1.15 && lines.length < 6; v += step) lines.push(Math.round(v * 100) / 100);
  return lines;
}

const n = (v: number) => (Math.round(v * 100) / 100).toString();

/**
 * A smooth line through points, as an SVG path. Each bend is held between the two points it joins, so the line
 * never dips under nought or rises over a peak that the figures do not have.
 */
export function curveThrough(points: readonly (readonly [number, number])[]): string {
  const first = points[0];
  if (!first) return "";
  let d = `M${n(first[0])},${n(first[1])}`;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i - 1] ?? points[i];
    const b = points[i];
    const c = points[i + 1];
    const e = points[i + 2] ?? c;
    if (!a || !b || !c || !e) break;
    const low = Math.min(b[1], c[1]);
    const high = Math.max(b[1], c[1]);
    const hold = (y: number) => Math.min(high, Math.max(low, y));
    d += `C${n(b[0] + (c[0] - a[0]) / 6)},${n(hold(b[1] + (c[1] - a[1]) / 6))} ${n(c[0] - (e[0] - b[0]) / 6)},${n(
      hold(c[1] - (e[1] - b[1]) / 6),
    )} ${n(c[0])},${n(c[1])}`;
  }
  return d;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** "1 Dec": a day as the time line's labels and chips write it. */
export function shortDay(day: string): string {
  const d = new Date(at(day));
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** "1 December". */
export function longDay(day: string): string {
  const d = new Date(at(day));
  return `${d.getUTCDate()} ${MONTHS_LONG[d.getUTCMonth()]}`;
}

/** "Tuesday 1 December". */
export function weekDay(day: string): string {
  return `${WEEKDAYS[new Date(at(day)).getUTCDay()]} ${longDay(day)}`;
}

/** True on a Saturday or Sunday. */
export const isWeekend = (day: string) => [0, 6].includes(new Date(at(day)).getUTCDay());
