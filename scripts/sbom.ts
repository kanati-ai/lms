/**
 * The component list (software bill of materials) of every third-party package a site installs, in CycloneDX 1.5
 * JSON, made from package-lock.json (docs/security/components.md, "The component list"; test LF10). It lists exactly
 * what the production install (`npm ci --omit=dev --omit=optional`, decision 0036) gives a site: build and test
 * tools, and the optional packages they bring, are left out, as a site never installs them.
 *
 *   node scripts/sbom.ts                 writes the list to the standard output
 *   node scripts/sbom.ts <file>          writes it to <file>
 *
 * the release script writes it as sbom.cdx.json with every release, and GitHub's checks keep a copy for
 * every version they check. Nothing is fetched: the list is the lock file's own record of each package.
 */
import { readFileSync, writeFileSync } from "node:fs";

type LockEntry = {
  version?: string;
  dev?: boolean;
  devOptional?: boolean;
  optional?: boolean;
  link?: boolean;
  license?: string;
  integrity?: string;
  resolved?: string;
};
export type Lock = { packages: Record<string, LockEntry> };

export type Component = {
  type: "library";
  "bom-ref": string;
  group?: string;
  name: string;
  version: string;
  purl: string;
  licenses?: { expression: string }[];
  hashes?: { alg: "SHA-512" | "SHA-384" | "SHA-256" | "SHA-1"; content: string }[];
  externalReferences?: { type: "distribution"; url: string }[];
};

export type Bom = {
  bomFormat: "CycloneDX";
  specVersion: "1.5";
  version: 1;
  metadata: {
    timestamp: string;
    component: { type: "application"; name: string; version: string; "bom-ref": string };
  };
  components: Component[];
};

const HASH_NAMES = { sha512: "SHA-512", sha384: "SHA-384", sha256: "SHA-256", sha1: "SHA-1" } as const;

/** The lock file's integrity value as a CycloneDX hash, in hexadecimal. */
function hashOf(integrity: string | undefined): Component["hashes"] {
  const m = integrity?.match(/^(sha512|sha384|sha256|sha1)-(.+)$/);
  if (!m) return undefined;
  const hex = Buffer.from(m[2] as string, "base64").toString("hex");
  return [{ alg: HASH_NAMES[m[1] as keyof typeof HASH_NAMES], content: hex }];
}

/** The component list for the packages in `lock` that a site installs. */
export function componentList(lock: Lock, product: { name: string; version: string }, now = new Date()): Bom {
  const seen = new Map<string, Component>();
  for (const [path, entry] of Object.entries(lock.packages)) {
    if (!path.startsWith("node_modules/") || entry.link || !entry.version) continue;
    if (entry.dev || entry.devOptional || entry.optional) continue;
    const full = path.split("node_modules/").pop() as string;
    const scoped = full.startsWith("@");
    const group = scoped ? full.split("/")[0] : undefined;
    const name = scoped ? full.split("/").slice(1).join("/") : full;
    const purl = `pkg:npm/${group ? `${encodeURIComponent(group)}/` : ""}${name}@${entry.version}`;
    if (seen.has(purl)) continue;
    const c: Component = { type: "library", "bom-ref": purl, name, version: entry.version, purl };
    if (group) c.group = group;
    if (entry.license) c.licenses = [{ expression: entry.license }];
    const hashes = hashOf(entry.integrity);
    if (hashes) c.hashes = hashes;
    if (entry.resolved) c.externalReferences = [{ type: "distribution", url: entry.resolved }];
    seen.set(purl, c);
  }
  return {
    bomFormat: "CycloneDX",
    specVersion: "1.5",
    version: 1,
    metadata: {
      timestamp: now.toISOString(),
      component: {
        type: "application",
        name: product.name,
        version: product.version,
        "bom-ref": `pkg:npm/${product.name}@${product.version}`,
      },
    },
    components: [...seen.values()].sort((a, b) => a.purl.localeCompare(b.purl)),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const lock = JSON.parse(readFileSync("package-lock.json", "utf8")) as Lock;
  const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
  const text = `${JSON.stringify(componentList(lock, { name: "kanati-lms", version: pkg.version }), null, 2)}\n`;
  const out = process.argv[2];
  if (out) {
    writeFileSync(out, text);
    console.log(`The component list is in ${out}.`);
  } else process.stdout.write(text);
}
