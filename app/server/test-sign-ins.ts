/**
 * Long staff sign-ins on a test site (decision 66): a hosting setting, KANATI_TEST_SIGN_INS, for someone stepping
 * through a test site for hours with long gaps between pages. Staff then stay signed in for TEST_STAFF_DAYS whatever
 * they do, with no sign-out for inactivity. Learners keep the site's own rules.
 *
 * It relaxes what ASVS 4.0.3 level 2 asks of staff sign-ins (V3.3.2: again after 12 hours, or 30 minutes idle), so it
 * is for a test site only, never a live one. Only the exact word "on" (any case, spaces ignored) switches it on, so a
 * live site never gains it by accident; nothing on the site, in its settings or in Claude's connection can change it.
 */
export function testSignInsOn(value: string | undefined | null): boolean {
  return typeof value === "string" && value.trim().toLowerCase() === "on";
}

/** The name of the hosting setting, for messages and documentation. */
export const TEST_SIGN_INS_SETTING = "KANATI_TEST_SIGN_INS";

/** How long a staff sign-in lasts on a test site with the setting on. */
export const TEST_STAFF_DAYS = 7;

/** The sign-in rules for a member of staff: the site's own, or a test site's long ones when the hosting says so. */
export function staffRules(
  sessions: { staffHours: number; staffIdleMinutes: number | null },
  testSignIns: boolean | undefined,
): { days: number; idleMinutes: number | null } {
  return testSignIns
    ? { days: TEST_STAFF_DAYS, idleMinutes: null }
    : { days: sessions.staffHours / 24, idleMinutes: sessions.staffIdleMinutes };
}
