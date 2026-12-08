/**
 * The one rule for when a certificate expires (docs/features/courses.md, "On completion"). A course may say its
 * certificates last for a number of months; a certificate issued from it gets its expiry date when it is issued,
 * that many calendar months after completion. A course that says nothing gives certificates that never expire,
 * and a certificate already issued keeps the date it was issued with (none, if it had none). Everything that shows
 * or uses expiry (the certificate, the check page, the record, the reminders, the dashboard and the webhooks)
 * reads the stored date through `certificateExpired`, so a certificate with no date is never expired or expiring.
 */

/** The most months a course may give, so a typing slip cannot give a certificate for centuries. */
export const MAX_CERTIFICATE_MONTHS = 600;

/**
 * The expiry date of a certificate completed at `completedAt` on a course whose certificates last `months`:
 * that many calendar months on, at the same time of day, or the last day of a shorter month (31 January plus one
 * month is 28 or 29 February). Null when the course sets no period.
 */
export function certificateExpiresAt(completedAt: Date, months: number | null | undefined): Date | null {
  if (!months || months < 1) return null;
  const d = new Date(completedAt.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}

/** True once a certificate's expiry date has come. A certificate with no date never expires. */
export function certificateExpired(expiresAt: Date | string | null | undefined, now: Date): boolean {
  if (!expiresAt) return false;
  return new Date(expiresAt).getTime() <= now.getTime();
}

/** "12 months", "1 month": how long a course's certificates last, in plain words. */
export const monthsText = (months: number) => `${months} ${months === 1 ? "month" : "months"}`;

/**
 * How long a course's certificates last, as learners are told it on every screen (the course home, the start of the
 * course): whole years as years ("3 years", "1 year"), else months ("18 months").
 */
export const lastsText = (months: number) =>
  months % 12 === 0 ? `${months / 12} ${months === 12 ? "year" : "years"}` : monthsText(months);
