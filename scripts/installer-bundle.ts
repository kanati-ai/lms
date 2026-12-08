/**
 * Builds the release bundle the Kanati installer uploads to a person's Cloudflare account: the Worker's modules,
 * its static assets stored by hash, the database migrations and the SQL for the first administrator, with a
 * manifest describing them (kanati-installer docs/release-bundle.md).
 *
 * Usage: npm run installer:bundle [-- --upload] [-- --out <folder>]
 *
 * The site is built from a clean build folder with a neutral template configuration: the installer sets each
 * site's name, bindings, variables, secret and addresses itself. Without --upload the bundle is only written to
 * dist/installer-bundle/<version>/. With --upload it is copied to the R2 bucket kanati-installer-releases on the
 * maker's Cloudflare account, and latest.json is written last, so the installer never sees a half-copied release.
 */
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join, posix, relative, resolve, sep } from "node:path";
import { hash as blake3 } from "blake3-wasm";
import mime from "mime";
import { isAdditive } from "../app/server/migration-safety.ts";

export const BUCKET = "kanati-installer-releases";

/** Wrangler refuses static assets larger than this (25 MiB). */
const MAX_ASSET_SIZE = 25 * 1024 * 1024;

export interface ManifestModule {
  name: string;
  content_type: string;
}
export interface ManifestAsset {
  path: string;
  hash: string;
  size: number;
  content_type: string;
}
export interface ManifestMigration {
  name: string;
  tag: string;
  hash: string;
  when: number;
  /** Only adds to the database (decision 37): going back past it is safe. */
  additive: boolean;
}
export interface Manifest {
  version: string;
  built: string;
  compatibility_date: string;
  compatibility_flags: string[];
  main_module: string;
  modules: ManifestModule[];
  assets: { config: Record<string, unknown>; files: ManifestAsset[] };
  migrations: ManifestMigration[];
  admin: { sql: string };
  crons: string[];
}

/** One file of the bundle: where it goes under releases/<version>/ and where it is read from. */
export interface BundleFile {
  key: string;
  source: string;
  contentType: string;
}

/**
 * The hash the Workers static-assets upload API expects for a file. Copied from wrangler 4.158.0,
 * node_modules/wrangler/wrangler-dist/cli.js line 169420 (`hashFile`, from deploy-helpers/src/deploy/helpers/
 * hash.ts): BLAKE3 of the file's base64 content followed by its extension without the dot, as hex, first 32
 * characters. (It is BLAKE3, not SHA-256.)
 */
export function assetHash(contents: Buffer, filePath: string): string {
  const extension = extname(filePath).substring(1);
  return blake3(contents.toString("base64") + extension)
    .toString("hex")
    .slice(0, 32);
}

/**
 * The content type wrangler sends with an asset upload. Copied from wrangler 4.158.0, cli.js line 169289
 * (`getContentType`, workers-shared/utils/helpers.ts), which uses mime 4.0.7 (the same version is a development
 * dependency here) and adds a UTF-8 charset to text types. Where mime knows no type, wrangler sends
 * "application/null" (cli.js line 169854), which the API reads as "no content type".
 */
export function assetContentType(filePath: string): string {
  let type = mime.getType(filePath);
  if (type?.startsWith("text/") && !type.includes("charset")) type = `${type}; charset=utf-8`;
  return type ?? "application/null";
}

/** wrangler's built-in module rules (cli.js line 205, DEFAULT_MODULE_RULES), after the build's own rules. */
const DEFAULT_RULES = [
  { type: "Text", globs: ["**/*.txt", "**/*.html", "**/*.sql"] },
  { type: "Data", globs: ["**/*.bin"] },
  { type: "CompiledWasm", globs: ["**/*.wasm", "**/*.wasm?module"] },
];

/** The upload API's content type for each module type (cli.js line 171217, moduleTypeMimeType). */
const MODULE_TYPES: Record<string, string> = {
  ESModule: "application/javascript+module",
  CommonJS: "application/javascript",
  CompiledWasm: "application/wasm",
  Data: "application/octet-stream",
  Text: "text/plain",
};

type Rule = { type: string; globs: string[] };

/** The content type of a file in build/server under the build's rules, or undefined when wrangler would not upload it. */
export function moduleContentType(name: string, rules: Rule[]): string | undefined {
  for (const rule of [...rules, ...DEFAULT_RULES]) {
    for (const glob of rule.globs) {
      const m = /^\*\*\/\*(\.[a-z0-9.]+)(\?module)?$/.exec(glob);
      if (!m) throw new Error(`The build has a module rule this script does not understand: ${glob}`);
      if (m[2]) continue;
      if (name.endsWith(m[1])) {
        const type = MODULE_TYPES[rule.type];
        if (!type) throw new Error(`The build has a module type this script does not know: ${rule.type}`);
        return type;
      }
    }
  }
  return undefined;
}

/**
 * Whether a static asset is left out, as wrangler leaves it out: its own meta files and anything matched by the
 * build's .assetsignore (cli.js line 169256, createAssetsIgnoreFunction). Only the simple pattern forms the build
 * writes are handled (a name, or a path from the root starting with "/"); anything else stops the script rather
 * than being guessed at.
 */
export function assetIgnored(relativePath: string, patterns: string[]): boolean {
  const path = relativePath.split(sep).join("/");
  const base = posix.basename(path);
  for (const raw of ["/.assetsignore", "/_redirects", "/_headers", ...patterns]) {
    const p = raw.trim();
    if (!p || p.startsWith("#")) continue;
    if (/[*?![\]\\]/.test(p) || p.endsWith("/")) {
      throw new Error(`The build's .assetsignore has a pattern this script does not handle: ${p}`);
    }
    if (p.startsWith("/") ? path === p.slice(1) : p.includes("/") ? path === p : base === p) return true;
  }
  return false;
}

/**
 * What the LMS's migration runner records for each migration, in the order it runs them. Copied from drizzle-orm
 * 0.45.4 (used by scripts/migrate.ts): node_modules/drizzle-orm/migrator.js `readMigrationFiles` takes the order
 * from meta/_journal.json, reads <tag>.sql as text and hashes it with SHA-256 (hex); pg-core/dialect.js line 66
 * stores that hash with created_at = the journal entry's `when`, in drizzle.__drizzle_migrations. Each file runs
 * as its statements split on "--> statement-breakpoint", all in one transaction.
 */
export function readMigrations(folder: string): Array<ManifestMigration & { source: string }> {
  const journal = JSON.parse(readFileSync(join(folder, "meta", "_journal.json"), "utf8")) as {
    entries: Array<{ tag: string; when: number }>;
  };
  return journal.entries.map((entry) => {
    const source = join(folder, `${entry.tag}.sql`);
    const query = readFileSync(source).toString();
    return {
      name: `${entry.tag}.sql`,
      tag: entry.tag,
      hash: createHash("sha256").update(query).digest("hex"),
      when: entry.when,
      // Whether it only adds to the database, so a site can go back past it (decision 37).
      additive: isAdditive(query),
      source,
    };
  });
}

/**
 * The first administrator, with the same effect as scripts/create-admin.ts: the email trimmed and lower-cased,
 * the name trimmed (the email when empty), a new random id, the account marked verified with the admin role, and
 * an installer entry in the audit log saying whether the account was created. An account that is already an
 * administrator is left alone and nothing is logged, as there. Parameters: $1 email, $2 name.
 */
export const ADMIN_SQL = `with input as (
  select lower(btrim($1::text, E' \\t\\r\\n')) as email,
         nullif(btrim(coalesce($2::text, ''), E' \\t\\r\\n'), '') as name
), saved as (
  insert into "user" (id, name, email, email_verified, role, created_at, updated_at)
  select gen_random_uuid()::text, coalesce(input.name, input.email), input.email, true, 'admin', now(), now()
  from input
  on conflict (email) do update set role = 'admin', updated_at = now() where "user".role is distinct from 'admin'
  returning email, (xmax = 0) as created
)
insert into audit_events (actor_kind, action, target, details)
select 'installer', 'admin.create', saved.email, jsonb_build_object('created', saved.created) from saved`;

/** Every file under a folder, as paths relative to it, in a stable order. */
function filesUnder(dir: string): string[] {
  return (readdirSync(dir, { recursive: true }) as string[])
    .filter((f) => statSync(join(dir, f)).isFile())
    .sort();
}

/** Reads a finished Cloudflare build and lays out the bundle: the manifest and the files it names. */
export function collectBundle(opts: {
  buildDir: string;
  migrationsDir: string;
  version: string;
  built?: Date;
}): { manifest: Manifest; files: BundleFile[] } {
  const server = join(opts.buildDir, "server");
  const generated = JSON.parse(readFileSync(join(server, "wrangler.json"), "utf8")) as {
    main: string;
    compatibility_date: string;
    compatibility_flags?: string[];
    rules?: Rule[];
    assets?: Record<string, unknown> & { directory?: string };
    triggers?: { crons?: string[] };
  };
  const files: BundleFile[] = [];

  const modules: ManifestModule[] = [];
  for (const name of filesUnder(server).map((f) => f.split(sep).join("/"))) {
    if (posix.basename(name).startsWith(".")) continue; // never .dev.vars or other hidden files
    const contentType = moduleContentType(name, generated.rules ?? []);
    if (!contentType) continue; // wrangler.json and source maps are not part of the Worker
    modules.push({ name, content_type: contentType });
    files.push({ key: `modules/${name}`, source: join(server, name), contentType });
  }
  const main = modules.findIndex((m) => m.name === generated.main);
  if (main < 0) throw new Error(`The build's main module ${generated.main} was not found.`);
  modules.unshift(...modules.splice(main, 1));

  const { directory, binding, ...config } = generated.assets ?? {};
  const assetDir = resolve(server, directory ?? "../client");
  let ignore: string[] = [];
  try {
    ignore = readFileSync(join(assetDir, ".assetsignore"), "utf8").split("\n");
  } catch {}
  for (const meta of ["_headers", "_redirects", "_worker.js"]) {
    try {
      statSync(join(assetDir, meta));
      throw new Error(
        `The build has ${meta}, which this bundle does not carry: add it to the manifest first.`,
      );
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
  }
  const assets: ManifestAsset[] = [];
  const stored = new Set<string>();
  for (const rel of filesUnder(assetDir)) {
    if (assetIgnored(rel, ignore)) continue;
    const source = join(assetDir, rel);
    const contents = readFileSync(source);
    if (contents.length > MAX_ASSET_SIZE) throw new Error(`The asset ${rel} is larger than 25 MiB.`);
    const hash = assetHash(contents, source);
    const contentType = assetContentType(source);
    assets.push({
      path: `/${rel.split(sep).join("/")}`,
      hash,
      size: contents.length,
      content_type: contentType,
    });
    if (!stored.has(hash)) files.push({ key: `assets/${hash}`, source, contentType });
    stored.add(hash);
  }

  const migrations = readMigrations(opts.migrationsDir).map(({ source, ...m }) => {
    files.push({ key: `migrations/${m.name}`, source, contentType: "application/sql" });
    return m;
  });

  const manifest: Manifest = {
    version: opts.version,
    built: (opts.built ?? new Date()).toISOString().replace(/\.\d{3}Z$/, "Z"),
    compatibility_date: generated.compatibility_date,
    compatibility_flags: generated.compatibility_flags ?? [],
    main_module: modules[0].name,
    modules,
    assets: { config: binding ? { ...config, binding } : config, files: assets },
    migrations,
    admin: { sql: ADMIN_SQL },
    crons: generated.triggers?.crons ?? [],
  };
  return { manifest, files };
}

/**
 * A neutral configuration to build with: like scripts/install-plan.ts siteConfig(), with placeholders where a
 * site's own values go. None of these values reach the bundle except the compatibility settings and the crons.
 */
export function templateConfig(root: string) {
  return {
    name: "kanati-lms-template",
    main: join(root, "workers", "app.ts"),
    compatibility_date: "2026-10-01",
    compatibility_flags: ["nodejs_compat"],
    // Cloudflare's own record of each request holds its address; the site writes its own, by path (docs/it/logs-and-alerts.md).
    observability: { enabled: true, logs: { invocation_logs: false } },
    workers_dev: false,
    // Background jobs every 15 minutes, so the database can rest in between.
    triggers: { crons: ["*/15 * * * *"] },
    vars: {
      BASE_URL: "https://lms.example.org",
      CONTENT_URL: "https://lms-content.example.org",
      SITE_NAME: "Kanati LMS",
      EMAIL_FROM: "noreply@lms.example.org",
    },
    send_email: [{ name: "EMAIL", allowed_sender_addresses: ["noreply@lms.example.org"] }],
    r2_buckets: [{ binding: "FILES", bucket_name: "template-files" }],
    hyperdrive: [{ binding: "HYPERDRIVE", id: "00000000000000000000000000000000" }],
  };
}

/** Runs a command, collecting its output; resolves with whether it succeeded. */
function run(cmd: string, args: string[]): Promise<{ ok: boolean; output: string }> {
  return new Promise((done) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    child.stdout.on("data", (d) => {
      output += d;
    });
    child.stderr.on("data", (d) => {
      output += d;
    });
    child.on("close", (code) => done({ ok: code === 0, output }));
  });
}

async function put(key: string, file: string, contentType: string) {
  const args = ["wrangler", "r2", "object", "put", `${BUCKET}/${key}`, "--file", file, "--remote"];
  if (contentType !== "application/null") args.push("--content-type", contentType);
  for (let attempt = 1; ; attempt++) {
    const r = await run("npx", args);
    if (r.ok) return;
    if (attempt === 3) throw new Error(`Could not upload ${key}:\n${r.output}`);
  }
}

async function upload(version: string, out: string, files: BundleFile[]) {
  const buckets = await run("npx", ["wrangler", "r2", "bucket", "list"]);
  if (!buckets.ok) throw new Error(`Could not list the R2 buckets:\n${buckets.output}`);
  if (!new RegExp(`^name:\\s+${BUCKET}\\s*$`, "m").test(buckets.output)) {
    const made = await run("npx", ["wrangler", "r2", "bucket", "create", BUCKET, "--location", "weur"]);
    if (!made.ok) throw new Error(`Could not create the bucket ${BUCKET}:\n${made.output}`);
    console.log(`Created the R2 bucket ${BUCKET}.`);
  }
  const prefix = `releases/${version}`;
  const queue = [...files];
  let sent = 0;
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      for (let f = queue.shift(); f; f = queue.shift()) {
        await put(`${prefix}/${f.key}`, join(out, f.key), f.contentType);
        if (++sent % 25 === 0) console.log(`Uploaded ${sent} of ${files.length} files.`);
      }
    }),
  );
  // The manifest after every file it names, and latest.json last of all.
  await put(`${prefix}/manifest.json`, join(out, "manifest.json"), "application/json");
  const latest = join(out, "..", "latest.json");
  writeFileSync(latest, `${JSON.stringify({ version })}\n`);
  await put("latest.json", latest, "application/json");
  console.log(`Uploaded release ${version} to ${BUCKET} (${files.length + 2} objects).`);
}

async function main() {
  const root = resolve(dirname(new URL(import.meta.url).pathname), "..");
  const args = process.argv.slice(2);
  const version = (JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version: string })
    .version;
  const outArg = args.indexOf("--out");
  const out = resolve(outArg >= 0 ? args[outArg + 1] : join(root, "dist", "installer-bundle", version));

  // Build from clean, with the template configuration and no site's own add-ons. The configuration sits in its
  // own folder, so the build picks up no .dev.vars from the project.
  const work = mkdtempSync(join(tmpdir(), "kanati-bundle-"));
  const configPath = join(work, "wrangler.json");
  writeFileSync(configPath, JSON.stringify(templateConfig(root), null, 2));
  mkdirSync(join(work, "addons"));
  const buildDir = join(root, "build");
  rmSync(buildDir, { recursive: true, force: true });
  const built = spawnSync("npm", ["run", "build:cloudflare"], {
    cwd: root,
    stdio: "inherit",
    env: { ...process.env, KANATI_SITE_CONFIG: configPath, KANATI_ADDONS_DIR: join(work, "addons") },
  });
  rmSync(work, { recursive: true, force: true });
  if (built.status !== 0) throw new Error("The site could not be built.");

  const { manifest, files } = collectBundle({ buildDir, migrationsDir: join(root, "drizzle"), version });
  rmSync(out, { recursive: true, force: true });
  for (const f of files) {
    mkdirSync(dirname(join(out, f.key)), { recursive: true });
    copyFileSync(f.source, join(out, f.key));
  }
  writeFileSync(join(out, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);

  const size = (list: Array<{ size: number }>) => list.reduce((n, f) => n + f.size, 0);
  const moduleBytes = size(manifest.modules.map((m) => statSync(join(out, "modules", m.name))));
  const assetBytes = size(manifest.assets.files);
  const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MB`;
  console.log(
    `Bundle for ${version} written to ${relative(root, out)}: ${manifest.modules.length} modules (${mb(moduleBytes)}), ` +
      `${manifest.assets.files.length} assets (${mb(assetBytes)}), ${manifest.migrations.length} migrations.`,
  );

  if (args.includes("--upload")) await upload(version, out, files);
}

if (import.meta.main) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
