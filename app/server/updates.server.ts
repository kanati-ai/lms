/**
 * New versions (decision 27): once a day the site reads the public release list, checks the maker's seal on it and
 * keeps what it found, so the dashboard can say "New version available". It also notices when the site itself has
 * moved to a new version and records that in the audit log.
 */

import { eq, sql } from "drizzle-orm";
import { RELEASE_LIST_URL, RELEASE_PUBLIC_KEY } from "~/config/releases";
import { loadSettings } from "~/config/store.server";
import { auditEvents, siteState } from "~/db/schema";
import { type AddonListSource, checkPublishedAddons } from "~/server/addons/published.server";
import type { Database } from "~/server/db";
import { logError } from "~/server/log";
import { compareVersions, type Release, VERSION, verifyReleaseList } from "~/server/release-list";

const DAY = 24 * 60 * 60 * 1000;
const FOUND = "updates.found";
const RUNNING = "updates.running";

/** What the last check found. */
export interface UpdateCheck {
  checkedAt: string;
  /** Every released version, newest first; empty when the last check failed. */
  releases: Release[];
  /** Why the last check failed, in words, or null. */
  problem: string | null;
}

/**
 * The released version a build counts as: "0.5.1-dev+1a2b3c4" as 0.5.1, "1.0.0-beta-dev+1a2b3c4" as 1.0.0-beta, a
 * release as itself; anything that is not a version counts as none.
 */
export function baseVersion(appVersion: string): string | null {
  const v = appVersion
    .trim()
    .replace(/-dev\+.*$/, "")
    .replace(/\+.*$/, "");
  return VERSION.test(v) ? v : null;
}

/** The versions newer than the one this site runs, newest first, and whether any carries an urgent fix. */
export function newerThan(appVersion: string, releases: Release[]) {
  const mine = baseVersion(appVersion);
  if (!mine) return { versions: [] as Release[], urgent: false };
  const versions = releases.filter((r) => compareVersions(r.version, mine) > 0);
  return { versions, urgent: versions.some((r) => r.urgent) };
}

async function read<T>(db: Database, key: string): Promise<T | null> {
  const [row] = await db
    .select({ value: siteState.value })
    .from(siteState)
    .where(eq(siteState.key, key))
    .limit(1);
  return (row?.value as T) ?? null;
}

async function write(db: Database, key: string, value: unknown) {
  await db
    .insert(siteState)
    .values({ key, value })
    .onConflictDoUpdate({ target: siteState.key, set: { value, updatedAt: sql`now()` } });
}

export const lastCheck = (db: Database) => read<UpdateCheck>(db, FOUND);

/**
 * Reads the release list if the site checks for new versions and has not checked in the last day. The request
 * carries nothing about the site: no cookies, no address of its own, no version. A list without the maker's seal,
 * or one that cannot be read, is not used, and the reason is kept for the Settings page.
 */
export async function checkForUpdates(
  db: Database,
  options: {
    siteName?: string;
    now?: Date;
    fetcher?: typeof fetch;
    force?: boolean;
    publicKey?: string;
    /** Asked for by a person (Check now): runs at once, even with the daily check switched off. */
    manual?: boolean;
  } = {},
): Promise<UpdateCheck | null> {
  const now = options.now ?? new Date();
  const settings = await loadSettings(db, options.siteName);
  if (!settings.site.updateCheck && !options.manual) return null;
  const before = await lastCheck(db);
  if (
    !options.force &&
    !options.manual &&
    before &&
    now.getTime() - new Date(before.checkedAt).getTime() < DAY
  )
    return before;
  const fetcher = options.fetcher ?? fetch;
  let found: UpdateCheck;
  try {
    const res = await fetcher(RELEASE_LIST_URL, {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`The release list answered ${res.status}.`);
    const list = await verifyReleaseList(await res.json(), options.publicKey ?? RELEASE_PUBLIC_KEY);
    found = list
      ? { checkedAt: now.toISOString(), releases: list.releases, problem: null }
      : {
          checkedAt: now.toISOString(),
          releases: [],
          problem: "The release list did not carry the maker's seal.",
        };
  } catch (e) {
    found = {
      checkedAt: now.toISOString(),
      releases: [],
      problem:
        e instanceof Error && /answered/.test(e.message)
          ? e.message
          : "The release list could not be reached.",
    };
  }
  // A failed check keeps the versions found last time, so a passing fault doesn't hide a new version.
  if (found.problem && before?.releases.length) found = { ...found, releases: before.releases };
  await write(db, FOUND, found);
  return found;
}

/**
 * Notices when the site runs a different version from last time and records the move in the audit log, with the
 * versions before and after. Development builds are left out.
 */
export async function recordVersion(db: Database, appVersion: string, now = new Date()) {
  const version = baseVersion(appVersion);
  if (!version || appVersion !== version) return null;
  const before = await read<{ version: string; since: string }>(db, RUNNING);
  if (before?.version === version) return null;
  await write(db, RUNNING, { version, since: now.toISOString() });
  if (!before) return null;
  await db.insert(auditEvents).values({
    actorId: null,
    actorKind: "system",
    action: "site.updated",
    target: `Kanati LMS ${version}`,
    details: { from: before.version, to: version },
  });
  return { from: before.version, to: version };
}

/**
 * The daily jobs together: what the scheduler calls once an hour. With the check for new versions comes the list of
 * published add-ons (docs/features/published-add-ons.md). Faults are kept out of the other jobs.
 */
export async function updateJobs(
  db: Database,
  appVersion: string,
  siteName?: string,
  addonList?: AddonListSource,
) {
  try {
    await recordVersion(db, appVersion);
    await checkForUpdates(db, { siteName });
  } catch (e) {
    logError("updates.check", e);
  }
  // Kanati's latest copy of the Claude skills for this version (decision 101), with the same daily check.
  try {
    const { checkForSkills } = await import("~/server/skills.server");
    await checkForSkills(db, { appVersion, siteName });
  } catch (e) {
    logError("skills.check", e);
  }
  try {
    await checkPublishedAddons(db, { siteName, ...(addonList ? { source: addonList } : {}) });
  } catch (e) {
    logError("addon-list.check", e);
  }
}
