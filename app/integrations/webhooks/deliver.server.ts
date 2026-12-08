import { and, eq, inArray, lt, notInArray, or, sql } from "drizzle-orm";
import { applyChange, loadSettings } from "~/config/store.server";
import { auditEvents } from "~/db/schema";
import type { Database } from "~/server/db";
import { logError } from "~/server/log";
import { withinLimit } from "~/server/rate-limit.server";
import { hostProblem } from "./addresses";
import {
  MOST_ANSWER_BYTES,
  PUBLIC_ONLY,
  RETRY_AFTER_SECONDS,
  SENDS_PER_MINUTE,
  SWITCH_OFF_AFTER_DAYS,
  TIMEOUT_SECONDS,
  urlProblem,
  type Webhook,
} from "./config";
import { webhooksHost, webhooksOn } from "./host";
import { webhookAttempts, webhookMessages, webhookState } from "./schema";
import { signingSecrets } from "./secrets.server";
import { fetchSender, type SendResult } from "./send";
import { signatureHeader } from "./signing";

/**
 * Sending queued messages (decision 45). Never while a person's request is being answered: a message is sent from
 * the queue straight after it (Node.js: a moment later; Cloudflare: before the request's worker stops), and again
 * by the scheduled runs, which also make the retries. Each message is claimed before it is sent, so two runs at once
 * never send it twice. A failed message is tried again on the Standard Webhooks schedule, eight tries over about 31
 * hours; a webhook that has failed for three days, or answers 410 Gone, switches itself off.
 */

export type DeliveryContext = {
  db: Database;
  /** The site's secret, which unlocks the signing secrets. */
  secret: string;
  baseURL: string;
  siteName: string;
};

export type MessageRow = typeof webhookMessages.$inferSelect;
export type Outcome = { ok: boolean; code: number | null; result: string; ms: number };

/** True while the site's own address is on this computer, so a stand-in receiver there may be used. */
export function siteIsLocal(baseURL: string): boolean {
  try {
    return hostProblem(new URL(baseURL).hostname) === "loopback";
  } catch {
    return false;
  }
}

/** What a send found, in plain words for the delivery log. */
export function resultWords(r: SendResult): { ok: boolean; code: number | null; result: string } {
  if (r.kind === "answered") {
    const c = r.code;
    if (c >= 200 && c < 300) return { ok: true, code: c, result: "Delivered" };
    if (c >= 300 && c < 400)
      return {
        ok: false,
        code: c,
        result:
          "The other system answered with a redirect, which isn't followed. Change the address to the one it points to.",
      };
    if (c === 410)
      return {
        ok: false,
        code: c,
        result: "The other system said it no longer wants these messages (410 Gone), so it was switched off.",
      };
    if (c === 429)
      return {
        ok: false,
        code: c,
        result: "The other system asked this site to send less often. The site tries again later by itself.",
      };
    if (c >= 500)
      return {
        ok: false,
        code: c,
        result:
          "The other system had a fault of its own. The site tries again later; if it goes on, ask whoever runs that system.",
      };
    return {
      ok: false,
      code: c,
      result:
        "The other system refused the message. Ask whoever runs it to check it accepts messages at this address, signed with this system's signing secret.",
    };
  }
  if (r.kind === "refused")
    return {
      ok: false,
      code: null,
      result:
        r.why === "not-found"
          ? "Not sent: the address's name can't be found on the internet. Check the address is typed correctly."
          : `Not sent. ${PUBLIC_ONLY}`,
    };
  if (r.kind === "timeout")
    return {
      ok: false,
      code: null,
      result: `No answer within ${TIMEOUT_SECONDS} seconds. Ask whoever runs the other system to check it is running.`,
    };
  return {
    ok: false,
    code: null,
    result:
      "This site couldn't connect to the other system at its address. Check the address is right, and ask whoever runs that system to check it is running.",
  };
}

/** The wait before the try after `tries` tries, with up to a tenth added at random; null once every try is used. */
export function nextWait(tries: number, random = Math.random): number | null {
  const base = RETRY_AFTER_SECONDS[tries - 1];
  if (base === undefined) return null;
  return Math.round(base * 1000 * (1 + random() * 0.1));
}

/** Sends one message once and records the try in the delivery log. Doesn't change the message's own row. */
export async function sendOnce(
  ctx: DeliveryContext,
  m: Pick<MessageRow, "id" | "webhookId" | "event" | "body">,
  webhook: Pick<Webhook, "id" | "url">,
  how: "auto" | "again" | "test",
  now = new Date(),
): Promise<Outcome> {
  const started = Date.now();
  let o: Omit<Outcome, "ms">;
  const local = siteIsLocal(ctx.baseURL);
  const address = urlProblem(webhook.url, { local });
  const secrets = address ? [] : await signingSecrets(ctx.db, ctx.secret, webhook.id, now);
  if (address) o = { ok: false, code: null, result: `Not sent. ${address}` };
  else if (secrets.length === 0)
    o = {
      ok: false,
      code: null,
      result: "Not sent: this system has no signing secret. Make a new one on its page.",
    };
  else {
    const timestamp = Math.floor(now.getTime() / 1000);
    const sender = webhooksHost().sender ?? fetchSender();
    const r = await sender(
      {
        url: webhook.url,
        body: m.body,
        headers: {
          "content-type": "application/json",
          "user-agent": "Kanati-LMS-Webhooks/1",
          "webhook-id": m.id,
          "webhook-timestamp": String(timestamp),
          "webhook-signature": await signatureHeader(secrets, m.id, timestamp, m.body),
        },
      },
      { allowLocal: local, timeoutMs: TIMEOUT_SECONDS * 1000, maxBytes: MOST_ANSWER_BYTES },
    );
    o = resultWords(r);
  }
  const ms = Date.now() - started;
  await ctx.db.insert(webhookAttempts).values({
    messageId: m.id,
    webhookId: m.webhookId,
    event: m.event,
    at: now,
    code: o.code,
    ok: o.ok,
    result: o.result,
    ms,
    how,
  });
  return { ...o, ms };
}

/** Notes how a webhook is doing after a try; true when it has now failed for long enough to switch itself off. */
async function noteState(db: Database, webhookId: string, ok: boolean, now: Date): Promise<boolean> {
  const [s] = await db
    .insert(webhookState)
    .values({
      webhookId,
      failingSince: ok ? null : now,
      ...(ok ? { lastOkAt: now } : { lastFailAt: now }),
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: webhookState.webhookId,
      set: ok
        ? { failingSince: null, lastOkAt: now, updatedAt: now }
        : {
            failingSince: sql`coalesce(${webhookState.failingSince}, ${now})`,
            lastFailAt: now,
            updatedAt: now,
          },
    })
    .returning();
  return Boolean(
    !ok && s?.failingSince && now.getTime() - s.failingSince.getTime() >= SWITCH_OFF_AFTER_DAYS * 86_400_000,
  );
}

/**
 * Switches a webhook off by itself, through the configuration model, so the change history shows it and an
 * administrator can switch it back on. Its waiting messages are not sent; Send again still can. Shown on Actions.
 */
export async function switchOffByItself(
  ctx: DeliveryContext,
  webhookId: string,
  why: string,
  now = new Date(),
) {
  const settings = (await loadSettings(ctx.db, ctx.siteName)).webhooks;
  const w = settings.webhooks.find((x) => x.id === webhookId);
  if (!w?.on) return;
  const r = await applyChange(
    ctx.db,
    { id: null, kind: "system" },
    "webhooks",
    { webhooks: settings.webhooks.map((x) => (x.id === webhookId ? { ...x, on: false } : x)) },
    { siteName: ctx.siteName },
  );
  if (!r.ok) return;
  await ctx.db
    .update(webhookState)
    .set({ offAt: now, offWhy: why, updatedAt: now })
    .where(eq(webhookState.webhookId, webhookId));
  await ctx.db.insert(auditEvents).values({
    actorId: null,
    actorKind: "system",
    action: "webhook.switched-off-by-itself",
    target: w.name,
    details: { webhookId, why },
  });
  await ctx.db
    .update(webhookMessages)
    .set({
      status: "cancelled",
      lockedUntil: null,
      lastResult: "Not sent: this system switched itself off.",
    })
    .where(and(eq(webhookMessages.webhookId, webhookId), eq(webhookMessages.status, "waiting")));
}

const OFF_WORDS = {
  gone: "It answered 410 Gone, which means it no longer wants messages.",
  failing: `Every send to it failed for ${SWITCH_OFF_AFTER_DAYS} days.`,
} as const;

/** One queued message: sent if its webhook is still there, on and within its rate, then its row brought up to date. */
async function deliverOne(ctx: DeliveryContext, m: MessageRow, webhooks: readonly Webhook[], now: Date) {
  const w = webhooks.find((x) => x.id === m.webhookId);
  const cancel = (why: string) =>
    ctx.db
      .update(webhookMessages)
      .set({ status: "cancelled", lockedUntil: null, lastResult: why })
      .where(eq(webhookMessages.id, m.id));
  if (!w) return cancel("Not sent: this system was removed.");
  if (!w.on) return cancel("Not sent: this system is switched off.");
  if (!(await withinLimit(ctx.db, `webhook:${w.id}`, SENDS_PER_MINUTE, 60)))
    return ctx.db
      .update(webhookMessages)
      .set({ status: "waiting", lockedUntil: null, nextAt: new Date(now.getTime() + 60_000) })
      .where(eq(webhookMessages.id, m.id));
  const o = await sendOnce(ctx, m, w, "auto", now);
  const tries = m.tries + 1;
  const wait = o.ok ? null : nextWait(tries);
  // The wait counts from when this try ended, which a slow receiver can make seconds after the run began.
  const ended = now.getTime() + o.ms;
  await ctx.db
    .update(webhookMessages)
    .set({
      tries,
      lockedUntil: null,
      lastAt: now,
      lastCode: o.code,
      lastResult: o.result,
      ...(o.ok
        ? { status: "delivered", deliveredAt: now, nextAt: null }
        : wait === null
          ? { status: "failed", nextAt: null }
          : { status: "waiting", nextAt: new Date(ended + wait) }),
    })
    .where(eq(webhookMessages.id, m.id));
  const long = await noteState(ctx.db, w.id, o.ok, now);
  const off = o.code === 410 ? OFF_WORDS.gone : long ? OFF_WORDS.failing : null;
  if (off) {
    await switchOffByItself(ctx, w.id, off, now);
    // The rest of this run's messages for it are not sent either.
    w.on = false;
  }
}

/** Claims up to `n` messages that are due, so no other run sends them; ones a stopped run left are claimed again. */
async function claim(db: Database, n: number, now: Date): Promise<MessageRow[]> {
  const until = new Date(now.getTime() + 2 * 60_000);
  // Two steps in one transaction: a LIMIT inside "where id in (...)" can be run more than once by the database,
  // claiming more than asked; the ids are locked first, then claimed.
  return db.transaction(async (tx) => {
    const due = await tx
      .select({ id: webhookMessages.id })
      .from(webhookMessages)
      .where(
        and(
          eq(webhookMessages.test, false),
          or(
            and(
              eq(webhookMessages.status, "waiting"),
              lt(webhookMessages.nextAt, new Date(now.getTime() + 1)),
            ),
            and(eq(webhookMessages.status, "sending"), lt(webhookMessages.lockedUntil, now)),
          ),
        ),
      )
      .orderBy(webhookMessages.nextAt)
      .limit(n)
      .for("update", { skipLocked: true });
    if (due.length === 0) return [];
    return tx
      .update(webhookMessages)
      .set({ status: "sending", lockedUntil: until })
      .where(
        inArray(
          webhookMessages.id,
          due.map((d) => d.id),
        ),
      )
      .returning();
  });
}

/**
 * Sends what is due, a few at a time, until nothing is left or the time allowed has gone (a Cloudflare request's
 * waitUntil allows 30 seconds after the answer). Does nothing while the Integrations package is off. How many were
 * tried.
 */
export async function deliverDue(
  ctx: DeliveryContext,
  o: { budgetMs?: number; batch?: number; together?: number; now?: () => Date } = {},
): Promise<number> {
  if (!webhooksOn()) return 0;
  const end = Date.now() + (o.budgetMs ?? 20_000);
  const clock = o.now ?? (() => new Date());
  let tried = 0;
  while (Date.now() < end) {
    const now = clock();
    const batch = await claim(ctx.db, o.batch ?? 20, now);
    if (batch.length === 0) break;
    const { webhooks } = (await loadSettings(ctx.db, ctx.siteName)).webhooks;
    const together = o.together ?? 4;
    for (let i = 0; i < batch.length; i += together)
      await Promise.all(
        batch.slice(i, i + together).map((m) =>
          deliverOne(ctx, m, webhooks, now).catch(async (error) => {
            logError("webhooks.send", error);
            // Released for a later run rather than lost.
            await ctx.db
              .update(webhookMessages)
              .set({ status: "waiting", lockedUntil: null, nextAt: new Date(now.getTime() + 60_000) })
              .where(eq(webhookMessages.id, m.id));
          }),
        ),
      );
    tried += batch.length;
  }
  return tried;
}

/**
 * Send again, or Send a test event: one message, now, for an administrator, whatever its state (a message another
 * run is sending is left to it). Tried once; a failure is not tried again on the schedule.
 */
export async function sendNow(
  ctx: DeliveryContext,
  webhook: Webhook,
  messageId: string,
  how: "again" | "test",
  now = new Date(),
): Promise<Outcome | "busy" | "limit"> {
  if (!(await withinLimit(ctx.db, `webhook:${webhook.id}`, SENDS_PER_MINUTE, 60))) return "limit";
  const [m] = await ctx.db
    .update(webhookMessages)
    .set({ status: "sending", lockedUntil: new Date(now.getTime() + 60_000) })
    .where(
      and(
        eq(webhookMessages.id, messageId),
        eq(webhookMessages.webhookId, webhook.id),
        or(
          sql`${webhookMessages.status} <> 'sending'`,
          lt(webhookMessages.lockedUntil, now),
          eq(webhookMessages.test, true),
        ),
      ),
    )
    .returning();
  if (!m) return "busy";
  const o = await sendOnce(ctx, m, webhook, how, now);
  await ctx.db
    .update(webhookMessages)
    .set({
      status: o.ok ? "delivered" : "failed",
      tries: m.tries + 1,
      lockedUntil: null,
      nextAt: null,
      lastAt: now,
      lastCode: o.code,
      lastResult: o.result,
      ...(o.ok ? { deliveredAt: now } : {}),
    })
    .where(eq(webhookMessages.id, m.id));
  // A send that works shows the receiver is back; a failed one an administrator asked for doesn't count against it.
  if (o.ok && how === "again") await noteState(ctx.db, webhook.id, true, now);
  return o;
}

/** Removes the messages, delivery log and state of webhooks no longer in the settings. */
export async function removeUnusedRecords(db: Database, keep: readonly string[]) {
  const ids = [...keep];
  await db.delete(webhookAttempts).where(ids.length ? notInArray(webhookAttempts.webhookId, ids) : undefined);
  await db.delete(webhookMessages).where(ids.length ? notInArray(webhookMessages.webhookId, ids) : undefined);
  await db.delete(webhookState).where(ids.length ? notInArray(webhookState.webhookId, ids) : undefined);
}

/**
 * Switches off any webhook that has been failing for three days but had nothing to send lately to notice it, once
 * an hour.
 */
export async function switchOffLongFailing(ctx: DeliveryContext, now = new Date()) {
  const long = await ctx.db
    .select({ id: webhookState.webhookId })
    .from(webhookState)
    .where(lt(webhookState.failingSince, new Date(now.getTime() - SWITCH_OFF_AFTER_DAYS * 86_400_000)));
  for (const s of long) await switchOffByItself(ctx, s.id, OFF_WORDS.failing, now);
}
