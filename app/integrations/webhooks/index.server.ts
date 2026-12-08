import { and, eq, inArray, isNotNull, lt, notInArray } from "drizzle-orm";
import { loadSettings } from "~/config/store.server";
import type { Integration, IntegrationAttention } from "~/integrations/registry.server";
import type { Database } from "~/server/db";
import { LOG_DAYS, WEBHOOKS_TAB, webhookPath } from "./config";
import { deliverDue, removeUnusedRecords, switchOffLongFailing } from "./deliver.server";
import { queueEvent, queueExpiring } from "./events.server";
import { webhooksOn } from "./host";
import { webhookAttempts, webhookMessages, webhookState } from "./schema";
import { removeUnusedSecrets } from "./secrets.server";

/**
 * Webhooks as an integration (decision 45): its entry in the registry, and the registry's points it uses. Everything
 * else about it is in this folder.
 */

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

const time = (d: Date) =>
  d.toLocaleString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/London",
  });

/** Webhooks that switched themselves off and are still off: for Actions and the status line. */
async function switchedOff(db: Database) {
  const { webhooks } = (await loadSettings(db)).webhooks;
  const rows = await db.select().from(webhookState).where(isNotNull(webhookState.offAt));
  return rows
    .map((r) => ({ r, w: webhooks.find((w) => w.id === r.webhookId) }))
    .filter((x) => x.w && !x.w.on && x.r.offAt);
}

/**
 * Removes a deleted person from webhook messages, inside the deletion's transaction: messages naming them that are
 * still to be sent are not sent, and their email address goes from every message kept. Then, while the package is
 * on, person.deleted is queued, carrying only their id.
 */
export async function eraseFromMessages(tx: Tx, userId: string) {
  await tx
    .update(webhookMessages)
    .set({ status: "cancelled", lockedUntil: null, lastResult: "Not sent: the person it named was deleted" })
    .where(and(eq(webhookMessages.userId, userId), inArray(webhookMessages.status, ["waiting", "sending"])));
  // Bodies are stored encrypted (decision 0059), so each is opened, cleared of the address and stored again.
  const kept = await tx
    .select({ id: webhookMessages.id, body: webhookMessages.body })
    .from(webhookMessages)
    .where(eq(webhookMessages.userId, userId));
  for (const m of kept) {
    let body = m.body;
    try {
      const parsed = JSON.parse(m.body) as { data?: { person?: Record<string, unknown> } };
      if (parsed.data?.person && "email" in parsed.data.person) parsed.data.person.email = null;
      body = JSON.stringify(parsed);
    } catch {
      // A body that is not JSON is not one the site wrote; it is kept, unlinked from the person.
    }
    await tx.update(webhookMessages).set({ body, userId: null }).where(eq(webhookMessages.id, m.id));
  }
  if (webhooksOn()) await queueEvent(tx, "person.deleted", { person: { id: userId } }, { userId: null });
}

export const webhooksIntegration: Integration = {
  id: "webhooks",
  name: "Tell other systems",
  term: "Webhooks",
  description:
    "When someone enrols, completes, passes, gets a certificate or buys a course, a signed message goes to another of your systems.",
  path: WEBHOOKS_TAB,

  async status(services) {
    const { webhooks } = (await loadSettings(services.db, services.siteName)).webhooks;
    if (webhooks.length === 0)
      return {
        label: "Not set up yet: no other system is told when something happens here.",
        tone: "off",
        state: "off",
        setUp: false,
      };
    if ((await switchedOff(services.db)).length)
      return {
        label: "A system stopped being told: its messages kept failing, so it was switched off.",
        tone: "warn",
        state: "needs",
        setUp: true,
      };
    const on = webhooks.filter((w) => w.on);
    if (on.length === 0)
      return {
        label: `${webhooks.length === 1 ? "1 system is set up, but it is switched off" : `${webhooks.length} systems are set up, but none is switched on`}. Choose ${webhooks.length === 1 ? "it" : "one"} on Tell other systems to switch it on.`,
        tone: "off",
        state: "off",
        setUp: true,
      };
    const failing = await services.db
      .select({ id: webhookState.webhookId })
      .from(webhookState)
      .where(
        and(
          isNotNull(webhookState.failingSince),
          inArray(
            webhookState.webhookId,
            on.map((w) => w.id),
          ),
        ),
      );
    if (failing.length)
      return {
        label:
          "Messages to another system are failing. The site keeps trying, but that system isn't hearing about events.",
        tone: "warn",
        state: "needs",
        setUp: true,
      };
    return {
      label: `${on.length === 1 ? "1 system is" : `${on.length} systems are`} told when something happens here.`,
      tone: "ok",
      state: "on",
      setUp: true,
    };
  },

  async attention(db, can) {
    if (!can("settings.manage")) return [];
    const off = await switchedOff(db);
    const first = off[0];
    if (!first?.w || !first.r.offAt) return [];
    const out: IntegrationAttention[] = [
      {
        id: "webhooks.switched-off",
        tone: "red",
        count: off.length,
        one: "other system is no longer told about events: its messages kept failing, so it was switched off",
        many: "other systems are no longer told about events: their messages kept failing, so they were switched off",
        detail: `${first.w.name} was switched off on ${time(first.r.offAt)}. ${first.r.offWhy ?? ""} Ask whoever runs that system to fix it, send a test event from its page, then switch it back on.`,
        go: "Check the switched-off system",
        href: webhookPath(first.w.id),
      },
    ];
    return out;
  },

  async hourly({ db, secret, baseURL, siteName, now }) {
    const ctx = { db, secret, baseURL, siteName };
    const { webhooks } = (await loadSettings(db, siteName)).webhooks;
    const keep = webhooks.map((w) => w.id);
    await removeUnusedSecrets(db, keep);
    await removeUnusedRecords(db, keep);
    await queueExpiring(db, now);
    await switchOffLongFailing(ctx, now);
    await deliverDue(ctx, { budgetMs: 25_000 });
  },

  async heldAbout(db, userId) {
    const rows = await db
      .select({
        webhookId: webhookMessages.webhookId,
        event: webhookMessages.event,
        at: webhookMessages.createdAt,
        status: webhookMessages.status,
      })
      .from(webhookMessages)
      .where(eq(webhookMessages.userId, userId));
    if (rows.length === 0) return {};
    const { webhooks } = (await loadSettings(db)).webhooks;
    return {
      webhookMessages: rows.map((r) => ({
        webhook: webhooks.find((w) => w.id === r.webhookId)?.name ?? "A webhook since removed",
        event: r.event,
        queued: r.at,
        delivered: r.status === "delivered",
      })),
    };
  },

  async erase(tx, userId) {
    await eraseFromMessages(tx, userId);
  },

  async clearOut(db, _retention, now) {
    const before = new Date(now.getTime() - LOG_DAYS * 86_400_000);
    const tries = await db
      .delete(webhookAttempts)
      .where(lt(webhookAttempts.at, before))
      .returning({ id: webhookAttempts.id });
    // Messages still waiting are kept, whatever their age, until they are sent or given up.
    const messages = await db
      .delete(webhookMessages)
      .where(
        and(
          lt(webhookMessages.createdAt, before),
          notInArray(webhookMessages.status, ["waiting", "sending"]),
        ),
      )
      .returning({ id: webhookMessages.id });
    return { webhookDeliveries: tries.length + messages.length };
  },
};
