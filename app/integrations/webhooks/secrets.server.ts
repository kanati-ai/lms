import { eq, like } from "drizzle-orm";
import type { Actor } from "~/config/store.server";
import { auditEvents, siteSecrets } from "~/db/schema";
import { decryptText, encryptText } from "~/server/crypto.server";
import type { Database } from "~/server/db";
import { OLD_SECRET_HOURS } from "./config";
import { newSecret } from "./signing";

/**
 * Each webhook's signing secret (decision 45): made by the site, shown once, encrypted with the site's secret under
 * its own purpose (v2/webhooks, decision 39), kept apart from the settings and never shown again (only its last four
 * characters and when it was made). Never written to the log or the audit log. A replaced secret is kept for 24
 * hours and signs beside the new one, so the receiver can change over without refusing a message.
 */

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Db = Database | Tx;

const PREFIX = "webhooks:secret:";
const OLD = "webhooks:previous:";
const savedKey = (id: string) => `${PREFIX}${id}`;
const oldKey = (id: string) => `${OLD}${id}`;

export type SecretHint = { hint: string; at: string } | null;

async function put(db: Db, secret: string, key: string, plain: string, actorId: string | null, at?: Date) {
  const value = await encryptText(secret, plain, "webhooks");
  const hint = plain.slice(-4);
  const updatedAt = at ?? new Date();
  await db
    .insert(siteSecrets)
    .values({ key, value, hint, updatedBy: actorId, updatedAt })
    .onConflictDoUpdate({ target: siteSecrets.key, set: { value, hint, updatedAt, updatedBy: actorId } });
}

/** The saved secret's last four characters and when it was made. */
export async function secretHint(db: Db, webhookId: string): Promise<SecretHint> {
  const [r] = await db
    .select({ hint: siteSecrets.hint, at: siteSecrets.updatedAt })
    .from(siteSecrets)
    .where(eq(siteSecrets.key, savedKey(webhookId)))
    .limit(1);
  return r ? { hint: r.hint, at: r.at.toISOString() } : null;
}

/** Which webhooks have a signing secret. */
export async function webhooksWithSecret(db: Db): Promise<Set<string>> {
  const rows = await db
    .select({ key: siteSecrets.key })
    .from(siteSecrets)
    .where(like(siteSecrets.key, `${PREFIX}%`));
  return new Set(rows.map((r) => r.key.slice(PREFIX.length)));
}

/**
 * The secrets a message is signed with: the current one, then a replaced one still within its 24 hours. Empty when
 * there is none, or it can't be read with the site's secret.
 */
export async function signingSecrets(db: Db, siteSecret: string, webhookId: string, now = new Date()) {
  const rows = await db
    .select()
    .from(siteSecrets)
    .where(eq(siteSecrets.key, savedKey(webhookId)))
    .limit(1);
  const out: string[] = [];
  const current = rows[0] ? await decryptText(siteSecret, rows[0].value, "webhooks") : null;
  if (!current) return out;
  out.push(current);
  const [old] = await db
    .select()
    .from(siteSecrets)
    .where(eq(siteSecrets.key, oldKey(webhookId)))
    .limit(1);
  if (old && now.getTime() - old.updatedAt.getTime() < OLD_SECRET_HOURS * 3_600_000) {
    const plain = await decryptText(siteSecret, old.value, "webhooks");
    if (plain) out.push(plain);
  }
  return out;
}

/**
 * Makes a webhook's signing secret, or replaces it, and returns it for the one time it is shown. Replacing keeps
 * the old one signing for 24 hours. Recorded in the audit log by its last four characters, never its value.
 */
export async function makeSecret(
  db: Db,
  siteSecret: string,
  actor: Actor,
  webhook: { id: string; name: string },
  now = new Date(),
): Promise<string> {
  const plain = newSecret();
  const [was] = await db
    .select()
    .from(siteSecrets)
    .where(eq(siteSecrets.key, savedKey(webhook.id)))
    .limit(1);
  if (was) {
    // The old secret keeps signing until 24 hours from now; its time is when it was replaced.
    const old = await decryptText(siteSecret, was.value, "webhooks");
    if (old) await put(db, siteSecret, oldKey(webhook.id), old, actor.id, now);
  }
  await put(db, siteSecret, savedKey(webhook.id), plain, actor.id, now);
  await db.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: actor.kind,
    action: was ? "webhook.secret-replaced" : "webhook.secret-made",
    target: webhook.name,
    details: { webhookId: webhook.id, ending: plain.slice(-4), ...(was ? { oldEnding: was.hint } : {}) },
  });
  return plain;
}

/** Removes the secrets of webhooks no longer in the settings (one removed, or its adding undone). */
export async function removeUnusedSecrets(db: Db, keep: readonly string[]) {
  const rows = await db
    .select({ key: siteSecrets.key })
    .from(siteSecrets)
    .where(like(siteSecrets.key, "webhooks:%"));
  for (const r of rows) {
    const id = r.key.startsWith(PREFIX) ? r.key.slice(PREFIX.length) : r.key.slice(OLD.length);
    if (!keep.includes(id)) await db.delete(siteSecrets).where(eq(siteSecrets.key, r.key));
  }
}
