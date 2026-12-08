import Anthropic from "@anthropic-ai/sdk";
import { eq } from "drizzle-orm";
import { type AiSettings, modelFor } from "~/config/ai";
import type { Actor } from "~/config/store.server";
import { auditEvents, siteSecrets } from "~/db/schema";
import { decryptText, encryptText } from "~/server/crypto.server";
import type { Database } from "~/server/db";

/**
 * Claude's key and the connection check (docs/features/admin-completion.md, section 9). The key is encrypted
 * with the site's secret, kept apart from the settings, and never returned: only its last four characters are
 * shown. The audit log records that the key changed, never the key.
 */

const KEY = "ai:anthropic";

/** The last four characters of the saved key, or blank. */
export async function keyHint(db: Database): Promise<string> {
  const [row] = await db
    .select({ hint: siteSecrets.hint })
    .from(siteSecrets)
    .where(eq(siteSecrets.key, KEY))
    .limit(1);
  return row?.hint ?? "";
}

export async function saveKey(
  db: Database,
  secret: string,
  actor: Actor,
  raw: string,
): Promise<{ ok: boolean; message: string }> {
  const key = raw.trim();
  if (key.length < 12 || key.length > 500 || /\s/.test(key))
    return { ok: false, message: "That does not look like a whole key. Copy it again from Anthropic." };
  const value = await encryptText(secret, key, "ai-key");
  const hint = key.slice(-4);
  await db
    .insert(siteSecrets)
    .values({ key: KEY, value, hint, updatedBy: actor.id })
    .onConflictDoUpdate({
      target: siteSecrets.key,
      set: { value, hint, updatedAt: new Date(), updatedBy: actor.id },
    });
  await db.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: actor.kind,
    action: "ai.key",
    target: "Claude",
    details: {},
  });
  return { ok: true, message: `Key saved, ending ${hint}.` };
}

export async function removeKey(db: Database, actor: Actor) {
  await db.delete(siteSecrets).where(eq(siteSecrets.key, KEY));
  await db.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: actor.kind,
    action: "ai.key.remove",
    target: "Claude",
    details: {},
  });
}

async function readKey(db: Database, secret: string) {
  const [row] = await db.select().from(siteSecrets).where(eq(siteSecrets.key, KEY)).limit(1);
  return row ? decryptText(secret, row.value, "ai-key") : null;
}

/** A stand-in address for Anthropic, used only by the automated tests (never set on a real site). */
const testBaseURL = () =>
  (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.AI_TEST_BASE_URL;

/**
 * One small request to Anthropic, asking about the chosen model: it checks the key and the model, costs
 * nothing, and says plainly whether it worked and, if not, why.
 */
export async function testConnection(
  db: Database,
  secret: string,
  ai: AiSettings,
): Promise<{ ok: boolean; message: string }> {
  const key = await readKey(db, secret);
  if (!key) return { ok: false, message: "Save a key first." };
  const model = modelFor(ai);
  const client = new Anthropic({
    apiKey: key,
    baseURL: testBaseURL() ?? undefined,
    maxRetries: 0,
    timeout: 15_000,
  });
  try {
    const info = await client.models.retrieve(model);
    return {
      ok: true,
      message: `Connected to Claude. The model ${info.display_name ?? model} is available.`,
    };
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError)
      return {
        ok: false,
        message: "Anthropic refused the key. Check it was copied in full and is still active.",
      };
    if (error instanceof Anthropic.PermissionDeniedError)
      return { ok: false, message: `Anthropic accepted the key but it is not allowed to use ${model}.` };
    if (error instanceof Anthropic.NotFoundError)
      return { ok: false, message: `Anthropic does not offer the model ${model}. Choose another model.` };
    if (error instanceof Anthropic.RateLimitError)
      return {
        ok: false,
        message: "Anthropic is limiting requests from this key just now. Try again in a minute.",
      };
    if (error instanceof Anthropic.APIConnectionError)
      return { ok: false, message: "Anthropic could not be reached. Check the site can reach the internet." };
    if (error instanceof Anthropic.APIError)
      return { ok: false, message: `Anthropic answered with an error (${error.status ?? "no status"}).` };
    return {
      ok: false,
      message: `The check failed: ${error instanceof Error ? error.message : "unknown error"}.`,
    };
  }
}
