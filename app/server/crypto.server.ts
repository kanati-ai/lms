import { logError } from "./log.ts";

/**
 * Encryption for sensitive values at rest (AES-GCM, Web Crypto, so the same on every host). Keys are derived from
 * the site's secret with HKDF, one key for each purpose, so a value kept for one purpose cannot be read as another.
 *
 * Stored forms (decision 0039):
 * - "v2:<key id>:" + base64 of the random nonce and the ciphertext. The key id is a short fingerprint of the secret
 *   it was written with, so values written under the current and the previous secret can be told apart.
 * - "v1:" + base64 of the nonce and ciphertext: written before decision 0039 with one key for every purpose. Still
 *   read; the re-encrypt script rewrites them as v2.
 *
 * While the site's secret is being changed, the entry points pass the previous secret to `rememberPreviousSecret`,
 * and values are read with whichever secret wrote them. New values are always written with the current secret.
 */

/** What a value is kept for. Each has its own derived key. */
export type Purpose =
  | "profile-field"
  | "ai-key"
  | "xapi-forwarding"
  | "sign-in-check"
  | "feedback-check"
  /** The Stripe key and webhook secret of course purchases (decision 42). */
  | "payments"
  /** The client secrets of single sign-on connections (decision 44). */
  | "sso"
  /** The signing secrets of webhooks (decision 45). */
  | "webhooks"
  /** The read-only keys to the organisation's hosting accounts, for Hosting costs (decision 62). */
  | "hosting"
  /** The reason noted for a person's exam adjustment, which can be about their health (ASVS 6.1.2). */
  | "exam-adjustment-note"
  /** Words searched for, as a page's address carries them (ASVS 8.3.1): bound to one sign-in. */
  | "search-address"
  /** People's names and email addresses, where they are stored (ASVS 6.1.1, decision 0059). */
  | "personal-data";

const PURPOSE_NAMES: Record<Purpose, string> = {
  "profile-field": "personal profile field",
  "ai-key": "AI connection key",
  "xapi-forwarding": "xAPI forwarding secret",
  "sign-in-check": "multi-factor authentication key",
  "feedback-check": "feedback status check",
  payments: "payments key or webhook secret",
  sso: "single sign-on client secret",
  webhooks: "webhook signing secret",
  hosting: "hosting account key",
  "exam-adjustment-note": "exam adjustment note",
  "search-address": "search in a page's address",
  "personal-data": "person's name or email address",
};

const encoder = new TextEncoder();
const SALT = encoder.encode("os-lms");
/**
 * Derived keys by secret, then by label. Keyed by the secret itself (the string the host holds, not a copy), so no
 * new string carrying the secret is made and kept (ASVS 8.3.6). The keys are Web Crypto keys that cannot be
 * exported, so the site's code never holds them as text or bytes.
 */
const keys = new Map<string, Map<string, Promise<CryptoKey>>>();
const keyIds = new Map<string, Promise<string>>();
const previousSecrets = new Map<string, string>();

/** Overwrites bytes that held a secret or a decrypted value once they are no longer needed (ASVS 8.3.6). */
export function wipe(bytes: Uint8Array | ArrayBuffer | null | undefined): void {
  if (!bytes) return;
  (bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)).fill(0);
}

async function hkdfBase(secret: string): Promise<CryptoKey> {
  // Web Crypto takes its own copy of the bytes, so ours are overwritten straight away.
  const raw = encoder.encode(secret);
  try {
    return await crypto.subtle.importKey("raw", raw, "HKDF", false, ["deriveKey", "deriveBits"]);
  } finally {
    wipe(raw);
  }
}

/** The AES key for a label: "profile-fields" is the single key used before decision 0039. */
function keyFor(secret: string, label: string): Promise<CryptoKey> {
  let bySecret = keys.get(secret);
  if (!bySecret) {
    bySecret = new Map();
    keys.set(secret, bySecret);
  }
  let k = bySecret.get(label);
  if (!k) {
    k = (async () =>
      crypto.subtle.deriveKey(
        { name: "HKDF", hash: "SHA-256", salt: SALT, info: encoder.encode(label) },
        await hkdfBase(secret),
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"],
      ))();
    bySecret.set(label, k);
  }
  return k;
}

const LEGACY_LABEL = "profile-fields";
const labelFor = (purpose: Purpose) => `v2/${purpose}`;

const toB64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromB64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const toB64url = (bytes: Uint8Array) =>
  toB64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** A short fingerprint of a secret (8 characters), derived with its own label so it reveals nothing of the keys. */
export function keyIdFor(secret: string): Promise<string> {
  let id = keyIds.get(secret);
  if (!id) {
    id = (async () => {
      const bits = await crypto.subtle.deriveBits(
        { name: "HKDF", hash: "SHA-256", salt: SALT, info: encoder.encode("key-id") },
        await hkdfBase(secret),
        48,
      );
      return toB64url(new Uint8Array(bits));
    })();
    keyIds.set(secret, id);
  }
  return id;
}

/** What a sealed search starts with in an address. */
const SEARCH_MARK = "s.";

/**
 * Words searched for, sealed for a page's address (ASVS 8.3.1): the address, the host's request log and the
 * browser's history then hold no name. Bound to the one sign-in: another session cannot open it.
 */
export async function sealSearch(secret: string, sessionId: string, words: string): Promise<string> {
  return SEARCH_MARK + (await encryptText(secret, `${sessionId}\n${words}`, "search-address"));
}

export const isSealedSearch = (v: string) => v.startsWith(SEARCH_MARK);

/** The words of a sealed search, or "" when it is not one, is damaged or belongs to another sign-in. */
export async function openSearch(secret: string, sessionId: string, value: string): Promise<string> {
  if (!isSealedSearch(value)) return "";
  const read = await readStored(secret, value.slice(SEARCH_MARK.length), "search-address");
  if (!read.ok) return "";
  const at = read.value.indexOf("\n");
  return at >= 0 && read.value.slice(0, at) === sessionId ? read.value.slice(at + 1) : "";
}

/**
 * The site's secret, for the places that have no request to take it from: the database layer, which opens people's
 * names and email addresses wherever a query returns them, and the steps that store them (decision 0059). Each entry
 * point sets it from BETTER_AUTH_SECRET as it starts, as it remembers the previous secret.
 */
let currentSecret: string | undefined;

export function setSiteSecret(secret: string): void {
  currentSecret = secret;
}

/** The site's secret, or an error: nothing about a person is ever stored in the clear for want of it. */
export function siteSecret(): string {
  if (!currentSecret)
    throw new Error("The site's secret has not been set, so people's details cannot be stored.");
  return currentSecret;
}

/** The site's secret if one has been set (reading tolerates its absence: stored values then stay sealed). */
export const siteSecretIfSet = (): string | undefined => currentSecret;

/** The key of a keyed hash (HMAC-SHA-256) for a label, derived from the secret like the encryption keys. */
function hmacKeyFor(secret: string, label: string): Promise<CryptoKey> {
  let bySecret = keys.get(secret);
  if (!bySecret) {
    bySecret = new Map();
    keys.set(secret, bySecret);
  }
  const at = `hmac:${label}`;
  let k = bySecret.get(at);
  if (!k) {
    k = (async () =>
      crypto.subtle.deriveKey(
        { name: "HKDF", hash: "SHA-256", salt: SALT, info: encoder.encode(label) },
        await hkdfBase(secret),
        { name: "HMAC", hash: "SHA-256", length: 256 },
        false,
        ["sign"],
      ))();
    bySecret.set(at, k);
  }
  return k;
}

/**
 * A keyed hash of a word or an address for the search index (decision 0059): the same text always gives the same
 * hash under one secret, and nothing about the text can be worked out from it without the key. Its key is
 * separate from every encryption key (label "v2/person-search").
 */
export async function searchHash(secret: string, text: string): Promise<string> {
  const bytes = encoder.encode(text);
  try {
    const mac = await crypto.subtle.sign("HMAC", await hmacKeyFor(secret, "v2/person-search"), bytes);
    return toB64url(new Uint8Array(mac));
  } finally {
    wipe(bytes);
  }
}

/** The hashes to match while the secret is being changed: the current one's, then the previous one's. */
export async function searchHashes(secret: string, text: string): Promise<string[]> {
  const previous = previousSecretFor(secret);
  return previous
    ? [await searchHash(secret, text), await searchHash(previous, text)]
    : [await searchHash(secret, text)];
}

/** What a stored name, email address or other personal value starts with (decision 0059). */
export const PERSONAL_MARK = "pd:";
/** The same for a value that is not text (a number, a yes or no, a list): its JSON is what is encrypted. */
export const PERSONAL_JSON_MARK = "pdj:";

export const isSealedPersonal = (v: unknown): boolean =>
  typeof v === "string" && (v.startsWith(PERSONAL_MARK) || v.startsWith(PERSONAL_JSON_MARK));

/** A person's name, email address or other text, encrypted to be stored. */
export async function sealPersonal(secret: string, plain: string): Promise<string> {
  return PERSONAL_MARK + (await encryptText(secret, plain, "personal-data"));
}

/** Any other personal value (a score, a yes or no, a set of answers), encrypted as its JSON. */
export async function sealPersonalJson(secret: string, value: unknown): Promise<string> {
  return PERSONAL_JSON_MARK + (await encryptText(secret, JSON.stringify(value ?? null), "personal-data"));
}

/** The body of a sealed personal value in the site's usual stored form, and whether it is JSON. */
export function personalBody(stored: string): { body: string; json: boolean } {
  return stored.startsWith(PERSONAL_JSON_MARK)
    ? { body: stored.slice(PERSONAL_JSON_MARK.length), json: true }
    : { body: stored.slice(PERSONAL_MARK.length), json: false };
}

/**
 * A stored personal value as it was given, or undefined when it cannot be read (it is then left as stored, and the
 * failure is in the site's log). Values that are not sealed are returned as they are.
 */
export async function openPersonal(secret: string, stored: unknown): Promise<unknown> {
  if (!isSealedPersonal(stored)) return stored;
  const { body, json } = personalBody(stored as string);
  const plain = await decryptText(secret, body, "personal-data");
  if (plain === null) return undefined;
  return json ? JSON.parse(plain) : plain;
}

/**
 * Tells the encryption which secret the site used before its current one, while values are being re-encrypted.
 * Called by each entry point with BETTER_AUTH_SECRET and BETTER_AUTH_SECRET_PREVIOUS; no previous secret forgets it.
 */
export function rememberPreviousSecret(current: string, previous: string | undefined): void {
  if (previous && previous !== current) previousSecrets.set(current, previous);
  else previousSecrets.delete(current);
}

/** The previous secret remembered for a current one, if any. */
export const previousSecretFor = (current: string): string | undefined => previousSecrets.get(current);

async function seal(key: CryptoKey, plain: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = encoder.encode(plain);
  let data: Uint8Array;
  try {
    data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, bytes));
  } finally {
    wipe(bytes);
  }
  const out = new Uint8Array(iv.length + data.length);
  out.set(iv);
  out.set(data, iv.length);
  return toB64(out);
}

async function open(key: CryptoKey, body: string): Promise<string | null> {
  try {
    const all = fromB64(body);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: all.slice(0, 12) }, key, all.slice(12));
    try {
      return new TextDecoder().decode(plain);
    } finally {
      wipe(plain);
    }
  } catch {
    return null;
  }
}

export async function encryptText(secret: string, plain: string, purpose: Purpose): Promise<string> {
  return `v2:${await keyIdFor(secret)}:${await seal(await keyFor(secret, labelFor(purpose)), plain)}`;
}

/** Only for tests and for showing that old values are still read: the form written before decision 0039. */
export async function encryptLegacyText(secret: string, plain: string): Promise<string> {
  return `v1:${await seal(await keyFor(secret, LEGACY_LABEL), plain)}`;
}

export type ReadResult =
  | {
      ok: true;
      value: string /** True when it is already in the current form under the current secret. */;
      current: boolean;
    }
  | { ok: false; reason: "unknown-form" | "no-matching-secret" | "damaged" };

/** Reads a stored value with the current secret or, while one is remembered, the previous one. */
export async function readStored(secret: string, stored: string, purpose: Purpose): Promise<ReadResult> {
  const previous = previousSecretFor(secret);
  if (stored.startsWith("v2:")) {
    const end = stored.indexOf(":", 3);
    if (end < 0) return { ok: false, reason: "unknown-form" };
    const id = stored.slice(3, end);
    const body = stored.slice(end + 1);
    const which =
      id === (await keyIdFor(secret))
        ? secret
        : previous && id === (await keyIdFor(previous))
          ? previous
          : null;
    if (!which) return { ok: false, reason: "no-matching-secret" };
    const value = await open(await keyFor(which, labelFor(purpose)), body);
    return value === null ? { ok: false, reason: "damaged" } : { ok: true, value, current: which === secret };
  }
  if (stored.startsWith("v1:")) {
    const body = stored.slice(3);
    for (const s of previous ? [secret, previous] : [secret]) {
      const value = await open(await keyFor(s, LEGACY_LABEL), body);
      if (value !== null) return { ok: true, value, current: false };
    }
    return { ok: false, reason: "no-matching-secret" };
  }
  return { ok: false, reason: "unknown-form" };
}

const REASONS: Record<Exclude<ReadResult, { ok: true }>["reason"], string> = {
  "unknown-form": "it is not in a form the site writes",
  "no-matching-secret": "neither the site's secret nor its previous secret wrote it",
  damaged: "it has been changed or damaged since it was written",
};

/**
 * The stored value, or null if it cannot be read. A value that cannot be read is reported in the site's log (its
 * purpose and why, never the value or the secret), so a changed secret shows up rather than passing as empty.
 */
export async function decryptText(secret: string, stored: string, purpose: Purpose): Promise<string | null> {
  const read = await readStored(secret, stored, purpose);
  if (read.ok) return read.value;
  logError(
    "secret.unreadable",
    new Error(`A stored ${PURPOSE_NAMES[purpose]} could not be read: ${REASONS[read.reason]}.`),
    {
      purpose,
      reason: read.reason,
    },
  );
  return null;
}

/**
 * For the re-encrypt script: the value written again under the current secret, or "current" when it already is,
 * or "unreadable".
 */
export async function reencrypt(
  secret: string,
  stored: string,
  purpose: Purpose,
): Promise<{ status: "current" } | { status: "rewritten"; value: string } | { status: "unreadable" }> {
  const read = await readStored(secret, stored, purpose);
  if (!read.ok) return { status: "unreadable" };
  if (read.current) return { status: "current" };
  return { status: "rewritten", value: await encryptText(secret, read.value, purpose) };
}
