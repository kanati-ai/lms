/**
 * THIRD-PARTY-NOTICES: every third-party package that goes into a site, with its version, licence and source, and
 * each distinct licence text once with the packages it covers (decision 0079; test PU5). The packages are those the
 * licence checker GitHub's checks use (`npm run licences`) finds in the production install, less the ones the lock
 * file marks as for development only, or as optional and for one kind of computer (the native builds of tools), so
 * the file is the same whichever computer writes it. The Inter typeface's notice comes first, as every site's pages
 * carry the font.
 *
 *   npm run notices                      writes THIRD-PARTY-NOTICES
 *   node scripts/third-party-notices.ts --check   says whether THIRD-PARTY-NOTICES is up to date, and fails if not
 *
 * Run it whenever production components change, and before each release.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { basename, relative, resolve } from "node:path";
import { init, type ModuleInfos } from "license-checker-rseidelsohn";

export type Notice = {
  name: string;
  version: string;
  licence: string;
  source?: string;
  /** The package's own licence text, when it carries one. */
  text?: string;
};

type LockEntry = { dev?: boolean; devOptional?: boolean; optional?: boolean; os?: string[]; cpu?: string[] };

/** Whether a site gets this package: not for development only, and not an optional build for one kind of computer. */
export function goesIntoASite(entry: LockEntry | undefined): boolean {
  if (!entry) return false;
  if (entry.dev || entry.devOptional) return false;
  if (entry.optional && (entry.os || entry.cpu)) return false;
  return true;
}

const LICENCE_FILE = /^(licen[cs]e|copying|notice)/i;

/** The packages the licence checker found, as notices, keeping only those `keep` accepts by their lock file path. */
export function toNotices(
  found: ModuleInfos,
  root: string,
  keep: (lockPath: string) => boolean,
  readText: (file: string) => string,
): Notice[] {
  const notices: Notice[] = [];
  for (const [id, info] of Object.entries(found)) {
    if (!info.path || !keep(relative(root, info.path))) continue;
    const at = id.lastIndexOf("@");
    const licences = Array.isArray(info.licenses) ? info.licenses.join(" OR ") : (info.licenses ?? "UNKNOWN");
    const file =
      info.licenseFile && LICENCE_FILE.test(basename(info.licenseFile)) ? info.licenseFile : undefined;
    notices.push({
      name: id.slice(0, at),
      version: id.slice(at + 1),
      licence: licences,
      source: info.repository,
      text: file ? readText(file) : undefined,
    });
  }
  return notices;
}

const tidy = (text: string) =>
  text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.trimEnd())
    .join("\n")
    .trim();

/** The notices file for these packages. */
export function buildNotices(packages: readonly Notice[]): string {
  const sorted = [...packages].sort(
    (a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version),
  );
  const texts = new Map<string, string[]>();
  for (const p of sorted) {
    if (!p.text) continue;
    const text = tidy(p.text);
    texts.set(text, [...(texts.get(text) ?? []), `${p.name}@${p.version}`]);
  }
  const out: string[] = [
    "THIRD-PARTY NOTICES FOR KANATI LMS",
    "",
    "Kanati LMS is copyright LC Anderson Consultancy Ltd and licensed under the PolyForm Shield License 1.0.0",
    "(LICENSE). It is built with the third-party components below, each under its own licence, which is",
    "passed on here. This file is written by `npm run notices` (scripts/third-party-notices.ts) from the",
    "production packages installed from package-lock.json; build and test tools are left out.",
    "",
    "",
    "THE INTER TYPEFACE",
    "",
    "Every site's pages use the Inter typeface (package @fontsource-variable/inter), copyright 2016 The Inter",
    "Project Authors (https://github.com/rsms/inter), licensed under the SIL Open Font License, Version 1.1.",
    "The licence's full text is under LICENCE TEXTS below.",
    "",
    "",
    `COMPONENTS (${sorted.length})`,
    "",
  ];
  for (const p of sorted)
    out.push(
      `${p.name} ${p.version}`,
      `  Licence: ${p.licence}`,
      ...(p.source ? [`  Source: ${p.source}`] : []),
      "",
    );
  out.push("", "LICENCE TEXTS", "");
  for (const [text, names] of texts)
    out.push("-".repeat(72), `Used by: ${names.join(", ")}`, "-".repeat(72), "", text, "", "");
  const without = sorted.filter((p) => !p.text);
  if (without.length) {
    out.push("-".repeat(72), "Packages that carry no licence file", "-".repeat(72), "");
    for (const p of without)
      out.push(
        `${p.name} ${p.version}: no licence file in the package; its package.json declares ${p.licence}.`,
      );
    out.push("");
  }
  return `${out.join("\n").trimEnd()}\n`;
}

/** The notices for the packages installed under `root`. */
export async function collect(root: string): Promise<Notice[]> {
  const lock = JSON.parse(readFileSync(resolve(root, "package-lock.json"), "utf8")) as {
    packages: Record<string, LockEntry>;
  };
  const found = await new Promise<ModuleInfos>((done, fail) =>
    init({ start: root, production: true, excludePrivatePackages: true }, (err, ret) =>
      err ? fail(err) : done(ret),
    ),
  );
  return toNotices(
    found,
    root,
    (path) => goesIntoASite(lock.packages[path]),
    (file) => readFileSync(file, "utf8"),
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const root = process.cwd();
  const file = resolve(root, "THIRD-PARTY-NOTICES");
  const text = buildNotices(await collect(root));
  if (process.argv.includes("--check")) {
    let current = "";
    try {
      current = readFileSync(file, "utf8");
    } catch {}
    if (current !== text) {
      console.error("THIRD-PARTY-NOTICES is out of date: run npm run notices.");
      process.exit(1);
    }
    console.log("THIRD-PARTY-NOTICES is up to date.");
  } else {
    writeFileSync(file, text);
    console.log("THIRD-PARTY-NOTICES written.");
  }
}
