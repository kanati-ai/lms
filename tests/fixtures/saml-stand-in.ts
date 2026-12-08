import { createSign, generateKeyPairSync, type KeyObject, randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { inflateRawSync } from "node:zlib";
import { SignedXml } from "xml-crypto";

/**
 * A stand-in SAML login service on this computer, for the single sign-on tests (test plan section CL, SAML). It
 * publishes its metadata, makes a signing key and a self-signed certificate of its own when it starts, answers
 * every sign-in request at once as the person a test chooses, and can be told to answer wrongly: unsigned, signed
 * with another key, changed after signing, wrapped, from another issuer, for another audience or address, outside
 * its times, to another request or to none, encrypted, with SHA-1, or with a failure status.
 *
 * Its answers are built here and signed with the XML signature library the add-on's SAML half uses, so they are
 * exactly what a real login service sends. Nothing here is a real key or certificate.
 */

export type SamlPerson = {
  nameId: string;
  format?: string;
  attributes?: Record<string, string>;
};

export type SamlTamper = {
  /** Which parts are signed: the assertion (as Microsoft does by default), the answer, both, or neither. */
  sign?: "assertion" | "response" | "both" | "none";
  /** Signed with a key that isn't in the metadata, with its certificate in the signature or without one. */
  otherKey?: "with-cert" | "no-cert";
  /** SHA-1 for the signature and digest. */
  weak?: boolean;
  issuer?: string;
  responseIssuer?: string;
  audience?: string;
  recipient?: string;
  destination?: string;
  /** The request answered: another ID, or none (an answer nobody asked for). */
  inResponseTo?: string | "none";
  /** Moves the answer's times by this many milliseconds. */
  shift?: number;
  /** Leaves out the conditions' times. */
  noTimes?: boolean;
  assertionId?: string;
  status?: string;
  /** Replaces the assertion with an encrypted one. */
  encrypted?: boolean;
  /** Changes the XML after it is signed. */
  after?: (xml: string) => string;
};

export type SamlRequest = {
  id: string;
  acs: string;
  issuer: string;
  nameIdPolicy: string;
  relayState: string;
  xml: string;
};

export type SamlStandIn = {
  base: string;
  entityId: string;
  signInUrl: string;
  metadataUrl: string;
  /** The stand-in's signing certificate, as one line of base64, and as PEM. */
  certificate: string;
  certificatePem: string;
  metadata: () => string;
  person: SamlPerson;
  tamper: SamlTamper;
  lastRequest: SamlRequest | null;
  /** Reads a sign-in request from the address the site sent the person to. */
  read(address: string): SamlRequest;
  /** The answer to a request, as the login service's page posts it: where to, and its fields. */
  answer(address: string): { acs: string; SAMLResponse: string; RelayState: string };
  /** A certificate of another key, for the tests of an unknown certificate. */
  otherCertificate: string;
  close(): Promise<void>;
};

// ---- A self-signed certificate, written out in DER (RFC 5280) ----

function der(tag: number, ...parts: Buffer[]): Buffer {
  const body = Buffer.concat(parts);
  const n = body.length;
  const len =
    n < 0x80
      ? [n]
      : n < 0x100
        ? [0x81, n]
        : n < 0x10000
          ? [0x82, n >> 8, n & 0xff]
          : [0x83, n >> 16, (n >> 8) & 0xff, n & 0xff];
  return Buffer.concat([Buffer.from([tag, ...len]), body]);
}
const seq = (...p: Buffer[]) => der(0x30, ...p);
function oid(dotted: string): Buffer {
  const [a = 0, b = 0, ...rest] = dotted.split(".").map(Number);
  const bytes = [a * 40 + b];
  for (const v of rest) {
    const out = [v & 0x7f];
    let x = v >> 7;
    while (x > 0) {
      out.unshift((x & 0x7f) | 0x80);
      x >>= 7;
    }
    bytes.push(...out);
  }
  return der(0x06, Buffer.from(bytes));
}
const utc = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, "0");
  return der(
    0x17,
    Buffer.from(
      `${p(d.getUTCFullYear() % 100)}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`,
    ),
  );
};

/** A key and a self-signed certificate for it, valid from a day ago for `days`. */
export function makeCertificate(cn: string, days = 3650, from = new Date(Date.now() - 86_400_000)) {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const algorithm = seq(oid("1.2.840.113549.1.1.11"), Buffer.from([0x05, 0x00]));
  const name = seq(der(0x31, seq(oid("2.5.4.3"), der(0x0c, Buffer.from(cn)))));
  const serial = Buffer.from(randomUUID().replace(/-/g, "").slice(0, 16), "hex");
  // A positive serial with no leading zero byte: DER writes an integer in its fewest bytes, so a first byte of 0
  // (about one certificate in 256) made a certificate Node.js would not read, and the SAML tests failed at random.
  serial[0] = ((serial[0] ?? 0) & 0x3f) | 0x40;
  const tbs = seq(
    der(0xa0, der(0x02, Buffer.from([2]))),
    der(0x02, serial),
    algorithm,
    name,
    seq(utc(from), utc(new Date(from.getTime() + days * 86_400_000))),
    name,
    publicKey.export({ type: "spki", format: "der" }),
  );
  const signature = createSign("sha256").update(tbs).sign(privateKey);
  const cert = seq(tbs, algorithm, der(0x03, Buffer.concat([Buffer.from([0]), signature])));
  const base64 = cert.toString("base64");
  const pem = `-----BEGIN CERTIFICATE-----\n${base64.match(/.{1,64}/g)?.join("\n")}\n-----END CERTIFICATE-----`;
  return { privateKey, base64, pem };
}

// ---- The answer ----

const PROTOCOL = "urn:oasis:names:tc:SAML:2.0:protocol";
const ASSERTION = "urn:oasis:names:tc:SAML:2.0:assertion";
export const EMAIL_FORMAT = "urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress";
export const PERSISTENT_FORMAT = "urn:oasis:names:tc:SAML:2.0:nameid-format:persistent";
const x = (v: string) =>
  v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function sign(
  xml: string,
  target: "Assertion" | "Response",
  key: KeyObject,
  certPem: string | null,
  weak: boolean,
) {
  const sig = new SignedXml({
    privateKey: key.export({ type: "pkcs8", format: "pem" }) as string,
    ...(certPem ? { publicCert: certPem } : {}),
    signatureAlgorithm: weak
      ? "http://www.w3.org/2000/09/xmldsig#rsa-sha1"
      : "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256",
    canonicalizationAlgorithm: "http://www.w3.org/2001/10/xml-exc-c14n#",
  });
  const path = target === "Assertion" ? "/*/*[local-name(.)='Assertion']" : "/*[local-name(.)='Response']";
  sig.addReference({
    xpath: path,
    transforms: [
      "http://www.w3.org/2000/09/xmldsig#enveloped-signature",
      "http://www.w3.org/2001/10/xml-exc-c14n#",
    ],
    digestAlgorithm: weak
      ? "http://www.w3.org/2000/09/xmldsig#sha1"
      : "http://www.w3.org/2001/04/xmlenc#sha256",
  });
  sig.computeSignature(xml, {
    prefix: "ds",
    location: { reference: `${path}/*[local-name(.)='Issuer']`, action: "after" },
  });
  return sig.getSignedXml();
}

export async function startSamlStandIn(port: number): Promise<SamlStandIn> {
  const base = `http://127.0.0.1:${port}`;
  const mine = makeCertificate("Stand-in login service");
  const other = makeCertificate("Someone else");
  let server: Server;
  const metadata = () =>
    [
      `<?xml version="1.0"?>`,
      `<md:EntityDescriptor xmlns:md="urn:oasis:names:tc:SAML:2.0:metadata" entityID="${base}/idp">`,
      `<md:IDPSSODescriptor protocolSupportEnumeration="${PROTOCOL}">`,
      `<md:KeyDescriptor use="signing"><ds:KeyInfo xmlns:ds="http://www.w3.org/2000/09/xmldsig#"><ds:X509Data><ds:X509Certificate>${mine.base64}</ds:X509Certificate></ds:X509Data></ds:KeyInfo></md:KeyDescriptor>`,
      `<md:NameIDFormat>${EMAIL_FORMAT}</md:NameIDFormat>`,
      `<md:SingleSignOnService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect" Location="${base}/sso"/>`,
      `<md:SingleSignOnService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST" Location="${base}/sso"/>`,
      `</md:IDPSSODescriptor>`,
      `</md:EntityDescriptor>`,
    ].join("\n");

  const stand: SamlStandIn = {
    base,
    entityId: `${base}/idp`,
    signInUrl: `${base}/sso`,
    metadataUrl: `${base}/metadata`,
    certificate: mine.base64,
    certificatePem: mine.pem,
    otherCertificate: other.base64,
    metadata,
    person: { nameId: "ada@cl.example", format: EMAIL_FORMAT },
    tamper: {},
    lastRequest: null,
    read(address) {
      const url = new URL(address);
      const raw = Buffer.from(url.searchParams.get("SAMLRequest") ?? "", "base64");
      const xml = inflateRawSync(raw).toString("utf8");
      const attr = (name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(xml)?.[1] ?? "";
      const request = {
        id: attr("ID"),
        acs: attr("AssertionConsumerServiceURL"),
        issuer: /<(?:\w+:)?Issuer[^>]*>([^<]*)</.exec(xml)?.[1] ?? "",
        nameIdPolicy: /<(?:\w+:)?NameIDPolicy[^>]*\sFormat="([^"]*)"/.exec(xml)?.[1] ?? "",
        relayState: url.searchParams.get("RelayState") ?? "",
        xml,
      };
      stand.lastRequest = request;
      return request;
    },
    answer(address) {
      const req = stand.read(address);
      const t = stand.tamper;
      const p = stand.person;
      const now = Date.now() + (t.shift ?? 0);
      const iso = (ms: number) => new Date(now + ms).toISOString().replace(/\.\d{3}Z$/, "Z");
      const acs = req.acs;
      const answered = t.inResponseTo === "none" ? "" : (t.inResponseTo ?? req.id);
      const irt = answered ? ` InResponseTo="${x(answered)}"` : "";
      const issuer = t.issuer ?? stand.entityId;
      const attributes = Object.entries(p.attributes ?? {})
        .map(
          ([k, v]) =>
            `<saml:Attribute Name="${x(k)}"><saml:AttributeValue>${x(v)}</saml:AttributeValue></saml:Attribute>`,
        )
        .join("");
      const assertion =
        `<saml:Assertion xmlns:saml="${ASSERTION}" ID="${x(t.assertionId ?? `_a${randomUUID()}`)}" Version="2.0" IssueInstant="${iso(0)}">` +
        `<saml:Issuer>${x(issuer)}</saml:Issuer>` +
        `<saml:Subject><saml:NameID Format="${x(p.format ?? EMAIL_FORMAT)}">${x(p.nameId)}</saml:NameID>` +
        `<saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer"><saml:SubjectConfirmationData${irt} NotOnOrAfter="${iso(300_000)}" Recipient="${x(t.recipient ?? acs)}"/></saml:SubjectConfirmation></saml:Subject>` +
        `<saml:Conditions${t.noTimes ? "" : ` NotBefore="${iso(-60_000)}" NotOnOrAfter="${iso(300_000)}"`}><saml:AudienceRestriction><saml:Audience>${x(t.audience ?? req.issuer)}</saml:Audience></saml:AudienceRestriction></saml:Conditions>` +
        `<saml:AuthnStatement AuthnInstant="${iso(0)}" SessionIndex="_s${randomUUID()}"><saml:AuthnContext><saml:AuthnContextClassRef>urn:oasis:names:tc:SAML:2.0:ac:classes:PasswordProtectedTransport</saml:AuthnContextClassRef></saml:AuthnContext></saml:AuthnStatement>` +
        (attributes ? `<saml:AttributeStatement>${attributes}</saml:AttributeStatement>` : "") +
        `</saml:Assertion>`;
      const encrypted = `<saml:EncryptedAssertion xmlns:saml="${ASSERTION}"><xenc:EncryptedData xmlns:xenc="http://www.w3.org/2001/04/xmlenc#"><xenc:CipherData><xenc:CipherValue>AAAA</xenc:CipherValue></xenc:CipherData></xenc:EncryptedData></saml:EncryptedAssertion>`;
      const status = t.status ?? "urn:oasis:names:tc:SAML:2.0:status:Success";
      const destination = t.destination ?? acs;
      let xml =
        `<samlp:Response xmlns:samlp="${PROTOCOL}" xmlns:saml="${ASSERTION}" ID="_r${randomUUID()}" Version="2.0" IssueInstant="${iso(0)}" Destination="${x(destination)}"${irt}>` +
        `<saml:Issuer>${x(t.responseIssuer ?? issuer)}</saml:Issuer>` +
        `<samlp:Status><samlp:StatusCode Value="${x(status)}"/></samlp:Status>` +
        (t.encrypted ? encrypted : assertion) +
        `</samlp:Response>`;
      const how = t.sign ?? "assertion";
      const key = t.otherKey ? other.privateKey : mine.privateKey;
      const cert = t.otherKey === "no-cert" ? null : t.otherKey ? other.pem : mine.pem;
      if (!t.encrypted && (how === "assertion" || how === "both"))
        xml = sign(xml, "Assertion", key, cert, Boolean(t.weak));
      if (how === "response" || how === "both") xml = sign(xml, "Response", key, cert, Boolean(t.weak));
      if (t.after) xml = t.after(xml);
      return { acs, SAMLResponse: Buffer.from(xml).toString("base64"), RelayState: req.relayState };
    },
    close: () => new Promise((done) => server.close(() => done())),
  };

  server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", base);
    if (url.pathname === "/metadata") {
      res.setHeader("Content-Type", "application/samlmetadata+xml");
      return res.end(metadata());
    }
    if (url.pathname === "/moved") {
      res.statusCode = 302;
      res.setHeader("Location", `${base}/metadata`);
      return res.end();
    }
    if (url.pathname === "/sso") {
      // The login service's page: it signs the person in at once and posts the answer back, as a browser would.
      const a = stand.answer(url.toString());
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      return res.end(
        `<!doctype html><html lang="en"><head><title>Stand-in login service</title></head><body onload="document.forms[0].submit()"><form method="post" action="${x(a.acs)}"><input type="hidden" name="SAMLResponse" value="${a.SAMLResponse}"><input type="hidden" name="RelayState" value="${x(a.RelayState)}"><noscript><button>Continue</button></noscript></form></body></html>`,
      );
    }
    res.statusCode = 404;
    res.end();
  });
  await new Promise<void>((done) => server.listen(port, "127.0.0.1", done));
  return stand;
}
