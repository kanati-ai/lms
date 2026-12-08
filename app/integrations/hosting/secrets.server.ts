import { and, eq, inArray, like, lt } from "drizzle-orm";
import type { Actor } from "~/config/store.server";
import { auditEvents, siteSecrets } from "~/db/schema";
import { decryptText, encryptText } from "~/server/crypto.server";
import type { Database } from "~/server/db";
import {
  type CloudflareKeys,
  PENDING_MINUTES,
  type PlanetScaleKeys,
  PROVIDER_NAMES,
  type Provider,
} from "./config";

/**
 * The keys to the organisation's hosting accounts (decision 62): for each provider, its details and its read-only
 * token, kept together, encrypted with the site's secret under their own purpose (v2/hosting), apart from the
 * settings. The account's details go with the token because together they reach the organisation's account. The
 * token is never shown again (only its last four characters and when it was entered) and never written to the log;
 * the account's details are shown only shortened. Saving and removing them is recorded in the audit log, with the
 * last four characters and never the value, and cannot be undone.
 *
 * A token that passes Check keys is kept as pending, encrypted the same way and for the person who checked it only,
 * so Save can keep it without its being pasted again or sent back to the page. A pending token lasts 30 minutes,
 * and goes when it is saved, when another token is typed for that provider or when the provider's keys are removed.
 */

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Db = Database | Tx;

const KEY: Record<Provider, string> = {
  cloudflare: "hosting:cloudflare",
  planetscale: "hosting:planetscale",
};

const PENDING: Record<Provider, string> = {
  cloudflare: "hosting:pending-cloudflare",
  planetscale: "hosting:pending-planetscale",
};

export type Saved = {
  cloudflare: CloudflareKeys | null;
  planetscale: PlanetScaleKeys | null;
};

/** What the page shows of a saved key: its last four characters, when it was entered, and where it reaches. */
export type KeyHint = { hint: string; at: string; where: string } | null;

/** "3f9a…c21": enough of an account ID to recognise it, not to use it. */
export const shortened = (v: string) => (v.length > 10 ? `${v.slice(0, 4)}…${v.slice(-3)}` : v);

async function read(db: Db, secret: string, provider: Provider): Promise<unknown> {
  const [row] = await db.select().from(siteSecrets).where(eq(siteSecrets.key, KEY[provider])).limit(1);
  if (!row) return null;
  const plain = await decryptText(secret, row.value, "hosting");
  if (!plain) return null;
  try {
    return JSON.parse(plain);
  } catch {
    return null;
  }
}

const str = (v: unknown) => (typeof v === "string" ? v : "");

/** The saved keys, decrypted, for reading the accounts; null for a provider with none or one that can't be read. */
export async function readKeys(db: Db, secret: string): Promise<Saved> {
  const cf = (await read(db, secret, "cloudflare")) as Record<string, unknown> | null;
  const ps = (await read(db, secret, "planetscale")) as Record<string, unknown> | null;
  return {
    cloudflare:
      cf && str(cf.accountId) && str(cf.token)
        ? { accountId: str(cf.accountId), token: str(cf.token) }
        : null,
    planetscale:
      ps && str(ps.organisation) && str(ps.token)
        ? {
            organisation: str(ps.organisation),
            database: str(ps.database),
            branch: str(ps.branch) || "main",
            tokenId: str(ps.tokenId),
            token: str(ps.token),
          }
        : null,
  };
}

/** Which providers have keys saved, without opening them. */
export async function savedProviders(db: Db): Promise<Provider[]> {
  const rows = await db
    .select({ key: siteSecrets.key })
    .from(siteSecrets)
    .where(inArray(siteSecrets.key, Object.values(KEY)));
  return (Object.keys(KEY) as Provider[]).filter((p) => rows.some((r) => r.key === KEY[p]));
}

/** What the page shows of each saved key. */
export async function keyHints(db: Db, secret: string): Promise<Record<Provider, KeyHint>> {
  const rows = await db
    .select({ key: siteSecrets.key, hint: siteSecrets.hint, at: siteSecrets.updatedAt })
    .from(siteSecrets)
    .where(like(siteSecrets.key, "hosting:%"));
  const keys = await readKeys(db, secret);
  const of = (p: Provider, where: string): KeyHint => {
    const r = rows.find((x) => x.key === KEY[p]);
    return r ? { hint: r.hint, at: r.at.toISOString(), where } : null;
  };
  return {
    cloudflare: of("cloudflare", keys.cloudflare ? shortened(keys.cloudflare.accountId) : ""),
    planetscale: of(
      "planetscale",
      keys.planetscale
        ? `${keys.planetscale.organisation} / ${keys.planetscale.database} / ${keys.planetscale.branch}`
        : "",
    ),
  };
}

/**
 * Saves a provider's details and token, encrypted, and records it in the audit log by the token's last four
 * characters. Replaces any saved before.
 */
export async function saveKeys(
  db: Db,
  secret: string,
  actor: Actor,
  provider: Provider,
  keys: CloudflareKeys | PlanetScaleKeys,
): Promise<void> {
  const value = await encryptText(secret, JSON.stringify(keys), "hosting");
  const hint = keys.token.slice(-4);
  await db
    .insert(siteSecrets)
    .values({ key: KEY[provider], value, hint, updatedBy: actor.id })
    .onConflictDoUpdate({
      target: siteSecrets.key,
      set: { value, hint, updatedAt: new Date(), updatedBy: actor.id },
    });
  await db.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: actor.kind,
    action: "hosting.keys-saved",
    target: PROVIDER_NAMES[provider],
    details: { entered: true, ending: hint },
  });
}

/** Removes a provider's keys; its daily figures stay until they are cleared out. Recorded as removed. */
export async function removeKeys(db: Db, actor: Actor, provider: Provider): Promise<boolean> {
  const gone = await db.delete(siteSecrets).where(eq(siteSecrets.key, KEY[provider])).returning();
  if (gone.length)
    await db.insert(auditEvents).values({
      actorId: actor.id,
      actorKind: actor.kind,
      action: "hosting.keys-removed",
      target: PROVIDER_NAMES[provider],
      details: { removed: true, ending: gone[0]?.hint ?? "" },
    });
  await dropPending(db, provider);
  return gone.length > 0;
}

// ---- Tokens checked and waiting for Save ----

const pendingSince = (now: Date) => new Date(now.getTime() - PENDING_MINUTES * 60_000);

/** Clears out pending tokens past their 30 minutes. */
async function dropExpired(db: Db, now: Date) {
  await db
    .delete(siteSecrets)
    .where(
      and(inArray(siteSecrets.key, Object.values(PENDING)), lt(siteSecrets.updatedAt, pendingSince(now))),
    );
}

/** Keeps a token that passed Check keys as pending for this person, encrypted; replaces any pending before. */
export async function holdPending(
  db: Db,
  secret: string,
  actorId: string | null,
  provider: Provider,
  token: string,
  now: Date = new Date(),
): Promise<void> {
  await dropPending(db, provider);
  if (!actorId || !token) return;
  const value = await encryptText(secret, token, "hosting");
  await db
    .insert(siteSecrets)
    .values({ key: PENDING[provider], value, hint: token.slice(-4), updatedBy: actorId, updatedAt: now });
}

/** Forgets a provider's pending token. */
export async function dropPending(db: Db, provider: Provider): Promise<void> {
  await db.delete(siteSecrets).where(eq(siteSecrets.key, PENDING[provider]));
}

/** This person's pending tokens, decrypted, for Save; none past their 30 minutes. Never for a page. */
export async function pendingTokens(
  db: Db,
  secret: string,
  actorId: string | null,
  now: Date = new Date(),
): Promise<Record<Provider, string | null>> {
  const out: Record<Provider, string | null> = { cloudflare: null, planetscale: null };
  if (!actorId) return out;
  await dropExpired(db, now);
  const rows = await db
    .select()
    .from(siteSecrets)
    .where(inArray(siteSecrets.key, Object.values(PENDING)));
  for (const p of Object.keys(PENDING) as Provider[]) {
    const r = rows.find((x) => x.key === PENDING[p] && x.updatedBy === actorId);
    if (r) out[p] = await decryptText(secret, r.value, "hosting");
  }
  return out;
}

/** What the page shows of this person's pending tokens: their last four characters. */
export async function pendingHints(
  db: Db,
  actorId: string | null,
  now: Date = new Date(),
): Promise<Record<Provider, string | null>> {
  const out: Record<Provider, string | null> = { cloudflare: null, planetscale: null };
  if (!actorId) return out;
  await dropExpired(db, now);
  const rows = await db
    .select({ key: siteSecrets.key, hint: siteSecrets.hint, by: siteSecrets.updatedBy })
    .from(siteSecrets)
    .where(inArray(siteSecrets.key, Object.values(PENDING)));
  for (const p of Object.keys(PENDING) as Provider[])
    out[p] = rows.find((x) => x.key === PENDING[p] && x.by === actorId)?.hint ?? null;
  return out;
}
