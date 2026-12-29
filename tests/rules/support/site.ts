import { findOrCreateLearner } from "~/server/accounts.server";
import { createAuth } from "~/server/auth";
import type { EmailMessage } from "~/server/email/types";
import type { AppServices } from "~/server/services";
import type { Storage } from "~/server/storage/types";
import { type OwnDatabase, ownDatabase } from "./database";

/**
 * A whole site of its own for one Unit Test file: its own database (./database.ts), the product's sign-in library
 * over it, file storage in memory, and every email it sends kept in `sent` for the test to read. Nothing leaves the
 * computer.
 */

export const SITE_SECRET = "rules-site-secret-long-enough-for-the-unit-tests-0123456789"; // gitleaks:allow (test-only value)

export type OwnSite = OwnDatabase & {
  services: AppServices;
  sent: EmailMessage[];
  /** A person on the site, made as the site makes a learner, then given a user type when one is named. */
  person: (email: string, role?: string) => Promise<{ id: string; email: string }>;
  /** Saves one section of the settings, over its defaults, as an administrator's change would leave it. */
  setting: (key: string, value: Record<string, unknown>) => Promise<void>;
  /** A request to the site, from a given connection. */
  request: (path: string, init?: RequestInit & { from?: string }) => Request;
};

export function memoryStorage(): Storage & {
  files: Map<string, { bytes: Uint8Array; contentType: string }>;
} {
  const files = new Map<string, { bytes: Uint8Array; contentType: string }>();
  return {
    files,
    async put(key, bytes, contentType) {
      files.set(key, { bytes, contentType });
    },
    async get(key) {
      const f = files.get(key);
      if (!f) return null;
      const body = new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(f.bytes);
          c.close();
        },
      });
      return { body, contentType: f.contentType, size: f.bytes.length };
    },
    async delete(key) {
      files.delete(key);
    },
  };
}

/** `integrations` switches on the Integrations package (payments, connections, single sign-on, webhooks). */
export async function ownSite(
  label: string,
  baseURL = "http://localhost:3999",
  o: { integrations?: boolean } = {},
): Promise<OwnSite> {
  const own = await ownDatabase(label);
  const sent: EmailMessage[] = [];
  const email = {
    async send(m: EmailMessage) {
      sent.push(m);
    },
  };
  const siteName = "Rules Test";
  const auth = createAuth({
    db: own.db,
    baseURL,
    secret: SITE_SECRET,
    email,
    siteName,
    ...(o.integrations ? { integrations: true } : {}),
  });
  const services = {
    db: own.db,
    auth,
    storage: memoryStorage(),
    appVersion: "0.0.0-rules",
    secret: SITE_SECRET,
    siteName,
    email,
    baseURL,
    integrations: Boolean(o.integrations),
  } as unknown as AppServices;
  return {
    ...own,
    services,
    sent,
    async person(address, role) {
      const p = await findOrCreateLearner(own.db, { email: address, reason: "unit test" });
      if (role) await own.q(`update "user" set role = $1 where id = $2`, [role, p.userId]);
      return { id: p.userId, email: p.email };
    },
    async setting(key, value) {
      await own.q(
        `insert into settings (key, value) values ($1, $2::jsonb)
         on conflict (key) do update set value = excluded.value`,
        [key, JSON.stringify(value)],
      );
    },
    request(path, init = {}) {
      const { from = "203.0.113.10", headers, ...rest } = init;
      const h = new Headers(headers);
      h.set("cf-connecting-ip", from);
      h.set("user-agent", "Mozilla/5.0 (Macintosh) rules-test");
      return new Request(new URL(path, baseURL), { ...rest, headers: h });
    },
  };
}

/** The sign-in link in an email the site sent. */
export function linkIn(message: EmailMessage | undefined): string {
  const text = `${message?.text ?? ""} ${message?.html ?? ""}`;
  const m = text.match(/https?:\/\/[^\s"'<>]*magic-link\/verify[^\s"'<>]*/);
  if (!m) throw new Error("No sign-in link in the email.");
  return m[0].replace(/&amp;/g, "&");
}

/** A connection address of its own for each request, so no test uses up another's limit on one connection. Counted
 * and not picked at random, so two requests can never be given the same one by chance. */
let addresses = 0;
export const anyAddress = () => {
  addresses += 1;
  return `198.${18 + (Math.floor(addresses / 62_500) % 2)}.${Math.floor(addresses / 250) % 250}.${1 + (addresses % 250)}`;
};

/** Asks the site's sign-in library for a link to `email` and returns the link from the email it sent. */
export async function askForLink(site: OwnSite, email: string, from = anyAddress()): Promise<string> {
  const before = site.sent.length;
  await site.services.auth.api.signInMagicLink({
    body: { email, callbackURL: "/home", errorCallbackURL: "/?error=link" },
    headers: site.request("/", { from }).headers,
  });
  const message = site.sent.slice(before).find((m) => m.to.toLowerCase() === email.toLowerCase());
  return linkIn(message);
}

/** Opens a sign-in link as a browser would. Returns the sign-in cookie it set, or null when it was refused. */
export async function openLink(site: OwnSite, link: string): Promise<string | null> {
  const response = await site.services.auth.handler(
    new Request(link, { headers: site.request("/").headers }),
  );
  const cookies = response.headers.getSetCookie?.() ?? [];
  const session = cookies.find((c) => /session_token=[^;]+/.test(c) && !/session_token=;/.test(c));
  return session ? (session.split(";")[0] as string) : null;
}

/**
 * A browser signed in as `email`: its cookie, its session's id, and a request that carries the cookie. The sign-in has
 * passed the second sign-in check unless `checkPassed` is false.
 */
export async function signIn(site: OwnSite, email: string, o: { checkPassed?: boolean } = {}) {
  const cookie = await openLink(site, await askForLink(site, email));
  if (!cookie) throw new Error(`Could not sign in as ${email}.`);
  const request = (path = "/home", init: RequestInit & { from?: string } = {}) => {
    const headers = new Headers(init.headers);
    headers.set("cookie", cookie);
    return site.request(path, { ...init, headers });
  };
  const s = await site.services.auth.api.getSession({ headers: request().headers });
  if (!s) throw new Error("The sign-in left no session.");
  // Staff are asked for the second sign-in check; this sign-in has passed it, as theirs would have.
  if (o.checkPassed !== false)
    await site.q(
      `insert into session_checks (session_id, passed_at, proved_at) values ($1, now(), now())
       on conflict (session_id) do update set passed_at = now(), proved_at = now()`,
      [s.session.id],
    );
  return { cookie, sessionId: s.session.id, userId: s.user.id, request };
}
