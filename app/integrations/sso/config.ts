import * as z from "zod";
import { certificateEnds, certificateInfo, normaliseCertificate } from "./certificate";

/**
 * Single sign-on's part of the configuration model (decision 44): the site's sign-in connections, with their words
 * and rules. Shared by the server and the pages, so it holds no secrets and reads nothing. A connection's client
 * secret is kept apart from it, encrypted (app/integrations/sso/secrets.server.ts), and never appears here; whether
 * a domain is proved is the site's own record (app/integrations/sso/domains.server.ts), not a setting.
 *
 * Two kinds of connection share it: OpenID Connect, and SAML with its own fields (the login service's entity ID, its
 * sign-in address and its signing certificates). Everything else is the same for both.
 */

/** The kinds of connection. */
export const KINDS = { oidc: "OpenID Connect", saml: "SAML" } as const;
export type ConnectionKind = keyof typeof KINDS;

/** Which login service a connection uses, for its card and the issuer's example. */
export const SERVICES = {
  microsoft: { name: "Microsoft 365", example: "https://login.microsoftonline.com/…/v2.0" },
  google: { name: "Google Workspace", example: "https://accounts.google.com" },
  okta: { name: "Okta", example: "https://your-company.okta.com" },
  portal: { name: "A membership portal", example: "https://login.example.org" },
  other: { name: "Another login service", example: "https://login.example.com" },
} as const;
export type LoginService = keyof typeof SERVICES;
export const serviceKeys = Object.keys(SERVICES) as LoginService[];

/** The Organisation sign-in page (decision 47): the site's connections. */
export const SSO_PAGE = "/admin/integrations/sso";

/**
 * Adding a connection, guided (decision 47): the administrator first chooses the login service, each with a line
 * about it. Microsoft 365, Google Workspace and Okta then ask only for what that service shows, and the issuer is
 * worked out; a membership portal and another login service get the whole form.
 */
export const CHOICES: readonly { service: LoginService; line: string }[] = [
  { service: "microsoft", line: "Work accounts in Microsoft Entra" },
  { service: "google", line: "Work accounts in Google" },
  { service: "okta", line: "An Okta organisation" },
  { service: "portal", line: "Your members' own login" },
  { service: "other", line: "Any service with OpenID Connect or SAML" },
];

/** The services the guided form handles with their own few fields; the rest get the whole form. */
export const GUIDED: readonly LoginService[] = ["microsoft", "google", "okta"];
export const isGuided = (s: LoginService) => GUIDED.includes(s);

/** The steps of adding a connection, as the page shows them. */
export const ADD_STEPS = ["Choose", "Connect", "Who it covers", "Test and switch on"] as const;

/** Google's issuer: the same for every Google Workspace organisation. */
export const GOOGLE_ISSUER = "https://accounts.google.com";

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HOST = /^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** A directory (tenant) ID as typed: trimmed and in lower case. */
export const cleanTenant = (v: string) => v.trim().toLowerCase();

/** Why a Microsoft directory (tenant) ID can't be used, or null: it is a GUID, or the directory's domain name. */
export function tenantProblem(value: string): string | null {
  const v = cleanTenant(value);
  if (!v) return "Enter the directory (tenant) ID from the app's Overview page.";
  if (GUID.test(v) || HOST.test(v)) return null;
  return "That isn't a directory (tenant) ID. Copy it from the app's Overview page: it looks like 00000000-0000-0000-0000-000000000000.";
}

/** Microsoft's issuer for one directory: https://login.microsoftonline.com/{tenant}/v2.0. */
export const microsoftIssuer = (tenant: string) =>
  `https://login.microsoftonline.com/${cleanTenant(tenant)}/v2.0`;

/** An Okta domain as typed or pasted: no https://, path or trailing slash, in lower case. */
export function cleanOktaDomain(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/[/?#].*$/, "");
}

/** Why an Okta domain can't be used, or null. */
export function oktaDomainProblem(value: string): string | null {
  const v = cleanOktaDomain(value);
  if (!v) return "Enter your Okta domain, such as your-company.okta.com.";
  if (!HOST.test(v)) return "That isn't an Okta domain. Enter it like your-company.okta.com.";
  return null;
}

/** Okta's issuer for one organisation: https://{domain}. */
export const oktaIssuer = (domain: string) => `https://${cleanOktaDomain(domain)}`;

/**
 * The issuer for a guided connection: the one typed under Advanced if there is one, otherwise worked out from what
 * the service asks for. Null when it can't be worked out (a field missing or wrong), with the field's problem.
 */
export function guidedIssuer(
  service: LoginService,
  typed: { issuer?: string; tenant?: string; oktaDomain?: string },
): { issuer: string } | { field: "tenant" | "oktaDomain"; problem: string } {
  const own = (typed.issuer ?? "").trim();
  // A directory ID or Okta domain that is typed must be right, even when the issuer is typed too; only with none
  // typed does an issuer typed under Advanced stand alone.
  if (service === "microsoft") {
    const tenant = typed.tenant ?? "";
    const p = tenantProblem(tenant);
    if (p && (tenant.trim() || !own)) return { field: "tenant", problem: p };
    return { issuer: own || microsoftIssuer(tenant) };
  }
  if (service === "okta") {
    const domain = typed.oktaDomain ?? "";
    const p = oktaDomainProblem(domain);
    if (p && (domain.trim() || !own)) return { field: "oktaDomain", problem: p };
    return { issuer: own || oktaIssuer(domain) };
  }
  if (service === "google") return { issuer: own || GOOGLE_ISSUER };
  return { issuer: own };
}

/** Who a connection covers: people in its proved email domains, or anyone the login service vouches for. */
export const SCOPES = {
  domains: "People with email addresses in these domains",
  any: "Not tied to email domains",
} as const;
export type ConnectionScope = keyof typeof SCOPES;

/** The words an administrator confirms before an untied connection is switched on (decision 44). */
export const ANY_EMAIL_WARNING =
  "This login service will be trusted to vouch for any email address, including addresses of people who already have accounts here.";

/** How long a confirmation in the preview counts for: switching an untied connection on needs a fresh one. */
export const CONFIRM_MINUTES = 30;

/** The most connections a site can have. */
export const MOST_CONNECTIONS = 20;
/** The most email domains one connection covers. */
export const MOST_DOMAINS = 20;
/** The most signing certificates a SAML connection keeps: the current one and those taking over from it. */
export const MOST_CERTIFICATES = 3;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
/** A domain as people type it after the @: letters, digits and hyphens in labels, at least two labels. */
const DOMAIN = /^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** True for a domain the site can prove and match: lower case, no spaces, at least two parts. */
export const isDomain = (v: string) => DOMAIN.test(v);

/** An email address's domain, lower case. */
export const domainOf = (email: string) => email.trim().toLowerCase().split("@").pop() ?? "";

/** The hosts the site treats as this computer. */
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
export const isLoopback = (host: string) => LOOPBACK.has(host);

/** True for a host that is plainly not on the public internet: this computer or a private network address. */
function privateAddress(host: string): boolean {
  return (
    isLoopback(host) ||
    /^(10|127)\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^169\.254\./.test(host) ||
    host.startsWith("[")
  );
}

const hasControl = (v: string) => [...v].some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127);

/**
 * True for a login service address the site will use: https, no user name, password, query or fragment, and not a
 * private network address. Plain http is accepted only on this computer, for a stand-in login service in the tests;
 * the site uses such an address only while its own address is on this computer too (app/integrations/sso/flow.server.ts).
 */
export function issuerProblem(value: string): string | null {
  let u: URL;
  try {
    u = new URL(value);
  } catch {
    return "Enter the login service's address, starting https://.";
  }
  if (u.username || u.password || u.search || u.hash)
    return "Enter the address without a user name, password, ? or #.";
  if (u.protocol === "http:" && isLoopback(u.hostname)) return null;
  if (u.protocol !== "https:") return "The login service's address must start https://.";
  if (privateAddress(u.hostname)) return "Use the login service's public address.";
  return null;
}

/**
 * The same rule for a SAML login service's sign-in address or metadata address, except that a query is allowed,
 * since some login services put the organisation's own identifier in one (…/saml2/idp?idpid=…).
 */
export function samlAddressProblem(value: string, what = "address"): string | null {
  let u: URL;
  try {
    u = new URL(value);
  } catch {
    return `Enter the login service's ${what}, starting https://.`;
  }
  if (u.username || u.password || u.hash) return `Enter the ${what} without a user name, password or #.`;
  if (u.protocol === "http:" && isLoopback(u.hostname)) return null;
  if (u.protocol !== "https:") return `The login service's ${what} must start https://.`;
  if (privateAddress(u.hostname)) return `Use the login service's public ${what}.`;
  return null;
}

/** Why a SAML connection's certificates can't be used, or null. */
export function certificatesProblem(certificates: readonly string[]): string | null {
  if (certificates.length === 0) return "Enter the login service's signing certificate.";
  if (certificates.length > MOST_CERTIFICATES)
    return `A connection keeps at most ${MOST_CERTIFICATES} signing certificates.`;
  for (const c of certificates)
    if (!certificateInfo(c))
      return "That isn't a certificate. Paste it as the login service gives it, starting -----BEGIN CERTIFICATE-----.";
  if (new Set(certificates).size !== certificates.length) return "A certificate is listed twice.";
  return null;
}

/** Turns a connection's name into the last part of its addresses: "Northfield staff" → "northfield-staff". */
export function slugFor(name: string): string {
  const s = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
  return s || "sign-in";
}

/** A slug not already used, adding -2, -3 and so on. */
export function freeSlug(name: string, taken: readonly string[]): string {
  const base = slugFor(name);
  if (!taken.includes(base)) return base;
  for (let n = 2; n < 1000; n++) {
    const s = `${base.slice(0, 36)}-${n}`;
    if (!taken.includes(s)) return s;
  }
  return `${base.slice(0, 30)}-${Date.now().toString(36)}`;
}

/** The kinds of user a connection may give new people: never an administrator, or anyone who manages people. */
export const FORBIDDEN_NEW_TYPES = ["admin", "demo-admin"] as const;
/** Permissions a user type for new people must not hold: holding either makes them an administrator in all but name. */
export const FORBIDDEN_NEW_PERMISSIONS = ["settings.manage", "people.manage"] as const;

const text = (max: number, empty: string) =>
  z
    .string(empty)
    .trim()
    .min(1, empty)
    .max(max, `Keep it under ${max} characters.`)
    .refine((v) => !hasControl(v), "Control characters are not allowed.");

export const connectionSchema = z
  .object({
    id: z.string().regex(UUID, "That connection could not be found."),
    /** The last part of its addresses: fixed once made, because the login service is given them. */
    slug: z.string().regex(SLUG, "That connection's address is not valid."),
    name: text(80, "Enter a name for the connection."),
    /** OpenID Connect or SAML: fixed once made, because the login service is given that kind's addresses. */
    kind: z.enum(["oidc", "saml"], "Choose the kind of connection.").default("oidc"),
    service: z
      .enum(serviceKeys as [LoginService, ...LoginService[]], "Choose the login service.")
      .default("other"),
    /** OpenID Connect: the login service's address (issuer). SAML: the login service's entity ID. */
    issuer: z
      .string("Enter the login service's address.")
      .trim()
      .max(500, "Keep it under 500 characters.")
      .refine((v) => !hasControl(v), "Control characters are not allowed."),
    /** OpenID Connect only: the registered app's client ID. */
    clientId: z.string().trim().max(300, "Keep it under 300 characters.").default(""),
    /** SAML only: where the site sends people to sign in at the login service (its single sign-on address). */
    samlSignInUrl: z.string().trim().max(1000, "Keep the address under 1000 characters.").default(""),
    /** SAML only: the certificates the login service signs its answers with, each as one line of base64. */
    samlCertificates: z.array(z.string().max(20_000).transform(normaliseCertificate)).default([]),
    /** SAML only: the address the login service's details were read from, if they were. */
    samlMetadataUrl: z.string().trim().max(1000, "Keep the address under 1000 characters.").default(""),
    /** SAML only: the attribute holding the email address; empty for the usual ones, then the name ID. */
    samlEmailAttribute: z.string().trim().max(200, "Keep it under 200 characters.").default(""),
    scope: z.enum(["domains", "any"], "Choose who the connection covers.").default("domains"),
    domains: z
      .array(z.string().trim().toLowerCase())
      .max(MOST_DOMAINS, `A connection can cover at most ${MOST_DOMAINS} domains.`)
      .default([]),
    /** New people get an account the first time they sign in, as `newType`. */
    newPeople: z.boolean().default(false),
    newType: z.string().max(40).default("learner"),
    /** People whose user type asks for the site's authenticator code are not asked again after the login service. */
    trustTwoStep: z.boolean().default(false),
    /** People in the connection's domains can still ask for an emailed link. */
    allowLink: z.boolean().default(false),
    /**
     * For an untied connection: accept addresses the login service doesn't mark as checked (OpenID Connect's
     * email_verified). SAML has no such mark, so an untied SAML connection accepts addresses only with this on.
     */
    trustEmails: z.boolean().default(false),
    /** When an administrator last confirmed, in the preview, that an untied connection may vouch for any address. */
    anyConfirmedAt: z.string().max(40).default(""),
    on: z.boolean().default(false),
  })
  .superRefine((c, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if (c.kind === "oidc") {
      const p = issuerProblem(c.issuer);
      if (p) issue("issuer", p);
      if (!c.clientId) issue("clientId", "Enter the client ID from the login service.");
      else if (hasControl(c.clientId)) issue("clientId", "Control characters are not allowed.");
    } else {
      if (!c.issuer) issue("issuer", "Enter the login service's entity ID.");
      const p = samlAddressProblem(c.samlSignInUrl, "sign-in address");
      if (p) issue("samlSignInUrl", p);
      const cert = certificatesProblem(c.samlCertificates);
      if (cert) issue("samlCertificates", cert);
      if (c.samlMetadataUrl) {
        const m = samlAddressProblem(c.samlMetadataUrl, "metadata address");
        if (m) issue("samlMetadataUrl", m);
      }
      if (hasControl(c.samlEmailAttribute))
        issue("samlEmailAttribute", "Control characters are not allowed.");
    }
    if (c.scope === "domains") {
      if (c.domains.length === 0) issue("domains", "Enter at least one email domain.");
      for (const d of c.domains)
        if (!isDomain(d)) {
          issue(
            "domains",
            `"${d}" isn't an email domain. Enter the part after the @, like example.org, and separate several with commas.`,
          );
          break;
        }
      if (new Set(c.domains).size !== c.domains.length) issue("domains", "A domain is listed twice.");
    }
    if ((FORBIDDEN_NEW_TYPES as readonly string[]).includes(c.newType))
      issue("newType", "New people can't be made administrators. Choose another user type.");
  });
export type SsoConnection = z.infer<typeof connectionSchema>;

export const singleSignOnSchema = z
  .object({
    connections: z
      .array(connectionSchema)
      .max(MOST_CONNECTIONS, `A site can have at most ${MOST_CONNECTIONS} sign-in connections.`)
      .default([]),
  })
  .superRefine((s, ctx) => {
    const ids = new Set<string>();
    const slugs = new Set<string>();
    const domains = new Map<string, string>();
    for (const c of s.connections) {
      if (ids.has(c.id) || slugs.has(c.slug)) {
        ctx.addIssue({ code: "custom", path: ["connections"], message: "Two connections share an address." });
        return;
      }
      ids.add(c.id);
      slugs.add(c.slug);
      if (c.scope !== "domains") continue;
      for (const d of c.domains) {
        const other = domains.get(d);
        if (other) {
          ctx.addIssue({
            code: "custom",
            path: ["connections"],
            message: `${d} is already covered by ${other}. A domain can belong to one connection only.`,
          });
          return;
        }
        domains.set(d, c.name);
      }
    }
  });
export type SingleSignOnSettings = z.infer<typeof singleSignOnSchema>;

export const defaultSingleSignOn = (): SingleSignOnSettings => ({ connections: [] });

/** The section's one field, for Preview the change and Change history. */
export const singleSignOnLabels = { connections: "Sign-in connections" } as const;

/** Who a connection lets in, in words. */
export function whoWords(c: Pick<SsoConnection, "newPeople" | "newType">, typeName: string): string {
  return c.newPeople
    ? `People who already have an account, and new people, who get an account as ${typeName}`
    : "Only people who already have an account here";
}

/** A SAML connection's certificates, in words: "thumbprint ending 9C1F2A, until 20 November 2029". */
export function certificatesWords(certificates: readonly string[]): string {
  if (certificates.length === 0) return "(none)";
  return certificates
    .map((c) => {
      const info = certificateInfo(c);
      return info
        ? `thumbprint ending ${info.thumbprint.slice(-6)}, until ${certificateEnds(info)}`
        : "one that can't be read";
    })
    .join("; ");
}

/** One connection's change, field by field, in words. */
function connectionLines(b: SsoConnection, a: SsoConnection, typeName: (key: string) => string): string[] {
  const out: string[] = [];
  const n = a.name;
  const say = (label: string, before: string, after: string, verb = "changes") => {
    if (before !== after) out.push(`${n}'s ${label} ${verb} from ${before} to ${after}.`);
  };
  const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
  if (b.name !== a.name) out.push(`${b.name} is renamed ${a.name}.`);
  say("login service", SERVICES[b.service].name, SERVICES[a.service].name);
  if (a.kind === "saml") {
    say("entity ID (its name at the login service)", b.issuer, a.issuer);
    say("sign-in address", b.samlSignInUrl, a.samlSignInUrl);
    say(
      "signing certificates",
      certificatesWords(b.samlCertificates),
      certificatesWords(a.samlCertificates),
      "change",
    );
    say(
      "address its details are read from",
      b.samlMetadataUrl || "what was entered here",
      a.samlMetadataUrl || "what was entered here",
    );
    say(
      "source of the email address",
      b.samlEmailAttribute || "the usual places",
      a.samlEmailAttribute || "the usual places",
    );
  } else {
    say("login service address (issuer)", b.issuer, a.issuer);
    say("client ID", b.clientId, a.clientId);
  }
  if (b.scope !== a.scope)
    out.push(
      a.scope === "any"
        ? `${n} now covers any email address its login service vouches for.`
        : `${n} now covers only people with email addresses in its email domains.`,
    );
  say("email domains", b.domains.join(", ") || "none", a.domains.join(", ") || "none", "change");
  say(
    "rule for who can sign in",
    lower(whoWords(b, typeName(b.newType))),
    lower(whoWords(a, typeName(a.newType))),
  );
  if (b.trustTwoStep !== a.trustTwoStep)
    out.push(
      a.trustTwoStep
        ? `Administrators who sign in with ${n} no longer enter this site's authenticator code: the organisation's own two-step check is trusted instead.`
        : `Administrators who sign in with ${n} enter this site's authenticator code as well.`,
    );
  if (b.allowLink !== a.allowLink)
    out.push(
      a.allowLink
        ? `People in ${n}'s email domains can still ask for an emailed link.`
        : `People in ${n}'s email domains can no longer ask for an emailed link: they sign in with ${n}.`,
    );
  if (b.trustEmails !== a.trustEmails)
    out.push(
      a.trustEmails
        ? `${n} accepts email addresses its login service hasn't checked.`
        : `${n} accepts only email addresses its login service has checked.`,
    );
  if (b.on !== a.on)
    out.push(
      a.on
        ? `${n} is switched on: people can sign in this way from now on.`
        : `${n} is switched off: people can no longer sign in this way.`,
    );
  return out;
}

/** A change to the sign-in connections, in words, for the preview and Change history. */
export function describeSingleSignOnChange(
  before: SingleSignOnSettings,
  after: SingleSignOnSettings,
  typeName: (key: string) => string = (k) => k,
): string[] {
  const lines: string[] = [];
  for (const a of after.connections) {
    const b = before.connections.find((x) => x.id === a.id);
    if (!b) {
      lines.push(
        `${a.name} is added, switched ${a.on ? "on" : "off"}: people sign in with ${SERVICES[a.service].name} (${KINDS[a.kind]}), ${a.scope === "any" ? "with any email address the login service vouches for" : `if their email address is at ${a.domains.join(" or ")}`}.`,
      );
      if (a.kind === "saml")
        lines.push(
          `Its entity ID is ${a.issuer}, its sign-in address is ${a.samlSignInUrl}, and its signing certificates are: ${certificatesWords(a.samlCertificates)}.`,
        );
      continue;
    }
    lines.push(...connectionLines(b, a, typeName));
  }
  for (const b of before.connections)
    if (!after.connections.some((a) => a.id === b.id)) lines.push(removedWords(b));
  return lines.length ? lines : ["Nothing visible changes."];
}

/** Where people come back to from an OpenID Connect login service, on this site. */
export const returnPath = (slug: string) => `/sign-in/sso/${slug}/return`;
/** Where a SAML login service sends people back to, signed in: the site's assertion consumer service. */
export const samlReturnPath = (slug: string) => `/sign-in/sso/${slug}/saml`;
/** The address a SAML login service can read this site's details from. */
export const metadataPath = (slug: string) => `/sso/${slug}/metadata`;
/** The name this site goes by at a SAML login service (its entity ID): the address of its details. */
export const entityIdFor = (base: string, slug: string) => `${base.replace(/\/$/, "")}${metadataPath(slug)}`;
/** The address another site links to, to start signing in through a connection. */
export const startPath = (slug: string) => `/sso/${slug}/start`;

/** The DNS record that proves a domain: its name and value. */
export const RECORD_PREFIX = "_kanati-lms";
export const recordName = (domain: string) => `${RECORD_PREFIX}.${domain}`;
export const recordValue = (token: string) => `kanati-lms-proof=${token}`;
/** How long an unproved domain is checked again each hour. */
export const PROOF_DAYS = 7;

/** What Preview the change shows and Save sends back (app/integrations/sso/parts.tsx). */
export type PreviewData = {
  lines: string[];
  /** The connections after the change, sent back with Save. */
  after: string;
  /** The section's fingerprint before the change, so a change saved meanwhile isn't overwritten. */
  since: string;
  /** Names of untied connections whose switching on needs the confirmation. */
  confirm: string[];
  /** A client secret held for this person, by its last four characters. */
  secret: string | null;
  /** The connection the change is about, for the secret to go to. */
  connectionId: string;
};

/** What removing a connection takes with it, in the preview and the change history. */
function removedWords(c: SsoConnection) {
  const parts = [
    c.kind === "oidc" ? "its client secret" : "",
    c.scope === "domains" ? "its domain proofs" : "",
  ].filter(Boolean);
  if (!parts.length) return `${c.name} is removed.`;
  return `${c.name} is removed, with ${parts.join(" and ")}. Undo brings back its settings${c.kind === "oidc" ? " but not its client secret" : ""}${c.scope === "domains" ? ", and its domains need proving again" : ""}.`;
}
