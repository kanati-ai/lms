import { checkDestination, dohResolve } from "~/integrations/webhooks/host";
import { XMLParser } from "~/lib/outside/xml";
import { inflateSync } from "~/lib/outside/zip";
import { certificateInfo, normaliseCertificate } from "./certificate";
import {
  entityIdFor,
  isLoopback,
  MOST_CERTIFICATES,
  type SsoConnection,
  samlAddressProblem,
  samlReturnPath,
} from "./config";

/**
 * SAML's own parts of single sign-on (decision 44, SAML), beside the sign-in library's add-on that does the SAML
 * work itself (app/integrations/sso/flow.server.ts): this site's details for the login service, reading the login
 * service's details from its metadata, and the site's own checks on an answer before the add-on sees it.
 *
 * The site's checks only ever refuse more: an answer passes them and then still has to pass the add-on's (its
 * signature against the configured certificate, its times, its one-use request and assertion), and the person is
 * read only from what the signature covers.
 */

export const SAML_PROTOCOL = "urn:oasis:names:tc:SAML:2.0:protocol";
export const REDIRECT_BINDING = "urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect";
export const POST_BINDING = "urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST";
export const NAMEID_EMAIL = "urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress";
const BEARER = "urn:oasis:names:tc:SAML:2.0:cm:bearer";

/** The most a login service's metadata may be: an organisation's whole metadata is a few hundred kilobytes at most. */
export const MOST_METADATA_BYTES = 512 * 1024;
/** The most an answer may be (the add-on's own limit). */
export const MOST_RESPONSE_BYTES = 256 * 1024;

const xmlText = (v: string) =>
  v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * This site's details for a SAML login service, as SAML metadata: its entity ID, its SAML return address (where
 * answers are posted) and the email-address name ID it asks for. It doesn't sign its requests and asks for a
 * signature on the answer or on the assertion, so it says neither is wanted on its own.
 */
export function spMetadataXml(base: string, slug: string): string {
  const entity = entityIdFor(base, slug);
  const acs = `${base.replace(/\/$/, "")}${samlReturnPath(slug)}`;
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<md:EntityDescriptor xmlns:md="urn:oasis:names:tc:SAML:2.0:metadata" entityID="${xmlText(entity)}">`,
    `<md:SPSSODescriptor AuthnRequestsSigned="false" WantAssertionsSigned="false" protocolSupportEnumeration="${SAML_PROTOCOL}">`,
    `<md:NameIDFormat>${NAMEID_EMAIL}</md:NameIDFormat>`,
    `<md:AssertionConsumerService Binding="${POST_BINDING}" Location="${xmlText(acs)}" index="0" isDefault="true"/>`,
    `</md:SPSSODescriptor>`,
    `</md:EntityDescriptor>`,
  ].join("\n");
}

// ---- Reading XML ----

/** Elements that may appear more than once, always read as lists so a second one can't hide behind the first. */
const LISTS = new Set([
  "EntitiesDescriptor",
  "EntityDescriptor",
  "IDPSSODescriptor",
  "KeyDescriptor",
  "KeyInfo",
  "X509Data",
  "X509Certificate",
  "SingleSignOnService",
  "Response",
  "Assertion",
  "Issuer",
  "Status",
  "StatusCode",
  "Conditions",
  "AudienceRestriction",
  "Audience",
  "Subject",
  "NameID",
  "SubjectConfirmation",
  "SubjectConfirmationData",
]);

type Node = Record<string, unknown>;

function parse(xml: string): Node | null {
  try {
    const parsed = new XMLParser({
      ignoreAttributes: false,
      attributeNamePrefix: "@_",
      removeNSPrefix: true,
      parseTagValue: false,
      parseAttributeValue: false,
      processEntities: false,
      isArray: (name) => LISTS.has(name),
    }).parse(xml) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Node) : null;
  } catch {
    return null;
  }
}

/** The elements of a list that have attributes or children. */
const nodes = (v: unknown): Node[] =>
  Array.isArray(v) ? v.filter((x): x is Node => Boolean(x) && typeof x === "object") : [];
/** Every element of a list, text-only ones too (read as strings). */
const items = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const textOf = (v: unknown): string =>
  typeof v === "string"
    ? v.trim()
    : v && typeof v === "object"
      ? String((v as Node)["#text"] ?? "").trim()
      : "";
const attr = (n: Node | undefined, name: string): string => {
  const v = n?.[`@_${name}`];
  return typeof v === "string" ? v.trim() : "";
};

/** Every element of this name anywhere below a node, however deep. */
function everywhere(v: unknown, name: string, out: unknown[] = []): unknown[] {
  if (Array.isArray(v)) for (const x of v) everywhere(x, name, out);
  else if (v && typeof v === "object")
    for (const [k, x] of Object.entries(v as Node)) {
      if (k === name) out.push(...(Array.isArray(x) ? x : [x]));
      everywhere(x, name, out);
    }
  return out;
}

/** True for XML the site won't read at all: a document type (entities), comments or processing instructions. */
function unsafeXml(xml: string): boolean {
  const body = xml.replace(/^﻿?\s*<\?xml[^>]*\?>/, "");
  return /<!DOCTYPE|<!ENTITY|<!--|<\?/i.test(body);
}

// ---- The login service's details ----

export type IdpDetails = { entityId: string; signInUrl: string; certificates: string[] };

/**
 * The login service's details from its SAML metadata: its entity ID, its sign-in address for the redirect binding
 * (the one the site uses) and its signing certificates. Refuses metadata with more than one login service in it,
 * without a sign-in address the site can use, or asking for signed requests, which the site doesn't send.
 */
export function readIdpMetadata(
  xml: string,
): { ok: true; details: IdpDetails } | { ok: false; problem: string } {
  const no = (problem: string) => ({ ok: false as const, problem });
  if (new TextEncoder().encode(xml).length > MOST_METADATA_BYTES)
    return no("That metadata is too long. Paste the metadata for this one app.");
  if (unsafeXml(xml)) return no("That metadata can't be read: it holds parts the site doesn't accept.");
  const doc = parse(xml);
  if (!doc) return no("That isn't SAML metadata. Paste the XML the login service gives for this app.");
  const entities = [
    ...nodes(doc.EntityDescriptor),
    ...nodes(doc.EntitiesDescriptor).flatMap((d) => nodes(d.EntityDescriptor)),
  ].filter((e) => nodes(e.IDPSSODescriptor).length > 0);
  if (entities.length === 0)
    return no(
      "That metadata doesn't describe a login service. Use the metadata of the login service itself.",
    );
  if (entities.length > 1)
    return no("That metadata lists several login services. Use the metadata for this one app.");
  const entity = entities[0] as Node;
  const entityId = attr(entity, "entityID");
  if (!entityId) return no("That metadata has no entity ID.");
  const idp = nodes(entity.IDPSSODescriptor).find((d) =>
    attr(d, "protocolSupportEnumeration").includes(SAML_PROTOCOL),
  );
  if (!idp) return no("That metadata isn't for SAML 2.0.");
  if (/^(true|1)$/.test(attr(idp, "WantAuthnRequestsSigned")))
    return no(
      "This login service asks for signed sign-in requests, which this site doesn't send. Switch that off in the login service.",
    );
  const sso = nodes(idp.SingleSignOnService).find((s) => attr(s, "Binding") === REDIRECT_BINDING);
  const signInUrl = attr(sso, "Location");
  if (!signInUrl)
    return no("That metadata has no sign-in address this site can use (the HTTP-Redirect binding).");
  const certificates = [
    ...new Set(
      nodes(idp.KeyDescriptor)
        .filter((k) => ["", "signing"].includes(attr(k, "use")))
        .flatMap((k) => nodes(k.KeyInfo))
        .flatMap((k) => nodes(k.X509Data))
        .flatMap((d) => (Array.isArray(d.X509Certificate) ? d.X509Certificate : []))
        .map((c) => normaliseCertificate(textOf(c)))
        .filter((c) => certificateInfo(c)),
    ),
  ]
    .sort(
      (a, b) => (certificateInfo(b)?.notAfter.getTime() ?? 0) - (certificateInfo(a)?.notAfter.getTime() ?? 0),
    )
    .slice(0, MOST_CERTIFICATES);
  if (certificates.length === 0) return no("That metadata has no signing certificate.");
  return { ok: true, details: { entityId, signInUrl, certificates } };
}

/**
 * Reads a login service's metadata from its address: public https only (plain http only for an address on this
 * computer while the site is on it too, for the tests' stand-in), no redirects, ten seconds and half a megabyte at
 * most.
 */
export async function fetchIdpMetadata(
  url: string,
  baseURL: string,
): Promise<{ ok: true; xml: string } | { ok: false; problem: string }> {
  const no = (problem: string) => ({ ok: false as const, problem });
  const p = samlAddressProblem(url, "metadata address");
  if (p) return no(p);
  const u = new URL(url);
  if (u.protocol === "http:" && !isLoopback(new URL(baseURL).hostname))
    return no("The login service's metadata address must start https://.");
  // Every address the name has must be public too, not only the name itself (ASVS 5.2.6).
  const where = await checkDestination(u, { allowLocal: isLoopback(new URL(baseURL).hostname) }, dohResolve);
  if (where && "why" in where && where.why !== "not-found")
    return no(
      "That metadata address leads into a private or internal network. Use the login service's public one.",
    );
  let res: Response;
  try {
    res = await fetch(u, {
      headers: { Accept: "application/samlmetadata+xml, application/xml, text/xml" },
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return no("The site couldn't reach that metadata address. Check it, or paste the metadata instead.");
  }
  if (res.status >= 300 && res.status < 400)
    return no("That metadata address sends the site somewhere else. Use the address it ends at.");
  if (!res.ok)
    return no(`That metadata address answered ${res.status}. Check it, or paste the metadata instead.`);
  if (Number(res.headers.get("content-length") ?? 0) > MOST_METADATA_BYTES)
    return no("That metadata is too long. Use the metadata address for this one app.");
  const buffer = await res.arrayBuffer();
  if (buffer.byteLength > MOST_METADATA_BYTES)
    return no("That metadata is too long. Use the metadata address for this one app.");
  return { ok: true, xml: new TextDecoder().decode(buffer) };
}

// ---- The request ----

/** The ID of the sign-in request the add-on made, read from the address it sends the person to. */
export function requestIdFrom(redirect: string): string | null {
  try {
    const encoded = new URL(redirect).searchParams.get("SAMLRequest");
    if (!encoded) return null;
    const raw = atob(encoded);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    const xml = new TextDecoder().decode(inflateSync(bytes));
    return /<(?:\w+:)?AuthnRequest\b[^>]*\sID="([^"]+)"/.exec(xml)?.[1] ?? null;
  } catch {
    return null;
  }
}

// ---- The answer ----

/** What an answer must match: the connection's login service, this site, and the request this browser started. */
export type AnswerExpected = { issuer: string; audience: string; recipient: string; requestId: string };

/** What the site reads from an answer that passed its checks, for choosing the email address. */
export type AnswerFacts = {
  nameId: string;
  nameIdFormat: string;
  /** The assertion's AuthnContextClassRef values: how the login service says the person signed in. */
  authnContext: string[];
};

export type AnswerCheck = { ok: true; facts: AnswerFacts } | { ok: false; code: string; detail?: string };

/** Algorithms the site refuses in a signature: SHA-1 and MD5, which no longer protect a signature. */
const WEAK = /(?:sha1|md5)$/i;

/**
 * The site's own checks on a SAML answer (decision 44, SAML), before the add-on checks its signature: one answer
 * holding one assertion, nothing encrypted, no document type, comments or processing instructions, strong
 * algorithms only, the connection's login service as its issuer, this site as its audience, the site's SAML return
 * address as its destination and recipient, and an answer to the request this browser started.
 */
export function checkAnswer(xml: string, e: AnswerExpected): AnswerCheck {
  const no = (code: string, detail?: string): AnswerCheck => ({
    ok: false,
    code,
    ...(detail ? { detail } : {}),
  });
  if (unsafeXml(xml)) return no("kanati_saml_shape");
  const doc = parse(xml);
  const roots = doc ? Object.keys(doc).filter((k) => k !== "?xml") : [];
  const response = nodes(doc?.Response)[0];
  if (!doc || roots.length !== 1 || roots[0] !== "Response" || nodes(doc.Response).length !== 1 || !response)
    return no("kanati_saml_shape");
  const codes = nodes(nodes(response.Status)[0]?.StatusCode);
  const status = attr(codes[0], "Value");
  if (!status.endsWith(":Success")) {
    const second = attr(nodes(codes[0]?.StatusCode)[0], "Value");
    return no("kanati_saml_status", [status, second].filter(Boolean).join(", "));
  }
  if (
    everywhere(doc, "EncryptedAssertion").length ||
    everywhere(doc, "EncryptedID").length ||
    everywhere(doc, "EncryptedAttribute").length
  )
    return no("kanati_encrypted");
  const assertions = nodes(response.Assertion);
  if (assertions.length !== 1 || everywhere(doc, "Assertion").length !== 1) return no("kanati_saml_shape");
  const assertion = assertions[0] as Node;
  const algorithms = [...everywhere(doc, "SignatureMethod"), ...everywhere(doc, "DigestMethod")].map((n) =>
    attr(n as Node, "Algorithm"),
  );
  if (algorithms.some((a) => WEAK.test(a))) return no("kanati_saml_algorithm");
  const responseIssuer = items(response.Issuer);
  const assertionIssuer = items(assertion.Issuer);
  if (
    assertionIssuer.length !== 1 ||
    textOf(assertionIssuer[0]) !== e.issuer ||
    responseIssuer.length > 1 ||
    (responseIssuer[0] && textOf(responseIssuer[0]) !== e.issuer)
  )
    return no("kanati_saml_issuer");
  const destination = attr(response, "Destination");
  if (destination && destination !== e.recipient) return no("kanati_saml_destination");
  const restrictions = nodes(nodes(assertion.Conditions)[0]?.AudienceRestriction);
  if (
    restrictions.length === 0 ||
    restrictions.some((r) => !items(r.Audience).some((a) => textOf(a) === e.audience))
  )
    return no("kanati_saml_audience");
  const subject = nodes(assertion.Subject)[0];
  const bearer = nodes(subject?.SubjectConfirmation)
    .filter((s) => attr(s, "Method") === BEARER)
    .map((s) => nodes(s.SubjectConfirmationData)[0]);
  if (bearer.length === 0 || bearer.some((d) => !d || attr(d, "Recipient") !== e.recipient))
    return no("kanati_saml_recipient");
  const answered = [attr(response, "InResponseTo"), ...bearer.map((d) => attr(d, "InResponseTo"))].filter(
    Boolean,
  );
  if (answered.length === 0) return no("kanati_saml_unsolicited");
  if (!e.requestId || answered.some((id) => id !== e.requestId)) return no("kanati_saml_request");
  const nameIds = items(subject?.NameID);
  const authnContext = nodes(assertion?.AuthnStatement)
    .flatMap((s) => nodes(s.AuthnContext))
    .flatMap((c) => items(c.AuthnContextClassRef))
    .map((r) => textOf(r))
    .filter(Boolean);
  return {
    ok: true,
    facts: {
      nameId: nameIds.length === 1 ? textOf(nameIds[0]) : "",
      nameIdFormat:
        nameIds.length === 1 && typeof nameIds[0] === "object" ? attr(nameIds[0] as Node, "Format") : "",
      authnContext,
    },
  };
}

// ---- Who the person is ----

/**
 * Where an email address is usually found, when the connection names no attribute: the common names, Microsoft's
 * claim and the directory standard's (LDAP's mail, urn:oid:0.9.2342.19200300.100.1.3).
 */
export const EMAIL_ATTRIBUTES = [
  "email",
  "Email",
  "emailAddress",
  "emailaddress",
  "mail",
  "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress",
  "urn:oid:0.9.2342.19200300.100.1.3",
] as const;

const DISPLAY_NAME = [
  "http://schemas.microsoft.com/identity/claims/displayname",
  "displayName",
  "displayname",
  "urn:oid:2.16.840.1.113730.3.1.241",
];
const GIVEN_NAME = [
  "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/givenname",
  "givenName",
  "givenname",
  "firstName",
  "first_name",
  "urn:oid:2.5.4.42",
];
const FAMILY_NAME = [
  "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/surname",
  "surname",
  "sn",
  "lastName",
  "last_name",
  "urn:oid:2.5.4.4",
];

type Attributes = Record<string, string | readonly string[]>;
const first = (attributes: Attributes, name: string): string => {
  const v = attributes[name];
  return String((Array.isArray(v) ? v[0] : v) ?? "").trim();
};
const firstOf = (attributes: Attributes, names: readonly string[]) =>
  names.map((n) => first(attributes, n)).find(Boolean) ?? "";

/**
 * The email address a SAML answer gives (decision 44, SAML): the connection's own attribute if it names one; else
 * the first of the usual attributes; else the name ID, only when its format is the email address. The attributes
 * and the name ID are those the signature covers; the name ID's format is taken from the answer only when the name
 * ID read there is exactly the one the signature covers.
 */
export function samlEmail(
  c: Pick<SsoConnection, "samlEmailAttribute">,
  attributes: Attributes,
  verifiedNameId: string,
  facts: AnswerFacts | undefined,
): string {
  if (c.samlEmailAttribute) return first(attributes, c.samlEmailAttribute).toLowerCase();
  const found = firstOf(attributes, EMAIL_ATTRIBUTES);
  if (found) return found.toLowerCase();
  const verified = verifiedNameId.trim();
  if (facts && facts.nameIdFormat === NAMEID_EMAIL && verified && facts.nameId === verified)
    return verified.toLowerCase();
  return "";
}

/** The person's name from a SAML answer's attributes, if it gives one. */
export function samlName(attributes: Attributes): string {
  return (
    firstOf(attributes, DISPLAY_NAME) ||
    [firstOf(attributes, GIVEN_NAME), firstOf(attributes, FAMILY_NAME)].filter(Boolean).join(" ")
  );
}
