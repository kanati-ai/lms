import { eq } from "drizzle-orm";
import { loadSettings } from "~/config/store.server";
import { user } from "~/db/schema";
import type { Database } from "~/server/db";
import { domainOf, type SsoConnection, startPath } from "./config";
import { provedDomains } from "./domains.server";

/**
 * Single sign-on's named points for the core (decision 44): what the sign-in page and the sign-in library ask.
 * Each is small, reads only, and does nothing while the Integrations package is off. Code outside
 * app/integrations/sso/ imports from this file and config.ts only.
 */

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Db = Database | Tx;

/** The connection that is on and has proved this email address's domain, or null. */
export async function connectionForEmail(
  db: Db,
  siteName: string,
  email: string,
): Promise<SsoConnection | null> {
  const domain = domainOf(email);
  if (!domain) return null;
  const { connections } = (await loadSettings(db as Database, siteName)).singleSignOn;
  const c = connections.find((x) => x.on && x.scope === "domains" && x.domains.includes(domain));
  if (!c) return null;
  return (await provedDomains(db, c.id)).includes(domain) ? c : null;
}

/** What the sign-in page offers for an email address typed in it: its organisation's own sign-in, or nothing. */
export type SignInChoice = { name: string; start: string; allowLink: boolean } | null;

/**
 * Point 1 of the sign-in page: for the address typed, the connection that covers its domain. The answer depends only
 * on the domain, so it says nothing about whether the address has an account.
 */
export async function signInChoice(
  services: { db: Database; siteName: string; integrations?: boolean },
  email: string,
): Promise<SignInChoice> {
  if (!services.integrations) return null;
  const c = await connectionForEmail(services.db, services.siteName, email);
  return c ? { name: c.name, start: startPath(c.slug), allowLink: c.allowLink } : null;
}

/** Point 2 of the sign-in page: a "Sign in with" button for each connection that is on and not tied to domains. */
export async function signInButtons(services: {
  db: Database;
  siteName: string;
  integrations?: boolean;
}): Promise<{ name: string; start: string }[]> {
  if (!services.integrations) return [];
  const { connections } = (await loadSettings(services.db, services.siteName)).singleSignOn;
  return connections
    .filter((c) => c.on && c.scope === "any")
    .map((c) => ({ name: c.name, start: startPath(c.slug) }));
}

/**
 * Point 3, for the sign-in library: true when this person's domain belongs to a connection that is on and doesn't
 * allow emailed links, so a link can't sign them in. Their access then ends when their organisation's does.
 */
export async function linkSignInRefused(db: Database, siteName: string, userId: string): Promise<boolean> {
  const [u] = await db.select({ email: user.email }).from(user).where(eq(user.id, userId)).limit(1);
  if (!u) return false;
  const c = await connectionForEmail(db, siteName, u.email);
  return Boolean(c && !c.allowLink);
}
