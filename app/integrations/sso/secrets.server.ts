import { and, eq, like } from "drizzle-orm";
import type { Actor } from "~/config/store.server";
import { auditEvents, siteSecrets } from "~/db/schema";
import { decryptText, encryptText } from "~/server/crypto.server";
import type { Database } from "~/server/db";

/**
 * Each sign-in connection's client secret (decision 44): encrypted with the site's secret under its own purpose
 * (v2/sso, decision 39), kept apart from the settings, never shown again (only its last four characters and when it
 * was entered) and never written to the log or the audit log. Entering one is recorded as "entered"; it cannot be
 * undone, as for the Stripe key.
 *
 * A secret typed on the form is first held as pending for the person checking the preview, encrypted the same way;
 * Save moves it into place, so the secret never goes back to the page.
 */

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Db = Database | Tx;

const savedKey = (connectionId: string) => `sso:secret:${connectionId}`;
const pendingKey = (actorId: string) => `sso:pending:${actorId}`;

export type SecretHint = { hint: string; at: string } | null;

async function put(db: Db, secret: string, key: string, plain: string, actorId: string | null) {
  const value = await encryptText(secret, plain, "sso");
  const hint = plain.slice(-4);
  await db
    .insert(siteSecrets)
    .values({ key, value, hint, updatedBy: actorId })
    .onConflictDoUpdate({
      target: siteSecrets.key,
      set: { value, hint, updatedAt: new Date(), updatedBy: actorId },
    });
}

/** The saved secret's last four characters and when it was entered. */
export async function secretHint(db: Db, connectionId: string): Promise<SecretHint> {
  const [r] = await db
    .select({ hint: siteSecrets.hint, at: siteSecrets.updatedAt })
    .from(siteSecrets)
    .where(eq(siteSecrets.key, savedKey(connectionId)))
    .limit(1);
  return r ? { hint: r.hint, at: r.at.toISOString() } : null;
}

/** Which connections have a saved secret. */
export async function connectionsWithSecret(db: Db): Promise<Set<string>> {
  const rows = await db
    .select({ key: siteSecrets.key })
    .from(siteSecrets)
    .where(like(siteSecrets.key, "sso:secret:%"));
  return new Set(rows.map((r) => r.key.slice("sso:secret:".length)));
}

/** The saved secret, decrypted, for talking to the login service; null when none is saved or it can't be read. */
export async function readSecret(db: Db, siteSecret: string, connectionId: string): Promise<string | null> {
  const [r] = await db
    .select()
    .from(siteSecrets)
    .where(eq(siteSecrets.key, savedKey(connectionId)))
    .limit(1);
  return r ? decryptText(siteSecret, r.value, "sso") : null;
}

/** Keeps what was typed as pending for this person while they check the preview. */
export async function holdPending(db: Db, siteSecret: string, actorId: string, typed: string) {
  await put(db, siteSecret, pendingKey(actorId), typed.trim(), actorId);
}

/** This person's pending secret's last four characters, or null. */
export async function pendingHint(db: Db, actorId: string): Promise<string | null> {
  const [r] = await db
    .select({ hint: siteSecrets.hint })
    .from(siteSecrets)
    .where(and(eq(siteSecrets.key, pendingKey(actorId)), eq(siteSecrets.updatedBy, actorId)))
    .limit(1);
  return r?.hint ?? null;
}

/** Forgets this person's pending secret. */
export const dropPending = (db: Db, actorId: string) =>
  db.delete(siteSecrets).where(eq(siteSecrets.key, pendingKey(actorId)));

/** Moves this person's pending secret into place for a connection, recorded as entered (never its value). */
export async function commitPending(
  db: Db,
  siteSecret: string,
  actor: Actor,
  connection: { id: string; name: string },
): Promise<boolean> {
  if (!actor.id) return false;
  const [r] = await db
    .select()
    .from(siteSecrets)
    .where(eq(siteSecrets.key, pendingKey(actor.id)))
    .limit(1);
  if (!r || r.updatedBy !== actor.id) return false;
  const plain = await decryptText(siteSecret, r.value, "sso");
  await dropPending(db, actor.id);
  if (!plain) return false;
  await put(db, siteSecret, savedKey(connection.id), plain, actor.id);
  await db.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: actor.kind,
    action: "sso.client-secret",
    target: connection.name,
    details: { connectionId: connection.id, entered: true, ending: r.hint },
  });
  return true;
}

/** Removes the secrets of connections no longer in the settings (a connection removed, or its adding undone). */
export async function removeUnused(db: Db, keep: readonly string[]) {
  const have = await connectionsWithSecret(db);
  for (const id of have)
    if (!keep.includes(id)) await db.delete(siteSecrets).where(eq(siteSecrets.key, savedKey(id)));
}
