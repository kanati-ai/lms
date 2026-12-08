import { eq, sql } from "drizzle-orm";
import { RELEASE_PUBLIC_KEY, skillsAddress } from "~/config/releases";
import { loadSettings } from "~/config/store.server";
import { siteState } from "~/db/schema";
import { BRIEFING_ROLES, type SkillsCopy, useSkills } from "~/server/briefings.server";
import type { Database } from "~/server/db";
import { sealHolds } from "~/server/release-list";
import { baseVersion } from "~/server/updates.server";

/**
 * Kanati's latest copy of the Claude skills for this site's version (decision 101). The skills change with the
 * product, with good practice in each role and with Claude itself, so Kanati publishes a signed copy for each version
 * and corrects it as it goes. Once a day, with the check for new versions, the site fetches the copy for its own
 * version, asking with the version number alone (rule L15). It uses the copy only when the maker's seal holds;
 * otherwise, or when Kanati cannot be reached, it uses the skills it was released with (rule L14).
 */

const FOUND = "skills.found";
const DAY = 24 * 60 * 60 * 1000;
/** Far more than every briefing together; a larger file is not taken. */
const MAX_BYTES = 1_000_000;

export type SkillsCheck = { checkedAt: string; copy: SkillsCopy | null; problem: string | null };

/** The copy, when the seal holds over it for this version and it has every briefing, each with its files. */
export async function verifySkills(file: unknown, version: string, publicKey = RELEASE_PUBLIC_KEY) {
  if (!file || typeof file !== "object") return null;
  const { copy, signature } = file as { copy?: SkillsCopy; signature?: unknown };
  if (!copy || typeof signature !== "string") return null;
  if (!(await sealHolds(copy, signature, publicKey))) return null;
  if (copy.for !== version || typeof copy.published !== "string" || !copy.briefings) return null;
  const whole = BRIEFING_ROLES.every((role) => {
    const b = copy.briefings[role];
    return (
      b &&
      typeof b.version === "string" &&
      Array.isArray(b.whatChanged) &&
      b.whatChanged.every((w) => typeof w === "string") &&
      Array.isArray(b.parts) &&
      b.parts.length > 0 &&
      b.parts.every(
        (p) => typeof p?.file === "string" && /^[a-z0-9-]+\.md$/.test(p.file) && typeof p.text === "string",
      )
    );
  });
  return whole ? copy : null;
}

async function stored(db: Database): Promise<SkillsCheck | null> {
  const [row] = await db.select({ value: siteState.value }).from(siteState).where(eq(siteState.key, FOUND));
  return (row?.value as SkillsCheck | undefined) ?? null;
}

/**
 * Fetches Kanati's copy for this version, at most once a day, while the site checks for new versions. The request
 * carries the version number in its address and nothing else: no cookies, no address of the site's own.
 */
export async function checkForSkills(
  db: Database,
  options: {
    appVersion: string;
    siteName?: string;
    now?: Date;
    fetcher?: typeof fetch;
    force?: boolean;
    publicKey?: string;
  },
): Promise<SkillsCheck | null> {
  const version = baseVersion(options.appVersion);
  if (!version) return null;
  const now = options.now ?? new Date();
  const settings = await loadSettings(db, options.siteName);
  if (!settings.site.updateCheck && !options.force) return null;
  const before = await stored(db);
  if (!options.force && before && now.getTime() - new Date(before.checkedAt).getTime() < DAY) return before;
  let found: SkillsCheck;
  try {
    const res = await (options.fetcher ?? fetch)(skillsAddress(version), {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Kanati answered ${res.status}.`);
    const text = await res.text();
    if (text.length > MAX_BYTES) throw new Error("Kanati's copy was too large to take.");
    const copy = await verifySkills(JSON.parse(text), version, options.publicKey);
    found = copy
      ? { checkedAt: now.toISOString(), copy, problem: null }
      : {
          checkedAt: now.toISOString(),
          copy: null,
          problem: "Kanati's copy did not carry the maker's seal.",
        };
  } catch (e) {
    found = {
      checkedAt: now.toISOString(),
      copy: null,
      problem:
        e instanceof Error && /answered|too large/.test(e.message)
          ? e.message
          : "Kanati could not be reached.",
    };
  }
  await db
    .insert(siteState)
    .values({ key: FOUND, value: found })
    .onConflictDoUpdate({ target: siteState.key, set: { value: found, updatedAt: sql`now()` } });
  return found;
}

/** The skills to give Claude now: Kanati's copy for this version when one is stored, otherwise the built-in ones. */
export async function useStoredSkills(db: Database, appVersion: string) {
  const found = await stored(db);
  const version = baseVersion(appVersion);
  useSkills(found?.copy && found.copy.for === version ? found.copy : null);
  return found;
}

/** What Connect Claude says about the skills in use. */
export async function skillsStatus(db: Database, appVersion: string) {
  const found = await stored(db);
  const version = baseVersion(appVersion) ?? appVersion;
  if (found?.copy && found.copy.for === version)
    return { kanati: true, published: found.copy.published, checkedAt: found.checkedAt };
  return { kanati: false, version, checkedAt: found?.checkedAt ?? null, problem: found?.problem ?? null };
}
