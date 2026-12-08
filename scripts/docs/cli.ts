import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { checkDocs, formatReport } from "./check.ts";
import { docGuides as guides } from "./guides.ts";
import { checkHints, formatHintsReport } from "./hints-check.ts";
import { mapPage } from "./map-page.ts";
import { loadRoadmap, roadmapDir } from "./roadmap.ts";
import { buildSite, planSite } from "./site.ts";
import { loadGlossary, loadMap, websiteDir } from "./sources.ts";

/**
 * The documentation tools (docs/features/documentation.md):
 *
 *   npm run docs:check [-- --base <git ref>]
 *       fails when the map and the product disagree; reports gaps, and code changed without its pages
 *   npm run docs:map -- --out <file.html>
 *       writes the documentation map page, with the roadmap's view when the roadmap's folder is on this computer
 *   npm run docs:site -- --out <folder> [--include-integrations]
 *       builds the public help site; the Integrations package's pages and the API reference only when asked
 */

const root = resolve(dirname(new URL(import.meta.url).pathname), "../..");
const [command, ...args] = process.argv.slice(2);
const option = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const version = (JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version: string }).version;

const git = (...a: string[]) =>
  execFileSync("git", a, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();

/** Files changed since the comparison point: `--base`, else main (from another branch), else the previous commit. */
function changedFiles(): string[] | null {
  try {
    let base = option("--base");
    if (!base) {
      const branch = git("rev-parse", "--abbrev-ref", "HEAD");
      const hasMain = (() => {
        try {
          git("rev-parse", "--verify", "-q", "main");
          return true;
        } catch {
          return false;
        }
      })();
      base = branch !== "main" && hasMain ? git("merge-base", "main", "HEAD") : "HEAD~1";
    }
    const committed = git("diff", "--name-only", `${base}..HEAD`);
    const working = git("diff", "--name-only", "HEAD");
    const untracked = git("ls-files", "--others", "--exclude-standard");
    return [...new Set([committed, working, untracked].join("\n").split("\n").filter(Boolean))];
  } catch {
    return null;
  }
}

if (command === "check") {
  const report = checkDocs({
    root,
    guides,
    websiteDir: websiteDir(),
    changed: changedFiles(),
    version,
    roadmapDir: roadmapDir(),
  });
  console.log(formatReport(report));
  // The help hints and the screens that use them (docs/features/context-help.md).
  const hints = checkHints({ root, guides });
  console.log(`\n${formatHintsReport(hints)}`);
  process.exit(report.failures.length || hints.failures.length ? 1 : 0);
} else if (command === "map") {
  const out = option("--out");
  if (!out) throw new Error("Say where to write the page: npm run docs:map -- --out <file.html>");
  const { features, problems } = loadMap(root);
  if (problems.length) {
    for (const p of problems) console.error(`${p.where}: ${p.message}`);
    process.exit(1);
  }
  const dir = roadmapDir();
  const roadmap = dir ? loadRoadmap(dir) : null;
  if (roadmap?.problems.length) {
    for (const p of roadmap.problems) console.error(`${p.where}: ${p.message}`);
    process.exit(1);
  }
  const date = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  mkdirSync(dirname(resolve(out)), { recursive: true });
  writeFileSync(resolve(out), mapPage(features, guides, { version, date, roadmap: roadmap?.items }));
  console.log(
    `Wrote the documentation map to ${out}${roadmap ? `, with ${roadmap.items.length} roadmap items` : ", without the roadmap (its folder is not on this computer)"}.`,
  );
} else if (command === "site") {
  const out = option("--out");
  if (!out) throw new Error("Say where to build the site: npm run docs:site -- --out <folder>");
  const includeIntegrations = args.includes("--include-integrations");
  const { features, problems } = loadMap(root);
  const { terms, problems: termProblems } = loadGlossary(root);
  if (problems.length || termProblems.length) {
    for (const p of [...problems, ...termProblems]) console.error(`${p.where}: ${p.message}`);
    process.exit(1);
  }
  const plan = planSite(root, features, guides, { includeIntegrations });
  const { files, pictures } = buildSite(root, plan, guides, terms, { version, includeIntegrations });
  const dir = resolve(out);
  for (const [path, content] of files) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  mkdirSync(join(dir, "pictures"), { recursive: true });
  for (const p of pictures) copyFileSync(join(root, "public/guide-pictures", p), join(dir, "pictures", p));
  console.log(
    `Built the help site in ${out}: ${plan.length} pages${includeIntegrations ? ", with the Integrations package" : ""}, ${pictures.length} pictures.`,
  );
} else {
  console.error(
    "Usage: docs:check | docs:map -- --out <file> | docs:site -- --out <folder> [--include-integrations]",
  );
  process.exit(2);
}
