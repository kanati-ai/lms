/**
 * Published add-ons on a site (decision 28, docs/features/published-add-ons.md): the site reads the signed list of
 * add-ons and skins Kanati has published, once a day with its check for new versions or when a person presses Check
 * now, and keeps the checked list in its own state. The Catalogue tab reads only what is kept, so opening it never
 * fetches anything. A published skin can be added at once; an add-on with code is added with a guided update. An
 * add-on or skin on the site that has been withdrawn is put in front of its administrators.
 */
import { eq, sql } from "drizzle-orm";
import type { CatalogueKind } from "~/config/addon-kinds";
import { placeLabels } from "~/config/addons";
import { checkSkinFile, MOST_CUSTOM_SKINS } from "~/config/skins";
import { type Actor, applyChange, loadSettings } from "~/config/store.server";
import { compareVersions } from "~/config/versions";
import { siteState } from "~/db/schema";
import {
  type AddonList,
  type AddonListSource,
  type CommunityAddon,
  entryProblem,
  KANATI_ADDON_LIST,
  LARGEST_PACKAGE,
  openPackage,
  type PublishedAddon,
  packageText,
  packageUrl,
  verifyAddonList,
  type WithdrawnAddon,
} from "~/server/addon-list";
import type { Database } from "~/server/db";
import { isPublishedAddonKey, type Storage } from "~/server/storage/types";
import { builtAddons } from "./built.server";
import { PRODUCT_VERSION } from "./run.server";

const DAY = 24 * 60 * 60 * 1000;
const STATE = "addons.published";
/** A list of every add-on there could reasonably be is well under this. */
const LARGEST_LIST = 4 * 1024 * 1024;

// Where the list is read from: the same for the site and the guided update (app/server/addon-list.ts).
export { type AddonListSource, addonListSource, KANATI_ADDON_LIST } from "~/server/addon-list";

/** Whether this site serves a list of published add-ons from its own file storage (ADDON_LIST_SERVE=on). */
export const servesAddonList = (value: string | undefined) => value?.trim().toLowerCase() === "on";

// ---- Reading the list ----

/** What the last check found. */
export interface PublishedCheck {
  checkedAt: string;
  /** The list the site last read from `url` with a good seal, or null if it has never read one. */
  list: AddonList | null;
  /** Why the last check failed, in words, or null. */
  problem: string | null;
  url: string;
  test: boolean;
}

async function write(db: Database, value: PublishedCheck) {
  await db
    .insert(siteState)
    .values({ key: STATE, value })
    .onConflictDoUpdate({ target: siteState.key, set: { value, updatedAt: sql`now()` } });
}

export async function publishedCheck(db: Database): Promise<PublishedCheck | null> {
  const [row] = await db
    .select({ value: siteState.value })
    .from(siteState)
    .where(eq(siteState.key, STATE))
    .limit(1);
  return (row?.value as PublishedCheck) ?? null;
}

/** Reads a body, refusing one bigger than `most` bytes. */
async function bodyOf(res: Response, most: number): Promise<Uint8Array | null> {
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > most) return null;
  const bytes = new Uint8Array(await res.arrayBuffer());
  return bytes.length > most ? null : bytes;
}

/**
 * Reads the list of published add-ons, if the site checks for new versions and has not read it in the last day.
 * The same switch and the same day as the check for new versions (docs/features/updates.md); a person pressing Check
 * now reads it at once. The request carries nothing about the site. A list without the maker's seal, or one that
 * cannot be read, is not used: the reason is kept, with the list found last time.
 */
export async function checkPublishedAddons(
  db: Database,
  options: {
    source?: AddonListSource;
    siteName?: string;
    now?: Date;
    fetcher?: typeof fetch;
    manual?: boolean;
  } = {},
): Promise<PublishedCheck | null> {
  const source = options.source ?? KANATI_ADDON_LIST;
  const now = options.now ?? new Date();
  const settings = await loadSettings(db, options.siteName);
  if (!settings.site.updateCheck && !options.manual) return null;
  const before = await publishedCheck(db);
  const sameSource = before?.url === source.url;
  if (!options.manual && before && sameSource && now.getTime() - new Date(before.checkedAt).getTime() < DAY)
    return before;
  const fetcher = options.fetcher ?? source.fetcher ?? fetch;
  const kept = sameSource ? (before?.list ?? null) : null;
  let found: PublishedCheck;
  try {
    const res = await fetcher(source.url, {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error("The list of published add-ons could not be read just now.");
    const body = await bodyOf(res, LARGEST_LIST);
    if (!body) throw new Error("The list of published add-ons is too big to be one.");
    let json: unknown = null;
    try {
      json = JSON.parse(new TextDecoder().decode(body));
    } catch {
      json = null;
    }
    const list = await verifyAddonList(json, source.publicKey);
    found = list
      ? { checkedAt: now.toISOString(), list, problem: null, url: source.url, test: source.test }
      : {
          checkedAt: now.toISOString(),
          list: kept,
          problem: "The list of published add-ons did not carry the maker's seal.",
          url: source.url,
          test: source.test,
        };
  } catch (e) {
    found = {
      checkedAt: now.toISOString(),
      list: kept,
      problem:
        e instanceof Error && /could not be read|too big/.test(e.message)
          ? e.message
          : "The list of published add-ons could not be reached.",
      url: source.url,
      test: source.test,
    };
  }
  await write(db, found);
  return found;
}

// ---- What the Catalogue tab shows ----

export { CATALOGUE_KINDS, type CatalogueKind } from "~/config/addon-kinds";

/** Which kinds an entry counts as: a skin is a skin; an add-on by the places it adds to and whether it sends. */
export function kindsOf(e: Pick<PublishedAddon, "kind" | "adds" | "sends">): CatalogueKind[] {
  if (e.kind === "skin") return ["skin"];
  const places = new Set(e.adds.map((a) => a.place));
  const kinds: CatalogueKind[] = [];
  if (places.has("course.block") || places.has("course.look")) kinds.push("block");
  if (places.has("report") || places.has("dashboard.panel")) kinds.push("report");
  if (e.sends.length > 0) kinds.push("connect");
  if (places.has("page.learner") || places.has("record.action")) kinds.push("learner");
  return kinds;
}

/** Where a published add-on or skin stands on this site. */
export type OnSite =
  | { state: "no" }
  | { state: "same" }
  /** An older version is on the site; `version` is the one there. */
  | { state: "older"; version: string }
  /** A newer version is on the site than the list has. */
  | { state: "newer"; version: string };

export type CatalogueEntry = {
  entry: PublishedAddon;
  /** What it adds, each kind of place once, in words. */
  tags: string[];
  kinds: CatalogueKind[];
  /** Why it cannot be used on this site's version, or null. */
  problem: string | null;
  onSite: OnSite;
};

/** What a site has of each kind: the add-ons built into it and the skins it holds, with their versions. */
export type SiteHas = { addons: Map<string, string>; skins: Map<string, string> };

export function siteHas(skins: readonly { id: string; version: string }[]): SiteHas {
  return {
    addons: new Map(builtAddons().map((a) => [a.description.id, a.description.version])),
    skins: new Map(skins.map((s) => [s.id, s.version])),
  };
}

/** Every entry on the list, in order by name, with where it stands on this site. Withdrawn ones are never shown. */
export function catalogueEntries(
  list: AddonList | null,
  has: SiteHas,
  siteVersion = PRODUCT_VERSION,
): CatalogueEntry[] {
  if (!list) return [];
  const withdrawn = new Set(list.withdrawn.map((w) => w.id));
  return list.addons
    .filter((e) => !withdrawn.has(e.id))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((entry) => {
      const here = (entry.kind === "skin" ? has.skins : has.addons).get(entry.id);
      const c = here ? compareVersions(here, entry.version) : 0;
      const onSite: OnSite = !here
        ? { state: "no" }
        : c === 0
          ? { state: "same" }
          : c < 0
            ? { state: "older", version: here }
            : { state: "newer", version: here };
      return {
        entry,
        tags:
          entry.kind === "skin"
            ? ["A skin"]
            : [
                ...new Set(
                  entry.adds.map(
                    (a) => placeLabels[a.place as keyof typeof placeLabels] ?? "Something newer versions add",
                  ),
                ),
              ],
        kinds: kindsOf(entry),
        problem: entryProblem(entry, siteVersion),
        onSite,
      };
    });
}

/** One add-on or skin sent in and waiting for Kanati's review (decision 29): shown, but never something to add. */
export type CommunityCard = {
  entry: CommunityAddon;
  tags: string[];
  kinds: CatalogueKind[];
  /** Why it would not work with this site's version, or null. */
  problem: string | null;
};

/**
 * The Community entries on the list, in order by name: add-ons and skins sent in whose automatic checks passed and
 * that Kanati has not reviewed yet. One whose id is already published is not a card of its own: a newer version sent
 * in is noted on the published one's page (`waitingVersion`). One whose id has been withdrawn is not shown.
 */
export function communityEntries(list: AddonList | null, siteVersion = PRODUCT_VERSION): CommunityCard[] {
  if (!list) return [];
  const withdrawn = new Set(list.withdrawn.map((w) => w.id));
  const published = new Set(list.addons.map((e) => e.id));
  return (list.community ?? [])
    .filter((e) => !withdrawn.has(e.id) && !published.has(e.id))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((entry) => ({
      entry,
      tags:
        entry.kind === "skin"
          ? ["A skin"]
          : [
              ...new Set(
                entry.adds.map(
                  (a) => placeLabels[a.place as keyof typeof placeLabels] ?? "Something newer versions add",
                ),
              ),
            ],
      kinds: kindsOf(entry),
      problem: entryProblem({ worksWith: entry.worksWith, flagged: null }, siteVersion),
    }));
}

/** A newer version of a published add-on that has been sent in and is waiting for review, or null. */
export function waitingVersion(list: AddonList | null, id: string): string | null {
  const published = list?.addons.find((e) => e.id === id);
  const sent = (list?.community ?? []).find((e) => e.id === id);
  return published && sent && compareVersions(sent.version, published.version) > 0 ? sent.version : null;
}

/** The add-ons and skins on this site that have been withdrawn from the list, with whether each is in use. */
export function withdrawnOnSite(
  list: AddonList | null,
  site: { addons: { id: string; on: boolean }[]; skins: { id: string; chosen: boolean }[] },
): (WithdrawnAddon & { inUse: boolean })[] {
  if (!list) return [];
  const out: (WithdrawnAddon & { inUse: boolean })[] = [];
  for (const w of list.withdrawn) {
    const here =
      w.kind === "skin" ? site.skins.find((s) => s.id === w.id) : site.addons.find((a) => a.id === w.id);
    if (!here) continue;
    out.push({ ...w, inUse: "on" in here ? here.on : here.chosen });
  }
  return out;
}

/** The words to ask Claude with, to add an add-on with code through a guided update. */
export const guidedUpdateWords = (id: string) => `Add the published add-on ${id} to this site.`;

// ---- Adding a published skin ----

export type AddResult =
  | { ok: true; message: string; changeId: string | null }
  | { ok: false; message: string; reasons?: string[]; status: number };

const refused = (message: string, status: number, reasons?: string[]): AddResult => ({
  ok: false,
  message,
  status,
  ...(reasons ? { reasons } : {}),
});

/**
 * Adds a published skin to the site's Skins. The skin must be on the list last read, not withdrawn, work with this
 * version, and its package must carry the maker's seal over exactly what was downloaded. It is then checked as any
 * skin file is, with the site's own colour, and added through the settings' one route for changes, so it is in the
 * change history with undo. An add-on with code is refused here: a running site never loads code.
 */
export async function addPublishedSkin(
  db: Database,
  actor: Actor,
  input: {
    id: string;
    source: AddonListSource;
    siteName?: string;
    fetcher?: typeof fetch;
    siteVersion?: string;
  },
): Promise<AddResult> {
  const check = await publishedCheck(db);
  const list = check?.url === input.source.url ? check.list : null;
  const withdrawn = list?.withdrawn.find((w) => w.id === input.id);
  if (withdrawn) return refused(`${withdrawn.name} has been withdrawn: ${withdrawn.reason}`, 409);
  const entry = list?.addons.find((e) => e.id === input.id);
  const community = (list?.community ?? []).find((e) => e.id === input.id);
  if (!entry && community)
    return refused(
      `${community.name} is listed as Community: it has passed the automatic checks, but Kanati has not reviewed it yet, so no site can add it.`,
      409,
    );
  if (!entry)
    return refused(
      "That is not on the list of published add-ons this site last read. Press Check now, then try again.",
      404,
    );
  if (entry.kind !== "skin")
    return refused(
      `${entry.name} has code, so it is added with a guided update, not from this page. In the folder this site was installed from, ask Claude: "${guidedUpdateWords(entry.id)}"`,
      409,
    );
  const problem = entryProblem(entry, input.siteVersion ?? PRODUCT_VERSION);
  if (problem) return refused(`${entry.name} can't be added. ${problem}`, 409);
  const settings = await loadSettings(db, input.siteName);
  const current = settings.skin;
  const there = current.custom.find((c) => c.id === entry.id);
  if (there && there.version === entry.version)
    return { ok: true, message: `${entry.name} is already in Skins.`, changeId: null };

  let bytes: Uint8Array | null = null;
  try {
    const res = await (input.fetcher ?? input.source.fetcher ?? fetch)(
      packageUrl(input.source.url, entry.package.file),
      {
        method: "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(15_000),
      },
    );
    bytes = res.ok ? await bodyOf(res, LARGEST_PACKAGE) : null;
  } catch {
    bytes = null;
  }
  if (!bytes)
    return refused(`${entry.name} was not added: its package could not be downloaded. Try again later.`, 502);
  const pkg = await openPackage(bytes, entry, input.source.publicKey);
  if (!pkg)
    return refused(
      `${entry.name} was not added: the copy downloaded does not match Kanati's seal, so it may have been changed. Nothing was added.`,
      422,
    );
  const text = packageText(pkg, "addon.json");
  const site = {
    primaryColour: settings.branding.primaryColour,
    primaryTextColour: settings.branding.primaryTextColour,
  };
  const checked = text ? checkSkinFile(text, site) : { ok: false as const, errors: ["It holds no skin."] };
  if (!checked.ok) return refused(`${entry.name} was not added.`, 422, checked.errors);
  if (checked.skin.id !== entry.id || checked.skin.version !== entry.version)
    return refused(`${entry.name} was not added: its package holds a different skin.`, 422);
  const custom = [...current.custom.filter((c) => c.id !== entry.id), checked.skin];
  if (custom.length > MOST_CUSTOM_SKINS)
    return refused(`${entry.name} was not added.`, 409, [
      `A site can hold ${MOST_CUSTOM_SKINS} skins of its own. Remove one in Skins first.`,
    ]);
  const r = await applyChange(db, actor, "skin", { ...current, custom }, { siteName: input.siteName });
  if (!r.ok) return refused(Object.values(r.errors)[0] ?? `${entry.name} was not added.`, 400);
  return {
    ok: true,
    message: there
      ? `${entry.name} in Skins is now version ${entry.version}.`
      : `Added ${entry.name} to Skins. Choose it there to see it across the page, then save.`,
    changeId: r.changeId,
  };
}

// ---- Serving the list (Kanati's own site, or a development site) ----

/**
 * Answers a request for the list or one of its packages from the site's own file storage, when the site serves
 * them (ADDON_LIST_SERVE=on). Every other site answers Not found, so nothing about publishing is part of a site
 * unless it is switched on.
 */
export async function servePublished(
  storage: Storage | undefined,
  serve: boolean,
  path: string,
): Promise<Response> {
  const notFound = () => new Response("Not found", { status: 404 });
  if (!serve || !storage) return notFound();
  // "list.json", or "packages/<author>_<name>_<version>.json": nothing else is a published file.
  const key = `published-addons/${path}`;
  if (!isPublishedAddonKey(key)) return notFound();
  const file = await storage.get(key);
  if (!file) return notFound();
  return new Response(file.body, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Length": String(file.size),
      // The list changes when something is published or withdrawn; a package never changes, as its name holds its
      // version.
      "Cache-Control": path === "list.json" ? "public, max-age=300" : "public, max-age=31536000, immutable",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}

/**
 * The list a site reads, made to read from the site's own storage when the site serves that list itself
 * (ADDON_LIST_SERVE=on and the list's address is on the site's own address). A site on Cloudflare cannot fetch its own
 * address (the request fails with 522), and reading its own storage gives the same files without the round trip. The
 * seal is checked just the same. Any other list is fetched as usual.
 */
export function ownAddonListSource(
  source: AddonListSource,
  storage: Storage | undefined,
  serve: boolean,
  baseURL: string | undefined,
): AddonListSource {
  if (!serve || !storage || !baseURL) return source;
  let own: string;
  try {
    own = new URL(baseURL).origin;
    if (new URL(source.url).origin !== own) return source;
  } catch {
    return source;
  }
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.origin === own && url.pathname.startsWith("/add-ons/"))
      return servePublished(storage, true, decodeURIComponent(url.pathname.slice("/add-ons/".length)));
    return fetch(input, init);
  }) as typeof fetch;
  return { ...source, fetcher };
}
