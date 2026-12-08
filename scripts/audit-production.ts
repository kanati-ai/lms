/**
 * The dependency check (decision 0036): known vulnerabilities in what a site actually installs.
 *
 * `npm audit --omit=dev` also counts test and build tools that a runtime package lists as an optional peer (the
 * sign-in library names the test runner and the database toolkit that way), although `npm ci --omit=dev
 * --omit=optional`, which the production image uses, never installs them. This check reads the lockfile for the
 * packages a site does install and fails on any high or critical finding among them. Findings in the tools left out
 * are listed, so they stay visible.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

type LockEntry = { dev?: boolean; devOptional?: boolean; optional?: boolean };
type Audit = { vulnerabilities?: Record<string, { name: string; severity: string; via: unknown[] }> };

const SERIOUS = new Set(["high", "critical"]);

/** The names of the packages `npm ci --omit=dev --omit=optional` installs. */
export function installedOnSite(lock: { packages: Record<string, LockEntry> }): Set<string> {
  const names = new Set<string>();
  for (const [path, entry] of Object.entries(lock.packages)) {
    if (!path || entry.dev || entry.devOptional || entry.optional) continue;
    names.add(path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length));
  }
  return names;
}

const titles = (via: unknown[]) =>
  via
    .map((v) => (typeof v === "string" ? `through ${v}` : ((v as { title?: string }).title ?? "")))
    .filter(Boolean)
    .join("; ");

/** The serious findings in what a site installs, and those only in tools a site leaves out. */
export function sortFindings(audit: Audit, onSite: Set<string>) {
  const blocking: string[] = [];
  const leftOut: string[] = [];
  for (const v of Object.values(audit.vulnerabilities ?? {})) {
    if (!SERIOUS.has(v.severity)) continue;
    const line = `${v.name} (${v.severity}): ${titles(v.via)}`;
    (onSite.has(v.name) ? blocking : leftOut).push(line);
  }
  return { blocking, leftOut };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
  let raw: string;
  try {
    raw = execFileSync("npm", ["audit", "--omit=dev", "--json"], { encoding: "utf8", maxBuffer: 50_000_000 });
  } catch (e) {
    // npm audit exits with an error whenever it finds anything; its report is still on standard output.
    raw = (e as { stdout?: string }).stdout ?? "";
  }
  const { blocking, leftOut } = sortFindings(JSON.parse(raw) as Audit, installedOnSite(lock));
  if (leftOut.length)
    console.log(
      `Not installed on a site (test and build tools), so not failing the check:\n- ${leftOut.join("\n- ")}`,
    );
  if (blocking.length) {
    console.error(`High or critical vulnerabilities in what a site installs:\n- ${blocking.join("\n- ")}`);
    process.exit(1);
  }
  console.log("No high or critical vulnerabilities in what a site installs.");
}
