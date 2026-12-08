import { mcp } from "@better-auth/mcp";
import { type BetterAuthPlugin, betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { admin, jwt, magicLink } from "better-auth/plugins";
import { and, desc, eq, gt } from "drizzle-orm";
import * as z from "zod";
import { VISITOR_SESSION_HOURS } from "~/config/demo-visitors";
import { describeDevice } from "~/config/device";
import { MOST } from "~/config/model";
import { loadSettings } from "~/config/store.server";
import * as schema from "~/db/schema";
import { linkSignInRefused } from "~/integrations/sso/points.server";
import { takeLinkEmail } from "~/server/accounts.server";
import { claudeReturnAllowed } from "~/server/auth-paths";
import { HTTPS_COOKIE_PREFIX } from "~/server/cookie-names";
import type { Database } from "~/server/db";
import { emailBrandFor } from "~/server/email/brand";
import { sendFromSite } from "~/server/email/send";
import { signInEmail, templatedEmail } from "~/server/email/templates";
import type { EmailSender } from "~/server/email/types";
import { logSignIn } from "~/server/email-queue.server";
import { logError, logEvent } from "~/server/log";
import { hasAdminRights, tellPerson } from "~/server/sign-in-check.server";
import { LINK_FOLLOWS } from "~/server/test-link-limit";
import { staffRules } from "~/server/test-sign-ins";
import { sealingAdapter } from "./people-store.server";
import { SIGNING_KEY_DAYS } from "./signing-keys.server";

/** A sign-in link works for 10 minutes at most (ASVS 4.0.3 V2.7.2); a site may choose a shorter time. */
export const SIGN_IN_LINK_MINUTES = MOST.linkMinutes;

/** The cookie that tells a browser a person has signed in on before (ASVS 4.0.3 V2.2.3), "__Host-" on https. */
export const deviceCookieName = (secure: boolean) => (secure ? "__Host-kanati-device" : "kanati-device");
const DEVICE_COOKIE_DAYS = 400;

async function sha256Hex(text: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

const cookieValue = (header: string | null | undefined, name: string) => {
  for (const part of (header ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
};

type HookContext = {
  headers?: Headers;
  request?: Request;
  setCookie?: (name: string, value: string, options?: Record<string, unknown>) => unknown;
} | null;

/**
 * Whether this browser is one the person has signed in on before. A browser without the device cookie gets one, a
 * random token kept only as a hash; a sign-in from a browser the person has not used before sends them a security
 * notice, except their very first sign-in (ASVS 4.0.3 V2.2.3).
 */
async function checkDevice(
  db: Database,
  ctx: HookContext,
  session: { userId: string; userAgent?: string | null },
  secure: boolean,
  firstSignIn: boolean,
) {
  const name = deviceCookieName(secure);
  const headers = ctx?.headers ?? ctx?.request?.headers;
  let token = cookieValue(headers?.get("cookie"), name);
  if (!token || !/^[0-9a-f]{64}$/.test(token)) {
    token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
    ctx?.setCookie?.(name, token, {
      httpOnly: true,
      secure,
      sameSite: "lax",
      path: "/",
      maxAge: DEVICE_COOKIE_DAYS * 86_400,
    });
  }
  const tokenHash = await sha256Hex(token);
  const device = describeDevice(session.userAgent);
  const known = await db
    .update(schema.knownDevices)
    .set({ lastSeenAt: new Date() })
    .where(and(eq(schema.knownDevices.userId, session.userId), eq(schema.knownDevices.tokenHash, tokenHash)))
    .returning({ userId: schema.knownDevices.userId });
  if (known.length > 0) return;
  await db
    .insert(schema.knownDevices)
    .values({ userId: session.userId, tokenHash, device })
    .onConflictDoNothing();
  if (!firstSignIn)
    await tellPerson(db, null, session.userId, "newDevice", { device: device || "an unknown device" });
}

/** Where Claude's connection lives on a site (decision 0015). */
export const MCP_PATH = "/mcp";
/** A Claude connection ends after this long unused (docs/features/admin-assistant.md). */
export const CLAUDE_CONNECTION_DAYS = 90;
/** The page where a person approves Claude's connection. ("/consent" is the terms and privacy page.) */
export const CLAUDE_APPROVE_PATH = "/connect/approve";

export interface AuthSettings {
  db: Database;
  /** Public address of the site, e.g. https://academy.example.org */
  baseURL: string;
  /** Long random secret from the environment, never committed. */
  secret: string;
  email: EmailSender;
  siteName: string;
  /** A visitor demo (decision 0030): the three made-up people can be signed in without an email. */
  demoVisitors?: boolean;
  /** The Integrations package (decision 42), as the hosting sets it: KANATI_INTEGRATIONS=on. */
  integrations?: boolean;
  /** Long staff sign-ins on a test site (decision 66), as the hosting sets it: KANATI_TEST_SIGN_INS=on. */
  testSignIns?: boolean;
  /**
   * The browser tests' own site only (decision 80): no backstop on following sign-in links. Set only from
   * `linkLimitOffForTests` (app/server/test-link-limit.ts), which never allows it on a live site.
   */
  linkLimitOff?: boolean;
  /**
   * Single sign-on (decision 44): a sign-in made for one request through one connection, by the Integrations
   * package's own code only, with the sign-in library's single sign-on add-on. Never set on the site's ordinary
   * sign-in, so the add-on exists only while a person signs in through a connection.
   */
  sso?: {
    plugin: BetterAuthPlugin;
    /** The login service's own address, which the add-on asks for its details. */
    trustedOrigins: string[];
    /** The add-on's table names, which the sign-in library checks are known (never queried, decision 44). */
    schema: Record<string, unknown>;
    /** After the sign-in's session is made: the connection's record, and the second check when it is trusted. */
    onSession(session: { id: string; userId: string }): Promise<void>;
  };
}

/**
 * Signing a visitor in as one of the visitor demo's made-up people (app/server/demo/visitors.server.ts): the
 * library's own session and cookie, with no email. It answers only the site's own server code (never a request from
 * outside, and the address is not among those app/server/auth-paths.ts opens), and only on a visitor demo. The
 * sign-in lasts at most VISITOR_SESSION_HOURS and ends when the browser closes.
 */
function visitorEntry(on: boolean) {
  return {
    id: "kanati-visitor-entry",
    endpoints: {
      enterAsVisitor: createAuthEndpoint(
        "/kanati/visitor-entry",
        { method: "POST", body: z.object({ email: z.string().max(254) }), metadata: { SERVER_ONLY: true } },
        async (ctx) => {
          if (!on) throw new APIError("NOT_FOUND");
          const found = await ctx.context.internalAdapter.findUserByEmail(ctx.body.email);
          if (!found?.user) throw new APIError("NOT_FOUND");
          const session = await ctx.context.internalAdapter.createSession(
            found.user.id,
            true,
            { expiresAt: new Date(Date.now() + VISITOR_SESSION_HOURS * 3_600_000) },
            true,
          );
          if (!session) throw new APIError("INTERNAL_SERVER_ERROR");
          await setSessionCookie(ctx, { session, user: found.user }, true);
          return ctx.json({ ok: true });
        },
      ),
    },
  } as const;
}

/**
 * Signing someone in with a passkey (app/routes/sign-in-passkey.ts): the library's own session and cookie, made
 * only after the site's own code has checked the key's answer (app/server/passkeys.server.ts). It answers only the
 * site's own server code, never a request from outside (app/server/auth-paths.ts does not open it).
 */
function passkeyEntry() {
  return {
    id: "kanati-passkey-entry",
    endpoints: {
      enterWithPasskey: createAuthEndpoint(
        "/kanati/passkey-entry",
        { method: "POST", body: z.object({ userId: z.string().max(100) }), metadata: { SERVER_ONLY: true } },
        async (ctx) => {
          const found = await ctx.context.internalAdapter.findUserById(ctx.body.userId);
          if (!found) throw new APIError("NOT_FOUND");
          const session = await ctx.context.internalAdapter.createSession(found.id, false);
          if (!session) throw new APIError("FORBIDDEN");
          await setSessionCookie(ctx, { session, user: found });
          return ctx.json({ sessionId: session.id });
        },
      ),
    },
  } as const;
}

/**
 * Passwordless sign-in by an emailed one-time link.
 * Accounts are created by administrators (or the installer for the first administrator);
 * an unknown address cannot create an account by asking for a link.
 */
export function createAuth(settings: AuthSettings) {
  const url = new URL(settings.baseURL);
  return betterAuth({
    appName: settings.siteName,
    baseURL: settings.baseURL,
    secret: settings.secret,
    // Single sign-on's account checks run in one database transaction with the sign-in (decision 44).
    // People's names and addresses are stored encrypted; the library's steps for accounts fit them (decision 0059).
    database: sealingAdapter(
      drizzleAdapter(settings.db, {
        provider: "pg",
        schema: settings.sso ? { ...schema, ...settings.sso.schema } : schema,
        transaction: Boolean(settings.sso),
      }),
      settings.db,
    ),
    emailAndPassword: { enabled: false },
    // The JWT plugin's own token endpoint is not needed: Claude's connection gets its tokens through OAuth.
    disabledPaths: ["/token"],
    ...(settings.sso
      ? {
          trustedOrigins: settings.sso.trustedOrigins,
          // The login service's tokens are not needed after sign-in: kept encrypted, then cleared (decision 44).
          account: { encryptOAuthTokens: true },
        }
      : {}),
    databaseHooks: {
      session: {
        create: {
          // People whose organisation signs them in through its own login service, with emailed links off for their
          // domain, can't be signed in by an emailed link, whoever sent it (decision 44). Nothing while the
          // Integrations package is off.
          async before(session) {
            if (!settings.sso && settings.integrations && !settings.demoVisitors)
              if (await linkSignInRefused(settings.db, settings.siteName, session.userId)) return false;
            if (settings.demoVisitors) return;
            // The library's own record of the session ends with the site's limit for the person (ASVS 4.0.3
            // V3.3.1, V3.3.2), so its own addresses refuse it then too; session.server.ts also ends it when idle.
            const loaded = await loadSettings(settings.db, settings.siteName);
            const [u] = await settings.db
              .select({ role: schema.user.role })
              .from(schema.user)
              .where(eq(schema.user.id, session.userId))
              .limit(1);
            const s = loaded.sessions;
            const hours = hasAdminRights(u?.role, loaded.userTypes.custom)
              ? staffRules(s, settings.testSignIns).days * 24
              : s.learnerDays * 24;
            const limit = new Date(new Date(session.createdAt ?? Date.now()).getTime() + hours * 3_600_000);
            const ends = new Date(session.expiresAt);
            if (ends.getTime() > limit.getTime()) return { data: { ...session, expiresAt: limit } };
          },
          // Record each sign-in, so "last signed in" survives the session ending.
          async after(session, ctx) {
            // Every sign-in is a security event, in the site's log format: who, and how (docs/it/logs-and-alerts.md).
            logEvent("sign-in.succeeded", {
              person: session.userId,
              how: settings.sso ? "single sign-on" : settings.demoVisitors ? "visitor demo" : "sign-in link",
            });
            // A visitor demo keeps no record of visits (decision 0030).
            if (settings.demoVisitors) return;
            const [before] = await settings.db
              .select({ id: schema.signInEvents.id })
              .from(schema.signInEvents)
              .where(
                and(
                  eq(schema.signInEvents.userId, session.userId),
                  eq(schema.signInEvents.kind, "signed-in"),
                ),
              )
              .limit(1);
            await checkDevice(
              settings.db,
              ctx as HookContext,
              session,
              url.protocol === "https:",
              !before,
            ).catch((e) => logError("sign-in.device-check", e));
            await settings.db
              .insert(schema.personActivity)
              .values({ userId: session.userId })
              .onConflictDoUpdate({
                target: schema.personActivity.userId,
                set: { lastSignedInAt: new Date() },
              });
            // Each sign-in, with the device and browser but no address (docs/features/person-page.md).
            await settings.db.insert(schema.signInEvents).values({
              userId: session.userId,
              kind: settings.sso ? "single-sign-on" : "signed-in",
              device: describeDevice(session.userAgent),
            });
            if (settings.sso) await settings.sso.onSession(session);
          },
        },
      },
    },
    // The site's own limits (docs/features/sign-in-and-sessions.md) end sessions sooner: see session.server.ts.
    session: {
      expiresIn: 60 * 60 * 24 * 365,
      updateAge: 60 * 60 * 24 * 365,
    },
    rateLimit: {
      // A single sign-on's sign-in is made for one request and limited per network by the site itself
      // (app/integrations/sso/flow.server.ts); the library's own counts would see every person as one.
      enabled: !settings.sso,
      // In memory, not the database: shared database counters caused lock waits that hung sign-in requests.
      // Sign-in emails have their own atomic limit in the sign-in page (app/server/rate-limit.server.ts).
      storage: "memory",
      window: 60,
      max: 60,
      customRules: {
        "/sign-in/magic-link": { window: 60 * 15, max: 5 },
        // The library's window only resets after a full window with no requests, so steady traffic from one
        // address (an office behind one connection, or the browser tests) adds up without end. Links carry a
        // long random single-use token, so this limit is a backstop rather than the protection. The browser tests'
        // own site follows more than this in a long run without a pause, so it has none (decision 80).
        "/magic-link/verify": settings.linkLimitOff ? false : LINK_FOLLOWS,
      },
    },
    advanced: {
      // On https every cookie of the sign-in library carries the "__Host-" prefix: sent only over https, to this
      // exact site and all of it, never set for a wider domain (ASVS 4.0.3 V3.4.4). The library itself would add
      // only "__Secure-", so its own prefix is switched off and the name and attributes given here.
      ...(url.protocol === "https:"
        ? {
            useSecureCookies: false,
            cookiePrefix: HTTPS_COOKIE_PREFIX,
            defaultCookieAttributes: { secure: true, path: "/" },
          }
        : { useSecureCookies: false }),
      // Only the header the host fills itself (app/server/rate-limit.server.ts, clientAddress): X-Forwarded-For is
      // whatever the visitor chose to send, so trusting it let anyone escape the limits (security review M7).
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
      database: { generateId: () => crypto.randomUUID() },
    },
    plugins: [
      magicLink({
        // The longest a site may choose; each link is then shortened to the site's setting when it is sent.
        expiresIn: SIGN_IN_LINK_MINUTES * 60,
        disableSignUp: true,
        storeToken: "hashed",
        // Following a link is protected by its single-use, 32-character token, so allow many per
        // connection: a whole office behind one address may sign in within the same minute.
        // Requesting links has its own limit per address in the sign-in page.
        rateLimit: { window: 60, max: 100 },
        async sendMagicLink({ email, url: link }) {
          const loaded = await loadSettings(settings.db, settings.siteName);
          const minutes = Math.min(loaded.sessions.linkMinutes ?? SIGN_IN_LINK_MINUTES, SIGN_IN_LINK_MINUTES);
          // Shorten this link to the site's setting (docs/features/sign-in-and-sessions.md).
          // The link's record is stored encrypted (decision 0059), so the newest few are read and matched here.
          const wanted = JSON.stringify({ type: "magic-link", email });
          const recent = await settings.db
            .select({ id: schema.verification.id, value: schema.verification.value })
            .from(schema.verification)
            .where(gt(schema.verification.createdAt, new Date(Date.now() - 5 * 60_000)))
            .orderBy(desc(schema.verification.createdAt))
            .limit(200);
          const newest = recent.find((v) => v.value === wanted);
          if (newest)
            await settings.db
              .update(schema.verification)
              .set({ expiresAt: new Date(Date.now() + minutes * 60_000) })
              .where(eq(schema.verification.id, newest.id));
          // An email that carries the link in place of the plain sign-in email, such as "Course bought"
          // (app/server/accounts.server.ts): the same link, with that email's own wording.
          const custom = takeLinkEmail(email);
          const colours = {
            background: loaded.branding.primaryColour,
            text: loaded.branding.primaryTextColour,
          };
          const message = custom
            ? templatedEmail({
                to: email,
                template: custom.template,
                values: {
                  site: loaded.site.name,
                  ...custom.values,
                  [custom.linkField]: link,
                  minutes: String(minutes),
                },
                colours,
                brand: emailBrandFor(loaded, settings.baseURL),
                footer: { reason: custom.reason },
              })
            : signInEmail({
                to: email,
                url: link,
                siteName: loaded.site.name,
                minutes,
                template: loaded.notifications.signIn,
                colours,
                brand: emailBrandFor(loaded, settings.baseURL),
              });
          const kind = custom?.kind ?? "signIn";
          // Logged without its link (docs/features/notifications-and-email-log.md).
          try {
            await sendFromSite(
              settings.email,
              { ...message, ...(loaded.site.supportEmail ? { replyTo: loaded.site.supportEmail } : {}) },
              loaded.emailLook,
              loaded.site.name,
            );
          } catch (error) {
            const reason = String((error as Error)?.message ?? error).slice(0, 500);
            await logSignIn(settings.db, { email, ...message, link, error: reason, kind }).catch(() => {});
            throw error;
          }
          await logSignIn(settings.db, { email, ...message, link, kind }).catch((e) =>
            logError("sign-in.email-log", e),
          );
        },
      }),
      admin({ defaultRole: "learner", adminRoles: ["admin"] }),
      visitorEntry(Boolean(settings.demoVisitors)),
      passkeyEntry(),
      // Claude's connection (decision 0015): the site is the OAuth 2.1 provider for its own MCP server. Claude's app
      // registers itself, the person signs in with the emailed link and approves on the site's own page.
      // The signing key is replaced every two years (app/server/signing-keys.server.ts).
      jwt({ disableSettingJwtHeader: true, jwks: { rotationInterval: SIGNING_KEY_DAYS * 86_400 } }),
      mcp({
        loginPage: "/sign-in",
        consentPage: CLAUDE_APPROVE_PATH,
        resource: `${settings.baseURL}${MCP_PATH}`,
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        clientRegistrationDefaultApplicationType: "infer",
        // An approval returns only to Claude or to the person's own computer (security review S6).
        validateRedirectUri: (uri, _registered, matched) => matched && claudeReturnAllowed(uri),
        // Each use renews the connection; after this long unused it ends and the person connects again.
        refreshTokenExpiresIn: CLAUDE_CONNECTION_DAYS * 24 * 60 * 60,
      }),
      ...(settings.sso ? [settings.sso.plugin] : []),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
