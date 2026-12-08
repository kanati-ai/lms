/**
 * Published add-ons (decision 28, docs/features/published-add-ons.md): the signed list of add-ons and skins Kanati
 * has approved, and the sealed package of each. Shared by the commands that publish, withdraw and re-test them on
 * the maker's computer, the site, which reads the list and adds skins, and the guided update, which adds add-ons
 * with code. Free of the site's own modules and of Node.js, so all three can load it.
 *
 * Both are signed with the maker's key, the key that signs the release list (decision 27). Each signature starts
 * with words of its own, so a signed release list can never pass as a list of add-ons, nor a package as either.
 */
import { z } from "zod";
import { ADDON_LIST_URL, RELEASE_PUBLIC_KEY } from "../config/releases.ts";
import { compareVersions, isRange, rangeInWords, satisfies } from "../config/versions.ts";
import { canonical } from "./release-list.ts";

/** What each signature is made over, before the signed bytes, so one kind of signed file never passes as another. */
const LIST_CONTEXT = "Kanati LMS list of published add-ons\n";
const PACKAGE_CONTEXT = "Kanati LMS add-on package\n";

/** A package is a few files of code and text; anything much bigger is not one. */
export const LARGEST_PACKAGE = 5 * 1024 * 1024;
export const MOST_PACKAGE_FILES = 500;

const ADDON_ID = /^[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9-]*$/;
const VERSION = /^\d+\.\d+\.\d+$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A package's file name: the add-on's author and name and its version, which no two packages share. */
const PACKAGE_FILE = /^[a-z0-9][a-z0-9-]*_[a-z0-9][a-z0-9-]*_\d+\.\d+\.\d+\.json$/;

const version = z.string().regex(VERSION);
const day = z.string().regex(DAY);

/**
 * How an add-on or skin made by someone else was sent in to the catalogue (decision 29): its pull request in the
 * catalogue's repository, who sent it, the commit that was checked, and the version of the contributor terms they
 * accepted. Kept with its Community entry and carried into its published one.
 */
const sentInSchema = z.object({
  pullRequest: z.number().int().positive(),
  url: z.string().regex(/^https:\/\/github\.com\/[A-Za-z0-9-]+\/[A-Za-z0-9._-]+\/pull\/\d+$/),
  by: z.string().min(1).max(39),
  commit: z.string().regex(/^[0-9a-f]{40}$/),
  date: day,
  terms: z.string().min(1).max(80),
});
export type SentIn = z.infer<typeof sentInSchema>;

/** The automatic checks an add-on sent in passed, in the order the Catalogue tab shows them. */
export const SENT_IN_CHECKS = [
  "security",
  "accessibility",
  "licence",
  "originality",
  "description",
  "works",
] as const;
export type SentInCheck = (typeof SENT_IN_CHECKS)[number];
const checksSchema = z.array(z.object({ key: z.string(), ok: z.boolean(), note: z.string().max(300) }));
export type CheckResult = z.infer<typeof checksSchema>[number];

/**
 * One published add-on or skin, as the list gives it. Places and kinds of access are read as text, so a site on an
 * older version can still read a list that names something newer; an add-on that uses something newer does not
 * work with that version anyway.
 */
const entrySchema = z.object({
  id: z.string().regex(ADDON_ID),
  kind: z.enum(["add-on", "skin"]),
  name: z.string().min(1).max(40),
  version,
  summary: z.string().min(1).max(160),
  author: z.object({ name: z.string().min(1), url: z.string().optional() }),
  licence: z.string().min(1),
  source: z.string().optional(),
  worksWith: z.string().refine(isRange),
  adds: z.array(
    z.object({
      place: z.string(),
      label: z.string(),
      event: z.string().optional(),
      key: z.string().optional(),
    }),
  ),
  needs: z.array(z.string()),
  sends: z.array(z.object({ to: z.string(), address: z.string(), what: z.string(), when: z.string() })),
  /** When it was first published, and when this version was. */
  published: day,
  updated: day,
  /** Every version published, newest first, each with what it brought. */
  versions: z.array(z.object({ version, date: day, notes: z.array(z.string()) })).min(1),
  package: z.object({
    file: z.string().regex(PACKAGE_FILE),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    size: z.number().int().positive().max(LARGEST_PACKAGE),
    /** The maker's signature over the package's exact contents, base64. */
    seal: z.string().min(1),
  }),
  /** The last time a release re-tested it, and how it did. */
  tested: z.object({ product: version, date: day, ok: z.boolean() }).nullable(),
  /** Set when it failed the re-test at a release: from that version on, it does not work. */
  flagged: z.object({ product: version, date: day, reason: z.string().min(1) }).nullable(),
  /** For one sent in by someone else (decision 29): how it was sent in, and the automatic checks it passed. */
  sentIn: sentInSchema.optional(),
  checks: checksSchema.optional(),
});
export type PublishedAddon = z.infer<typeof entrySchema>;

/**
 * An add-on or skin sent in whose automatic checks passed, waiting for Kanati's review (decision 29). It carries what
 * it is, adds, needs and sends, so a site can show it, and no package: nothing on the list lets a site add it.
 */
const communitySchema = z.object({
  id: z.string().regex(ADDON_ID),
  kind: z.enum(["add-on", "skin"]),
  name: z.string().min(1).max(40),
  version,
  summary: z.string().min(1).max(160),
  author: z.object({ name: z.string().min(1), url: z.string().optional() }),
  licence: z.string().min(1),
  source: z.string().optional(),
  worksWith: z.string().refine(isRange),
  adds: entrySchema.shape.adds,
  needs: z.array(z.string()),
  sends: entrySchema.shape.sends,
  /** When its checks last passed. */
  checked: day,
  checks: checksSchema,
  sentIn: sentInSchema,
});
export type CommunityAddon = z.infer<typeof communitySchema>;

const withdrawnSchema = z.object({
  id: z.string().regex(ADDON_ID),
  name: z.string().min(1),
  kind: z.enum(["add-on", "skin"]),
  date: day,
  reason: z.string().min(1),
});
export type WithdrawnAddon = z.infer<typeof withdrawnSchema>;

const listSchema = z.object({
  product: z.literal("Kanati LMS"),
  kind: z.literal("published add-ons"),
  /** When the list was last changed, as a full date and time. */
  updated: z.string().min(1),
  addons: z.array(entrySchema),
  withdrawn: z.array(withdrawnSchema),
  /**
   * Add-ons and skins sent in whose checks passed, not yet reviewed (decision 29). A list made before there were any
   * has none; a site on a version before this ignores them, so they never become something it can add.
   */
  community: z.array(communitySchema).default([]),
});
export type AddonList = z.infer<typeof listSchema>;
export type SignedAddonList = { list: AddonList; signature: string };

export const emptyAddonList = (now = new Date()): AddonList => ({
  product: "Kanati LMS",
  kind: "published add-ons",
  updated: now.toISOString(),
  addons: [],
  withdrawn: [],
  community: [],
});

// ---- Bytes ----

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false });

export function toBase64(bytes: Uint8Array): string {
  let text = "";
  // In pieces: spreading a long array into one call runs out of room.
  for (let i = 0; i < bytes.length; i += 0x8000)
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}
export const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

function joined(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
}

export async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
  return [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function sign(bytes: Uint8Array, privateKeyPkcs8: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "pkcs8",
    fromBase64(privateKeyPkcs8) as BufferSource,
    { name: "Ed25519" },
    false,
    ["sign"],
  );
  return toBase64(new Uint8Array(await crypto.subtle.sign({ name: "Ed25519" }, key, bytes as BufferSource)));
}

async function verify(bytes: Uint8Array, signature: string, publicKeyRaw: string): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey(
      "raw",
      fromBase64(publicKeyRaw) as BufferSource,
      { name: "Ed25519" },
      false,
      ["verify"],
    );
    return await crypto.subtle.verify(
      { name: "Ed25519" },
      key,
      fromBase64(signature) as BufferSource,
      bytes as BufferSource,
    );
  } catch {
    return false;
  }
}

// ---- The list ----

const listBytes = (list: unknown) => encoder.encode(LIST_CONTEXT + canonical(list));

export async function signAddonList(list: AddonList, privateKeyPkcs8: string): Promise<SignedAddonList> {
  return { list, signature: await sign(listBytes(list), privateKeyPkcs8) };
}

/**
 * Checks a signed list against the maker's public key (raw, base64). Returns the list only when the signature holds
 * over exactly what was sent and the list has the expected shape; anything else returns null, so a site never acts
 * on a list that was changed, signed by anyone else, or is something else signed by the maker.
 */
export async function verifyAddonList(file: unknown, publicKeyRaw: string): Promise<AddonList | null> {
  if (!file || typeof file !== "object") return null;
  const { list, signature } = file as Partial<SignedAddonList>;
  if (!list || typeof list !== "object" || typeof signature !== "string") return null;
  if (!(await verify(listBytes(list), signature, publicKeyRaw))) return null;
  const parsed = listSchema.safeParse(list);
  return parsed.success ? parsed.data : null;
}

// ---- Packages ----

export type PackageFile = { path: string; bytes: Uint8Array };
export type Package = { id: string; version: string; files: PackageFile[] };

/** A path inside a package: plain names joined by /, never leaving the add-on's folder. */
const SAFE_PATH = /^[A-Za-z0-9_][A-Za-z0-9._-]*(\/[A-Za-z0-9_][A-Za-z0-9._-]*)*$/;
export const isSafePackagePath = (path: string) =>
  path.length <= 200 && SAFE_PATH.test(path) && !path.split("/").some((p) => p === "." || p === "..");

/** Why a set of files cannot be a package, or null. Two names that differ only in capitals count as the same. */
function filesProblem(files: readonly { path: string }[]): string | null {
  if (files.length === 0) return "It holds no files.";
  if (files.length > MOST_PACKAGE_FILES) return `It holds more than ${MOST_PACKAGE_FILES} files.`;
  const seen = new Set<string>();
  for (const f of files) {
    if (!isSafePackagePath(f.path)) return `${f.path} is not a plain name inside the add-on's folder.`;
    const lower = f.path.toLowerCase();
    if (seen.has(lower)) return `It holds ${f.path} twice.`;
    seen.add(lower);
  }
  if (!seen.has("addon.json")) return "It holds no description file, addon.json.";
  return null;
}

/** The package's name in storage and in the list. */
export const packageFileName = (id: string, v: string) => `${id.replace("/", "_")}_${v}.json`;

/** Makes a package: the add-on's files, in order by name, as one JSON file. */
export function encodePackage(pkg: Package): Uint8Array {
  const problem = filesProblem(pkg.files);
  if (problem) throw new Error(`The package was not made: ${problem}`);
  const files = [...pkg.files]
    .sort((a, b) => (a.path < b.path ? -1 : 1))
    .map((f) => ({ path: f.path, data: toBase64(f.bytes) }));
  const bytes = encoder.encode(
    canonical({
      format: "kanati-lms add-on package",
      formatVersion: 1,
      id: pkg.id,
      version: pkg.version,
      files,
    }),
  );
  if (bytes.length > LARGEST_PACKAGE) throw new Error("The package was not made: it is larger than 5 MB.");
  return bytes;
}

/** Reads a package back into its files. Null for anything that is not a well-formed package. */
export function decodePackage(bytes: Uint8Array): Package | null {
  if (bytes.length > LARGEST_PACKAGE) return null;
  try {
    const json = JSON.parse(decoder.decode(bytes)) as {
      format?: unknown;
      formatVersion?: unknown;
      id?: unknown;
      version?: unknown;
      files?: unknown;
    };
    if (json.format !== "kanati-lms add-on package" || json.formatVersion !== 1) return null;
    if (typeof json.id !== "string" || !ADDON_ID.test(json.id)) return null;
    if (typeof json.version !== "string" || !VERSION.test(json.version)) return null;
    if (!Array.isArray(json.files)) return null;
    const files: PackageFile[] = [];
    for (const f of json.files as { path?: unknown; data?: unknown }[]) {
      if (typeof f?.path !== "string" || typeof f.data !== "string") return null;
      files.push({ path: f.path, bytes: fromBase64(f.data) });
    }
    if (filesProblem(files)) return null;
    return { id: json.id, version: json.version, files };
  } catch {
    return null;
  }
}

/** Seals a package: the maker's signature over its exact bytes. */
export async function sealPackage(bytes: Uint8Array, privateKeyPkcs8: string) {
  return {
    sha256: await sha256(bytes),
    size: bytes.length,
    seal: await sign(joined(encoder.encode(PACKAGE_CONTEXT), bytes), privateKeyPkcs8),
  };
}

/**
 * Checks a downloaded package against its entry in a checked list: its size, its fingerprint and the maker's seal
 * over its exact bytes. Returns the unpacked package only when all three hold and it is the add-on and version the
 * entry names; anything else returns null, before anything is unpacked anywhere.
 */
export async function openPackage(
  bytes: Uint8Array,
  entry: Pick<PublishedAddon, "id" | "version" | "package">,
  publicKeyRaw: string,
): Promise<Package | null> {
  if (bytes.length !== entry.package.size) return null;
  if ((await sha256(bytes)) !== entry.package.sha256) return null;
  if (!(await verify(joined(encoder.encode(PACKAGE_CONTEXT), bytes), entry.package.seal, publicKeyRaw)))
    return null;
  const pkg = decodePackage(bytes);
  if (!pkg || pkg.id !== entry.id || pkg.version !== entry.version) return null;
  return pkg;
}

/** The text of one file in a package, or null. */
export function packageText(pkg: Package, path: string): string | null {
  const f = pkg.files.find((x) => x.path === path);
  if (!f) return null;
  try {
    return decoder.decode(f.bytes);
  } catch {
    return null;
  }
}

// ---- Whether an entry works here ----

/**
 * Why a published add-on cannot be used on a site running the given version, or null when it can: its `worksWith`
 * leaves the version out, or a release's re-test flagged it at or before that version.
 */
export function entryProblem(
  entry: Pick<PublishedAddon, "worksWith" | "flagged">,
  siteVersion: string,
): string | null {
  if (!satisfies(siteVersion, entry.worksWith))
    return `It works with Kanati LMS ${rangeInWords(entry.worksWith)}, which does not include ${siteVersion}, the version this site runs.`;
  if (entry.flagged && compareVersions(siteVersion, entry.flagged.product) >= 0)
    return `It did not pass Kanati's checks with Kanati LMS ${entry.flagged.product}: ${entry.flagged.reason}`;
  return null;
}

/** Where a package is fetched from: beside the list, in its packages folder. */
export const packageUrl = (listUrl: string, file: string) => new URL(`packages/${file}`, listUrl).toString();

// ---- Where the list is read from ----

/** Where a site reads the list of published add-ons, the key it checks the list with, and whether it is a test list. */
export type AddonListSource = {
  url: string;
  publicKey: string;
  test: boolean;
  /**
   * How the list and its packages are fetched, when not with the ordinary fetch: a site that serves the list it reads
   * reads it from its own storage, as a site on Cloudflare cannot fetch its own address (ownAddonListSource).
   */
  fetcher?: typeof fetch;
};

export const KANATI_ADDON_LIST: AddonListSource = {
  url: ADDON_LIST_URL,
  publicKey: RELEASE_PUBLIC_KEY,
  test: false,
};

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * The list a site reads, from its environment: ADDON_LIST_URL and ADDON_LIST_KEY point it at a test list (the
 * development site's, or the tests' own). With neither, or with either one not usable, it reads Kanati's published
 * list with Kanati's key. Plain http is accepted only for the site's own computer.
 */
export function addonListSource(env: { ADDON_LIST_URL?: string; ADDON_LIST_KEY?: string }): AddonListSource {
  const url = env.ADDON_LIST_URL?.trim() || ADDON_LIST_URL;
  const publicKey = env.ADDON_LIST_KEY?.trim() || RELEASE_PUBLIC_KEY;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return KANATI_ADDON_LIST;
  }
  const usable =
    parsed.protocol === "https:" || (parsed.protocol === "http:" && LOCAL_HOSTS.has(parsed.hostname));
  if (!usable || parsed.username || parsed.password) return KANATI_ADDON_LIST;
  let keyBytes = 0;
  try {
    keyBytes = atob(publicKey).length;
  } catch {
    keyBytes = 0;
  }
  if (keyBytes !== 32) return KANATI_ADDON_LIST;
  const href = parsed.toString();
  return { url: href, publicKey, test: href !== ADDON_LIST_URL || publicKey !== RELEASE_PUBLIC_KEY };
}
