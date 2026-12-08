/**
 * Checking what a passkey or security key sends (W3C Web Authentication, level 2), with Web Crypto only, so the same
 * on every host (ASVS 4.0.3 V2.3.2; docs/features/sign-in-and-sessions.md). It reads the authenticator's CBOR and
 * COSE key, and checks the challenge, the site's address, user presence and verification, the signature and the
 * counter. Attestation (which make of key it is) is not asked for: any key the person chooses may be used.
 */

export const ALGORITHMS = [-7, -8, -257] as const;
type Algorithm = (typeof ALGORITHMS)[number];

export const toB64url = (bytes: Uint8Array) => {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
export function fromB64url(text: unknown): Uint8Array<ArrayBuffer> {
  if (typeof text !== "string" || !/^[A-Za-z0-9_-]*$/.test(text)) throw new Refused("Not base64url.");
  const b = atob(
    text
      .replace(/-/g, "+")
      .replace(/_/g, "/")
      .padEnd(Math.ceil(text.length / 4) * 4, "="),
  );
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

export class Refused extends Error {}

const byteAt = (a: Uint8Array, i: number) => a[i] ?? 0;

// ---- CBOR (RFC 8949): only what authenticators write, with limits so nothing can make it loop or grow ----

type Cbor = number | string | Uint8Array | boolean | null | Cbor[] | Map<Cbor, Cbor>;

function decodeCbor(bytes: Uint8Array, start = 0): { value: Cbor; end: number } {
  let at = start;
  const byte = () => {
    if (at >= bytes.length) throw new Refused("CBOR ends too soon.");
    return byteAt(bytes, at++);
  };
  const length = (info: number): number => {
    if (info < 24) return info;
    if (info === 24) return byte();
    if (info === 25) return (byte() << 8) | byte();
    if (info === 26) return ((byte() << 24) >>> 0) + (byte() << 16) + (byte() << 8) + byte();
    throw new Refused("CBOR length not supported.");
  };
  const item = (depth: number): Cbor => {
    if (depth > 8) throw new Refused("CBOR nested too deeply.");
    const first = byte();
    const major = first >> 5;
    const info = first & 31;
    if (major === 7) {
      if (info === 20) return false;
      if (info === 21) return true;
      if (info === 22) return null;
      throw new Refused("CBOR value not supported.");
    }
    const n = length(info);
    switch (major) {
      case 0:
        return n;
      case 1:
        return -1 - n;
      case 2:
      case 3: {
        if (at + n > bytes.length) throw new Refused("CBOR ends too soon.");
        const b = bytes.slice(at, at + n);
        at += n;
        return major === 2 ? b : new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(b);
      }
      case 4: {
        if (n > 64) throw new Refused("CBOR array too long.");
        return Array.from({ length: n }, () => item(depth + 1));
      }
      case 5: {
        if (n > 64) throw new Refused("CBOR map too long.");
        const m = new Map<Cbor, Cbor>();
        for (let i = 0; i < n; i++) {
          const k = item(depth + 1);
          m.set(k, item(depth + 1));
        }
        return m;
      }
      default:
        throw new Refused("CBOR type not supported.");
    }
  };
  const value = item(0);
  return { value, end: at };
}

// ---- Authenticator data ----

type AuthData = {
  rpIdHash: Uint8Array;
  up: boolean;
  uv: boolean;
  counter: number;
  credential?: { id: Uint8Array; publicKey: Uint8Array };
};

function readAuthData(bytes: Uint8Array): AuthData {
  if (bytes.length < 37) throw new Refused("Authenticator data too short.");
  const flags = byteAt(bytes, 32);
  const counter =
    ((byteAt(bytes, 33) << 24) >>> 0) +
    (byteAt(bytes, 34) << 16) +
    (byteAt(bytes, 35) << 8) +
    byteAt(bytes, 36);
  const out: AuthData = { rpIdHash: bytes.slice(0, 32), up: !!(flags & 1), uv: !!(flags & 4), counter };
  if (flags & 0x40) {
    if (bytes.length < 55) throw new Refused("Credential data too short.");
    const idLength = (byteAt(bytes, 53) << 8) | byteAt(bytes, 54);
    if (idLength < 16 || idLength > 1023 || 55 + idLength > bytes.length)
      throw new Refused("Credential id not readable.");
    const id = bytes.slice(55, 55 + idLength);
    const { end } = decodeCbor(bytes, 55 + idLength);
    out.credential = { id, publicKey: bytes.slice(55 + idLength, end) };
  }
  return out;
}

// ---- COSE keys (RFC 9053) ----

function coseMap(publicKey: Uint8Array): Map<Cbor, Cbor> {
  const { value } = decodeCbor(publicKey);
  if (!(value instanceof Map)) throw new Refused("Key not readable.");
  return value;
}

const bytesOf = (v: Cbor | undefined) => {
  if (!(v instanceof Uint8Array)) throw new Refused("Key not readable.");
  return v;
};

/** The algorithm a COSE key says it is for, if the site accepts it. */
export function keyAlgorithm(publicKey: Uint8Array): Algorithm {
  const alg = coseMap(publicKey).get(3);
  if (!ALGORITHMS.includes(alg as Algorithm)) throw new Refused("That kind of key is not accepted.");
  return alg as Algorithm;
}

async function importCose(publicKey: Uint8Array): Promise<{ key: CryptoKey; alg: Algorithm }> {
  const m = coseMap(publicKey);
  const alg = keyAlgorithm(publicKey);
  const kty = m.get(1);
  if (alg === -7) {
    if (kty !== 2 || m.get(-1) !== 1) throw new Refused("Key not readable.");
    const jwk = { kty: "EC", crv: "P-256", x: toB64url(bytesOf(m.get(-2))), y: toB64url(bytesOf(m.get(-3))) };
    const key = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, [
      "verify",
    ]);
    return { key, alg };
  }
  if (alg === -8) {
    if (kty !== 1 || m.get(-1) !== 6) throw new Refused("Key not readable.");
    const key = await crypto.subtle.importKey(
      "jwk",
      { kty: "OKP", crv: "Ed25519", x: toB64url(bytesOf(m.get(-2))) },
      { name: "Ed25519" },
      false,
      ["verify"],
    );
    return { key, alg };
  }
  if (kty !== 3) throw new Refused("Key not readable.");
  const jwk = { kty: "RSA", n: toB64url(bytesOf(m.get(-1))), e: toB64url(bytesOf(m.get(-2))), alg: "RS256" };
  const key = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  return { key, alg };
}

/** An ECDSA signature as DER (what authenticators send), as the r||s pair Web Crypto checks. */
function derToRaw(der: Uint8Array): Uint8Array<ArrayBuffer> {
  if (der[0] !== 0x30) throw new Refused("Signature not readable.");
  let at = 2;
  const part = () => {
    if (der[at] !== 0x02) throw new Refused("Signature not readable.");
    const n = byteAt(der, at + 1);
    let v = der.slice(at + 2, at + 2 + n);
    at += 2 + n;
    while (v.length > 32 && v[0] === 0) v = v.slice(1);
    if (v.length > 32) throw new Refused("Signature not readable.");
    const out = new Uint8Array(32);
    out.set(v, 32 - v.length);
    return out;
  };
  const r = part();
  const s = part();
  const raw = new Uint8Array(64);
  raw.set(r, 0);
  raw.set(s, 32);
  return raw;
}

// ---- The two ceremonies ----

const sha256 = async (b: Uint8Array) =>
  new Uint8Array(await crypto.subtle.digest("SHA-256", b as Uint8Array<ArrayBuffer>));
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

type Expect = { challenge: string; origin: string; rpId: string };

/** Reads and checks what the browser said it was asked (clientDataJSON). */
function clientData(text: Uint8Array, type: string, e: Expect) {
  let c: { type?: unknown; challenge?: unknown; origin?: unknown; crossOrigin?: unknown };
  try {
    c = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(text));
  } catch {
    throw new Refused("The browser's answer is not readable.");
  }
  if (c.type !== type) throw new Refused("The answer is for something else.");
  if (c.challenge !== e.challenge) throw new Refused("The answer is not for this request.");
  if (c.origin !== e.origin) throw new Refused("The answer was made for another site.");
  if (c.crossOrigin === true) throw new Refused("The answer was made inside another site.");
}

async function checkAuthData(a: AuthData, e: Expect) {
  if (!same(a.rpIdHash, await sha256(new TextEncoder().encode(e.rpId))))
    throw new Refused("The key was made for another site.");
  if (!a.up) throw new Refused("The key did not show that someone was there.");
  // User verification (a PIN, fingerprint or face on the key itself) makes the key two factors on its own.
  if (!a.uv) throw new Refused("The key did not check it was you (a PIN, fingerprint or face).");
}

type Json = Record<string, unknown>;
const responseOf = (credential: unknown): Json => {
  const c = credential as Json | null;
  if (!c || typeof c !== "object" || c.type !== "public-key" || typeof c.response !== "object" || !c.response)
    throw new Refused("Not a passkey's answer.");
  return c.response as Json;
};

/** A new key's answer (navigator.credentials.create): its id, public key and counter, once checked. */
export async function readRegistration(credential: unknown, e: Expect) {
  const r = responseOf(credential);
  clientData(fromB64url(r.clientDataJSON), "webauthn.create", e);
  const { value } = decodeCbor(fromB64url(r.attestationObject));
  if (!(value instanceof Map)) throw new Refused("The key's answer is not readable.");
  const auth = readAuthData(bytesOf(value.get("authData") ?? undefined));
  await checkAuthData(auth, e);
  if (!auth.credential) throw new Refused("The key sent no public key.");
  const alg = keyAlgorithm(auth.credential.publicKey);
  await importCose(auth.credential.publicKey);
  return {
    credentialId: toB64url(auth.credential.id),
    publicKey: toB64url(auth.credential.publicKey),
    algorithm: alg,
    counter: auth.counter,
  };
}

/** The credential id an answer names, before its key is looked up. */
export const credentialIdOf = (credential: unknown): string => {
  const c = credential as Json | null;
  if (!c || typeof c.rawId !== "string") throw new Refused("Not a passkey's answer.");
  return toB64url(fromB64url(c.rawId));
};

/** A sign-in's answer (navigator.credentials.get), checked against the key kept for it. Returns the new counter. */
export async function checkAssertion(
  credential: unknown,
  e: Expect,
  kept: { publicKey: string; counter: number; userHandle: string },
): Promise<number> {
  const r = responseOf(credential);
  const clientJSON = fromB64url(r.clientDataJSON);
  clientData(clientJSON, "webauthn.get", e);
  const authBytes = fromB64url(r.authenticatorData);
  const auth = readAuthData(authBytes);
  await checkAuthData(auth, e);
  if (r.userHandle !== null && r.userHandle !== undefined && r.userHandle !== kept.userHandle)
    throw new Refused("The key belongs to someone else.");
  const { key, alg } = await importCose(fromB64url(kept.publicKey));
  const signed = new Uint8Array(authBytes.length + 32);
  signed.set(authBytes, 0);
  signed.set(await sha256(clientJSON), authBytes.length);
  const sig = fromB64url(r.signature);
  const ok =
    alg === -7
      ? await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, derToRaw(sig), signed)
      : alg === -8
        ? await crypto.subtle.verify({ name: "Ed25519" }, key, sig, signed)
        : await crypto.subtle.verify({ name: "RSASSA-PKCS1-v1_5" }, key, sig, signed);
  if (!ok) throw new Refused("The key's signature is not right.");
  // A counter that does not go up means the key has been copied (keys that never count send 0 every time).
  if ((auth.counter !== 0 || kept.counter !== 0) && auth.counter <= kept.counter)
    throw new Refused("The key's counter went backwards, so it may have been copied.");
  return auth.counter;
}
