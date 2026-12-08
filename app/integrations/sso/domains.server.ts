import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import type { Database } from "~/server/db";
import { isLoopback, PROOF_DAYS, recordName, recordValue, type SsoConnection } from "./config";
import { ssoDomains } from "./schema";

/**
 * Proving a connection's email domains (decision 44): the site shows a DNS TXT record holding a random value for
 * each domain, and looks it up over DNS-over-HTTPS, which works the same from Cloudflare and Node.js. A connection
 * can't be switched on until every one of its domains is proved, so nobody can set up a connection for a domain
 * they don't control (a public email domain, say) and sign in as its people.
 *
 * The sign-in library's add-on has its own domain check, but it belongs to its own table of connections, which the
 * site doesn't use (decision 44), and it looks the record up with Node.js's own DNS, which Cloudflare doesn't have.
 */

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Db = Database | Tx;

/** Cloudflare's public DNS-over-HTTPS service, JSON form (developers.cloudflare.com/1.1.1.1/encryption/dns-over-https). */
export const DOH_URL = "https://cloudflare-dns.com/dns-query";

/**
 * Where DNS is asked: Cloudflare's service, or, for the automated tests only, a stand-in on this computer
 * (SSO_TEST_DNS_URL), honoured only when it is a localhost address, so a live site can never be pointed elsewhere.
 */
export function dohBase(): string {
  const raw = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
    ?.SSO_TEST_DNS_URL;
  if (!raw) return DOH_URL;
  try {
    const u = new URL(raw);
    if (u.protocol === "http:" && isLoopback(u.hostname)) return `${u.origin}${u.pathname}`;
  } catch {
    // Not an address: the real service.
  }
  return DOH_URL;
}

/** What a lookup found: the record with the right value, no such record, a record with another value, or no answer. */
export type Lookup = "found" | "missing" | "wrong" | "unreachable";

/** Looks up a TXT record's values. Null when DNS couldn't be asked; an empty list when there is no such record. */
export type TxtResolver = (name: string) => Promise<string[] | null>;

/** The TXT values of a name, by DNS-over-HTTPS JSON. Status 0 is an answer, 3 (NXDOMAIN, RFC 1035) no such name. */
export const dohTxt: TxtResolver = async (name) => {
  const url = `${dohBase()}?${new URLSearchParams({ name, type: "TXT" })}`;
  try {
    const res = await fetch(url, {
      headers: { accept: "application/dns-json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { Status?: number; Answer?: { type?: number; data?: string }[] };
    if (body.Status === 3) return [];
    if (body.Status !== 0) return null;
    return (body.Answer ?? [])
      .filter((a) => a.type === 16 && typeof a.data === "string")
      .map((a) => txtText(a.data as string));
  } catch {
    return null;
  }
};

/** A TXT record's text as DNS services give it: possibly in quotes, possibly split into several quoted parts. */
export function txtText(data: string): string {
  const parts = [...data.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => (m[1] ?? "").replace(/\\(.)/g, "$1"));
  return parts.length ? parts.join("") : data.trim();
}

/** A new random value for a domain's record: 24 lower-case letters and digits. */
export function newToken(): string {
  const alphabet = "abcdefghijkmnopqrstuvwxyz23456789";
  return Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => alphabet[b % alphabet.length]).join(
    "",
  );
}

/** Makes a row for each of a connection's domains that has none, and removes rows for domains no longer listed. */
export async function ensureDomains(db: Db, connections: readonly SsoConnection[]) {
  for (const c of connections) {
    const want = c.scope === "domains" ? c.domains : [];
    const have = await db.select().from(ssoDomains).where(eq(ssoDomains.connectionId, c.id));
    for (const d of want)
      if (!have.some((h) => h.domain === d))
        await db
          .insert(ssoDomains)
          .values({ connectionId: c.id, domain: d, token: newToken() })
          .onConflictDoNothing();
  }
}

/** Forgets the domains of connections no longer in the settings. Kept for a listed connection, so undo keeps proof. */
export async function removeUnusedDomains(db: Db, keep: readonly string[]) {
  const rows = await db.select({ id: ssoDomains.connectionId }).from(ssoDomains);
  const gone = [...new Set(rows.map((r) => r.id))].filter((id) => !keep.includes(id));
  if (gone.length) await db.delete(ssoDomains).where(inArray(ssoDomains.connectionId, gone));
}

export type DomainRow = typeof ssoDomains.$inferSelect;

/** Every domain row of a connection. */
export const domainsOf = (db: Db, connectionId: string) =>
  db.select().from(ssoDomains).where(eq(ssoDomains.connectionId, connectionId));

/** The proved domains of a connection, lower case. */
export async function provedDomains(db: Db, connectionId: string): Promise<string[]> {
  const rows = await db
    .select({ domain: ssoDomains.domain })
    .from(ssoDomains)
    .where(and(eq(ssoDomains.connectionId, connectionId), isNotNull(ssoDomains.provedAt)));
  return rows.map((r) => r.domain);
}

/** True when every one of the connection's listed domains is proved. */
export async function allProved(db: Db, c: SsoConnection): Promise<boolean> {
  if (c.scope !== "domains") return true;
  const proved = await provedDomains(db, c.id);
  return c.domains.every((d) => proved.includes(d));
}

/** Looks a domain's record up: whether it holds this connection's value. */
export async function lookUp(
  row: Pick<DomainRow, "domain" | "token">,
  resolve: TxtResolver,
): Promise<Lookup> {
  const values = await resolve(recordName(row.domain));
  if (values === null) return "unreachable";
  if (values.length === 0) return "missing";
  return values.some((v) => v.trim() === recordValue(row.token)) ? "found" : "wrong";
}

/**
 * Checks one domain now and records the result. A found record proves it; a proved domain whose record has gone
 * on two checks in a row (a day apart, in the hourly job) is marked lost, and the caller switches the connection off.
 * A lookup that couldn't be made changes nothing but the time and result.
 */
export async function checkDomain(
  db: Db,
  row: DomainRow,
  resolve: TxtResolver,
  now = new Date(),
): Promise<{ result: Lookup; lost: boolean }> {
  const result = await lookUp(row, resolve);
  let lost = false;
  const set: Partial<DomainRow> = { checkedAt: now, lastResult: result };
  if (result === "found") Object.assign(set, { provedAt: row.provedAt ?? now, missed: 0, lostAt: null });
  else if (result !== "unreachable" && row.provedAt) {
    const missed = row.missed + 1;
    set.missed = missed;
    if (missed >= 2) {
      Object.assign(set, { provedAt: null, lostAt: now, missed: 0 });
      lost = true;
    }
  }
  await db
    .update(ssoDomains)
    .set(set)
    .where(and(eq(ssoDomains.connectionId, row.connectionId), eq(ssoDomains.domain, row.domain)));
  return { result, lost };
}

const HOUR = 3_600_000;

/** The domains the hourly job checks: unproved ones for seven days from being added, proved ones once a day. */
export async function dueForCheck(db: Db, now = new Date()): Promise<DomainRow[]> {
  const rows = await db.select().from(ssoDomains);
  return rows.filter((r) => {
    const since = r.checkedAt ? now.getTime() - r.checkedAt.getTime() : Number.POSITIVE_INFINITY;
    if (r.provedAt) return since >= 23 * HOUR;
    return now.getTime() - r.createdAt.getTime() <= PROOF_DAYS * 24 * HOUR && since >= 55 * 60_000;
  });
}

/** Domains whose proof was lost, for Actions. */
export const lostDomains = (db: Db) =>
  db
    .select()
    .from(ssoDomains)
    .where(and(isNotNull(ssoDomains.lostAt), isNull(ssoDomains.provedAt)));
