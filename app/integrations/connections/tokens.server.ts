import { previousSecretFor } from "~/server/crypto.server";
import { ACCESS_TOKEN_SECONDS, TOKEN_START } from "./model";

/**
 * Short-lived access tokens for the API (ASVS 3.5.2; decision 0058). Another system sends its connection's key once
 * to POST /api/v1/token (the OAuth 2.0 client credentials grant, RFC 6749 section 4.4) and gets a token that works
 * for 15 minutes. The token holds the connection's id, a fingerprint of the key it was made with and its times,
 * signed with a key derived from the site's secret (HMAC-SHA-256), so nothing needs storing; every request still
 * reads the connection, so a revoked connection or replaced key ends its tokens at once.
 */

export type TokenClaims = { sub: string; kf: string; iat: number; exp: number };

const encoder = new TextEncoder();
const keys = new Map<string, Promise<CryptoKey>>();

function signingKey(secret: string): Promise<CryptoKey> {
  let k = keys.get(secret);
  if (!k) {
    k = (async () =>
      crypto.subtle.deriveKey(
        {
          name: "HKDF",
          hash: "SHA-256",
          salt: encoder.encode("os-lms"),
          info: encoder.encode("api-access-token"),
        },
        await crypto.subtle.importKey("raw", encoder.encode(secret), "HKDF", false, ["deriveKey"]),
        { name: "HMAC", hash: "SHA-256", length: 256 },
        false,
        ["sign", "verify"],
      ))();
    keys.set(secret, k);
  }
  return k;
}

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const fromB64url = (text: string) =>
  Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

/** The part of a key's stored hash a token carries, so a replaced key ends the tokens made with the old one. */
export const keyFingerprint = (keyHash: string) => keyHash.slice(0, 16);

/** A new token for a connection, and how many seconds it works for. */
export async function issueToken(
  secret: string,
  connection: { id: string; keyHash: string },
  now = Date.now(),
): Promise<{ token: string; expiresIn: number }> {
  const iat = Math.floor(now / 1000);
  const claims: TokenClaims = {
    sub: connection.id,
    kf: keyFingerprint(connection.keyHash),
    iat,
    exp: iat + ACCESS_TOKEN_SECONDS,
  };
  const body = `${TOKEN_START}${b64url(encoder.encode(JSON.stringify(claims)))}`;
  const sig = new Uint8Array(
    await crypto.subtle.sign("HMAC", await signingKey(secret), encoder.encode(body)),
  );
  return { token: `${body}.${b64url(sig)}`, expiresIn: ACCESS_TOKEN_SECONDS };
}

const TOKEN = /^kat_([A-Za-z0-9_-]{20,400})\.([A-Za-z0-9_-]{43})$/;

/**
 * What a token says, once its signature is checked (with the site's secret, or the previous one while the secret is
 * being changed, decision 0039): "invalid" when it is not a token this site made, "expired" when its time is up.
 */
export async function readToken(
  secret: string,
  token: string,
  now = Date.now(),
): Promise<
  | { ok: true; claims: TokenClaims }
  | { ok: false; why: "invalid" }
  | { ok: false; why: "expired"; claims: TokenClaims }
> {
  const m = TOKEN.exec(token);
  if (!m?.[1] || !m[2]) return { ok: false, why: "invalid" };
  const body = encoder.encode(`${TOKEN_START}${m[1]}`);
  let sig: Uint8Array<ArrayBuffer>;
  try {
    sig = fromB64url(m[2]);
  } catch {
    return { ok: false, why: "invalid" };
  }
  let valid = false;
  for (const s of [secret, previousSecretFor(secret)])
    if (s && (await crypto.subtle.verify("HMAC", await signingKey(s), sig, body))) {
      valid = true;
      break;
    }
  if (!valid) return { ok: false, why: "invalid" };
  let claims: TokenClaims;
  try {
    claims = JSON.parse(new TextDecoder().decode(fromB64url(m[1]))) as TokenClaims;
  } catch {
    return { ok: false, why: "invalid" };
  }
  if (typeof claims.sub !== "string" || typeof claims.kf !== "string" || typeof claims.exp !== "number")
    return { ok: false, why: "invalid" };
  if (claims.exp * 1000 <= now) return { ok: false, why: "expired", claims };
  return { ok: true, claims };
}
