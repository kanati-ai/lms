/**
 * Publishing approved add-ons and skins, on the maker's computer (decision 28, docs/features/published-add-ons.md):
 * packaging and sealing an approved folder, adding it to the signed list, withdrawing one, and re-testing what is
 * published against a new release. Used by the catalogue tools tests; never part of a site.
 */
import { spawnSync } from "node:child_process";
import { createPrivateKey, createPublicKey } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { checkDescription, type Description } from "../config/addons.ts";
import { skinProblem } from "../config/skins.ts";
import { compareVersions, plainVersion, satisfies } from "../config/versions.ts";
import {
  type AddonList,
  type CheckResult,
  encodePackage,
  fromBase64,
  isSafePackagePath,
  MOST_PACKAGE_FILES,
  openPackage,
  type Package,
  type PackageFile,
  type PublishedAddon,
  packageFileName,
  packageText,
  type SentIn,
  sealPackage,
  signAddonList,
  verifyAddonList,
} from "./addon-list.ts";

/** A plain reason something was not published, withdrawn or re-tested. Nothing has changed when one is thrown. */
export class NotPublished extends Error {}

const today = (now: Date) => now.toISOString().slice(0, 10);

/** Folders and files never part of a package: tools' own and the computer's. */
const LEFT_OUT = new Set(["node_modules", ".git", ".DS_Store"]);

// ---- Keys ----

/** The public half (raw, base64) of an Ed25519 private key (PKCS #8, base64), to check it is the one trusted. */
export function publicKeyOf(privateKeyPkcs8: string): string {
  const key = createPublicKey(
    createPrivateKey({ key: Buffer.from(fromBase64(privateKeyPkcs8)), format: "der", type: "pkcs8" }),
  );
  return Buffer.from(key.export({ format: "jwk" }).x as string, "base64url").toString("base64");
}

// ---- Reading an approved folder ----

/**
 * Reads an approved add-on or skin folder: its description file, checked with the product's own checks (and, for a
 * skin, its readability), and every file in it. Refuses a link to a file elsewhere, a name that is not plain, and a
 * folder too big to be an add-on.
 */
export function readApproved(folder: string): { description: Description; files: PackageFile[] } {
  const file = join(folder, "addon.json");
  if (!existsSync(file)) throw new NotPublished(`${folder} has no description file, addon.json.`);
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    throw new NotPublished("addon.json is not valid JSON.");
  }
  const checked = checkDescription(json);
  if (!checked.ok) {
    const first = checked.errors[0] as { field: string; message: string };
    throw new NotPublished(`addon.json, ${first.field}: ${first.message}`);
  }
  const d = checked.value;
  if (d.kind === "skin") {
    if (d.id.startsWith("kanati/"))
      throw new NotPublished("Ids starting kanati/ are kept for the built-in skins.");
    const problem = skinProblem(d.skin);
    if (problem) throw new NotPublished(`The skin was not published: ${problem}`);
  }
  const files: PackageFile[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      if (LEFT_OUT.has(entry.name) || entry.name.startsWith(".")) continue;
      const full = join(dir, entry.name);
      const path = relative(folder, full).split("\\").join("/");
      if (lstatSync(full).isSymbolicLink())
        throw new NotPublished(
          `${path} is a link to something outside the folder. Copy the file in instead.`,
        );
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) {
        if (!isSafePackagePath(path))
          throw new NotPublished(
            `${path}: use plain names of letters, digits, dots, hyphens and underscores.`,
          );
        files.push({ path, bytes: new Uint8Array(readFileSync(full)) });
        if (files.length > MOST_PACKAGE_FILES)
          throw new NotPublished(`The folder holds more than ${MOST_PACKAGE_FILES} files.`);
      }
    }
  };
  walk(folder);
  if (d.kind === "add-on") {
    for (const [field, path] of [
      ["entry", d.entry],
      ["screens", d.screens],
    ] as const)
      if (path && !files.some((f) => f.path === path.replace(/^\.\//, "")))
        throw new NotPublished(`addon.json, ${field}: there is no file ${path} in its folder.`);
  }
  return { description: d, files };
}

// ---- Publishing and withdrawing ----

export type Published = {
  list: AddonList;
  entry: PublishedAddon;
  /** The package to store beside the list, or null when the same version was already published. */
  package: { file: string; bytes: Uint8Array } | null;
  message: string;
};

/**
 * Adds an approved folder to the list: a first version, or a newer one, which keeps the notes of those before it.
 * The same version again changes nothing if its files are the same, and is refused if they are not; an older version
 * is refused. A withdrawn add-on published again is no longer withdrawn. One sent in by someone else (decision 29)
 * carries how it was sent in and the checks it passed, and its Community entry at this version or an older one
 * comes off the list: it is now Verified.
 */
export async function publishApproved(
  list: AddonList,
  folder: string,
  privateKey: string,
  options: { now?: Date; notes?: string[]; sentIn?: SentIn; checks?: CheckResult[] } = {},
): Promise<Published> {
  const now = options.now ?? new Date();
  const { description: d, files } = readApproved(folder);
  let bytes: Uint8Array;
  try {
    bytes = encodePackage({ id: d.id, version: d.version, files });
  } catch (e) {
    throw new NotPublished(e instanceof Error ? e.message : String(e));
  }
  const before = list.addons.find((e) => e.id === d.id);
  const sealed = await sealPackage(bytes, privateKey);
  if (before) {
    if (before.kind !== d.kind)
      throw new NotPublished(`${d.id} is published as ${before.kind === "skin" ? "a skin" : "an add-on"}.`);
    const c = compareVersions(d.version, before.version);
    if (c < 0)
      throw new NotPublished(
        `${d.name} ${d.version} is older than the published version, ${before.version}. Give it a newer version.`,
      );
    if (c === 0) {
      if (before.package.sha256 === sealed.sha256)
        return {
          list,
          entry: before,
          package: null,
          message: `${d.name} ${d.version} is already published.`,
        };
      throw new NotPublished(
        `${d.name} ${d.version} is already published with different files. Give the changed add-on a new version.`,
      );
    }
  }
  const day = today(now);
  const file = packageFileName(d.id, d.version);
  const entry: PublishedAddon = {
    id: d.id,
    kind: d.kind,
    name: d.name,
    version: d.version,
    summary: d.summary,
    author: { name: d.author.name, ...(d.author.url ? { url: d.author.url } : {}) },
    licence: d.licence,
    ...(d.source ? { source: d.source } : {}),
    worksWith: d.worksWith,
    adds:
      d.kind === "add-on"
        ? d.adds.map((a) => ({
            place: a.place,
            label: a.label,
            ...(a.event ? { event: a.event } : {}),
            ...(a.key ? { key: a.key } : {}),
          }))
        : [],
    needs: d.kind === "add-on" ? [...d.needs] : [],
    sends:
      d.kind === "add-on"
        ? d.sends.map((s) => ({ to: s.to, address: s.address, what: s.what, when: s.when }))
        : [],
    published: before?.published ?? day,
    updated: day,
    versions: [
      {
        version: d.version,
        date: day,
        notes: options.notes?.length ? options.notes : before ? [] : ["First version."],
      },
      ...(before?.versions ?? []),
    ],
    package: { file, ...sealed },
    tested: null,
    flagged: null,
    ...(options.sentIn ? { sentIn: options.sentIn } : {}),
    ...(options.checks ? { checks: options.checks } : {}),
  };
  const wasWithdrawn = list.withdrawn.some((w) => w.id === d.id);
  return {
    list: {
      ...list,
      updated: now.toISOString(),
      addons: [...list.addons.filter((e) => e.id !== d.id), entry].sort((a, b) => (a.id < b.id ? -1 : 1)),
      withdrawn: list.withdrawn.filter((w) => w.id !== d.id),
      community: (list.community ?? []).filter(
        (c) => c.id !== d.id || compareVersions(c.version, d.version) > 0,
      ),
    },
    entry,
    package: { file, bytes },
    message: `${before ? "Published a new version" : "Published"}: ${d.name} ${d.version}${
      wasWithdrawn ? ". It had been withdrawn, and is not now" : ""
    }.`,
  };
}

/** Takes a published add-on off the list, recording when and why, so sites that have it are told. */
export function withdrawPublished(
  list: AddonList,
  id: string,
  reason: string,
  now = new Date(),
): { list: AddonList; message: string } {
  const entry = list.addons.find((e) => e.id === id);
  if (!entry) throw new NotPublished(`${id} is not published.`);
  if (!reason.trim())
    throw new NotPublished("Enter the reason for withdrawal. Sites using the add-on are notified.");
  return {
    list: {
      ...list,
      updated: now.toISOString(),
      addons: list.addons.filter((e) => e.id !== id),
      withdrawn: [
        ...list.withdrawn.filter((w) => w.id !== id),
        { id, name: entry.name, kind: entry.kind, date: today(now), reason: reason.trim() },
      ],
    },
    message: `Withdrawn: ${entry.name}. Sites that have it are notified under Actions on their dashboard.`,
  };
}

// ---- Re-testing at a release ----

/** Runs an add-on's own checks against the product as it is now: null when they pass, or why they failed. */
export type Runner = (entry: PublishedAddon, pkg: Package) => Promise<string | null>;

export type RetestResult = { id: string; name: string; ok: boolean; reason: string | null };

/**
 * Re-tests every published add-on and skin against a new version: its `worksWith`, its package's seal, its
 * description file under this version's checks (a skin's readability too) and, for an add-on with code, its build
 * and its own tests (the runner). Those that pass are recorded as tested; each that fails is flagged from this
 * version on, with the reason.
 */
export async function retestPublished(
  list: AddonList,
  version: string,
  read: (file: string) => Promise<Uint8Array | null>,
  run: Runner,
  options: { publicKey: string; now?: Date },
): Promise<{ list: AddonList; results: RetestResult[] }> {
  const day = today(options.now ?? new Date());
  const results: RetestResult[] = [];
  const addons: PublishedAddon[] = [];
  for (const e of list.addons) {
    const reason = await (async (): Promise<string | null> => {
      if (!satisfies(plainVersion(version) ?? version, e.worksWith))
        return `It works with Kanati LMS ${e.worksWith}, which does not include ${version}.`;
      const bytes = await read(e.package.file);
      const pkg = bytes ? await openPackage(bytes, e, options.publicKey) : null;
      if (!pkg) return "Its package is missing or does not match its seal.";
      let json: unknown = null;
      try {
        json = JSON.parse(packageText(pkg, "addon.json") ?? "");
      } catch {
        json = null;
      }
      const checked = checkDescription(json);
      if (!checked.ok) {
        const first = checked.errors[0] as { field: string; message: string };
        return `Its description file does not pass this version's checks: ${first.field}: ${first.message}`;
      }
      if (checked.value.kind === "skin") return skinProblem(checked.value.skin);
      return run(e, pkg);
    })();
    results.push({ id: e.id, name: e.name, ok: !reason, reason });
    addons.push({
      ...e,
      tested: { product: version, date: day, ok: !reason },
      flagged: reason ? { product: version, date: day, reason } : e.flagged,
    });
  }
  return { list: { ...list, updated: (options.now ?? new Date()).toISOString(), addons }, results };
}

/**
 * The runner a release uses: the add-on is put in a folder of its own and built into a test run of the product as
 * it is now, with its own tests (any `*.test.ts` or `*.test.tsx` files it ships) and one that checks it builds in.
 * A fault in its description file, an import the product refuses, or a failing test fails it.
 */
export function buildAndTestRunner(root: string): Runner {
  return async (entry, pkg) => {
    const base = join(root, "test-results", "addon-retest");
    mkdirSync(base, { recursive: true });
    const work = mkdtempSync(join(base, "run-"));
    const dir = join(work, "addons");
    const folder = join(dir, entry.id.replace("/", "--"));
    try {
      for (const f of pkg.files) {
        const path = join(folder, f.path);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, f.bytes);
      }
      const r = spawnSync(
        process.execPath,
        ["node_modules/vitest/vitest.mjs", "run", "--config", "scripts/addon-retest/vitest.config.ts"],
        {
          cwd: root,
          encoding: "utf8",
          // Plain output, so the reasons below can be read from it (GitHub's checks would otherwise colour it).
          env: {
            ...process.env,
            KANATI_RETEST_ADDONS: relative(root, dir),
            KANATI_RETEST_ID: entry.id,
            NO_COLOR: "1",
            FORCE_COLOR: "0",
          },
          timeout: 300_000,
        },
      );
      if (r.status === 0) return null;
      // biome-ignore lint/suspicious/noControlCharactersInRegex: removes colour codes from the test run's output
      const said = `${r.stdout ?? ""}\n${r.stderr ?? ""}`.replace(/\u001b\[[0-9;]*m/g, "");
      const refused = /cannot be built in\.([^\n]*)/.exec(said);
      if (refused) return `It does not build in with this version:${refused[1]}`.trim();
      const failed = [...said.matchAll(/FAIL\s+(\S+\.test\.tsx?)/g)].map((m) => m[1] ?? "");
      return failed.some((f) => !f.endsWith("addon-retest/builds.test.ts"))
        ? "Its own tests failed with this version."
        : "It does not build in with this version.";
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  };
}

// ---- Where the list is kept ----

/** Where the list and its packages are written: a folder (for the tests and a dry run), or a site's storage. */
export interface ListStore {
  where: string;
  read(path: string): Promise<Uint8Array | null>;
  write(path: string, bytes: Uint8Array): Promise<void>;
}

/** A folder holding list.json and packages/. */
export function folderStore(dir: string): ListStore {
  return {
    where: dir,
    async read(path) {
      const full = join(dir, path);
      return existsSync(full) ? new Uint8Array(readFileSync(full)) : null;
    },
    async write(path, bytes) {
      const full = join(dir, path);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, bytes);
    },
  };
}

/**
 * A site's file storage on Cloudflare (its R2 bucket), through the wrangler command, signed in on this computer.
 * The files go under published-addons/, which the site serves at /add-ons/ when ADDON_LIST_SERVE is on.
 */
export function r2Store(bucket: string): ListStore {
  const wrangler = (args: string[]) =>
    spawnSync("npx", ["wrangler", "r2", "object", ...args, "--remote"], { encoding: "utf8" });
  return {
    where: `the ${bucket} storage`,
    async read(path) {
      const dir = mkdtempSync(join(tmpdir(), "kanati-list-"));
      const file = join(dir, "file.json");
      try {
        const r = wrangler(["get", `${bucket}/published-addons/${path}`, "--file", file]);
        if (r.status === 0 && existsSync(file)) return new Uint8Array(readFileSync(file));
        if (/not exist|not found|404|NoSuchKey/i.test(`${r.stdout}\n${r.stderr}`)) return null;
        throw new NotPublished(`${bucket} could not be read: is wrangler signed in (npx wrangler login)?`);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
    async write(path, bytes) {
      const dir = mkdtempSync(join(tmpdir(), "kanati-list-"));
      const file = join(dir, "file.json");
      try {
        writeFileSync(file, bytes);
        const r = wrangler([
          "put",
          `${bucket}/published-addons/${path}`,
          "--file",
          file,
          "--content-type",
          "application/json",
        ]);
        if (r.status !== 0) throw new NotPublished(`${path} could not be written to ${bucket}.`);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  };
}

/** Reads the list from a store, checking its signature; an empty list when there is none yet. */
export async function readList(store: ListStore, publicKey: string): Promise<AddonList | null> {
  const bytes = await store.read("list.json");
  if (!bytes) return null;
  let json: unknown = null;
  try {
    json = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    json = null;
  }
  const list = await verifyAddonList(json, publicKey);
  if (!list)
    throw new NotPublished(
      `The list in ${store.where} does not carry the expected signature, so it was left as it is.`,
    );
  return list;
}

/** Signs a list, checks the signature with the key the sites trust, and writes it after any new package. */
export async function writeList(
  store: ListStore,
  list: AddonList,
  privateKey: string,
  publicKey: string,
  pkg?: { file: string; bytes: Uint8Array } | null,
) {
  const signed = await signAddonList(list, privateKey);
  if (!(await verifyAddonList(signed, publicKey)))
    throw new NotPublished("The signing key does not match the key the site checks the list with.");
  // The package goes first, so the list never names a package that is not there yet.
  if (pkg) await store.write(`packages/${pkg.file}`, pkg.bytes);
  await store.write("list.json", new TextEncoder().encode(`${JSON.stringify(signed, null, 2)}\n`));
}
