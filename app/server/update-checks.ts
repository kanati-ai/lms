/**
 * The checks the guided update makes before it changes anything (decision 27, test plan BO5 and BO6): which of the
 * product's own files differ from the release the site runs, and which add-ons do not work with the new version.
 * Kept apart from scripts/update-site.ts so they can be tested without a site. Its one import from the product is
 * a file with no imports of its own, named with its ending, so the script can load both directly.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isRange, satisfies } from "../config/versions.ts";

// Version ranges live in app/config/versions.ts, which the site itself can load (this file needs Node.js).
export { isRange, satisfies };

/** Where an organisation's own add-ons live, beside the product. Never counted as a change to the product. */
export const ADDONS_DIR = "addons";

const git = (cwd: string, args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

/** The release the site runs: the tag of the commit it was installed or last updated from. */
export function runningRelease(cwd = "."): string | null {
  try {
    return git(cwd, ["describe", "--tags", "--abbrev=0", "--match", "v[0-9]*"]);
  } catch {
    return null;
  }
}

/**
 * The product's own files that differ from the release the site runs, changed, added or deleted, other than the
 * organisation's add-ons. Files git ignores (the site's settings, secrets and progress) are never counted.
 */
export function changedProductFiles(release: string, cwd = "."): string[] {
  const changed = git(cwd, ["diff", "--name-only", release]).split("\n");
  const added = git(cwd, ["ls-files", "--others", "--exclude-standard"]).split("\n");
  return [...new Set([...changed, ...added])]
    .filter((f) => f && f !== ADDONS_DIR && !f.startsWith(`${ADDONS_DIR}/`))
    .sort();
}

export interface AddonReadiness {
  folder: string;
  name: string;
  worksWith: string;
  ready: boolean;
  problem: string | null;
}

/** Every add-on in the add-ons folder, and whether its description file says it works with the given version. */
export function addonsReadyFor(version: string, cwd = "."): AddonReadiness[] {
  const dir = join(cwd, ADDONS_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => {
      const file = join(dir, d.name, "addon.json");
      let info: { name?: unknown; worksWith?: unknown };
      try {
        info = JSON.parse(readFileSync(file, "utf8"));
      } catch {
        return {
          folder: d.name,
          name: d.name,
          worksWith: "",
          ready: false,
          problem: "Its description file, addon.json, is missing or cannot be read.",
        };
      }
      const name = typeof info.name === "string" ? info.name : d.name;
      const range = typeof info.worksWith === "string" ? info.worksWith : "";
      if (!isRange(range))
        return {
          folder: d.name,
          name,
          worksWith: range,
          ready: false,
          problem: "Its worksWith range is not valid.",
        };
      const ready = satisfies(version, range);
      return {
        folder: d.name,
        name,
        worksWith: range,
        ready,
        problem: ready ? null : `It works with ${range}, which does not include ${version}.`,
      };
    });
}
