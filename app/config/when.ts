/**
 * When something happened, in the words a person would use: "just now", "12 minutes ago", "Today, 09:20",
 * "Yesterday", "3 November", "3 November 2025". Days are UK days.
 */
const TZ = "Europe/London";
const day = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);

export function whenWords(at: Date, now: Date): string {
  const minutes = Math.floor((now.getTime() - at.getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} ${minutes === 1 ? "minute" : "minutes"} ago`;
  const today = day(now);
  if (day(at) === today)
    return `Today, ${new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false }).format(at)}`;
  if (day(at) === day(new Date(now.getTime() - 86_400_000))) return "Yesterday";
  const sameYear = day(at).slice(0, 4) === today.slice(0, 4);
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ,
    day: "numeric",
    month: "long",
    ...(sameYear ? {} : { year: "numeric" }),
  }).format(at);
}

/** "Tuesday 10 November": today's date as the dashboard's line under its title. */
export function todayWords(now: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ,
    weekday: "long",
    day: "numeric",
    month: "long",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("weekday")} ${get("day")} ${get("month")}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** How a bar in the completions chart is named: "15 Sep" for a week, "Apr" for a month, "Jan to Mar" for a quarter. */
export function periodLabel(from: string, unit: "weeks" | "months" | "quarters"): string {
  const d = new Date(`${from}T12:00:00Z`);
  // Three letters each, so eight bars' names fit under a chart on a phone.
  const month = (x: Date) => MONTHS[x.getUTCMonth()] as string;
  if (unit === "weeks") return `${d.getUTCDate()} ${month(d)}`;
  if (unit === "months") return month(d);
  return `${month(d)} to ${month(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 2, 15)))}`;
}

/** A month's full name from the first day of it ("2026-10-01" gives "October"). */
export function monthName(from: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", month: "long" }).format(
    new Date(`${from}T12:00:00Z`),
  );
}
