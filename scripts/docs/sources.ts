import { existsSync, globSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { parse } from "yaml";
import { type Feature, featureSchema, glossarySchema, type Term } from "./model.ts";

/**
 * Reading what the documentation checks and generators work from: the map, the glossary, the route table, screen
 * text, the API description, the test plan and the website's pages. Everything is read from a repository root,
 * so the tests can point it at a small made-up repository (tests/fixtures/docs).
 */

export type Problem = { where: string; message: string };

/** What a guide is, as far as the documentation needs (app/config/guides.ts has the full format). */
export type GuideLite = {
  id: string;
  title: string;
  reader: string;
  area: string;
  kind: string;
  summary: string;
  paragraphs: string[];
  steps: { say: string; shot?: string }[];
  /** A guide of the Integrations package (app/integrations/guides.ts): never public until it is released. */
  integrations?: boolean;
};

const read = (root: string, path: string) => readFileSync(join(root, path), "utf8");

const issues = (where: string, error: { issues: { path: PropertyKey[]; message: string }[] }): Problem[] =>
  error.issues.map((i) => ({ where, message: `${i.path.map(String).join(".") || "file"}: ${i.message}` }));

/** Every feature's map file, checked against the format; a file whose name is not its id is a problem. */
export function loadMap(root: string): { features: Feature[]; problems: Problem[] } {
  const dir = join(root, "docs/map");
  const features: Feature[] = [];
  const problems: Problem[] = [];
  if (!existsSync(dir)) return { features, problems: [{ where: "docs/map", message: "There is no map." }] };
  for (const name of readdirSync(dir).sort()) {
    if (!name.endsWith(".yaml")) continue;
    const where = `docs/map/${name}`;
    let raw: unknown;
    try {
      raw = parse(read(root, where));
    } catch (e) {
      problems.push({ where, message: `Not readable as YAML: ${(e as Error).message.split("\n")[0]}` });
      continue;
    }
    const got = featureSchema.safeParse(raw);
    if (!got.success) {
      problems.push(...issues(where, got.error));
      continue;
    }
    if (got.data.id !== basename(name, ".yaml"))
      problems.push({ where, message: `The file is named after its id: ${got.data.id}.yaml.` });
    if (features.some((f) => f.id === got.data.id))
      problems.push({ where, message: `Another map file has the id ${got.data.id}.` });
    features.push(got.data);
  }
  return { features, problems };
}

export function loadGlossary(root: string): { terms: Term[]; problems: Problem[] } {
  const where = "docs/glossary.yaml";
  if (!existsSync(join(root, where)))
    return { terms: [], problems: [{ where, message: "There is no glossary." }] };
  let raw: unknown;
  try {
    raw = parse(read(root, where));
  } catch (e) {
    return {
      terms: [],
      problems: [{ where, message: `Not readable as YAML: ${(e as Error).message.split("\n")[0]}` }],
    };
  }
  const got = glossarySchema.safeParse(raw);
  if (!got.success) return { terms: [], problems: issues(where, got.error) };
  const problems: Problem[] = [];
  const seen = new Set<string>();
  for (const t of got.data.terms) {
    if (seen.has(t.id)) problems.push({ where, message: `Two terms have the id ${t.id}.` });
    seen.add(t.id);
  }
  return { terms: got.data.terms, problems };
}

/** One route in the site's route table: its address pattern and its file. */
export type RouteEntry = { path: string; file: string };

/**
 * The route table (app/routes.ts), read as text: each `route(path, file)` and `index(file)` with the prefixes
 * around it, and a route's own children (`route(path, file, [...])`, a page that opens over its parent) under its
 * path. Layouts add nothing to an address.
 */
export function routeTable(root: string): RouteEntry[] {
  const text = read(root, "app/routes.ts");
  const out: RouteEntry[] = [];
  const stack: (string | null)[] = [];
  let pending: string | null = null;
  const token =
    /prefix\(\s*"([^"]*)"|index\(\s*"([^"]+)"|route\(\s*"([^"]*)"\s*,\s*"([^"]+)"(?:\s*,\s*\{[^}]*\})?(\s*,\s*\[)?|\[|\]|\/\/[^\n]*/g;
  for (const m of text.matchAll(token)) {
    const [t, pre, indexFile, routePath, routeFile, children] = m;
    if (t.startsWith("//")) continue;
    if (pre !== undefined) pending = pre;
    else if (t === "[") {
      stack.push(pending);
      pending = null;
    } else if (t === "]") stack.pop();
    else {
      const parts = [...stack.filter((s): s is string => Boolean(s)), ...(routePath ? [routePath] : [])];
      out.push({ path: `/${parts.join("/")}`, file: `app/${indexFile ?? routeFile}` });
      // Its children's addresses start with its own.
      if (children) stack.push(routePath ?? null);
    }
  }
  return out;
}

/** True when an address matches a route pattern (`:name` and an optional `:name?` match one part, `*` the rest). */
export function matchesRoute(address: string, pattern: string): boolean {
  const a = (address.split("?")[0] ?? "").split("/").filter(Boolean);
  const p = pattern.split("/").filter(Boolean);
  for (const [i, part] of p.entries()) {
    if (part === "*") return true;
    if (part.endsWith("?") && part.startsWith(":")) {
      if (i === p.length - 1) return a.length === i || a.length === i + 1;
      continue;
    }
    if (a[i] === undefined) return false;
    if (!part.startsWith(":") && part !== a[i]) return false;
  }
  return a.length === p.length;
}

/** The administration pages: the route table's page files (not data or file addresses) under /admin. */
export const adminScreens = (routes: RouteEntry[]) =>
  routes.filter((r) => (r.path === "/admin" || r.path.startsWith("/admin/")) && r.file.endsWith(".tsx"));

/** The guides a route file's `handle` names for its screen (app/lib/frame.ts), read from its text. */
export function handleGuides(root: string, file: string): string[] {
  if (!existsSync(join(root, file))) return [];
  const text = read(root, file);
  const handle = text.match(/export const handle\b[\s\S]*?\};\s*$/m)?.[0] ?? "";
  const list = handle.match(/\bguides:\s*\[([^\]]*)\]/)?.[1] ?? "";
  return [...list.matchAll(/"([^"]+)"/g)].map((m) => m[1] ?? "");
}

/** Every operationId and webhook event named in the API description. */
export function apiNames(root: string): Set<string> {
  const where = "docs/api/openapi.yaml";
  const out = new Set<string>();
  if (!existsSync(join(root, where))) return out;
  const api = parse(read(root, where)) as {
    paths?: Record<string, Record<string, { operationId?: string }>>;
    webhooks?: Record<string, Record<string, { operationId?: string }>>;
  };
  for (const group of [api.paths ?? {}, api.webhooks ?? {}])
    for (const [name, ops] of Object.entries(group)) {
      if (group === api.webhooks) out.add(name);
      for (const op of Object.values(ops ?? {}))
        if (op && typeof op === "object" && op.operationId) out.add(op.operationId);
    }
  return out;
}

/** The test plan's section letters. */
export function testSections(root: string): Set<string> {
  const where = "the test plan";
  if (!existsSync(join(root, where))) return new Set();
  const found = new Set([...read(root, where).matchAll(/^## ([A-Z]{1,2})\. /gm)].map((m) => m[1] ?? ""));
  // The security and accessibility sections (LA to LG, WA to WC) have their entries in documents of their own beside
  // the test plan: a section is there when one of its tests is.
  for (const name of readdirSync(join(root, "docs/testing")))
    if (name.endsWith(".md") && name !== "test-plan.md")
      for (const m of read(root, `docs/testing/${name}`).matchAll(/^\| ?([A-Z]{1,2})\d+ \|/gm))
        found.add(m[1] ?? "");
  return found;
}

/** A heading's link name, as GitHub makes it: lower case, punctuation dropped, spaces as hyphens. */
export const slug = (heading: string) =>
  heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");

/** The link names of a Markdown file's headings. */
export function headingSlugs(root: string, file: string): Set<string> {
  return new Set(
    [...read(root, file).matchAll(/^#{1,6} (.+)$/gm)].map((m) => slug((m[1] ?? "").replace(/[`*]/g, ""))),
  );
}

/** Where the website's pages are, when this computer has them: KANATI_WEBSITE_DIR (set in folders.local), and nowhere else. */
export function websiteDir(env = process.env): string | null {
  const dir = env.KANATI_WEBSITE_DIR;
  return dir && existsSync(dir) ? dir : null;
}

export const websitePageExists = (dir: string, path: string) =>
  existsSync(join(dir, path, "index.html")) || existsSync(join(dir, `${path.replace(/\/$/, "")}.html`));

/** One piece of text a person sees on screen, and where it is. */
export type ScreenText = { file: string; line: number; text: string };

/** The files that hold screen text: pages and their parts. */
export const SCREEN_FILES = ["app/routes/**/*.tsx", "app/components/**/*.tsx", "app/integrations/**/*.tsx"];

/**
 * The words in a screen file: its string literals and the text between JSX tags, without imports, class names,
 * test hooks or code inside `${}`. Comments are left out.
 */
export function screenText(root: string, files = SCREEN_FILES): ScreenText[] {
  const out: ScreenText[] = [];
  for (const file of files.flatMap((g) => globSync(g, { cwd: root })).sort()) {
    const lines = read(root, file).split("\n");
    lines.forEach((raw, i) => {
      const line = raw
        .replace(/^\s*(import|export \* from)\b.*$/, "")
        .replace(/\/\/.*$/, "")
        .replace(/\/\*.*?\*\//g, "")
        .replace(/\{\/\*.*?\*\/\}/g, "")
        .replace(
          /\b(className|class|href|to|src|id|key|name|type|role|data-[\w-]+|aria-[\w-]+)=("[^"]*"|\{`[^`]*`\})/g,
          "",
        );
      if (/^\s*\*/.test(line)) return;
      const found: string[] = [];
      for (const m of line.matchAll(/"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|`([^`]*)`/g))
        found.push((m[1] ?? m[2] ?? m[3] ?? "").replace(/\$\{[^}]*\}/g, " "));
      for (const m of line.matchAll(/>([^<>{}]+)</g)) found.push(m[1] ?? "");
      const jsxLine = line.trim();
      if (/^[A-Za-z][^=;(){}<>]*[.,:]?$/.test(jsxLine) && !/^(return|const|let|if|else|case)\b/.test(jsxLine))
        found.push(jsxLine);
      for (const text of found) if (/[a-z]{2}/i.test(text)) out.push({ file, line: i + 1, text });
    });
  }
  return out;
}

/** Every piece of a guide a reader sees: its title, summary, paragraphs and steps. */
export const guideWords = (g: GuideLite) => [
  g.title,
  g.summary,
  ...g.paragraphs,
  ...g.steps.map((s) => s.say),
];

/** A phrase found as whole words, ignoring case. */
export function hasPhrase(text: string, phrase: string): boolean {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, "iu").test(text);
}
