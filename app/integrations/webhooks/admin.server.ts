import { and, desc, eq, gte } from "drizzle-orm";
import { sectionHash } from "~/config/section-hash";
import { type Actor, applyChange, loadSettings, previewChange } from "~/config/store.server";
import { auditEvents } from "~/db/schema";
import type { AppServices } from "~/server/services";
import { webhooksProblem } from "./checks.server";
import {
  describeWebhooksChange,
  LOG_DAYS,
  type PreviewData,
  urlProblem,
  type Webhook,
  type WebhooksSettings,
} from "./config";
import { type DeliveryContext, removeUnusedRecords, sendNow, siteIsLocal } from "./deliver.server";
import { queueTest } from "./events.server";
import { webhookAttempts, webhookMessages, webhookState } from "./schema";
import { makeSecret, removeUnusedSecrets } from "./secrets.server";

/**
 * The administrator's side of webhooks (decision 45): previewing and saving a change through the configuration
 * model, making and replacing signing secrets, Send a test event and Send again, each recorded in the audit log.
 */

type Services = Pick<AppServices, "db" | "secret" | "siteName" | "baseURL">;

const delivery = (s: Services): DeliveryContext => ({
  db: s.db,
  secret: s.secret,
  baseURL: s.baseURL,
  siteName: s.siteName,
});

export type PreviewResult =
  | { ok: true; preview: PreviewData }
  | { ok: false; errors: Record<string, string> };

/** Checks a change to the webhooks and says what it would do, without saving it. */
export async function previewWebhooks(
  services: Services,
  webhooks: Webhook[],
  o: { webhookId: string },
): Promise<PreviewResult> {
  const p = await previewChange(services.db, "webhooks", { webhooks }, services.siteName);
  if (!p.ok) return { ok: false, errors: p.errors };
  const before = p.before as WebhooksSettings;
  const after = p.after as WebhooksSettings;
  const isNew =
    !before.webhooks.some((w) => w.id === o.webhookId) && after.webhooks.some((w) => w.id === o.webhookId);
  // The site's own address decides whether this computer is allowed, so a live site never takes one.
  const local = siteIsLocal(services.baseURL);
  for (const w of after.webhooks) {
    const was = before.webhooks.find((b) => b.id === w.id);
    if (was?.url === w.url) continue;
    const problem = urlProblem(w.url, { local });
    if (problem) return { ok: false, errors: { url: problem } };
  }
  const problem = await services.db.transaction((tx) =>
    webhooksProblem(tx, before, after, isNew ? { assumeSecret: o.webhookId } : {}),
  );
  if (problem) return { ok: false, errors: problem };
  return {
    ok: true,
    preview: {
      lines: p.changes.length ? describeWebhooksChange(before, after) : [],
      after: JSON.stringify(after.webhooks),
      since: await sectionHash(before),
      webhookId: o.webhookId,
      makesSecret: isNew,
    },
  };
}

export type SaveResult =
  | { ok: true; changeId: string | null; secret: string | null; webhook: Webhook | null }
  | { ok: false; errors: Record<string, string>; stale?: boolean };

/**
 * Saves what the administrator checked in the preview. A webhook added now gets its signing secret, returned for
 * the one time it is shown. A removed webhook's secret, messages, delivery log and state go at once.
 */
export async function saveWebhooks(services: Services, actor: Actor, form: FormData): Promise<SaveResult> {
  let posted: unknown;
  try {
    posted = JSON.parse(String(form.get("after") ?? "[]"));
  } catch {
    return { ok: false, errors: { _: "The change could not be read. Preview it again." } };
  }
  if (!Array.isArray(posted))
    return { ok: false, errors: { _: "The change could not be read. Preview it again." } };
  const before = (await loadSettings(services.db, services.siteName)).webhooks;
  const id = String(form.get("webhookId") ?? "");
  const local = siteIsLocal(services.baseURL);
  for (const w of posted as Webhook[]) {
    const was = before.webhooks.find((b) => b.id === w.id);
    const problem = was?.url === w.url ? null : urlProblem(String(w.url ?? ""), { local });
    if (problem) return { ok: false, errors: { url: problem } };
  }
  const since = String(form.get("since") ?? "");
  const isNew = !before.webhooks.some((w) => w.id === id) && (posted as Webhook[]).some((w) => w.id === id);
  // A new webhook is saved off and switched on once its secret is with the receiver.
  const webhooks = (posted as Webhook[]).map((w) => (isNew && w.id === id ? { ...w, on: false } : w));
  const r = await applyChange(
    services.db,
    actor,
    "webhooks",
    { webhooks },
    { siteName: services.siteName, ...(since ? { unchangedSince: since } : {}) },
  );
  if (!r.ok) return { ok: false, errors: r.errors, ...(r.stale ? { stale: true } : {}) };
  const keep = webhooks.map((w) => w.id);
  await removeUnusedSecrets(services.db, keep);
  await removeUnusedRecords(services.db, keep);
  const saved = (await loadSettings(services.db, services.siteName)).webhooks.webhooks.find(
    (w) => w.id === id,
  );
  const secret =
    isNew && saved && r.changeId ? await makeSecret(services.db, services.secret, actor, saved) : null;
  return { ok: true, changeId: r.changeId, secret, webhook: saved ?? null };
}

/** The webhook with this id, or null. */
export async function webhookById(services: Pick<Services, "db" | "siteName">, id: string) {
  const { webhooks } = (await loadSettings(services.db, services.siteName)).webhooks;
  return webhooks.find((w) => w.id === id) ?? null;
}

/** A new signing secret for a webhook, shown once; the old one keeps signing for 24 hours. */
export async function replaceSecret(services: Services, actor: Actor, webhook: Webhook) {
  return makeSecret(services.db, services.secret, actor, webhook);
}

export type SendWords = { ok: boolean; message: string };

const limitWords = (w: Webhook) =>
  `${w.name} has had as many sends as it may in a minute. Wait a minute, then try again.`;

/** Send a test event: one message, now, recorded in the delivery log and the audit log. */
export async function sendTest(services: Services, actor: Actor, webhook: Webhook): Promise<SendWords> {
  const id = await queueTest(services.db, webhook, services.siteName);
  const o = await sendNow(delivery(services), webhook, id, "test");
  await services.db.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: actor.kind,
    action: "webhook.test-sent",
    target: webhook.name,
    details: { webhookId: webhook.id, messageId: id, ...(typeof o === "object" ? { code: o.code } : {}) },
  });
  if (o === "limit") return { ok: false, message: limitWords(webhook) };
  if (o === "busy") return { ok: false, message: "The test event is already being sent." };
  return o.ok
    ? { ok: true, message: `Test event delivered to ${webhook.name}: it answered ${o.code}.` }
    : {
        ok: false,
        message: `The test event wasn't delivered to ${webhook.name}. ${o.result}${o.code ? ` (It answered ${o.code}.)` : ""}`,
      };
}

/** Send again: one message from the delivery log, now, with the same id, so the receiver can tell it is a repeat. */
export async function sendAgain(
  services: Services,
  actor: Actor,
  webhook: Webhook,
  messageId: string,
): Promise<SendWords> {
  const o = await sendNow(delivery(services), webhook, messageId, "again");
  if (o === "busy")
    return { ok: false, message: "That message is being sent already, or isn't one of this system's." };
  await services.db.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: actor.kind,
    action: "webhook.sent-again",
    target: webhook.name,
    details: { webhookId: webhook.id, messageId, ...(typeof o === "object" ? { code: o.code } : {}) },
  });
  if (o === "limit") return { ok: false, message: limitWords(webhook) };
  return o.ok
    ? { ok: true, message: `Sent again: ${webhook.name} answered ${o.code}.` }
    : { ok: false, message: `Not delivered. ${o.result}${o.code ? ` (It answered ${o.code}.)` : ""}` };
}

/** The delivery log of one webhook: each try in the last 30 days, newest first. */
export async function deliveryLog(services: Pick<Services, "db">, webhookId: string, most = 100) {
  const since = new Date(Date.now() - LOG_DAYS * 86_400_000);
  return services.db
    .select({
      id: webhookAttempts.id,
      messageId: webhookAttempts.messageId,
      event: webhookAttempts.event,
      at: webhookAttempts.at,
      code: webhookAttempts.code,
      ok: webhookAttempts.ok,
      result: webhookAttempts.result,
      how: webhookAttempts.how,
      status: webhookMessages.status,
    })
    .from(webhookAttempts)
    .leftJoin(webhookMessages, eq(webhookMessages.id, webhookAttempts.messageId))
    .where(and(eq(webhookAttempts.webhookId, webhookId), gte(webhookAttempts.at, since)))
    .orderBy(desc(webhookAttempts.at))
    .limit(most);
}

/** How each webhook stands, for its card: its state and its latest try. */
export async function webhookStates(services: Pick<Services, "db">, ids: readonly string[]) {
  const out = new Map<
    string,
    {
      failingSince: Date | null;
      offAt: Date | null;
      offWhy: string | null;
      last: { at: Date; ok: boolean; code: number | null; result: string } | null;
      waiting: number;
    }
  >();
  for (const id of ids) {
    const [s] = await services.db.select().from(webhookState).where(eq(webhookState.webhookId, id)).limit(1);
    const [last] = await services.db
      .select({
        at: webhookAttempts.at,
        ok: webhookAttempts.ok,
        code: webhookAttempts.code,
        result: webhookAttempts.result,
      })
      .from(webhookAttempts)
      .where(eq(webhookAttempts.webhookId, id))
      .orderBy(desc(webhookAttempts.at))
      .limit(1);
    const waiting = await services.db.$count(
      webhookMessages,
      and(eq(webhookMessages.webhookId, id), eq(webhookMessages.status, "waiting")),
    );
    out.set(id, {
      failingSince: s?.failingSince ?? null,
      offAt: s?.offAt ?? null,
      offWhy: s?.offWhy ?? null,
      last: last ?? null,
      waiting,
    });
  }
  return out;
}
