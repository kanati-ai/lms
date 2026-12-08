/**
 * Builds a site's add-ons into it (decision 27, docs/features/add-ons.md). A site's add-ons live in a folder beside
 * the product, one folder each with its description file, addon.json, and its code. This plugin for the build
 * makes them one generated module for the server ("virtual:kanati-addons/server") and one for the screens
 * ("virtual:kanati-addons/screens"), for the Node.js build and the Cloudflare build alike. Nothing is fetched
 * while the site runs.
 *
 * Every description file is checked as the site is built; a faulty one stops the build, naming the field. An
 * add-on's code may import its own files, packages and the product's add-on interface only: an import of any
 * other file of the product's stops the build too.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import type { Plugin } from "vite";
import { type AddonDescription, checkDescription } from "../app/config/addons.ts";

export const SERVER_MODULE = "virtual:kanati-addons/server";
export const SCREENS_MODULE = "virtual:kanati-addons/screens";

/** What an add-on imports the product's interface as, and the file each name stands for. */
export const INTERFACE = {
  "kanati-lms/add-on": "app/config/addon-interface.ts",
  "kanati-lms/screens": "app/components/kanati.tsx",
} as const;

/** Packages an add-on never imports: it reaches the site's data through the interface it is handed. */
const REFUSED_PACKAGES =
  /^(node:|cloudflare:|pg($|\/)|drizzle-orm($|\/)|better-auth($|\/)|fs$|child_process$)/;

export type FoundAddon = {
  folder: string;
  description: AddonDescription;
  /** Full paths of its entry file and, when it has one, its screens file. */
  entry: string;
  screens: string | null;
};

export class AddonFault extends Error {}

/** Where a site's add-ons are: the folder given, or KANATI_ADDONS_DIR, or `addons` beside the product. */
export function addonsDir(root: string, dir?: string): string {
  return resolve(root, dir || process.env.KANATI_ADDONS_DIR || "addons");
}

/**
 * Reads and checks every add-on in the folder. A folder with no addon.json is not an add-on and is passed over, so
 * the folder can hold notes. Throws an AddonFault naming the file and the field for anything else that is wrong.
 */
export function readAddons(dir: string): FoundAddon[] {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return [];
  const found: FoundAddon[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    const folder = join(dir, entry.name);
    const file = join(folder, "addon.json");
    if (!existsSync(file)) continue;
    const fault = (field: string, message: string) =>
      new AddonFault(`The add-on in ${entry.name} cannot be built in. addon.json, ${field}: ${message}`);
    let json: unknown;
    try {
      json = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      throw fault("(the file)", "It is not valid JSON.");
    }
    const checked = checkDescription(json);
    if (!checked.ok) {
      const first = checked.errors[0] as { field: string; message: string };
      throw fault(first.field, first.message);
    }
    const d = checked.value;
    if (d.kind !== "add-on")
      throw fault("kind", "A skin holds no code, so it is not built in. Add it on the Skins tab of Add-ons.");
    const inside = (field: "entry" | "screens", path: string) => {
      const full = resolve(folder, path);
      if (relative(folder, full).startsWith("..") || isAbsolute(relative(folder, full)))
        throw fault(field, "Give a file inside the add-on's own folder.");
      if (!existsSync(full)) throw fault(field, `There is no file ${path} in its folder.`);
      return full;
    };
    const twin = found.find((f) => f.description.id === d.id);
    if (twin) throw fault("id", `The add-on in ${twin.folder} has the same id, ${d.id}.`);
    found.push({
      folder: entry.name,
      description: d,
      entry: inside("entry", d.entry),
      screens: d.screens ? inside("screens", d.screens) : null,
    });
  }
  return found;
}

const q = (path: string) => JSON.stringify(path.split(sep).join("/"));

/** The generated server module: each add-on's description and its entry file's default export. */
export function serverModule(addons: readonly FoundAddon[]): string {
  return [
    ...addons.map((a, i) => `import server${i} from ${q(a.entry)};`),
    "export const addons = [",
    ...addons.map(
      (a, i) =>
        `  { folder: ${JSON.stringify(a.folder)}, description: ${JSON.stringify(a.description)}, server: server${i} },`,
    ),
    "];",
    "",
  ].join("\n");
}

/** The generated screens module: each add-on's screens file's default export, by the add-on's id. */
export function screensModule(addons: readonly FoundAddon[]): string {
  const withScreens = addons.filter((a) => a.screens);
  return [
    ...withScreens.map((a, i) => `import screens${i} from ${q(a.screens as string)};`),
    "export const screens = {",
    ...withScreens.map((a, i) => `  ${JSON.stringify(a.description.id)}: screens${i},`),
    "};",
    "",
  ].join("\n");
}

const under = (file: string, dir: string) => {
  const rel = relative(dir, file);
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
};

/**
 * Why a file of an add-on's may not import what it asks for, or null when it may. `resolved` is the full path the
 * import leads to, when it leads to a file.
 */
export function importProblem(
  source: string,
  resolved: string | null,
  at: { root: string; dir: string; importer: string },
): string | null {
  if (source in INTERFACE) return null;
  if (REFUSED_PACKAGES.test(source))
    return `${source} is not for add-ons: an add-on reaches the site through the interface it is handed.`;
  if (!resolved) return null;
  const file = resolved.split("?")[0] as string;
  if (!isAbsolute(file) || under(file, at.dir) || file.includes(`${sep}node_modules${sep}`)) return null;
  if (under(file, at.root))
    return `${relative(at.root, file)} is one of the product's own files. An add-on may import only ${Object.keys(INTERFACE).join(" and ")}.`;
  return null;
}

export function kanatiAddons(options: { dir?: string } = {}): Plugin {
  let root = process.cwd();
  let dir = addonsDir(root, options.dir);
  const virtual = (id: string) => `\0${id}`;
  return {
    name: "kanati-addons",
    enforce: "pre",
    config(config) {
      root = resolve(config.root ?? process.cwd());
      dir = addonsDir(root, options.dir);
      // An add-ons folder kept outside the product's own folder can still be served while developing.
      return under(dir, root) ? undefined : { server: { fs: { allow: [root, dir] } } };
    },
    async resolveId(source, importer, resolveOptions) {
      if (source === SERVER_MODULE || source === SCREENS_MODULE) return virtual(source);
      if (source in INTERFACE) return join(root, INTERFACE[source as keyof typeof INTERFACE]);
      const from = importer?.split("?")[0];
      if (!from || !isAbsolute(from) || !under(from, dir)) return null;
      const resolved = await this.resolve(source, importer, { ...resolveOptions, skipSelf: true });
      const problem = importProblem(source, resolved?.id ?? null, { root, dir, importer: from });
      if (problem) this.error(`The add-on file ${relative(dir, from)} cannot be built in. ${problem}`);
      return resolved;
    },
    load(id) {
      if (id !== virtual(SERVER_MODULE) && id !== virtual(SCREENS_MODULE)) return null;
      let addons: FoundAddon[];
      try {
        addons = readAddons(dir);
      } catch (error) {
        this.error(error instanceof AddonFault ? error.message : String(error));
      }
      for (const a of addons) this.addWatchFile(join(dir, a.folder, "addon.json"));
      return id === virtual(SERVER_MODULE) ? serverModule(addons) : screensModule(addons);
    },
  };
}
