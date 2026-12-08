import { type SSOUserResolution, type SSOUserResolutionInput, sso } from "@better-auth/sso";
import type { BetterAuthPlugin } from "better-auth";
import { eq } from "drizzle-orm";
import { pgTable, text } from "drizzle-orm/pg-core";
import { data } from "react-router";
import { isEmailAddress } from "~/config/email-address";
import { safeNext } from "~/config/next";
import { can, userTypeOf } from "~/config/permissions";
import { loadSettings } from "~/config/store.server";
import { auditEvents, siteState, user } from "~/db/schema";
import { checkDestination, dohResolve, hostProblem, type Resolver } from "~/integrations/webhooks/host";
import { givenName } from "~/server/accounts.server";
import { emitAddonEvent } from "~/server/addons/events.server";
import { createAuth } from "~/server/auth";
import { logError, logWarning } from "~/server/log";
import { emailIs, reindexPeople, sealedPerson } from "~/server/people-store.server";
import { clientAddress, limitKey, withinLimit } from "~/server/rate-limit.server";
import { refusedSignIn } from "~/server/security-alerts.server";
import type { AppServices } from "~/server/services";
import { newTypeProblem } from "./checks.server";
import { domainOf, entityIdFor, isLoopback, returnPath, type SsoConnection, samlReturnPath } from "./config";
import { provedDomains } from "./domains.server";
import {
  type AnswerFacts,
  checkAnswer,
  MOST_RESPONSE_BYTES,
  NAMEID_EMAIL,
  REDIRECT_BINDING,
  requestIdFrom,
  samlEmail,
  samlName,
  spMetadataXml,
} from "./saml.server";
import { readSecret } from "./secrets.server";
import { noteRefused, noteSignIn, noteTest } from "./state.server";

/**
 * Signing in through a connection (decision 44), with the sign-in library's single sign-on add-on. The site is the
 * side being signed in to (the OpenID Connect relying party), and always starts the sign-in itself: the start
 * address sends the person to the login service with a new state, PKCE challenge and nonce, and the return address
 * accepts only an answer to that start. A login service's own unrequested answers are refused.
 *
 * The add-on is set up for one request at a time, with the one connection being used, read from the site's settings
 * and its client secret decrypted only in memory. It is never part of the site's ordinary sign-in, and the
 * site's own addresses for it are the only way to reach it (the sign-in library's /api/auth/sso/* addresses answer
 * "Not found", app/server/auth-paths.ts).
 *
 * The add-on checks the state (one use, ten minutes, tied to the browser by a signed cookie), sends the PKCE
 * verifier, and checks the ID token's signature against the login service's published keys, its issuer, its
 * audience (the client ID), its authorised party and its expiry. The site adds the nonce, which the add-on doesn't
 * send, checks it against a cookie of its own (OpenID Connect Core 1.0, 15.5.2), and decides who the person is.
 */

type Services = Pick<
  AppServices,
  "db" | "secret" | "baseURL" | "siteName" | "email" | "demoVisitors" | "integrations" | "auth"
>;

const notFound = () => data("Page not found", { status: 404 });

/** The cookie that ties a sign-in's return to the browser that started it: connection, nonce and any test. */
const COOKIE = "kanati-sso";
const COOKIE_MINUTES = 10;

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const random = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)));
async function sha256(text: string) {
  return b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))));
}

/** The nonce sent to the login service: the hash of the random value kept in the cookie. */
export const nonceFor = (kept: string) => sha256(kept);

function cookieLine(base: string, value: string, maxAge: number) {
  const secure = base.startsWith("https:") ? "; Secure" : "";
  return `${COOKIE}=${value}; Path=/sign-in/sso/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

function readCookie(
  request: Request,
  name = COOKIE,
): { connectionId: string; nonce: string; test: string } | null {
  const raw = request.headers.get("cookie") ?? "";
  const m = new RegExp(`(?:^|;\\s*)${name}=([^;]+)`).exec(raw);
  if (!m) return null;
  const [connectionId = "", nonce = "", test = ""] = decodeURIComponent(m[1] ?? "").split(".");
  return connectionId && nonce ? { connectionId, nonce, test } : null;
}

/**
 * The cookie that ties a SAML answer to the browser that started the sign-in: the connection, the ID of the
 * request the add-on made, and any test. A login service posts its answer to the site from its own page, and
 * browsers send a SameSite=Lax cookie only when the site itself, or a plain link, leads there; so this one is
 * SameSite=None, which browsers allow only with Secure (on this computer too, for the tests). It is HttpOnly, for the
 * single sign-on addresses only, and lasts ten minutes, as the request does.
 */
const SAML_COOKIE = "kanati-sso-saml";

function samlCookieLine(value: string, maxAge: number) {
  return `${SAML_COOKIE}=${value}; Path=/sign-in/sso/; HttpOnly; SameSite=None; Secure; Max-Age=${maxAge}`;
}

/** The connection with this address, or null. */
export async function connectionBySlug(services: Pick<Services, "db" | "siteName">, slug: string) {
  const { connections } = (await loadSettings(services.db, services.siteName)).singleSignOn;
  return connections.find((c) => c.slug === slug) ?? null;
}

/** The address the site sends people to: an OpenID Connect issuer, or a SAML login service's sign-in address. */
const loginAddress = (c: SsoConnection) => (c.kind === "saml" ? c.samlSignInUrl : c.issuer);

/** True when the site may use the connection's login service address: a stand-in on this computer only for a site on it. */
export function issuerUsable(c: SsoConnection, baseURL: string): boolean {
  const issuer = new URL(loginAddress(c));
  if (issuer.protocol === "https:" && !isLoopback(issuer.hostname)) return true;
  return isLoopback(new URL(baseURL).hostname);
}

// ---- Tests of a connection by an administrator ----

const TEST_MINUTES = 10;
const testKey = async (token: string) => `sso:test:${await sha256(token)}`;

/** Starts an administrator's test of a connection: a one-time token tied to them, for the start address. */
export async function newTest(db: Services["db"], connectionId: string, userId: string): Promise<string> {
  const token = random(24);
  const value = { connectionId, userId, at: new Date().toISOString() };
  await db.insert(siteState).values({ key: await testKey(token), value });
  return token;
}

/**
 * The test this token starts or finishes, if it is this signed-in administrator's, for this connection, and recent.
 * A SAML answer is posted from the login service's own page, so the browser doesn't send the administrator's sign-in
 * with it (a SameSite=Lax cookie); there the test is tied to the browser by the SAML cookie alone, which the start
 * set only after checking the administrator's sign-in (`session: false`).
 */
async function testFor(
  services: Services,
  request: Request,
  token: string,
  c: SsoConnection,
  o: { session?: boolean } = {},
) {
  if (!token) return null;
  const [row] = await services.db
    .select()
    .from(siteState)
    .where(eq(siteState.key, await testKey(token)))
    .limit(1);
  const v = row?.value as { connectionId?: string; userId?: string; at?: string } | undefined;
  if (!v || v.connectionId !== c.id || !v.at || Date.now() - Date.parse(v.at) > TEST_MINUTES * 60_000)
    return null;
  if (o.session === false) return { token, userId: v.userId };
  const session = await services.auth.api.getSession({ headers: request.headers }).catch(() => null);
  if (!session || session.user.id !== v.userId) return null;
  const settings = await loadSettings(services.db, services.siteName);
  if (!can((session.user as { role?: string }).role, "settings.manage", settings.userTypes.custom))
    return null;
  return { token, userId: v.userId };
}

const endTest = async (db: Services["db"], token: string) =>
  db.delete(siteState).where(eq(siteState.key, await testKey(token)));

// ---- The add-on, for one sign-in ----

/** What happened while the add-on checked who the person is, for the step after it. */
type Run = {
  nonce: string | null;
  test: boolean;
  email?: string;
  created?: { id: string; email: string };
  /** A test's finding, in plain words. */
  words?: string;
  /** SAML: what the site's own checks read from the answer, for choosing the email address. */
  saml?: AnswerFacts;
  /** The login service's answer says the person passed a second step (`secondStepShown`). */
  secondStep?: boolean;
};

/** RFC 8176's ways of signing in that are a second factor beside a password: something held or something one is. */
const SECOND_FACTORS = new Set([
  "mfa",
  "otp",
  "hwk",
  "swk",
  "sms",
  "tel",
  "sc",
  "fpt",
  "face",
  "iris",
  "retina",
  "vbm",
]);

/**
 * Whether the login service's answer says the person passed a second step, so the connection's "trust the
 * organisation's own two-step check" may stand in for the site's own code (ASVS 4.3.1, 1.2.4). OpenID Connect: the
 * signed ID token's amr names mfa, or a second factor beside another way (RFC 8176). SAML: the assertion's
 * authentication context names multi-factor, or Microsoft's authnmethodsreferences claim names multipleauthn. Without
 * that, the person enters the site's own code as anyone else does.
 */
export function secondStepShown(input: {
  protocol: string;
  verifiedIdTokenClaims?: Record<string, unknown>;
  providerAttributes?: Record<string, unknown>;
  authnContext?: string[];
}): boolean {
  if (input.protocol === "oidc") {
    const amr = input.verifiedIdTokenClaims?.amr;
    const ways = Array.isArray(amr)
      ? amr.filter((x): x is string => typeof x === "string").map((x) => x.toLowerCase())
      : [];
    if (ways.includes("mfa")) return true;
    return new Set(ways).size >= 2 && ways.some((w) => SECOND_FACTORS.has(w));
  }
  if ((input.authnContext ?? []).some((c) => /multi-?factor|mfa|multipleauthn/i.test(c))) return true;
  const claim = Object.entries(input.providerAttributes ?? {}).find(([k]) =>
    /authnmethodsreferences$/i.test(k),
  )?.[1];
  const values = (Array.isArray(claim) ? claim : [claim]).filter((v): v is string => typeof v === "string");
  return values.some((v) => /multipleauthn|\/mfa$/i.test(v));
}

const reject = (code: string): SSOUserResolution => ({ action: "reject", code });

/**
 * Whether the login service says it checked the email address: OpenID Connect's email_verified claim. SAML has no
 * such mark, so a SAML answer never counts as checked, and the rule below is the same line for both kinds: an
 * untied connection accepts an address only if its administrator ticked "The login service checks every email
 * address" or, for OpenID Connect, the login service marks it checked.
 */
function emailChecked(input: SSOUserResolutionInput): boolean {
  if (input.protocol !== "oidc") return false;
  const from = (claims: Record<string, unknown>) =>
    claims.email_verified === true || claims.email_verified === "true";
  return input.providerClaims.email !== undefined
    ? from(input.providerClaims)
    : from(input.verifiedIdTokenClaims);
}

/** The email address the login service gives, from what its signature covers. */
function emailFrom(c: SsoConnection, run: Run, input: SSOUserResolutionInput): string {
  if (input.protocol === "saml")
    return samlEmail(c, input.providerAttributes, input.accountKey.accountId, run.saml);
  return String(input.providerUser.email ?? "")
    .trim()
    .toLowerCase();
}

/** The person's name as the login service gives it, for a new account. */
function nameFrom(input: SSOUserResolutionInput): string {
  if (input.protocol === "saml") return givenName(samlName(input.providerAttributes));
  const claims = input.providerClaims;
  return (
    givenName(input.providerUser.name) ||
    givenName([claims.given_name, claims.family_name].filter((x) => typeof x === "string").join(" "))
  );
}

/**
 * Decides who is signing in, once the add-on has checked the login service's answer (decision 44): the nonce, the
 * address and its domain, then an existing person matched by email without regard to case, or a new account when
 * the connection allows one. Never a deactivated or deleted person.
 */
async function resolvePerson(
  services: Services,
  c: SsoConnection,
  run: Run,
  input: SSOUserResolutionInput,
): Promise<SSOUserResolution> {
  if (input.protocol !== c.kind) return reject("kanati_kind");
  if (input.protocol === "oidc") {
    const nonce = input.verifiedIdTokenClaims.nonce;
    if (!run.nonce || typeof nonce !== "string" || nonce !== run.nonce) return reject("kanati_nonce");
  }
  const email = emailFrom(c, run, input);
  run.email = email;
  run.secondStep = secondStepShown({
    protocol: input.protocol,
    verifiedIdTokenClaims: input.protocol === "oidc" ? input.verifiedIdTokenClaims : undefined,
    providerAttributes:
      input.protocol === "saml" ? (input.providerAttributes as Record<string, unknown>) : undefined,
    authnContext: run.saml?.authnContext,
  });
  if (!isEmailAddress(email)) return reject("kanati_no_email");
  if (c.scope === "domains") {
    const domain = domainOf(email);
    if (!c.domains.includes(domain) || !(await provedDomains(services.db, c.id)).includes(domain))
      return reject("kanati_outside_domains");
  } else if (!c.trustEmails && !emailChecked(input)) return reject("kanati_unverified");
  const settings = await loadSettings(services.db, services.siteName);
  const [p] = await services.db
    .select({ id: user.id, email: user.email, name: user.name, role: user.role, banned: user.banned })
    .from(user)
    .where(await emailIs(email))
    .limit(1);
  if (p) {
    if (p.banned || p.email.endsWith("@deleted.invalid")) return reject("kanati_deactivated");
    if (run.test) {
      const type = userTypeOf(p.role, settings.userTypes.custom).label;
      run.words = `The connection works. ${c.name} signed in ${email}, who signs in here as ${p.name} (${type}).`;
      return reject("kanati_test");
    }
    return { action: "link", userId: p.id, profile: "preserve" };
  }
  if (!c.newPeople) return reject("kanati_no_account");
  if (newTypeProblem(c.newType, settings.userTypes.custom)) return reject("kanati_type");
  const typeName = userTypeOf(c.newType, settings.userTypes.custom).label;
  if (run.test) {
    run.words = `The connection works. ${c.name} signed in ${email}, who has no account here yet: one is made, as ${typeName}, the first time they sign in this way.`;
    return reject("kanati_test");
  }
  const name = nameFrom(input) || (email.split("@")[0] ?? email);
  const id = crypto.randomUUID();
  const now = new Date();
  const made = await services.db
    .insert(user)
    .values({
      id,
      ...(await sealedPerson({ name, email })),
      emailVerified: true,
      role: c.newType,
      createdAt: now,
      updatedAt: now,
    } as typeof user.$inferInsert)
    .onConflictDoNothing()
    .returning({ id: user.id });
  if (made.length) await reindexPeople(services.db, [id]);
  if (made.length === 0) {
    // Made a moment ago by the same person signing in twice at once.
    const [other] = await services.db
      .select({ id: user.id, banned: user.banned })
      .from(user)
      .where(await emailIs(email))
      .limit(1);
    if (!other || other.banned) return reject("kanati_deactivated");
    return { action: "link", userId: other.id, profile: "preserve" };
  }
  await services.db.insert(auditEvents).values({
    actorId: null,
    actorKind: "system",
    action: "person.account-made",
    target: email,
    details: {
      userId: id,
      reason: `a first sign-in through ${c.name}`,
      connectionId: c.id,
      userType: c.newType,
    },
  });
  run.created = { id, email };
  return { action: "link", userId: id, profile: "preserve" };
}

/**
 * The add-on's own table of connections, named so the sign-in library's check of its tables passes. The site never
 * makes it: its connections are settings, given to the add-on one at a time (`defaultSSO`), so the add-on never
 * looks in it, and if it ever did the lookup would fail rather than find anything.
 */
const unusedProviderTable = pgTable("sso_provider_never_created", {
  id: text("id").primaryKey(),
  issuer: text("issuer").notNull(),
  oidcConfig: text("oidc_config"),
  samlConfig: text("saml_config"),
  userId: text("user_id"),
  providerId: text("provider_id").notNull().unique(),
  organizationId: text("organization_id"),
  domain: text("domain").notNull(),
});

/** The sign-in library with the single sign-on add-on, for this one connection and this one request. */
/** The address fields of a login service's published details that the sign-in add-on checks against its trust list. */
const DISCOVERY_FIELDS = [
  "authorization_endpoint",
  "token_endpoint",
  "jwks_uri",
  "userinfo_endpoint",
  "end_session_endpoint",
  "revocation_endpoint",
  "introspection_endpoint",
] as const;

/** A host that is plainly not on the public internet: an IP address, localhost or a private name. */
const privateHost = (host: string) =>
  /^\d{1,3}(\.\d{1,3}){3}$/.test(host) ||
  host.includes(":") ||
  host === "localhost" ||
  /\.(localhost|local|internal|lan|home|corp)$/.test(host);

/**
 * The origins to trust for one connection: its issuer's, and those of the secure, public addresses its published
 * details list. Login services publish some addresses on other hosts of their own (Microsoft's user details are on
 * graph.microsoft.com, Google's keys on www.googleapis.com), which the add-on otherwise refuses. Anything not https
 * or not public is left out, so the details can't point the site at a private address. If the details can't be read,
 * only the issuer is trusted and the add-on reports the problem as before.
 */
export async function trustedOriginsFor(issuer: string, resolve: Resolver = dohResolve): Promise<string[]> {
  const origins = new Set([new URL(issuer).origin]);
  try {
    // Only a name whose every address is public is asked, and a redirect is not followed (ASVS 5.2.6).
    const discovery = new URL(`${issuer.replace(/\/$/, "")}/.well-known/openid-configuration`);
    const local = discovery.protocol === "http:" && hostProblem(discovery.hostname) === "loopback";
    if (await checkDestination(discovery, { allowLocal: local }, resolve)) return [...origins];
    const res = await fetch(discovery, {
      headers: { Accept: "application/json" },
      redirect: "manual",
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return [...origins];
    const doc = (await res.json()) as Record<string, unknown>;
    for (const field of DISCOVERY_FIELDS) {
      const value = doc[field];
      if (typeof value !== "string") continue;
      try {
        const url = new URL(value);
        if (url.protocol === "https:" && !privateHost(url.hostname)) origins.add(url.origin);
      } catch {
        // Not an address: the add-on reports it.
      }
    }
  } catch {
    // Unreachable: the add-on reports it.
  }
  return [...origins];
}

/** How far the login service's clock may be from the site's, for an answer's times: two minutes. */
export const SAML_CLOCK_SKEW_MS = 2 * 60_000;
/** How long a SAML sign-in request can be answered: ten minutes, as for OpenID Connect's state. */
export const SAML_REQUEST_MINUTES = 10;

/** A certificate as the add-on reads it: PEM. */
const pem = (base64: string) =>
  `-----BEGIN CERTIFICATE-----\n${base64.match(/.{1,64}/g)?.join("\n") ?? ""}\n-----END CERTIFICATE-----`;

/**
 * A SAML connection as the add-on's SAML half reads it: this site's details (its entity ID and SAML return address,
 * as its own metadata), the login service's entity ID, sign-in address and certificates as entered, and an
 * email-address name ID asked for. The add-on's own SAML addresses are never given to anyone: the site's return
 * address hands answers to it, and its metadata names the site's return address only.
 */
function samlConfigFor(base: string, c: SsoConnection) {
  return {
    issuer: entityIdFor(base, c.slug),
    entryPoint: c.samlSignInUrl,
    callbackUrl: "/home",
    idpMetadata: {
      entityID: c.issuer,
      cert: c.samlCertificates.map(pem),
      singleSignOnService: [{ Binding: REDIRECT_BINDING, Location: c.samlSignInUrl }],
    },
    spMetadata: { metadata: spMetadataXml(base, c.slug) },
    wantAssertionsSigned: false,
    authnRequestsSigned: false,
    identifierFormat: NAMEID_EMAIL,
  };
}

function signInFor(
  services: Services,
  c: SsoConnection,
  clientSecret: string | null,
  run: Run,
  trustedOrigins: string[],
) {
  const base = services.baseURL.replace(/\/$/, "");
  const issuer = c.issuer.replace(/\/$/, "");
  const domain = c.scope === "domains" ? c.domains.join(",") : "";
  const plugin = sso({
    defaultSSO: [
      c.kind === "saml"
        ? { providerId: c.id, domain, samlConfig: samlConfigFor(base, c) }
        : {
            providerId: c.id,
            domain,
            oidcConfig: {
              issuer: c.issuer,
              clientId: c.clientId,
              clientSecret: clientSecret ?? "",
              pkce: true,
              discoveryEndpoint: `${issuer}/.well-known/openid-configuration`,
              scopes: ["openid", "email", "profile"],
            },
          },
    ],
    // The site's own return address, given to the login service; the add-on sends it with the token request too.
    redirectURI: `${base}${returnPath(c.slug)}`,
    disableImplicitSignUp: true,
    // SAML: only answers to the site's own requests (one use, ten minutes), with times, a small clock allowance,
    // the add-on's size limit, and deprecated algorithms refused.
    saml: {
      enableInResponseToValidation: true,
      allowIdpInitiated: false,
      requestTTL: SAML_REQUEST_MINUTES * 60_000,
      clockSkew: SAML_CLOCK_SKEW_MS,
      requireTimestamps: true,
      maxResponseSize: MOST_RESPONSE_BYTES,
      algorithms: { onDeprecated: "reject" },
    },
    resolveUser: (input) => resolvePerson(services, c, run, input),
  }) as unknown as BetterAuthPlugin;
  return createAuth({
    db: services.db,
    baseURL: services.baseURL,
    secret: services.secret,
    email: services.email,
    siteName: services.siteName,
    ...(services.demoVisitors ? { demoVisitors: true } : {}),
    integrations: Boolean(services.integrations),
    sso: {
      plugin,
      trustedOrigins,
      schema: { ssoProvider: unusedProviderTable },
      onSession: (s) =>
        noteSignIn(services.db, {
          connectionId: c.id,
          userId: s.userId,
          sessionId: s.id,
          // Trusted only when this sign-in's answer shows the second step was taken (secondStepShown).
          trustTwoStep: c.trustTwoStep && run.secondStep === true,
        }),
    },
  });
}

// ---- Starting ----

export const START_LIMIT = { max: 300, windowSeconds: 15 * 60 } as const;

/** What an administrator's test that couldn't start found, and what to check, by why it stopped. */
export const TEST_START_WORDS: Record<string, string> = {
  kanati_busy:
    "The test couldn't start: too many sign-ins were started from your network just now. Wait a few minutes, then test it again.",
  kanati_not_ready:
    "The test couldn't start because this sign-in isn't fully set up. Check its login service address (issuer) under Change and, for OpenID Connect, that its client secret is entered.",
  kanati_unreachable:
    "This site couldn't reach the login service at its address, so the test couldn't start. Check the login service address (issuer) under Change and that the login service is running, then test it again.",
  other: "The test couldn't start. Check this sign-in's details under Change, then test it again.",
};

/**
 * The start address, /sso/<connection>/start: straight to the login service. A page on this site to go to
 * afterwards may be given as `next`; any other address is refused. GET is what another site links to; POST is the
 * sign-in page's Continue button, which passes the typed address on as a hint.
 */
export async function startSignIn(services: Services, request: Request, slug: string): Promise<Response> {
  if (!services.integrations) throw notFound();
  const url = new URL(request.url);
  const form = request.method === "POST" ? await request.formData().catch(() => null) : null;
  const field = (k: string) => String(form?.get(k) ?? url.searchParams.get(k) ?? "").trim();
  const nextRaw = field("next");
  const next = nextRaw && nextRaw !== "/" ? safeNext(nextRaw, "") : "/start";
  if (!next)
    return new Response("The page to go to afterwards must be on this site.", {
      status: 400,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  const c = await connectionBySlug(services, slug);
  if (!c) throw notFound();
  const test = await testFor(services, request, field("test"), c);
  if (!c.on && !test) throw notFound();
  const base = services.baseURL.replace(/\/$/, "");
  const back = `${base}${returnPath(c.slug)}`;
  // An administrator's test that can't even start comes back to the sign-in's own page, with what was found and what
  // to check, never to the learners' "Sign-in didn't work" card, whose Back to sign-in leads to their home page.
  const problem = async (code: string, noted = false): Promise<Response> => {
    if (test) {
      if (!noted)
        await noteTest(services.db, c.id, false, TEST_START_WORDS[code] ?? TEST_START_WORDS.other ?? "");
      return new Response(null, {
        status: 303,
        headers: { Location: `/admin/integrations/sso/${c.id}?tested=1` },
      });
    }
    return new Response(null, { status: 303, headers: { Location: `${back}?failed=1&error=${code}` } });
  };
  if (
    !(await withinLimit(
      services.db,
      await limitKey("sso:start", clientAddress(request)),
      START_LIMIT.max,
      START_LIMIT.windowSeconds,
    ))
  )
    return problem("kanati_busy");
  if (!issuerUsable(c, services.baseURL)) return problem("kanati_not_ready");
  if (c.kind === "saml") return startSaml(services, request, c, next, test?.token ?? "", problem);
  const secret = await readSecret(services.db, services.secret, c.id);
  if (!secret) return problem("kanati_not_ready");
  const kept = random();
  const run: Run = { nonce: null, test: Boolean(test) };
  const auth = signInFor(services, c, secret, run, await trustedOriginsFor(c.issuer));
  const hint = field("email").toLowerCase();
  const res = await auth.handler(
    new Request(`${base}/api/auth/sign-in/sso`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: new URL(base).origin,
        cookie: request.headers.get("cookie") ?? "",
        "user-agent": request.headers.get("user-agent") ?? "",
      },
      body: JSON.stringify({
        providerId: c.id,
        providerType: "oidc",
        callbackURL: next,
        errorCallbackURL: `${returnPath(c.slug)}?failed=1`,
        scopes: ["openid", "email", "profile"],
        ...(isEmailAddress(hint) ? { loginHint: hint } : {}),
      }),
    }),
  );
  const body = (await res.json().catch(() => null)) as {
    url?: string;
    message?: string;
    code?: string;
  } | null;
  if (!res.ok || !body?.url) {
    logError("sso.start", new Error(`The sign-in library answered ${res.status}.`), {
      connection: c.slug,
      body,
    });
    return problem("kanati_unreachable");
  }
  // The add-on doesn't send a nonce, and refuses one among its extra parameters, so the site adds it to the
  // address the add-on made: the hash of the value kept in this browser's cookie.
  const authorize = new URL(body.url);
  authorize.searchParams.set("nonce", await nonceFor(kept));
  const headers = new Headers({ Location: authorize.toString(), "Cache-Control": "no-store" });
  for (const line of res.headers.getSetCookie()) headers.append("Set-Cookie", line);
  headers.append(
    "Set-Cookie",
    cookieLine(base, encodeURIComponent([c.id, kept, test?.token ?? ""].join(".")), COOKIE_MINUTES * 60),
  );
  return new Response(null, { status: 302, headers });
}

/**
 * Starting a SAML sign-in: the add-on makes the sign-in request (an AuthnRequest for the redirect binding) and keeps
 * its ID for one answer within ten minutes; the site keeps the same ID in this browser's SAML cookie, so only an
 * answer to a request this browser started is accepted.
 */
async function startSaml(
  services: Services,
  request: Request,
  c: SsoConnection,
  next: string,
  testToken: string,
  problem: (code: string, noted?: boolean) => Promise<Response>,
): Promise<Response> {
  const base = services.baseURL.replace(/\/$/, "");
  const auth = signInFor(services, c, null, { nonce: null, test: Boolean(testToken) }, []);
  const res = await auth.handler(
    new Request(`${base}/api/auth/sign-in/sso`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: new URL(base).origin,
        cookie: request.headers.get("cookie") ?? "",
        "user-agent": request.headers.get("user-agent") ?? "",
      },
      body: JSON.stringify({
        providerId: c.id,
        providerType: "saml",
        callbackURL: next,
        errorCallbackURL: `${samlReturnPath(c.slug)}?failed=1`,
      }),
    }),
  );
  const body = (await res.json().catch(() => null)) as { url?: string } | null;
  const id = body?.url ? requestIdFrom(body.url) : null;
  if (!res.ok || !body?.url || !id) {
    if (testToken)
      await noteTest(
        services.db,
        c.id,
        false,
        "The site couldn't make a sign-in request for the login service. Check its entity ID, sign-in address and signing certificate.",
      );
    logError("sso.start", new Error(`The sign-in library answered ${res.status}.`), {
      connection: c.slug,
      saml: true,
      body,
    });
    return problem("other", true);
  }
  const headers = new Headers({ Location: body.url, "Cache-Control": "no-store" });
  for (const line of res.headers.getSetCookie()) headers.append("Set-Cookie", line);
  headers.append(
    "Set-Cookie",
    samlCookieLine(encodeURIComponent([c.id, id, testToken].join(".")), SAML_REQUEST_MINUTES * 60),
  );
  return new Response(null, { status: 302, headers });
}

// ---- Coming back ----

/** Why a sign-in through a connection didn't work, in the groups people are told about. */
export const PROBLEM_KINDS = [
  "refused",
  "outside",
  "no-account",
  "deactivated",
  "unverified",
  "cancelled",
  "checks",
  "off",
  "busy",
  "not-ready",
  "unreachable",
  "other",
] as const;
export type ProblemKind = (typeof PROBLEM_KINDS)[number];

/** The login service refused the site's own details (its client ID or secret, or the return address). */
const REFUSALS =
  /invalid_client|unauthorized_client|unauthorised_client|redirect_uri|client authentication|client secret/i;

/** Sorts an error code from the add-on, the login service or the site's own checks. */
export function problemKind(code: string, description = ""): ProblemKind {
  if (code === "kanati_outside_domains" || code === "kanati_no_email") return "outside";
  if (code === "kanati_no_account" || code === "kanati_type") return "no-account";
  if (code === "kanati_deactivated" || code === "BANNED_USER" || code === "banned_user") return "deactivated";
  if (code === "kanati_unverified") return "unverified";
  if (code === "kanati_busy") return "busy";
  if (code === "kanati_off") return "off";
  if (code === "kanati_not_ready" || code === "kanati_encrypted" || code === "kanati_saml_algorithm")
    return "not-ready";
  if (code === "kanati_saml_status") return "other";
  // SAML: the site's own checks on an answer, and the add-on's (its signature, its request, a replay).
  if (code.startsWith("kanati_saml_") || /saml|replay|unsolicited/i.test(code)) return "checks";
  if (code === "kanati_unreachable" || code === "discovery_failed") return "unreachable";
  if (code === "access_denied" || code === "login_required" || code === "interaction_required")
    return "cancelled";
  if (REFUSALS.test(code) || REFUSALS.test(description)) return "refused";
  if (code === "invalid_provider" && /token_response_error|token endpoint/i.test(description))
    return "refused";
  if (
    code === "kanati_nonce" ||
    /state|nonce/i.test(code) ||
    (code === "invalid_provider" && /token_not_verified|subject|id_token/i.test(description))
  )
    return "checks";
  return "other";
}

/** What a person is told, in plain words. */
export function problemWords(kind: ProblemKind, name: string): string {
  switch (kind) {
    case "refused":
      return `${name}'s login service refused this site's details, so signing in this way isn't working at the moment. Your administrator has been told.`;
    case "outside":
      return `The email address ${name} gave isn't one this sign-in covers. Sign in with the account your organisation gave you.`;
    case "no-account":
      return `There's no account here for the email address ${name} gave. Ask your administrator to add you.`;
    case "deactivated":
      return "This account can't be signed in to. Ask your administrator.";
    case "unverified":
      return `${name} hasn't confirmed that the email address is yours, so it can't be used to sign in here. Confirm it with ${name}, then try again.`;
    case "cancelled":
      return `The sign-in was cancelled at ${name}. Start again when you're ready.`;
    case "checks":
      return "That sign-in couldn't be checked, so it was refused. It may have taken too long, or been started in another browser. Start again.";
    case "off":
      return `Signing in through ${name} has been switched off. Sign in with your email address instead, or ask your administrator.`;
    case "busy":
      return "Too many people on your network are signing in at once. Wait a few minutes, then try again.";
    case "not-ready":
      return `Signing in through ${name} isn't set up fully yet. Ask your administrator.`;
    case "unreachable":
      return `${name}'s login service couldn't be reached. Try again in a few minutes.`;
    default:
      return `Signing in through ${name} didn't work. Try again, or ask your administrator.`;
  }
}

/** What an administrator's test of a SAML connection found, for the problems only SAML has; null for the rest. */
function samlTestWords(code: string, description: string, detail = ""): string | null {
  switch (code) {
    case "kanati_encrypted":
      return "The login service encrypted its answer, which this site doesn't accept. Switch token encryption off for this app in the login service.";
    case "kanati_saml_algorithm":
      return "The login service signed its answer with SHA-1, which no longer protects a signature. Set it to SHA-256 in the login service.";
    case "kanati_saml_status":
      return `The login service answered that the sign-in didn't succeed${detail ? ` (${detail})` : ""}.`;
    case "kanati_saml_issuer":
      return "The answer came from another login service: its issuer isn't the entity ID entered here. Check the login service's entity ID.";
    case "kanati_saml_audience":
      return "The answer was for another app: its audience isn't this site's entity ID. Register this site's entity ID in the login service exactly as shown.";
    case "kanati_saml_destination":
    case "kanati_saml_recipient":
      return "The answer was addressed to another place. Register this site's SAML return address in the login service exactly as shown.";
    case "kanati_saml_unsolicited":
      return "The answer wasn't to a sign-in this site started. Start the test from this page.";
    case "kanati_saml_request":
      return "The answer was to another sign-in request, or the test took more than ten minutes. Start the test again.";
    case "kanati_saml_shape":
      return "The login service's answer couldn't be read: it should hold one signed assertion.";
  }
  if (/expired|not yet valid|timestamp/i.test(description))
    return "The answer was outside the times it is valid for. Check that the login service's clock is right, and try again.";
  if (/replay/i.test(code))
    return "The login service sent an answer the site had already used. Start the test again.";
  // The add-on reports a signature that doesn't match, and an answer outside its times, in the same words.
  if (/signature/i.test(description) || /^invalid saml response$/i.test(description))
    return "The answer's signature didn't match the signing certificate entered here, or it was outside the times it is valid for. Read the login service's details again (its metadata address or file) or enter its current certificate, and check that its clock is right.";
  return null;
}

/** What an administrator's test found, in plain words. */
function testWords(
  kind: ProblemKind,
  c: Pick<SsoConnection, "name" | "kind">,
  email: string | undefined,
  why: { code?: string; description?: string; detail?: string } = {},
): string {
  const name = c.name;
  const who = email ? ` (${email})` : "";
  if (c.kind === "saml") {
    const saml = samlTestWords(why.code ?? "", why.description ?? "", why.detail);
    if (saml) return saml;
    if (kind === "checks")
      return "The login service's answer failed the site's checks (its signature, entity ID, audience, return address, times or request). Check its entity ID and signing certificate, and that this site's entity ID and SAML return address are registered exactly as shown.";
    if (kind === "unverified")
      return `The login service signed in${who}, but SAML doesn't say whether it checked the address. Tick "The login service checks every email address" only if it does.`;
    if (kind === "outside" && !email)
      return "The login service's answer gave no email address. Send it as the name ID (email address format) or an attribute, and name the attribute here if it isn't one of the usual ones.";
  }
  switch (kind) {
    case "refused":
      return `${name}'s login service refused this site's details. Check the client ID and client secret, and that the sign-in return address is registered exactly as shown.`;
    case "outside":
      return `The login service signed in an address${who} that isn't in this connection's proved domains.`;
    case "no-account":
      return `The login service signed in${who}, but there's no account here for that address and the connection doesn't make new ones.`;
    case "deactivated":
      return `The login service signed in${who}, but that account is deactivated here.`;
    case "unverified":
      return `The login service signed in${who} without confirming the address (email_verified). Tick "The login service checks every email address" only if it does.`;
    case "cancelled":
      return "The sign-in was cancelled at the login service.";
    case "checks":
      return "The login service's answer failed the site's checks (its signature, issuer, client ID, expiry or nonce). Check the address (issuer) and client ID.";
    case "unreachable":
      return "The site couldn't reach the login service at its address. Check the address (issuer).";
    default:
      return "The test didn't work. Check the connection's details and try again.";
  }
}

export type Finished =
  | { done: true; response: Response }
  | {
      done: false;
      name: string;
      kind: ProblemKind;
      words: string;
      status: number;
      /** Which check refused it, for the log and the tests; never shown to people. */
      code?: string;
    };

const clearCookie = (base: string) => cookieLine(base, "", 0);

/**
 * The return address, /sign-in/sso/<connection>/return: the add-on checks the answer, the site decides who it is,
 * and the person is signed in and sent on, or told plainly what went wrong.
 */
export async function finishSignIn(services: Services, request: Request, slug: string): Promise<Finished> {
  if (!services.integrations) throw notFound();
  const c = await connectionBySlug(services, slug);
  if (!c) throw notFound();
  const base = services.baseURL.replace(/\/$/, "");
  const url = new URL(request.url);
  // A SAML answer that was refused comes here to be told, by its kind only: the words are fixed for each kind.
  const shown = url.searchParams.get("problem") as ProblemKind | null;
  if (c.kind === "saml" && shown && PROBLEM_KINDS.includes(shown))
    return {
      done: false,
      name: c.name,
      kind: shown,
      words: problemWords(shown, c.name),
      status: shown === "off" ? 403 : 400,
    };
  // A SAML connection's answers go to its SAML return address; here only a start that went wrong is told.
  if (c.kind === "saml" && !url.searchParams.has("failed")) throw notFound();
  const kept = readCookie(request);
  const test =
    kept?.test && kept.connectionId === c.id ? await testFor(services, request, kept.test, c) : null;
  const fail = async (code: string, description = ""): Promise<Finished> => {
    if (test && code === "kanati_test") {
      // The add-on was stopped once it knew who the person is: the test worked.
      await noteTest(services.db, c.id, true, run.words ?? "The connection works.");
      await endTest(services.db, test.token);
      return testDone();
    }
    const kind = problemKind(code, description);
    if (kind === "refused") await noteRefused(services.db, c.id);
    if (!test) await refusedSignIn(services, `single sign-on (${c.slug}): ${kind}`);
    if (test) {
      await noteTest(services.db, c.id, false, testWords(kind, c, run.email, { code, description }));
      await endTest(services.db, test.token);
      return testDone();
    }
    return {
      done: false,
      name: c.name,
      kind,
      words: problemWords(kind, c.name),
      status: kind === "refused" ? 502 : 400,
    };
  };
  const testDone = (): Finished => {
    const headers = new Headers({ Location: `/admin/integrations/sso/${c.id}?tested=1` });
    headers.append("Set-Cookie", clearCookie(base));
    return { done: true, response: new Response(null, { status: 303, headers }) };
  };
  const run: Run = {
    nonce: kept && kept.connectionId === c.id ? await nonceFor(kept.nonce) : null,
    test: Boolean(test),
  };
  if (url.searchParams.has("failed"))
    return fail(url.searchParams.get("error") ?? "", url.searchParams.get("error_description") ?? "");
  if (!c.on && !test)
    return { done: false, name: c.name, kind: "off", words: problemWords("off", c.name), status: 403 };
  const secret = await readSecret(services.db, services.secret, c.id);
  if (!secret || !issuerUsable(c, services.baseURL)) return fail("kanati_not_ready");
  const auth = signInFor(services, c, secret, run, await trustedOriginsFor(c.issuer));
  const forward = new Request(`${base}/api/auth/sso/callback/${c.id}${url.search}`, {
    method: "GET",
    headers: request.headers,
  });
  let res: Response;
  try {
    res = await auth.handler(forward);
  } catch (error) {
    logError("sso.return", error, { connection: c.slug });
    return fail("other");
  }
  const location = res.headers.get("location");
  if (res.status < 300 || res.status >= 400 || !location) {
    const body = (await res.json().catch(() => null)) as { code?: string; message?: string } | null;
    return fail(body?.code ?? "other", body?.message ?? "");
  }
  const to = new URL(location, base);
  if (to.searchParams.has("failed") || to.pathname.startsWith("/api/auth/error"))
    return fail(to.searchParams.get("error") ?? "", to.searchParams.get("error_description") ?? "");
  if (test) {
    // A test never signs anyone in: the add-on is stopped once it knows who the person is.
    await noteTest(services.db, c.id, true, run.words ?? "The connection works.");
    await endTest(services.db, test.token);
    return testDone();
  }
  if (run.created) await emitAddonEvent(services.db, "person.added", { userId: run.created.id });
  // Only a page on this site: the add-on returns the page given at the start, already checked.
  const page = to.origin === new URL(base).origin ? safeNext(`${to.pathname}${to.search}`) : "/home";
  const headers = new Headers({ Location: page, "Cache-Control": "no-store" });
  for (const line of res.headers.getSetCookie()) headers.append("Set-Cookie", line);
  headers.append("Set-Cookie", clearCookie(base));
  return { done: true, response: new Response(null, { status: 302, headers }) };
}

// ---- A SAML answer ----

/** Reads a posted SAML answer's XML, or null if it isn't base64 of UTF-8 within the size limit. */
function answerXml(encoded: string): string | null {
  const compact = encoded.replace(/\s+/g, "");
  if (!compact || compact.length > Math.ceil(MOST_RESPONSE_BYTES / 3) * 4) return null;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(compact)) return null;
  try {
    const raw = atob(compact);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    return null;
  }
}

/**
 * The SAML return address, /sign-in/sso/<connection>/saml (the site's assertion consumer service): the login
 * service posts its answer here. The site's own checks come first (app/integrations/sso/saml.server.ts), including
 * that it answers the request this browser started; then the add-on checks the signature against the configured
 * certificates, the times, and the one-use request and assertion; then the site decides who it is, and the person
 * is signed in and sent on, or told plainly what went wrong.
 */
export async function finishSamlSignIn(
  services: Services,
  request: Request,
  slug: string,
): Promise<Finished> {
  if (!services.integrations) throw notFound();
  const c = await connectionBySlug(services, slug);
  if (c?.kind !== "saml" || request.method !== "POST") throw notFound();
  const base = services.baseURL.replace(/\/$/, "");
  const form = await request.formData().catch(() => null);
  const encoded = String(form?.get("SAMLResponse") ?? "");
  const relayState = String(form?.get("RelayState") ?? "");
  const kept = readCookie(request, SAML_COOKIE);
  const mine = kept?.connectionId === c.id ? kept : null;
  const test = mine?.test ? await testFor(services, request, mine.test, c, { session: false }) : null;
  const run: Run = { nonce: null, test: Boolean(test) };
  const clear = samlCookieLine("", 0);
  const testDone = (): Finished => {
    const headers = new Headers({ Location: `/admin/integrations/sso/${c.id}?tested=1` });
    headers.append("Set-Cookie", clear);
    return { done: true, response: new Response(null, { status: 303, headers }) };
  };
  const fail = async (code: string, description = "", detail = ""): Promise<Finished> => {
    if (test && code === "kanati_test") {
      // The add-on was stopped once it knew who the person is: the test worked.
      await noteTest(services.db, c.id, true, run.words ?? "The connection works.");
      await endTest(services.db, test.token);
      return testDone();
    }
    const kind = problemKind(code, description);
    // Which check refused it, for whoever looks after the site; nothing about the person.
    logWarning("sso.saml-refused", { connection: c.slug, code, description, detail });
    if (!test) await refusedSignIn(services, `single sign-on (${c.slug}): ${kind}`);
    if (test) {
      await noteTest(services.db, c.id, false, testWords(kind, c, run.email, { code, description, detail }));
      await endTest(services.db, test.token);
      return testDone();
    }
    return {
      done: false,
      name: c.name,
      kind,
      words: problemWords(kind, c.name),
      status: kind === "off" ? 403 : 400,
      code: [code, description].filter(Boolean).join(": "),
    };
  };
  if (!c.on && !test) return fail("kanati_off");
  const xml = answerXml(encoded);
  if (!xml) return fail("kanati_saml_shape");
  const check = checkAnswer(xml, {
    issuer: c.issuer,
    audience: entityIdFor(base, c.slug),
    recipient: `${base}${samlReturnPath(c.slug)}`,
    requestId: mine?.nonce ?? "",
  });
  if (!check.ok) return fail(check.code, "", check.detail);
  run.saml = check.facts;
  if (!issuerUsable(c, services.baseURL)) return fail("kanati_not_ready");
  const auth = signInFor(services, c, null, run, []);
  const forward = new Request(`${base}/api/auth/sso/saml2/sp/acs/${c.id}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      cookie: request.headers.get("cookie") ?? "",
      "user-agent": request.headers.get("user-agent") ?? "",
    },
    body: new URLSearchParams({ SAMLResponse: encoded, ...(relayState ? { RelayState: relayState } : {}) }),
  });
  let res: Response;
  try {
    res = await auth.handler(forward);
  } catch (error) {
    logError("sso.return", error, { connection: c.slug, saml: true });
    return fail("other");
  }
  const location = res.headers.get("location");
  if (res.status < 300 || res.status >= 400 || !location) {
    const body = (await res.json().catch(() => null)) as { code?: string; message?: string } | null;
    return fail(body?.code ?? "saml_error", body?.message ?? "");
  }
  const to = new URL(location, base);
  if (to.searchParams.has("failed") || to.searchParams.has("error") || to.pathname.startsWith("/api/auth/"))
    return fail(to.searchParams.get("error") || "saml_error", to.searchParams.get("error_description") ?? "");
  if (test) {
    // A test never signs anyone in: the add-on is stopped once it knows who the person is.
    await noteTest(services.db, c.id, true, run.words ?? "The connection works.");
    await endTest(services.db, test.token);
    return testDone();
  }
  if (run.created) await emitAddonEvent(services.db, "person.added", { userId: run.created.id });
  // Only a page on this site: the add-on returns the page given at the start, already checked.
  const page = to.origin === new URL(base).origin ? safeNext(`${to.pathname}${to.search}`) : "/home";
  const headers = new Headers({ Location: page, "Cache-Control": "no-store" });
  for (const line of res.headers.getSetCookie()) headers.append("Set-Cookie", line);
  headers.append("Set-Cookie", clear);
  return { done: true, response: new Response(null, { status: 302, headers }) };
}

/** This site's SAML details for a connection, at /sso/<connection>/metadata, while the package is on. */
export async function samlMetadata(services: Services, slug: string): Promise<Response> {
  if (!services.integrations) throw notFound();
  const c = await connectionBySlug(services, slug);
  if (c?.kind !== "saml") throw notFound();
  return new Response(spMetadataXml(services.baseURL, c.slug), {
    headers: {
      "Content-Type": "application/samlmetadata+xml; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Disposition": `inline; filename="${c.slug}-metadata.xml"`,
    },
  });
}
