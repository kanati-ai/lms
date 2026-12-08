/**
 * A SAML login service's signing certificate (decision 44, SAML): read just enough of it to check that it is one,
 * and to say when it runs out. Shared by the server and the pages, so it reads the certificate's own bytes only and
 * needs nothing from either. The site never trusts a certificate because of what it says about itself: it trusts the
 * one the administrator entered, and the login service's answers must be signed with it.
 */

/**
 * What the site reads from a certificate: the certificate itself, as base64 with no spaces, its dates, and its
 * thumbprint (the SHA-1 of its bytes, in capitals), which login services show beside it so it can be matched by eye.
 */
export type CertificateInfo = { base64: string; notBefore: Date; notAfter: Date; thumbprint: string };

/** The largest certificate accepted: a few kilobytes is usual; this leaves room for long chains of names. */
export const MOST_CERTIFICATE_CHARACTERS = 12_000;

/** A certificate as people paste it, PEM or bare base64, made into one line of base64. */
export function normaliseCertificate(text: string): string {
  return text
    .replace(/-----BEGIN CERTIFICATE-----/g, "")
    .replace(/-----END CERTIFICATE-----/g, "")
    .replace(/\s+/g, "");
}

type Tlv = { tag: number; start: number; end: number };

/** One DER element at `at`: its tag and where its content starts and ends, or null if it runs past the end. */
function element(bytes: Uint8Array, at: number): Tlv | null {
  if (at + 2 > bytes.length) return null;
  const tag = bytes[at] ?? 0;
  let length = bytes[at + 1] ?? 0;
  let p = at + 2;
  if (length & 0x80) {
    const n = length & 0x7f;
    if (n === 0 || n > 4 || p + n > bytes.length) return null;
    length = 0;
    for (let i = 0; i < n; i++) length = length * 256 + (bytes[p++] ?? 0);
  }
  if (p + length > bytes.length) return null;
  return { tag, start: p, end: p + length };
}

/** The elements directly inside a constructed element. */
function children(bytes: Uint8Array, parent: Tlv): Tlv[] | null {
  const out: Tlv[] = [];
  let at = parent.start;
  while (at < parent.end) {
    const e = element(bytes, at);
    if (!e || e.end > parent.end) return null;
    out.push(e);
    at = e.end;
  }
  return out;
}

/** A certificate's UTCTime (YYMMDDHHMMSSZ) or GeneralizedTime (YYYYMMDDHHMMSSZ). */
function time(bytes: Uint8Array, e: Tlv): Date | null {
  const text = String.fromCharCode(...bytes.subarray(e.start, e.end));
  const m =
    e.tag === 0x17
      ? /^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})Z$/.exec(text)
      : e.tag === 0x18
        ? /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})Z$/.exec(text)
        : null;
  if (!m) return null;
  const y = Number(m[1]);
  const year = e.tag === 0x17 ? (y >= 50 ? 1900 + y : 2000 + y) : y;
  const d = new Date(
    Date.UTC(year, Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6])),
  );
  return Number.isNaN(d.getTime()) ? null : d;
}

function decode(base64: string): Uint8Array | null {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64) || base64.length % 4 !== 0) return null;
  try {
    const raw = atob(base64);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

/**
 * Reads an X.509 certificate, PEM or base64: null unless it is one, whole, with its dates. Its structure is that of
 * RFC 5280, section 4.1: Certificate (TBSCertificate, signature algorithm, signature), and in the TBSCertificate an
 * optional version, the serial number, the algorithm, the issuer, the validity (two times), the subject and the key.
 */
export function certificateInfo(text: string): CertificateInfo | null {
  const base64 = normaliseCertificate(text);
  if (!base64 || base64.length > MOST_CERTIFICATE_CHARACTERS) return null;
  const bytes = decode(base64);
  if (!bytes) return null;
  const cert = element(bytes, 0);
  if (cert?.tag !== 0x30 || cert.end !== bytes.length) return null;
  const parts = children(bytes, cert);
  const tbs = parts?.[0];
  if (parts?.length !== 3 || !tbs || tbs.tag !== 0x30) return null;
  const fields = children(bytes, tbs);
  if (!fields) return null;
  const rest = fields[0]?.tag === 0xa0 ? fields.slice(1) : fields;
  const [serial, algorithm, issuer, validity, subject, key] = rest;
  if (
    serial?.tag !== 0x02 ||
    algorithm?.tag !== 0x30 ||
    issuer?.tag !== 0x30 ||
    validity?.tag !== 0x30 ||
    subject?.tag !== 0x30 ||
    key?.tag !== 0x30
  )
    return null;
  const times = children(bytes, validity);
  if (times?.length !== 2) return null;
  const notBefore = time(bytes, times[0] as Tlv);
  const notAfter = time(bytes, times[1] as Tlv);
  if (!notBefore || !notAfter) return null;
  return { base64, notBefore, notAfter, thumbprint: sha1Hex(bytes) };
}

/**
 * SHA-1 (FIPS 180-4), for the thumbprint only: it identifies a certificate to a person and is never used to trust
 * one. Written out because the pages need it without waiting, and the browser's own digest is asynchronous.
 */
function sha1Hex(bytes: Uint8Array): string {
  const length = bytes.length;
  const blocks = ((length + 8) >> 6) + 1;
  const words = new Uint32Array(blocks * 16);
  for (let i = 0; i < length; i++)
    words[i >> 2] = (words[i >> 2] ?? 0) | ((bytes[i] ?? 0) << (24 - (i % 4) * 8));
  words[length >> 2] = (words[length >> 2] ?? 0) | (0x80 << (24 - (length % 4) * 8));
  words[blocks * 16 - 1] = length * 8;
  words[blocks * 16 - 2] = Math.floor((length * 8) / 2 ** 32);
  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;
  const w = new Uint32Array(80);
  const rotl = (x: number, n: number) => (x << n) | (x >>> (32 - n));
  for (let b = 0; b < blocks; b++) {
    for (let t = 0; t < 16; t++) w[t] = words[b * 16 + t] ?? 0;
    for (let t = 16; t < 80; t++)
      w[t] = rotl((w[t - 3] ?? 0) ^ (w[t - 8] ?? 0) ^ (w[t - 14] ?? 0) ^ (w[t - 16] ?? 0), 1);
    let a = h0;
    let bb = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    for (let t = 0; t < 80; t++) {
      const f =
        t < 20
          ? (bb & c) | (~bb & d)
          : t < 40
            ? bb ^ c ^ d
            : t < 60
              ? (bb & c) | (bb & d) | (c & d)
              : bb ^ c ^ d;
      const k = t < 20 ? 0x5a827999 : t < 40 ? 0x6ed9eba1 : t < 60 ? 0x8f1bbcdc : 0xca62c1d6;
      const temp = (rotl(a, 5) + f + e + k + (w[t] ?? 0)) >>> 0;
      e = d;
      d = c;
      c = rotl(bb, 30) >>> 0;
      bb = a;
      a = temp;
    }
    h0 = (h0 + a) >>> 0;
    h1 = (h1 + bb) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
  }
  return [h0, h1, h2, h3, h4]
    .map((h) => h.toString(16).padStart(8, "0"))
    .join("")
    .toUpperCase();
}

/** A certificate's last day, as people read it: "20 November 2029". */
export function certificateEnds(info: Pick<CertificateInfo, "notAfter">): string {
  return info.notAfter.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/London",
  });
}
