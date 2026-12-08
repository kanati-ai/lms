import { existsSync, globSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { type FiledHint, loadHints } from "./hints.ts";
import { type GuideLite, hasPhrase, loadGlossary, type Problem, routeTable } from "./sources.ts";

/**
 * The help hint check, part of `npm run docs:check` (docs/features/context-help.md, section 5). It fails when:
 *
 *  - a screen uses a hint that is not in the registry (docs/hints), or gives its id as anything but written words;
 *  - a hint in the registry is used by no screen;
 *  - a hint points at a guide that does not exist, a learner's screen points at a guide for staff, or a core hint
 *    points at a guide of the Integrations package;
 *  - a hint names a screen that is not a page of app/routes.ts, or is used where none of its screens shows it;
 *  - a hint of the Integrations package is filed as a core hint or the other way round, or is used on a page that
 *    does not bring in the package's hints (app/integrations/hints.ts);
 *  - two hints on one screen sit beside the same part, or a hint uses a word the glossary says to avoid.
 *
 * It reports how many hints each screen has.
 */

export type HintUse = { id: string; file: string; line: number };
export type HintsReport = {
  failures: Problem[];
  hints: FiledHint[];
  uses: HintUse[];
  /** How many hints each screen has, by its address. */
  byScreen: Map<string, number>;
};

/** The files that can draw a hint: pages and their parts. */
const HINT_FILES = ["app/routes/**/*.tsx", "app/components/**/*.tsx", "app/integrations/**/*.tsx"];
/** The file that brings the Integrations package's hints into its pages. */
export const PACKAGE_HINTS_FILE = "app/integrations/hints.ts";
const HINTS_FILES_NOTE = "docs/hints";

/** Every `<HelpHint id="…">` in the screen files, and any whose id is not written out (`id={…}`), as a problem. */
export function hintUses(root: string): { uses: HintUse[]; problems: Problem[] } {
  const uses: HintUse[] = [];
  const problems: Problem[] = [];
  for (const file of HINT_FILES.flatMap((g) => globSync(g, { cwd: root })).sort()) {
    if (file.endsWith("help-hint.tsx")) continue;
    const text = readFileSync(join(root, file), "utf8");
    for (const m of text.matchAll(/<HelpHint\s([^>]*)>/g)) {
      const line = text.slice(0, m.index).split("\n").length;
      const id = (m[1] ?? "").match(/\bid="([^"]+)"/)?.[1];
      if (id) uses.push({ id, file, line });
      else
        problems.push({
          where: `${file}:${line}`,
          message: 'Give the hint\'s id as written words, such as <HelpHint id="people.add-email" />.',
        });
    }
  }
  return { uses, problems };
}

/** The product's own files a file imports, and theirs in turn: what a page shows. */
export function reachableFrom(root: string, start: string, seen = new Set<string>()): Set<string> {
  if (seen.has(start) || !existsSync(join(root, start))) return seen;
  seen.add(start);
  const text = readFileSync(join(root, start), "utf8");
  for (const m of text.matchAll(/^\s*(?:import|export)\b[^"';]*?["']([^"']+)["']/gm)) {
    const source = m[1] ?? "";
    // A type brings nothing onto the screen.
    if (/^\s*(import|export)\s+type\b/.test(m[0])) continue;
    const base = source.startsWith("~/")
      ? `app/${source.slice(2)}`
      : source.startsWith(".")
        ? normalize(join(dirname(start), source))
        : null;
    if (!base) continue;
    const file = [base, `${base}.tsx`, `${base}.ts`, `${base}/index.tsx`, `${base}/index.ts`].find(
      (f) => /\.tsx?$/.test(f) && existsSync(join(root, f)),
    );
    if (file) reachableFrom(root, file, seen);
  }
  return seen;
}

/** Whether a screen is a learner's: anything outside administration and a group manager's pages. */
const learnersScreen = (path: string) => !/^\/(admin|manage)(\/|$)/.test(path);

export function checkHints(input: { root: string; guides: GuideLite[] }): HintsReport {
  const { root, guides } = input;
  const failures: Problem[] = [];
  const fail = (where: string, message: string) => failures.push({ where, message });
  const { hints, problems } = loadHints(root);
  failures.push(...problems);
  const found = hintUses(root);
  failures.push(...found.problems);
  const uses = found.uses;
  const routes = routeTable(root).filter((r) => r.file.endsWith(".tsx"));
  const at = (h: FiledHint) => `${h.file} (${h.id})`;
  const reach = new Map<string, Set<string>>();
  const shows = (routeFile: string) => {
    let r = reach.get(routeFile);
    if (!r) {
      r = reachableFrom(root, routeFile);
      reach.set(routeFile, r);
    }
    return r;
  };

  // Each hint used is in the registry.
  for (const u of uses)
    if (!hints.some((h) => h.id === u.id))
      fail(`${u.file}:${u.line}`, `The hint ${u.id} is not in the registry (docs/hints).`);

  const glossary = loadGlossary(root);
  const avoid = glossary.terms.flatMap((t) => t.avoid.map((phrase) => ({ phrase, term: t.plain })));
  const byScreen = new Map<string, number>();

  for (const h of hints) {
    const used = uses.filter((u) => u.id === h.id);
    // Each hint in the registry is used by a screen.
    if (used.length === 0)
      fail(at(h), `No screen uses the hint ${h.id}: use it, or take it out of the registry.`);

    // Its guide exists, and suits the people who see the screen.
    if (h.guide) {
      const g = guides.find((x) => x.id === h.guide);
      if (!g) fail(at(h), `The hint points at the guide ${h.guide}, which does not exist.`);
      else if (g.integrations && !h.integrations)
        fail(
          at(h),
          `${h.guide} is a guide of the Integrations package: only the package's hints may point at it.`,
        );
      else if (g.reader !== "learner" && h.screens.some(learnersScreen))
        fail(at(h), `${h.guide} is a guide for ${g.reader}s, but the hint shows on a learner's screen.`);
    }

    // Its screens are pages, it is used only where one of them shows it, and it is filed with its package.
    const files: string[] = [];
    for (const s of h.screens) {
      const route = routes.find((r) => r.path === s);
      if (!route) {
        fail(at(h), `${s} is not a page in app/routes.ts.`);
        continue;
      }
      files.push(route.file);
      byScreen.set(s, (byScreen.get(s) ?? 0) + 1);
      const packagePage = route.file.startsWith("app/integrations/");
      if (packagePage !== h.integrations)
        fail(
          at(h),
          packagePage
            ? `${s} is a page of the Integrations package: file the hint where integrations: true.`
            : `${s} is not a page of the Integrations package: file the hint with the core hints.`,
        );
    }
    for (const u of used) {
      const showing = files.filter((f) => shows(f).has(u.file));
      if (files.length && showing.length === 0)
        fail(
          `${u.file}:${u.line}`,
          `The hint ${h.id} is used here, which none of its screens (${h.screens.join(", ")}) shows.`,
        );
      if (h.integrations && showing.length && !showing.every((f) => shows(f).has(PACKAGE_HINTS_FILE)))
        fail(
          `${u.file}:${u.line}`,
          `The hint ${h.id} is the Integrations package's: its page must import ~/integrations/hints.`,
        );
    }

    // Words to avoid.
    for (const a of avoid)
      if (hasPhrase(h.part, a.phrase) || hasPhrase(h.text, a.phrase))
        fail(at(h), `"${a.phrase}" is a word to avoid for ${a.term} (docs/glossary.yaml).`);
  }

  // Two hints on one screen never sit beside the same part: each icon's name is its own.
  for (const s of new Set(hints.flatMap((h) => h.screens))) {
    const parts = hints.filter((h) => h.screens.includes(s)).map((h) => h.part.toLowerCase());
    for (const p of new Set(parts.filter((p, i) => parts.indexOf(p) !== i)))
      fail(HINTS_FILES_NOTE, `Two hints on ${s} sit beside "${p}": each needs its own part.`);
  }

  return { failures, hints, uses, byScreen };
}

/** The report as text, for the terminal. */
export function formatHintsReport(r: HintsReport): string {
  const lines: string[] = [];
  const screens = [...r.byScreen.entries()].sort(([a], [b]) => a.localeCompare(b));
  lines.push(
    `Help hints: ${r.hints.length} in the registry (${r.hints.filter((h) => h.integrations).length} in the Integrations package), on ${screens.length} screens.`,
  );
  for (const [s, n] of screens) lines.push(`  ${s}: ${n}`);
  if (r.failures.length) {
    lines.push("", `Help hints failed (${r.failures.length}):`);
    for (const f of r.failures) lines.push(`  ${f.where}: ${f.message}`);
  } else lines.push("", "Help hints passed.");
  return lines.join("\n");
}
