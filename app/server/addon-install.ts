/**
 * Adding a published add-on to an installed site, for the guided update (decision 28, docs/features/
 * published-add-ons.md; `npm run update:site -- add <id>`). It reads the list of published add-ons, checks the
 * maker's seal on the list and on the add-on's package, and only then puts the add-on in the site's add-ons
 * folder, exactly as sealed. A changed copy is refused before anything is written. The update that follows builds
 * it into the site with the site's own checks.
 *
 * Kept apart from scripts/update-site.ts so it can be tested without a site. Its imports from the product have no
 * imports of the site's own, and are named with their endings, so the script can load them directly.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { checkDescription } from "../config/addons.ts";
import {
  type AddonListSource,
  entryProblem,
  LARGEST_PACKAGE,
  openPackage,
  type PublishedAddon,
  packageText,
  packageUrl,
  verifyAddonList,
} from "./addon-list.ts";
import { ADDONS_DIR } from "./update-checks.ts";

/** A plain reason the add-on was not added. Nothing has been written when one is thrown. */
export class NotAdded extends Error {}

/** Where the earlier version of an add-on that is replaced is kept, until the update that follows has passed. */
export const KEPT_DIR = ".kanati-addons-before";

async function download(url: string, most: number, fetcher: typeof fetch): Promise<Uint8Array | null> {
  try {
    const res = await fetcher(url, { redirect: "manual", signal: AbortSignal.timeout(20_000) });
    if (!res.ok) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    return bytes.length > most ? null : bytes;
  } catch {
    return null;
  }
}

/** The folder in the add-ons folder that holds the add-on with this id, if there is one. */
function folderHolding(dir: string, id: string): string | null {
  if (!existsSync(dir)) return null;
  for (const d of readdirSync(dir, { withFileTypes: true })) {
    if (!d.isDirectory() || d.name.startsWith(".")) continue;
    try {
      const json = JSON.parse(readFileSync(join(dir, d.name, "addon.json"), "utf8")) as { id?: unknown };
      if (json.id === id) return d.name;
    } catch {
      // A folder without a readable description file holds no add-on.
    }
  }
  return null;
}

export type Added = {
  entry: PublishedAddon;
  /** The folder in the add-ons folder it is now in. */
  folder: string;
  /** The version it replaced, when an earlier one was there, and where that earlier one is kept. */
  replaced: { version: string; keptIn: string } | null;
};

/**
 * Downloads, checks and adds a published add-on with code. Refuses (NotAdded) a list without the maker's seal, an
 * add-on not on it or withdrawn from it, a skin (added on the site's Catalogue tab instead), one that does not work
 * with the version the site will run, a package that does not match its seal, and a folder already holding a
 * different add-on.
 */
export async function addPublishedAddon(options: {
  id: string;
  source: AddonListSource;
  /** The version the site will run once updated. */
  siteVersion: string;
  cwd?: string;
  fetcher?: typeof fetch;
  now?: Date;
}): Promise<Added> {
  const cwd = resolve(options.cwd ?? ".");
  const fetcher = options.fetcher ?? fetch;
  const listBytes = await download(options.source.url, 4 * 1024 * 1024, fetcher);
  if (!listBytes) throw new NotAdded("The list of published add-ons could not be read. Nothing was added.");
  let json: unknown = null;
  try {
    json = JSON.parse(new TextDecoder().decode(listBytes));
  } catch {
    json = null;
  }
  const list = await verifyAddonList(json, options.source.publicKey);
  if (!list)
    throw new NotAdded("The list of published add-ons did not carry Kanati's seal. Nothing was added.");
  const withdrawn = list.withdrawn.find((w) => w.id === options.id);
  if (withdrawn) throw new NotAdded(`${withdrawn.name} has been withdrawn: ${withdrawn.reason}`);
  const entry = list.addons.find((e) => e.id === options.id);
  if (!entry) throw new NotAdded(`${options.id} is not on the list of published add-ons.`);
  if (entry.kind === "skin")
    throw new NotAdded(
      `${entry.name} is a skin. A skin needs no update: add it on the site, in Settings, Add-ons, Catalogue.`,
    );
  const problem = entryProblem(entry, options.siteVersion);
  if (problem) throw new NotAdded(`${entry.name} can't be added. ${problem}`);

  const bytes = await download(packageUrl(options.source.url, entry.package.file), LARGEST_PACKAGE, fetcher);
  if (!bytes) throw new NotAdded(`${entry.name}'s package could not be downloaded. Nothing was added.`);
  const pkg = await openPackage(bytes, entry, options.source.publicKey);
  if (!pkg)
    throw new NotAdded(
      `The copy of ${entry.name} downloaded does not match Kanati's seal, so it may have been changed. Nothing was added.`,
    );
  const text = packageText(pkg, "addon.json");
  let described: unknown = null;
  try {
    described = text ? JSON.parse(text) : null;
  } catch {
    described = null;
  }
  const checked = checkDescription(described);
  if (!checked.ok || checked.value.id !== entry.id || checked.value.version !== entry.version)
    throw new NotAdded(`${entry.name}'s package does not hold the add-on the list names. Nothing was added.`);

  const dir = join(cwd, ADDONS_DIR);
  const [author, name] = entry.id.split("/") as [string, string];
  const existing = folderHolding(dir, entry.id);
  const folder = existing ?? `${author}--${name}`;
  const target = join(dir, folder);
  if (!existing && existsSync(target))
    throw new NotAdded(
      `The add-ons folder already has a folder called ${folder} holding something else. Nothing was added.`,
    );

  // Written to a folder of its own first, then put in place, so a failure part-way leaves nothing half-added.
  const incoming = join(dir, `.incoming-${folder}`);
  rmSync(incoming, { recursive: true, force: true });
  for (const f of pkg.files) {
    const path = resolve(incoming, f.path);
    if (relative(incoming, path).startsWith("..")) throw new NotAdded("The package names a file outside it.");
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, f.bytes);
  }
  let replaced: Added["replaced"] = null;
  if (existing) {
    let version = "unknown";
    try {
      version = String(
        (JSON.parse(readFileSync(join(target, "addon.json"), "utf8")) as { version?: unknown }).version,
      );
    } catch {}
    const stamp = (options.now ?? new Date()).toISOString().slice(0, 16).replace(/[:T]/g, "-");
    const keptIn = join(KEPT_DIR, `${folder}-${version}-${stamp}`);
    mkdirSync(join(cwd, KEPT_DIR), { recursive: true });
    renameSync(target, join(cwd, keptIn));
    replaced = { version, keptIn };
  }
  renameSync(incoming, target);
  return { entry, folder, replaced };
}
