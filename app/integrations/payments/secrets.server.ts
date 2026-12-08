import { eq, inArray, like } from "drizzle-orm";
import type { Actor } from "~/config/store.server";
import { auditEvents, siteSecrets, siteState } from "~/db/schema";
import { decryptText, encryptText } from "~/server/crypto.server";
import type { Database } from "~/server/db";
import { checkKey, isWebhookSecret } from "./stripe.server";

/**
 * The site's own Stripe restricted key and webhook signing secret (decision 42): encrypted with the site's secret
 * under their own purpose (v2/payments), kept apart from the settings, never shown again (only their last four
 * characters and when they were entered) and never written to the log. Entering, replacing or removing them is
 * recorded in the audit log, with the last four characters and never the value, and cannot be undone.
 *
 * A key typed on the Payments tab is first kept as pending, encrypted the same way, while the administrator checks
 * the preview; Save moves it into place. So the key never goes back to the page.
 */

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Db = Database | Tx;

export const KEY = "payments:stripe-key";
export const WEBHOOK = "payments:stripe-webhook";
const PENDING_KEY = "payments:pending-key";
const PENDING_WEBHOOK = "payments:pending-webhook";

export type SecretHint = { hint: string; at: string } | null;

/** The last four characters and the date of the saved key and webhook secret. */
export async function secretHints(db: Db): Promise<{ key: SecretHint; webhook: SecretHint }> {
  const rows = await db
    .select({ key: siteSecrets.key, hint: siteSecrets.hint, at: siteSecrets.updatedAt })
    .from(siteSecrets)
    .where(inArray(siteSecrets.key, [KEY, WEBHOOK]));
  const of = (k: string) => {
    const r = rows.find((x) => x.key === k);
    return r ? { hint: r.hint, at: r.at.toISOString() } : null;
  };
  return { key: of(KEY), webhook: of(WEBHOOK) };
}

/** Both saved: Stripe is connected. */
export async function connected(db: Db): Promise<boolean> {
  const h = await secretHints(db);
  return Boolean(h.key && h.webhook);
}

async function read(db: Db, secret: string, key: string): Promise<string | null> {
  const [row] = await db.select().from(siteSecrets).where(eq(siteSecrets.key, key)).limit(1);
  return row ? decryptText(secret, row.value, "payments") : null;
}

/** The saved key and webhook secret, decrypted, for talking to Stripe; null for one not saved or unreadable. */
export async function readSecrets(db: Db, secret: string) {
  return { key: await read(db, secret, KEY), webhook: await read(db, secret, WEBHOOK) };
}

/** Test or live, from the saved key itself; null with no key. */
export async function keyMode(db: Db, secret: string): Promise<"test" | "live" | null> {
  const key = await read(db, secret, KEY);
  if (!key) return null;
  const c = checkKey(key);
  return c.ok ? c.mode : null;
}

export type Entered = { key?: string; webhook?: string };
export type EnteredCheck =
  | { ok: true; mode: "test" | "live" | null }
  | { ok: false; errors: Partial<Record<"stripeKey" | "webhookSecret", string>> };

/** Checks what was typed: a restricted key (never a secret key) and a webhook signing secret. */
export function checkEntered(entered: Entered): EnteredCheck {
  const errors: Partial<Record<"stripeKey" | "webhookSecret", string>> = {};
  let mode: "test" | "live" | null = null;
  if (entered.key) {
    const c = checkKey(entered.key);
    if (c.ok) mode = c.mode;
    else errors.stripeKey = c.message;
  }
  if (entered.webhook && !isWebhookSecret(entered.webhook))
    errors.webhookSecret =
      "That doesn't look like a webhook signing secret. It starts whsec_: copy it again from the webhook in Stripe.";
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, mode };
}

async function put(db: Db, secret: string, key: string, plain: string, actorId: string | null) {
  const value = await encryptText(secret, plain, "payments");
  const hint = plain.slice(-4);
  await db
    .insert(siteSecrets)
    .values({ key, value, hint, updatedBy: actorId })
    .onConflictDoUpdate({
      target: siteSecrets.key,
      set: { value, hint, updatedAt: new Date(), updatedBy: actorId },
    });
}

/** Keeps what was typed as pending, for the person checking the preview. */
export async function holdPending(db: Db, secret: string, actorId: string, entered: Entered) {
  await db.delete(siteSecrets).where(inArray(siteSecrets.key, [PENDING_KEY, PENDING_WEBHOOK]));
  if (entered.key) await put(db, secret, PENDING_KEY, entered.key.trim(), actorId);
  if (entered.webhook) await put(db, secret, PENDING_WEBHOOK, entered.webhook.trim(), actorId);
}

/** What is pending for this person: its hints and the key's mode. */
export async function pendingFor(db: Db, secret: string, actorId: string) {
  const rows = await db
    .select()
    .from(siteSecrets)
    .where(inArray(siteSecrets.key, [PENDING_KEY, PENDING_WEBHOOK]));
  const mine = rows.filter((r) => r.updatedBy === actorId);
  const key = mine.find((r) => r.key === PENDING_KEY);
  const webhook = mine.find((r) => r.key === PENDING_WEBHOOK);
  const plainKey = key ? await decryptText(secret, key.value, "payments") : null;
  const c = plainKey ? checkKey(plainKey) : null;
  return {
    key: key ? { hint: key.hint, mode: c?.ok ? c.mode : null } : null,
    webhook: webhook ? { hint: webhook.hint } : null,
  };
}

/**
 * Moves what this person had pending into place, recording each as entered (never its value), and a change
 * between test and live keys as its own entry. Returns what was moved.
 */
export async function commitPending(db: Db, secret: string, actor: Actor) {
  if (!actor.id) return { key: false, webhook: false };
  const before = await keyMode(db, secret);
  const rows = (
    await db
      .select()
      .from(siteSecrets)
      .where(inArray(siteSecrets.key, [PENDING_KEY, PENDING_WEBHOOK]))
  ).filter((r) => r.updatedBy === actor.id);
  const moved = { key: false, webhook: false };
  for (const r of rows) {
    const plain = await decryptText(secret, r.value, "payments");
    if (!plain) continue;
    const to = r.key === PENDING_KEY ? KEY : WEBHOOK;
    await put(db, secret, to, plain, actor.id);
    if (to === KEY) moved.key = true;
    else moved.webhook = true;
    await db.insert(auditEvents).values({
      actorId: actor.id,
      actorKind: actor.kind,
      action: to === KEY ? "payments.key" : "payments.webhook-secret",
      target: "Stripe",
      details: { entered: true, ending: r.hint },
    });
  }
  await db.delete(siteSecrets).where(inArray(siteSecrets.key, [PENDING_KEY, PENDING_WEBHOOK]));
  if (moved.key) {
    const after = await keyMode(db, secret);
    if (before && after && before !== after)
      await db.insert(auditEvents).values({
        actorId: actor.id,
        actorKind: actor.kind,
        action: "payments.mode",
        target: "Stripe",
        details: { before, after },
      });
  }
  return moved;
}

/** Forgets what was pending, when the preview is cancelled. */
export const dropPending = (db: Db) =>
  db.delete(siteSecrets).where(inArray(siteSecrets.key, [PENDING_KEY, PENDING_WEBHOOK]));

/** Removes the key and webhook secret: Stripe is disconnected. Recorded as removed. */
export async function removeSecrets(db: Db, actor: Actor) {
  const gone = await db.delete(siteSecrets).where(like(siteSecrets.key, "payments:%")).returning();
  if (gone.length)
    await db.insert(auditEvents).values({
      actorId: actor.id,
      actorKind: actor.kind,
      action: "payments.disconnect",
      target: "Stripe",
      details: {
        removed: gone.map((g) => (g.key === KEY ? "key" : g.key === WEBHOOK ? "webhook secret" : "pending")),
      },
    });
}

// ---- Markers the dashboard reads ----

const UNREACHABLE = "payments:unreachable";
const LAST_MESSAGE = "payments:last-message";

/** Notes that Stripe could not be reached just now (for Actions), or that it answered again. */
export async function noteReach(db: Db, ok: boolean) {
  if (ok) await db.delete(siteState).where(eq(siteState.key, UNREACHABLE));
  else
    await db
      .insert(siteState)
      .values({ key: UNREACHABLE, value: { at: new Date().toISOString() } })
      .onConflictDoUpdate({
        target: siteState.key,
        set: { value: { at: new Date().toISOString() }, updatedAt: new Date() },
      });
}

/** When Stripe last could not be reached, while it still can't; null once it answers again. */
export async function unreachableSince(db: Db): Promise<string | null> {
  const [row] = await db.select().from(siteState).where(eq(siteState.key, UNREACHABLE)).limit(1);
  return (row?.value as { at?: string } | undefined)?.at ?? null;
}

/** Notes that a checked message from Stripe arrived. */
export async function noteMessage(db: Db) {
  const value = { at: new Date().toISOString() };
  await db
    .insert(siteState)
    .values({ key: LAST_MESSAGE, value })
    .onConflictDoUpdate({ target: siteState.key, set: { value, updatedAt: new Date() } });
}

export async function lastMessageAt(db: Db): Promise<string | null> {
  const [row] = await db.select().from(siteState).where(eq(siteState.key, LAST_MESSAGE)).limit(1);
  return (row?.value as { at?: string } | undefined)?.at ?? null;
}
