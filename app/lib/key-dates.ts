/**
 * End dates for the keys and secrets other systems use (docs/security/key-management.md): every one stops working
 * on a day the administrator chooses, at most two years ahead, and a year ahead is offered.
 */
export const KEY_MAX_DAYS = 730;
export const KEY_SUGGESTED_DAYS = 365;

/** The day so many days from now, in the UK, as a date field takes it (YYYY-MM-DD). */
export const dayFrom = (days: number, now = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(
    new Date(now.getTime() + days * 86_400_000),
  );

/**
 * The last second of a day as the site's people read it (UK time, as every date on the site is shown): a key set to
 * expire on 30 June stops working at 23:59:59 on 30 June in London, which in summer is 22:59:59 UTC. Taking the day
 * as UTC instead made a summer date show, in London time, as the next day.
 */
export function endOfDayInLondon(day: string): Date {
  const utc = new Date(`${day}T23:59:59Z`);
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/London",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(utc)
      .map((x) => [x.type, x.value]),
  );
  const wall = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return new Date(utc.getTime() - (wall - utc.getTime()));
}

/** Why a chosen end date is refused, or null for a good one: a day after today and at most two years ahead. */
export function keyEndProblem(day: string, now = new Date()): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day))
    return "Choose the day the key stops working, at most two years from today.";
  const end = endOfDayInLondon(day);
  if (Number.isNaN(end.getTime()) || end <= now) return "Choose an expiry date after today.";
  if (end.getTime() > now.getTime() + (KEY_MAX_DAYS + 1) * 86_400_000)
    return "Choose an expiry date at most two years from today.";
  return null;
}
