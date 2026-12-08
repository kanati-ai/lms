import { eq } from "drizzle-orm";
import type { Actor } from "~/config/store.server";
import { auditEvents } from "~/db/schema";
import type { Database } from "~/server/db";
import { type WebhooksSettings, webhooksSchema } from "./config";
import { webhookState } from "./schema";
import { webhooksWithSecret } from "./secrets.server";

/**
 * Webhooks' own checks on their section of the configuration model (decision 45), run inside the core's one route
 * for changing settings, so a change and its undo are checked the same way.
 */

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

const parse = (v: unknown): WebhooksSettings => {
  const r = webhooksSchema.safeParse(v);
  return r.success ? r.data : { webhooks: [] };
};

/**
 * A webhook can be switched on only with a signing secret, so every message it sends is signed. A secret is made
 * when a webhook is added; undoing a removal brings its settings back without one.
 */
export async function webhooksProblem(
  tx: Tx,
  beforeValue: unknown,
  afterValue: unknown,
  /** For a preview: a webhook whose secret Save is about to make. */
  assume: { assumeSecret?: string } = {},
): Promise<Record<string, string> | null> {
  const before = parse(beforeValue);
  const after = parse(afterValue);
  const secrets = await webhooksWithSecret(tx);
  for (const w of after.webhooks) {
    const was = before.webhooks.find((b) => b.id === w.id);
    if (w.on && !was?.on && !secrets.has(w.id) && assume.assumeSecret !== w.id)
      return {
        on: `${w.name} has no signing secret, so it can't be switched on. Make a new secret on its page first.`,
      };
  }
  return null;
}

/** After a change is saved: each webhook added, removed or switched, in the audit log in its own words. */
export async function webhooksApplied(tx: Tx, actor: Actor, beforeValue: unknown, afterValue: unknown) {
  const before = parse(beforeValue);
  const after = parse(afterValue);
  const entry = (action: string, target: string, details: Record<string, unknown>) =>
    tx.insert(auditEvents).values({ actorId: actor.id, actorKind: actor.kind, action, target, details });
  for (const w of after.webhooks) {
    const was = before.webhooks.find((b) => b.id === w.id);
    if (!was) await entry("webhook.added", w.name, { webhookId: w.id, url: w.url, events: w.events });
    else if (was.url !== w.url || was.events.join() !== w.events.join())
      await entry("webhook.changed", w.name, {
        webhookId: w.id,
        before: { url: was.url, events: was.events },
        after: { url: w.url, events: w.events },
      });
    if (w.on && !was?.on) {
      await entry("webhook.switched-on", w.name, { webhookId: w.id });
      // A fresh start: switched back on after it switched itself off, it is no longer counted as failing.
      await tx
        .update(webhookState)
        .set({ offAt: null, offWhy: null, failingSince: null, updatedAt: new Date() })
        .where(eq(webhookState.webhookId, w.id));
    } else if (was?.on && !w.on) await entry("webhook.switched-off", w.name, { webhookId: w.id });
  }
  for (const b of before.webhooks)
    if (!after.webhooks.some((a) => a.id === b.id))
      await entry("webhook.removed", b.name, { webhookId: b.id });
}
