import { existsSync, globSync, readdirSync, readFileSync } from "node:fs";
import { join, matchesGlob } from "node:path";
import { TERM_KEYS } from "~/config/labels";
import {
  type Feature,
  LEVEL_NAMES,
  LEVELS,
  type Level,
  type Page,
  PUBLIC_OUTPUTS,
  pageKind,
  pagesOf,
  pageTarget,
  revealingWords,
  type Term,
} from "./model.ts";
import { isBuilt, loadRoadmap, ROADMAP_STATUS_WORDS, type RoadmapItem } from "./roadmap.ts";
import { buildSite, planSite } from "./site.ts";
import {
  adminScreens,
  apiNames,
  type GuideLite,
  guideWords,
  handleGuides,
  hasPhrase,
  headingSlugs,
  loadGlossary,
  loadMap,
  matchesRoute,
  type Problem,
  routeTable,
  screenText,
  testSections,
  websitePageExists,
} from "./sources.ts";

/**
 * `npm run docs:check` (docs/features/documentation.md, section 4). It fails when the map and the product disagree:
 * a feature or screen with no map entry, a page that does not exist, a guide the map does not know, a word the
 * glossary says to avoid on a screen or in a guide, or a public output that would hold anything from the hidden
 * Integrations package (including one of its guides filed in a core feature or named by a core page's handle). It reports, without failing, every known gap, and code changed with none of its feature's
 * pages touched. When the roadmap's folder is on the computer it also fails on a built roadmap item that belongs to
 * no feature, an item two features claim, or an item number that is not on the roadmap, and reports the items that
 * are not built yet.
 */

export type Gap = { feature: string; level: Level | "screen"; note: string };
export type Untouched = { feature: string; files: string[] };
/** A roadmap item and the feature it belongs to, if any. */
export type RoadmapLink = { item: RoadmapItem; feature: string | null };
export type DocsReport = {
  failures: Problem[];
  gaps: Gap[];
  untouched: Untouched[];
  notes: string[];
  features: Feature[];
  terms: Term[];
  /** Every roadmap item and its feature, or null when the roadmap was not read. */
  roadmap: RoadmapLink[] | null;
};

export type CheckInput = {
  root: string;
  guides: GuideLite[];
  /** The website's pages, when this computer has them; otherwise website pages are listed as not checked. */
  websiteDir: string | null;
  /** Files changed since the comparison point, or null when there is nothing to compare with. */
  changed: string[] | null;
  /** The version the help site is built for (package.json). */
  version: string;
  /** The roadmap's folder, when this computer has it (roadmap.ts, roadmapDir); otherwise it is not checked. */
  roadmapDir?: string | null;
};

/** Which level each kind of reader's guides belong to. */
const READER_LEVEL: Record<string, Level> = {
  learner: "learners",
  lead: "staff",
  author: "staff",
  reviewer: "staff",
  reporter: "staff",
  admin: "admins",
};

const fileOf = (target: string) => target.split("#")[0] ?? target;

export function checkDocs(input: CheckInput): DocsReport {
  const { root, guides } = input;
  const failures: Problem[] = [];
  const notes: string[] = [];
  const fail = (where: string, message: string) => failures.push({ where, message });

  const { features, problems } = loadMap(root);
  failures.push(...problems);
  const glossary = loadGlossary(root);
  failures.push(...glossary.problems);
  const terms = glossary.terms;

  const routes = routeTable(root);
  const api = apiNames(root);
  const sections = testSections(root);
  const guideIds = new Set(guides.map((g) => g.id));
  const where = (f: Feature) => `docs/map/${f.id}.yaml`;

  // 1. Every feature has a map file: each feature specification and every page of the route table is filed.
  const named = new Set(
    features
      .flatMap((f) => LEVELS.flatMap((l) => pagesOf(f, l)))
      .flatMap((p) => ("doc" in p ? [fileOf(p.doc)] : [])),
  );
  const specs = existsSync(join(root, "docs/features"))
    ? readdirSync(join(root, "docs/features")).filter((n) => n.endsWith(".md"))
    : [];
  for (const spec of specs)
    if (!named.has(`docs/features/${spec}`))
      fail(`docs/features/${spec}`, "This feature has no map file: no map entry names its specification.");
  for (const r of routes)
    if (!features.some((f) => f.code.some((g) => matchesGlob(r.file, g))))
      fail(r.file, `The page ${r.path} belongs to no feature: add its file to a map file's code.`);
  for (const f of features)
    for (const g of f.code)
      if (globSync(g, { cwd: root }).length === 0) fail(where(f), `code: ${g} matches no file.`);

  // 2. Every page the map names exists, and is filed where its kind belongs.
  for (const f of features)
    for (const level of LEVELS)
      for (const p of pagesOf(f, level)) {
        const target = pageTarget(p);
        const at = `${where(f)} (${LEVEL_NAMES[level]})`;
        const missing = (what: string) => fail(at, `${what} ${target} does not exist.`);
        switch (pageKind(p)) {
          case "guide": {
            const g = guides.find((x) => x.id === target);
            if (!g) missing("The guide");
            else if (READER_LEVEL[g.reader] !== level)
              fail(
                at,
                `${target} is a guide for ${g.reader}s: file it under ${LEVEL_NAMES[READER_LEVEL[g.reader] ?? "learners"]}.`,
              );
            // A package guide is filed with its package, which keeps it out of anything public (check 7); a core
            // guide is in the LMS on every site.
            if (g && Boolean(g.integrations) !== f.integrations)
              fail(
                at,
                g.integrations
                  ? `${target} is a guide of the Integrations package: file it in one of the package's features.`
                  : `${target} is a core guide, shown on every site: file it in a core feature.`,
              );
            if (!f.integrations && !p.published.includes("in-app"))
              fail(at, `${target} is a guide, so it is published in-app.`);
            break;
          }
          case "doc": {
            const [file = target, hash] = target.split("#");
            if (!existsSync(join(root, file))) missing("The file");
            else if (hash && file.endsWith(".md") && !headingSlugs(root, file).has(hash))
              fail(at, `${file} has no heading whose link is #${hash}.`);
            break;
          }
          case "api":
            if (!api.has(target)) missing("The API operation or webhook event");
            break;
          case "tests":
            if (!sections.has(target)) missing("The test plan section");
            break;
          case "website":
            if (input.websiteDir && !websitePageExists(input.websiteDir, target)) missing("The website page");
            break;
        }
      }
  if (
    !input.websiteDir &&
    features.some((f) => LEVELS.some((l) => pagesOf(f, l).some((p) => "website" in p)))
  )
    notes.push(
      "Website pages were not checked: the website's folder is not on this computer (set KANATI_WEBSITE_DIR).",
    );

  // 3. Every guide is in the map.
  const mapped = new Set(
    features
      .flatMap((f) => LEVELS.flatMap((l) => pagesOf(f, l)))
      .flatMap((p) => ("guide" in p ? [p.guide] : [])),
  );
  for (const g of guides)
    if (!mapped.has(g.id)) fail(`app/guides (${g.id})`, `The guide ${g.id} "${g.title}" is not in the map.`);

  // 4. Administration screens: each is filed once, and its route handle names the same guides as the map. Any
  // page's handle names only guides that exist.
  for (const file of new Set(routes.map((r) => r.file)))
    for (const id of handleGuides(root, file))
      if (!guideIds.has(id)) fail(file, `Its handle names the guide ${id}, which does not exist.`);
      else if (guides.find((g) => g.id === id)?.integrations && !file.startsWith("app/integrations/"))
        fail(
          file,
          `Its handle names ${id}, a guide of the Integrations package: only the package's own pages may name one.`,
        );
  const screens = adminScreens(routes);
  for (const s of screens) {
    const filed = features.filter((f) => f.screens.some((x) => x.path === s.path));
    if (filed.length === 0) fail(s.file, `The screen ${s.path} is in no map file's screens.`);
    if (filed.length > 1)
      fail(s.file, `The screen ${s.path} is in ${filed.map((f) => f.id).join(" and ")}: file it once.`);
  }
  for (const f of features)
    for (const s of f.screens) {
      const route = screens.find((r) => r.path === s.path);
      if (!route) {
        fail(where(f), `screens: ${s.path} is not an administration page in app/routes.ts.`);
        continue;
      }
      const want = [...(s.guides ?? [])].sort().join(", ");
      const got = [...handleGuides(root, route.file)].sort().join(", ");
      if (want !== got)
        fail(
          route.file,
          `Its handle names the guides [${got}] but the map (${where(f)}) says [${want}]: make them the same.`,
        );
    }

  // 5. Words to avoid, on screens and in guides.
  const avoid = terms.flatMap((t) => t.avoid.map((phrase) => ({ phrase, term: t })));
  if (avoid.length) {
    for (const s of screenText(root))
      for (const a of avoid)
        if (hasPhrase(s.text, a.phrase))
          fail(
            `${s.file}:${s.line}`,
            `"${a.phrase}" is a word to avoid for ${a.term.plain} (docs/glossary.yaml): "${s.text.trim().slice(0, 90)}"`,
          );
    for (const g of guides)
      for (const text of guideWords(g))
        for (const a of avoid)
          if (hasPhrase(text, a.phrase))
            fail(
              `app/guides (${g.id})`,
              `"${a.phrase}" is a word to avoid for ${a.term.plain} (docs/glossary.yaml).`,
            );
  }

  // 6. The glossary: every Labels word is a term, once, and every place a term appears exists.
  for (const key of TERM_KEYS) {
    const holders = terms.filter((t) => t.variable?.key === key);
    if (holders.length === 0)
      fail("docs/glossary.yaml", `The Labels word ${key} (app/config/labels.ts) has no term.`);
    if (holders.length > 1)
      fail("docs/glossary.yaml", `The Labels word ${key} is the variable of more than one term.`);
  }
  for (const t of terms)
    for (const place of t.appears) {
      const ok = place.startsWith("/")
        ? routes.some((r) => matchesRoute(place, r.path))
        : existsSync(join(root, fileOf(place)));
      if (!ok) fail("docs/glossary.yaml", `${t.id} appears at ${place}, which is not a page or a file.`);
    }

  // 7. Nothing from the Integrations package in anything public.
  for (const f of features.filter((x) => x.integrations))
    for (const level of LEVELS)
      for (const p of pagesOf(f, level)) {
        const out = p.published.filter((o) => o === "website" || o === "in-app");
        if (out.length)
          fail(
            `${where(f)} (${LEVEL_NAMES[level]})`,
            `${pageTarget(p)} is in the Integrations package, so it cannot be published to ${out.join(" or ")} until the package is released.`,
          );
      }
  const hiddenPages = new Set(
    features
      .filter((f) => f.integrations)
      .flatMap((f) => LEVELS.flatMap((l) => pagesOf(f, l)))
      .map((p) => keyOf(p)),
  );
  const plan = planSite(root, features, guides, { includeIntegrations: false });
  for (const p of plan) {
    const key =
      "guide" in p.source ? `guide:${p.source.guide}` : "doc" in p.source ? `doc:${p.source.doc}` : "api";
    if (key === "api" || hiddenPages.has(key))
      fail(
        `docs/map/${p.feature}.yaml`,
        `The public help site would hold ${key}, which is in the Integrations package.`,
      );
  }
  try {
    const { files } = buildSite(root, plan, guides, terms, {
      version: input.version,
      includeIntegrations: false,
    });
    const hiddenWords = terms.filter((t) => t.integrations).flatMap(revealingWords);
    for (const [path, html] of files) {
      const text = html.replace(/<[^>]+>/g, " ");
      for (const w of hiddenWords)
        if (hasPhrase(text, w))
          fail(`help site: ${path}`, `The public help site would say "${w}", from the Integrations package.`);
    }
  } catch (e) {
    fail("help site", `The public help site could not be built: ${(e as Error).message}`);
  }

  // Reported: every known gap, and code changed with none of its pages touched.
  const gaps: Gap[] = [];
  for (const f of features) {
    for (const level of LEVELS) {
      const l = f.levels[level];
      if (l !== "not-applicable" && l.gap) gaps.push({ feature: f.id, level, note: l.gap });
    }
    for (const s of f.screens)
      if (s.gap) gaps.push({ feature: f.id, level: "screen", note: `${s.path}: ${s.gap}` });
  }
  const untouched: Untouched[] = [];
  const changed = input.changed;
  if (changed) {
    const guideFiles = guideFilesById(root);
    for (const f of features) {
      const code = changed.filter((c) => f.code.some((g) => matchesGlob(c, g)));
      if (!code.length) continue;
      const pageFiles = LEVELS.flatMap((l) => pagesOf(f, l)).flatMap((p) => filesOfPage(p, guideFiles));
      if (!pageFiles.some((p) => changed.includes(p))) untouched.push({ feature: f.id, files: code });
    }
  } else notes.push("Changed code was not compared: there is no earlier commit to compare with.");

  // 8. The roadmap, when it is here: every built item belongs to exactly one feature, and every number is an item.
  let roadmap: RoadmapLink[] | null = null;
  if (input.roadmapDir) {
    const loaded = loadRoadmap(input.roadmapDir);
    failures.push(...loaded.problems);
    notes.push(...loaded.notes);
    const ids = new Set(loaded.items.map((i) => i.id));
    for (const f of features)
      for (const id of f.roadmap)
        if (!ids.has(id)) fail(where(f), `roadmap: ${id} is not an item on the roadmap.`);
    roadmap = loaded.items.map((item) => {
      const owners = features.filter((f) => f.roadmap.includes(item.id)).map((f) => f.id);
      const at = `roadmap item ${item.id} (${ROADMAP_STATUS_WORDS[item.status].toLowerCase()})`;
      if (owners.length > 1)
        fail(at, `It is in the roadmap list of ${owners.join(" and ")}: list it in one feature only.`);
      else if (owners.length === 0 && isBuilt(item.status))
        fail(
          at,
          `It is built but belongs to no feature: add ${item.id} to the roadmap list of the feature that covers it, or add the feature. "${short(item.text)}"`,
        );
      return { item, feature: owners[0] ?? null };
    });
  } else
    notes.push(
      "Roadmap links were not checked: the roadmap's folder is not on this computer (set KANATI_ROADMAP_DIR).",
    );

  return { failures, gaps, untouched, notes, features, terms, roadmap };
}

const short = (text: string, n = 90) => (text.length > n ? `${text.slice(0, n - 1).trimEnd()}…` : text);

const keyOf = (p: Page) =>
  "guide" in p ? `guide:${p.guide}` : "doc" in p ? `doc:${fileOf(p.doc)}` : `${pageKind(p)}:${pageTarget(p)}`;

/** Which file in app/guides holds each guide. */
function guideFilesById(root: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const file of globSync("app/guides/*.ts", { cwd: root }))
    for (const m of readFileSync(join(root, file), "utf8").matchAll(
      /id:\s*"([A-Z]{3}-[A-Z]{3}-[A-Z]{2}-\d{2})"/g,
    ))
      if (m[1]) out.set(m[1], file);
  return out;
}

/** The repository files a page lives in, for telling whether a change touched it. */
function filesOfPage(p: Page, guideFiles: Map<string, string>): string[] {
  if ("guide" in p) return [guideFiles.get(p.guide) ?? []].flat();
  if ("doc" in p) return [fileOf(p.doc)];
  if ("api" in p) return ["docs/api/openapi.yaml"];
  if ("tests" in p) return ["the test plan"];
  return [];
}

/** The report as text, for the terminal. */
export function formatReport(r: DocsReport): string {
  const lines: string[] = [];
  const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  lines.push(
    `Documentation map: ${count(r.features.length, "feature")}, ${count(r.terms.length, "glossary term")}.`,
  );
  if (r.gaps.length) {
    lines.push("", `Known gaps (${r.gaps.length}), reported, not failing:`);
    for (const level of [...LEVELS, "screen" as const]) {
      const here = r.gaps.filter((g) => g.level === level);
      if (!here.length) continue;
      lines.push(
        `  ${level === "screen" ? "Screens without a guide" : LEVEL_NAMES[level]} (${here.length}):`,
      );
      for (const g of here) lines.push(`    ${g.feature}: ${g.note}`);
    }
  }
  if (r.untouched.length) {
    lines.push("", "Code changed with none of its feature's pages touched (reported, not failing):");
    for (const u of r.untouched)
      lines.push(
        `  ${u.feature}: ${u.files.slice(0, 5).join(", ")}${u.files.length > 5 ? ` and ${u.files.length - 5} more` : ""}`,
      );
  }
  if (r.roadmap) {
    const by = (s: RoadmapItem["status"]) => r.roadmap?.filter((l) => l.item.status === s).length ?? 0;
    const built = r.roadmap.filter((l) => isBuilt(l.item.status));
    lines.push(
      "",
      `Roadmap: ${count(r.roadmap.length, "item")}; ${built.length} built (${by("done")} done, ${by("part")} part built), ${built.filter((l) => l.feature).length} of them linked to a feature.`,
    );
    const unbuilt = r.roadmap.filter((l) => !isBuilt(l.item.status));
    if (unbuilt.length) {
      lines.push(`Roadmap items not built yet (${unbuilt.length}), reported, not failing:`);
      for (const l of unbuilt)
        lines.push(
          `  ${l.item.id} ${ROADMAP_STATUS_WORDS[l.item.status].toLowerCase()}${l.feature ? ` (${l.feature})` : ""}: ${short(l.item.text, 80)}`,
        );
    }
  }
  for (const n of r.notes) lines.push("", n);
  if (r.failures.length) {
    lines.push("", `Failed (${r.failures.length}):`);
    for (const f of r.failures) lines.push(`  ${f.where}: ${f.message}`);
  } else lines.push("", "Passed.");
  return lines.join("\n");
}

/** Public outputs a feature's pages go to; used by the map page. */
export const publicOutputsOf = (f: Feature) => [
  ...new Set(
    LEVELS.flatMap((l) => pagesOf(f, l)).flatMap((p) =>
      p.published.filter((o) => PUBLIC_OUTPUTS.includes(o)),
    ),
  ),
];
