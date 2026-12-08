import type { Database } from "~/server/db";
import { logError } from "~/server/log";
import { type DeliveryContext, deliverDue } from "./deliver.server";
import { type CourseRef, type PersonRef, queueEvent } from "./events.server";
import { takeQueued, webhooksOn } from "./host";

/**
 * Webhooks' named points for the rest of the site (decision 45). Code outside app/integrations/webhooks/ imports
 * from this file, host.ts and config.ts only, and node-send.server.ts from the Node.js entry point. Each does nothing while the Integrations package is off.
 */

export { queueSiteEvent } from "./events.server";
export { setWebhooksHost, webhooksOn } from "./host";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Db = Database | Tx;

/** purchase.paid, once a payment for a course is first confirmed and the purchase names a person. */
export async function queuePaid(
  db: Db,
  p: { id: string; amount: number; currency: string; paidAt: Date },
  person: PersonRef,
  course: CourseRef,
) {
  await queueEvent(
    db,
    "purchase.paid",
    {
      person,
      course,
      purchase: { id: p.id, amount: p.amount, currency: p.currency, paidAt: p.paidAt.toISOString() },
    },
    { userId: person.id, at: p.paidAt },
  );
}

/** purchase.refunded, each time more of a payment is refunded; fullyRefunded once all of it is. */
export async function queueRefunded(
  db: Db,
  p: { id: string; amountRefunded: number; currency: string; fullyRefunded: boolean },
  person: PersonRef,
  course: CourseRef,
) {
  await queueEvent(
    db,
    "purchase.refunded",
    {
      person,
      course,
      purchase: {
        id: p.id,
        amountRefunded: p.amountRefunded,
        currency: p.currency,
        fullyRefunded: p.fullyRefunded,
      },
    },
    { userId: person.id },
  );
}

/** How long, at most, between a Cloudflare worker's checks for messages due, when nothing was queued. */
const CHECK_EVERY_MS = 60_000;
let lastCheck = 0;

/**
 * For Cloudflare, once a request has been answered: sends what this request queued, and, at most once a minute,
 * any retries that have come due, so they don't all wait for the hourly run. Null when there is nothing to do.
 */
export function afterRequest(ctx: DeliveryContext): Promise<number> | null {
  if (!webhooksOn()) return null;
  const now = Date.now();
  if (!takeQueued() && now - lastCheck < CHECK_EVERY_MS) return null;
  lastCheck = now;
  return deliverDue(ctx, { budgetMs: 15_000 }).catch((error) => {
    logError("webhooks.send", error);
    return 0;
  });
}

/** For Node.js, every few seconds and soon after an event: sends what is due. */
export function sendDue(ctx: DeliveryContext): Promise<number> {
  return deliverDue(ctx, { budgetMs: 25_000 });
}
