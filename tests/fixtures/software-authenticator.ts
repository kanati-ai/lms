/**
 * A security key made in software, for the passkey tests (ASVS 4.0.3 V2.3.2). It does what a real authenticator
 * does at the byte level (W3C Web Authentication, level 2): makes a P-256 key pair, answers a registration with a
 * "none" attestation, and signs each sign-in with its private key and a rising counter. Nothing in it is taken from
 * the site's own code, so a test that passes proves the site reads real authenticator output.
 */

const enc = new TextEncoder();

export const b64url = (bytes: Uint8Array) =>
  Buffer.from(bytes).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const fromB64url = (text: string) =>
  new Uint8Array(Buffer.from(text.replace(/-/g, "+").replace(/_/g, "/"), "base64"));

const sha256 = async (bytes: Uint8Array) =>
  new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>));

const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

/** CBOR (RFC 8949) for the few types an authenticator writes: integers, byte and text strings, arrays and maps. */
type Cbor = number | string | Uint8Array | Cbor[] | Map<number | string, Cbor>;
function head(major: number, n: number): Uint8Array {
  if (n < 24) return Uint8Array.of((major << 5) | n);
  if (n < 256) return Uint8Array.of((major << 5) | 24, n);
  if (n < 65536) return Uint8Array.of((major << 5) | 25, n >> 8, n & 255);
  return Uint8Array.of((major << 5) | 26, (n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255);
}
export function cbor(v: Cbor): Uint8Array {
  if (typeof v === "number") return v >= 0 ? head(0, v) : head(1, -1 - v);
  if (typeof v === "string") {
    const b = enc.encode(v);
    return concat(head(3, b.length), b);
  }
  if (v instanceof Uint8Array) return concat(head(2, v.length), v);
  if (Array.isArray(v)) return concat(head(4, v.length), ...v.map(cbor));
  const parts: Uint8Array[] = [head(5, v.size)];
  for (const [k, val] of v) parts.push(cbor(k), cbor(val));
  return concat(...parts);
}

/** An ECDSA signature as the P1363 pair r||s, rewritten as the DER sequence WebAuthn uses for ES256. */
function der(raw: Uint8Array): Uint8Array {
  const int = (b: Uint8Array) => {
    let i = 0;
    while (i < b.length - 1 && b[i] === 0) i++;
    let v = b.slice(i);
    if (v[0]! & 0x80) v = concat(Uint8Array.of(0), v);
    return concat(Uint8Array.of(0x02, v.length), v);
  };
  const body = concat(int(raw.slice(0, 32)), int(raw.slice(32)));
  return concat(Uint8Array.of(0x30, body.length), body);
}

export type Flags = { up?: boolean; uv?: boolean };
const flagByte = (f: Flags, attested: boolean) =>
  (f.up === false ? 0 : 0x01) | (f.uv === false ? 0 : 0x04) | (attested ? 0x40 : 0);

const be32 = (n: number) => Uint8Array.of((n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255);

export class SoftwareAuthenticator {
  counter = 0;
  readonly credentialId = crypto.getRandomValues(new Uint8Array(32));
  private keys: CryptoKeyPair | null = null;

  private async pair() {
    this.keys ??= (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
      "sign",
      "verify",
    ])) as CryptoKeyPair;
    return this.keys;
  }

  /** The public key as a COSE EC2 key (RFC 9053): kty 2, alg -7 (ES256), crv 1 (P-256), x and y. */
  private async coseKey() {
    const jwk = await crypto.subtle.exportKey("jwk", (await this.pair()).publicKey);
    return cbor(
      new Map<number, Cbor>([
        [1, 2],
        [3, -7],
        [-1, 1],
        [-2, fromB64url(jwk.x!)],
        [-3, fromB64url(jwk.y!)],
      ]),
    );
  }

  /** What navigator.credentials.create() returns, as the browser sends it on as JSON. */
  async register(
    options: { challenge: string; rp: { id: string }; user: { id: string } },
    origin: string,
    over: { flags?: Flags; type?: string; rpId?: string } = {},
  ) {
    const clientDataJSON = enc.encode(
      JSON.stringify({ type: over.type ?? "webauthn.create", challenge: options.challenge, origin }),
    );
    const authData = concat(
      await sha256(enc.encode(over.rpId ?? options.rp.id)),
      Uint8Array.of(flagByte(over.flags ?? {}, true)),
      be32(this.counter),
      new Uint8Array(16),
      Uint8Array.of(this.credentialId.length >> 8, this.credentialId.length & 255),
      this.credentialId,
      await this.coseKey(),
    );
    const attestationObject = cbor(
      new Map<string, Cbor>([
        ["fmt", "none"],
        ["attStmt", new Map()],
        ["authData", authData],
      ]),
    );
    return {
      id: b64url(this.credentialId),
      rawId: b64url(this.credentialId),
      type: "public-key",
      response: { clientDataJSON: b64url(clientDataJSON), attestationObject: b64url(attestationObject) },
    };
  }

  /** What navigator.credentials.get() returns for a sign-in, as JSON. */
  async signIn(
    options: { challenge: string; rpId: string },
    origin: string,
    userHandle: string | null,
    over: { flags?: Flags; counter?: number; rpId?: string; tamper?: boolean } = {},
  ) {
    this.counter = over.counter ?? this.counter + 1;
    const clientDataJSON = enc.encode(
      JSON.stringify({ type: "webauthn.get", challenge: options.challenge, origin }),
    );
    const authData = concat(
      await sha256(enc.encode(over.rpId ?? options.rpId)),
      Uint8Array.of(flagByte(over.flags ?? {}, false)),
      be32(this.counter),
    );
    const raw = new Uint8Array(
      await crypto.subtle.sign(
        { name: "ECDSA", hash: "SHA-256" },
        (await this.pair()).privateKey,
        concat(authData, await sha256(clientDataJSON)),
      ),
    );
    const signature = der(raw);
    if (over.tamper) signature[signature.length - 1]! ^= 1;
    return {
      id: b64url(this.credentialId),
      rawId: b64url(this.credentialId),
      type: "public-key",
      response: {
        clientDataJSON: b64url(clientDataJSON),
        authenticatorData: b64url(authData),
        signature: b64url(signature),
        userHandle,
      },
    };
  }
}
