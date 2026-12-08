/**
 * Signing webhook messages the Standard Webhooks way (decision 45), with Web Crypto, so it is the same on
 * Cloudflare and Node.js. The signed content is the message's id, its timestamp in seconds and its body, joined by
 * full stops; the signature is HMAC-SHA256 with the secret's bytes, in base64, written `v1,<signature>`. Several
 * signatures are separated by spaces, which is how a receiver keeps working while a secret is replaced.
 */

const encoder = new TextEncoder();
export const SECRET_PREFIX = "whsec_";
/** Bytes of randomness in a new secret: within the specification's 24 to 64. */
const SECRET_BYTES = 32;

const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
function fromBase64(text: string): Uint8Array<ArrayBuffer> | null {
  try {
    return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

/** A new signing secret: whsec_ and 32 random bytes in base64. */
export function newSecret(): string {
  const bytes = new Uint8Array(SECRET_BYTES);
  crypto.getRandomValues(bytes);
  return `${SECRET_PREFIX}${toBase64(bytes)}`;
}

/** The secret's key bytes, or null when it isn't a whsec_ secret of 24 to 64 bytes. */
export function secretBytes(secret: string): Uint8Array<ArrayBuffer> | null {
  if (!secret.startsWith(SECRET_PREFIX)) return null;
  const bytes = fromBase64(secret.slice(SECRET_PREFIX.length));
  return bytes && bytes.length >= 24 && bytes.length <= 64 ? bytes : null;
}

async function hmac(key: Uint8Array<ArrayBuffer>, content: string): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, encoder.encode(content)));
}

/** The content a signature covers: id.timestamp.body. */
export const signedContent = (id: string, timestamp: number, body: string) => `${id}.${timestamp}.${body}`;

/** The webhook-signature header for a message: one `v1,` signature for each secret given, separated by spaces. */
export async function signatureHeader(
  secrets: readonly string[],
  id: string,
  timestamp: number,
  body: string,
): Promise<string> {
  const out: string[] = [];
  for (const s of secrets) {
    const key = secretBytes(s);
    if (!key) throw new Error("A webhook signing secret could not be read.");
    out.push(`v1,${toBase64(await hmac(key, signedContent(id, timestamp, body)))}`);
  }
  return out.join(" ");
}

function same(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

/**
 * What a receiver does, here for the tests and as the guide's example: true when the timestamp is within the
 * tolerance (five minutes either way) and any `v1` signature matches the body exactly as received, compared in
 * constant time.
 */
export async function verifySignature(
  secret: string,
  headers: { id: string; timestamp: string; signature: string },
  body: string,
  now = Date.now(),
  toleranceSeconds = 300,
): Promise<boolean> {
  const key = secretBytes(secret);
  const ts = Number(headers.timestamp);
  if (!key || !/^\d{1,12}$/.test(headers.timestamp) || !headers.id) return false;
  if (Math.abs(now / 1000 - ts) > toleranceSeconds) return false;
  const expected = await hmac(key, signedContent(headers.id, ts, body));
  return headers.signature
    .split(" ")
    .filter((s) => s.startsWith("v1,"))
    .some((s) => {
      const got = fromBase64(s.slice(3));
      return got !== null && same(got, expected);
    });
}
