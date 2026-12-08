import type { Permission } from "~/config/permissions";
import { readiness } from "~/server/dashboard.server";
import type { Database } from "~/server/db";

/**
 * Where a person goes after signing in (rule A19). While any of the Dashboard's set-up jobs is not done, a person
 * who looks after settings goes to the Dashboard, where those jobs are; everyone else, and everyone once all are
 * done, goes to Home as before. Only ever a page of this site (rule A4).
 */
export async function landingFor(
  db: Database,
  permissions: readonly (Permission | string)[],
  options: { siteName?: string; statisticsOff?: boolean } = {},
  /** The set-up jobs still to do, or null once all are done (the Dashboard's own list). */
  jobsLeft: typeof readiness = readiness,
): Promise<"/admin" | "/home"> {
  if (!permissions.includes("settings.manage")) return "/home";
  return (await jobsLeft(db, options.siteName, options.statisticsOff ?? false)) ? "/admin" : "/home";
}
