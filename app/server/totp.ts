/**
 * Time-based one-time codes for the second sign-in check (decision 0034): RFC 6238 with 30-second steps, SHA-1
 * and 6 digits, which every common authenticator app supports. Web Crypto only, so the same on every host.
 */

export const STEP_SECONDS = 30;
const DIGITS = 6;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** A new random key for an authenticator app: 20 bytes, written in base 32 as the apps expect. */
export function newSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  try {
    return toBase32(bytes);
  } finally {
    bytes.fill(0);
  }
}

export function toBase32(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function fromBase32(text: string): Uint8Array<ArrayBuffer> {
  const clean = text.toUpperCase().replace(/[\s=-]/g, "");
  const out: number[] = [];
  let bits = 0;
  let value = 0;
  for (const c of clean) {
    const i = ALPHABET.indexOf(c);
    if (i < 0) throw new Error("Not a base 32 key.");
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  const bytes = new Uint8Array(out);
  out.fill(0);
  return bytes;
}

/** The time step a moment falls in. */
export const stepAt = (at: Date) => Math.floor(at.getTime() / 1000 / STEP_SECONDS);

/** The code for one time step (RFC 4226's truncation over the step number). */
export async function codeFor(key: Uint8Array<ArrayBuffer>, step: number, digits = DIGITS): Promise<string> {
  const counter = new Uint8Array(8);
  let n = step;
  for (let i = 7; i >= 0; i--) {
    counter[i] = n & 255;
    n = Math.floor(n / 256);
  }
  const hmacKey = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", hmacKey, counter));
  const offset = mac[mac.length - 1] & 15;
  const binary =
    ((mac[offset] & 127) << 24) | (mac[offset + 1] << 16) | (mac[offset + 2] << 8) | mac[offset + 3];
  mac.fill(0);
  return String(binary % 10 ** digits).padStart(digits, "0");
}

/**
 * The step a code matches, allowing one step either side for a phone's clock being slightly out, or null. A step
 * at or before `notAfter` is never accepted again, so a code works once.
 */
export async function matchingStep(
  secret: string,
  code: string,
  at: Date,
  notAfter: number | null = null,
): Promise<number | null> {
  const digits = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(digits)) return null;
  const key = fromBase32(secret);
  try {
    const now = stepAt(at);
    for (const step of [now, now - 1, now + 1]) {
      if (notAfter !== null && step <= notAfter) continue;
      if ((await codeFor(key, step)) === digits) return step;
    }
    return null;
  } finally {
    // The key's bytes are overwritten once the code is checked (ASVS 8.3.6); Web Crypto kept its own copy.
    key.fill(0);
  }
}

/** The address an authenticator app reads from the QR code. */
export function appAddress(secret: string, siteName: string, account: string): string {
  const label = encodeURIComponent(`${siteName}:${account}`);
  const params = new URLSearchParams({
    secret,
    issuer: siteName,
    algorithm: "SHA1",
    digits: "6",
    period: "30",
  });
  return `otpauth://totp/${label}?${params}`;
}
