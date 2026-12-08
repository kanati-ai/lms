import { boolean, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sealedText } from "../../db/sealed";

/**
 * Webhooks' own tables (decision 45), made by their own database change and never touched by the core. The
 * webhooks themselves are settings in the configuration model; these hold what is sent to them and how it went.
 */

/**
 * One message for one webhook: an event, the exact body sent, and where it stands. Its id is the webhook-id the
 * receiver sees, the same on every try, so a receiver can ignore a repeat. Kept for 30 days.
 */
export const webhookMessages = pgTable(
  "webhook_messages",
  {
    /** msg_ and 32 hexadecimal characters. */
    id: text("id").primaryKey(),
    webhookId: uuid("webhook_id").notNull(),
    event: text("event").notNull(),
    /** The JSON body, as sent on every try, stored encrypted: it names the person (decision 0059). */
    body: sealedText("body").notNull(),
    /** The person the event names, for their data download and their deletion; never shown elsewhere. */
    userId: text("user_id"),
    /** Stops one event being queued twice for a webhook, such as a certificate's expiry. */
    once: text("once"),
    /** waiting, sending, delivered, failed (every try used) or cancelled (not sent, with why). */
    status: text("status").notNull().default("waiting"),
    tries: integer("tries").notNull().default(0),
    nextAt: timestamp("next_at", { withTimezone: true }),
    /** While one drain is sending it, so another doesn't too. */
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    /** A message made by Send a test event, sent once and never tried again. */
    test: boolean("test").notNull().default(false),
    lastAt: timestamp("last_at", { withTimezone: true }),
    lastCode: integer("last_code"),
    /** What the last try found, in plain words. */
    lastResult: text("last_result"),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("webhook_messages_due").on(t.status, t.nextAt),
    index("webhook_messages_webhook").on(t.webhookId, t.createdAt),
    index("webhook_messages_user").on(t.userId),
    uniqueIndex("webhook_messages_once").on(t.webhookId, t.once),
  ],
);

/** Each try at sending a message: the delivery log on the webhook's page. Kept for 30 days. */
export const webhookAttempts = pgTable(
  "webhook_attempts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    messageId: text("message_id").notNull(),
    webhookId: uuid("webhook_id").notNull(),
    event: text("event").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    /** The receiver's response code, or null when there was no answer. */
    code: integer("code"),
    ok: boolean("ok").notNull(),
    result: text("result").notNull(),
    ms: integer("ms").notNull().default(0),
    /** auto (the queue), again (Send again) or test (Send a test event). */
    how: text("how").notNull().default("auto"),
  },
  (t) => [index("webhook_attempts_webhook").on(t.webhookId, t.at)],
);

/** How each webhook is doing: since when it has been failing, and whether it switched itself off. */
export const webhookState = pgTable("webhook_state", {
  webhookId: uuid("webhook_id").primaryKey(),
  failingSince: timestamp("failing_since", { withTimezone: true }),
  lastOkAt: timestamp("last_ok_at", { withTimezone: true }),
  lastFailAt: timestamp("last_fail_at", { withTimezone: true }),
  /** Set when it switched itself off; cleared when an administrator switches it on again. */
  offAt: timestamp("off_at", { withTimezone: true }),
  offWhy: text("off_why"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
