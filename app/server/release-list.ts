/**
 * The release list (decision 27): every released version, its date and notes, whether it carries an urgent
 * security fix, and the oldest version that can update straight to it. It is signed with the maker's key so a
 * site can trust it before telling its administrators about a new version. Shared by the release script, which
 * writes and signs it, and the site, which checks it.
 */

export interface Release {
  version: string;
  /** ISO date, YYYY-MM-DD. */
  date: string;
  urgent: boolean;
  /** The oldest version that can update straight to this one. */
  updatesFrom: string;
  notes: string[];
}

export interface ReleaseList {
  product: string;
  releases: Release[];
}

export interface SignedReleaseList {
  list: ReleaseList;
  /** Ed25519 signature over the list's canonical form, base64. */
  signature: string;
}

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

/** "12 November 2026" as 2026-11-12. */
function isoDate(text: string): string {
  const m = text.trim().match(/^(\d{1,2}) ([A-Za-z]+) (\d{4})$/);
  const month = m ? MONTHS.indexOf((m[2] as string).toLowerCase()) : -1;
  if (!m || month < 0) throw new Error(`Not a date: "${text}"`);
  return `${m[3]}-${String(month + 1).padStart(2, "0")}-${(m[1] as string).padStart(2, "0")}`;
}

/** Numeric comparison of x.y.z versions. */
/** A released version: three numbers, with an optional pre-release label such as 1.0.0-beta or 1.0.0-beta.2. */
export const VERSION = /^\d+\.\d+\.\d+(-[0-9A-Za-z]+(\.[0-9A-Za-z]+)*)?$/;

/**
 * Orders versions as semantic versioning does: by the three numbers, then a pre-release (1.0.0-beta) before its
 * release (1.0.0), and pre-releases by their labels, numbers numerically (beta.2 before beta.10).
 */
export function compareVersions(a: string, b: string): number {
  const [coreA = "", preA] = a.split(/-(.*)/s);
  const [coreB = "", preB] = b.split(/-(.*)/s);
  const pa = coreA.split(".").map(Number);
  const pb = coreB.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  if (!preA && !preB) return 0;
  if (!preA) return 1;
  if (!preB) return -1;
  const ia = preA.split(".");
  const ib = preB.split(".");
  for (let i = 0; i < Math.max(ia.length, ib.length); i++) {
    const x = ia[i];
    const y = ib[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const nx = /^\d+$/.test(x);
    const ny = /^\d+$/.test(y);
    if (nx && ny && Number(x) !== Number(y)) return Number(x) - Number(y);
    if (nx !== ny) return nx ? -1 : 1;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

/**
 * Reads the released versions from CHANGELOG.md, newest first. Two marker lines in a version's notes are read and
 * left out of its notes: "- Urgent security fix." marks it urgent, and "- Updates from: 0.4.0" names the oldest
 * version that can update straight to it (otherwise the first release).
 */
export function releasesFromChangelog(changelog: string): Release[] {
  const parts = changelog.split(/^## /m).slice(1);
  const found: Release[] = [];
  for (const part of parts) {
    const head = part.match(/^(\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?) \(([^)]+)\)\s*\n/);
    if (!head) continue;
    const body = part.slice((head[0] as string).length);
    const lines = body.split("\n");
    const notes: string[] = [];
    let urgent = false;
    let updatesFrom = "";
    let current: string | null = null;
    const flush = () => {
      if (current !== null) notes.push(current.trim());
      current = null;
    };
    for (const line of lines) {
      if (/^- /.test(line)) {
        flush();
        const text = line.slice(2).trim();
        if (/^Urgent security fix\.?$/i.test(text)) urgent = true;
        else if (/^Updates from: \d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/.test(text))
          updatesFrom = text.slice("Updates from: ".length);
        else current = text;
      } else if (current !== null && /^\s+\S/.test(line)) {
        current += ` ${line.trim()}`;
      } else if (line.trim() && current === null && !/^- /.test(line)) {
        notes.push(line.trim());
      }
    }
    flush();
    found.push({ version: head[1] as string, date: isoDate(head[2] as string), urgent, updatesFrom, notes });
  }
  found.sort((a, b) => compareVersions(b.version, a.version));
  const oldest = found[found.length - 1]?.version ?? "";
  for (const r of found) if (!r.updatesFrom) r.updatesFrom = oldest;
  return found;
}

/** JSON with object keys sorted at every level, so the same list always signs to the same bytes. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const o = value as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

const b64 = {
  to: (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)),
  from: (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0)),
};

/** Whether a signature by the maker's key (raw, base64) holds for this content: any signed file Kanati publishes. */
export async function sealHolds(content: unknown, signature: string, publicKeyRaw: string): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey("raw", b64.from(publicKeyRaw), { name: "Ed25519" }, false, [
      "verify",
    ]);
    return await crypto.subtle.verify(
      { name: "Ed25519" },
      key,
      b64.from(signature),
      new TextEncoder().encode(canonical(content)),
    );
  } catch {
    return false;
  }
}

/** Signs any content with an Ed25519 private key (PKCS #8, base64), as the release list is signed. */
export async function signContent(content: unknown, privateKeyPkcs8: string): Promise<string> {
  const key = await crypto.subtle.importKey("pkcs8", b64.from(privateKeyPkcs8), { name: "Ed25519" }, false, [
    "sign",
  ]);
  const sig = await crypto.subtle.sign(
    { name: "Ed25519" },
    key,
    new TextEncoder().encode(canonical(content)),
  );
  return b64.to(new Uint8Array(sig));
}

/** Signs a list with an Ed25519 private key (PKCS #8, base64). */
export async function signReleaseList(
  list: ReleaseList,
  privateKeyPkcs8: string,
): Promise<SignedReleaseList> {
  const key = await crypto.subtle.importKey("pkcs8", b64.from(privateKeyPkcs8), { name: "Ed25519" }, false, [
    "sign",
  ]);
  const sig = await crypto.subtle.sign({ name: "Ed25519" }, key, new TextEncoder().encode(canonical(list)));
  return { list, signature: b64.to(new Uint8Array(sig)) };
}

/**
 * Checks a signed list against the maker's public key (raw, base64). Returns the list only when the signature
 * holds and the list has the expected shape; anything else returns null, so a site never acts on an altered list.
 */
export async function verifyReleaseList(file: unknown, publicKeyRaw: string): Promise<ReleaseList | null> {
  if (!file || typeof file !== "object") return null;
  const { list, signature } = file as Partial<SignedReleaseList>;
  if (!list || typeof signature !== "string" || !Array.isArray(list.releases)) return null;
  if (!(await sealHolds(list, signature, publicKeyRaw))) return null;
  const valid = list.releases.every(
    (r) =>
      VERSION.test(r.version) &&
      /^\d{4}-\d{2}-\d{2}$/.test(r.date) &&
      typeof r.urgent === "boolean" &&
      VERSION.test(r.updatesFrom) &&
      Array.isArray(r.notes) &&
      r.notes.every((n) => typeof n === "string"),
  );
  return valid ? list : null;
}
