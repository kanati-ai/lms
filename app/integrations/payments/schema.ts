import { boolean, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
// A relative path, so the database tool that writes the changes can read this file too.
import { user } from "../../db/auth-schema";
import { sealedText } from "../../db/sealed";

/**
 * Course purchases' own tables (decision 42), made by their own database change and never touched by the core.
 * They hold as little as a payment needs: no card numbers, card details, billing addresses or bank details, which
 * stay with Stripe.
 */

/**
 * One purchase: a payment session the site made with Stripe for one course, and what became of it. Kept for the
 * organisation's accounts (six years by default, in Data retention). Deleting the person removes their email
 * address here and keeps the amounts and dates; the course is named in the row, so deleting a course keeps it too.
 */
export const purchases = pgTable(
  "purchases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** The course bought. Not tied to the courses table, so its financial record outlives the course. */
    courseId: uuid("course_id").notNull(),
    courseTitle: text("course_title").notNull(),
    /** The person it is for: the signed-in buyer, or the account matched or made from the email given to Stripe. */
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    /** The email address given on Stripe's page, stored encrypted; removed when the person is deleted. */
    buyerEmail: sealedText("buyer_email"),
    /** A keyed hash of that address, to find purchases by it (decision 0059). */
    buyerHash: text("buyer_hash"),
    /** The price asked, in the currency's smallest unit, and its currency (lower case, as Stripe writes it). */
    amount: integer("amount").notNull(),
    currency: text("currency").notNull(),
    /** including, plus or none: how the price was shown. */
    vat: text("vat").notNull(),
    /** The tax Stripe added or included, and the total it took, once paid. */
    taxAmount: integer("tax_amount"),
    amountPaid: integer("amount_paid"),
    amountRefunded: integer("amount_refunded").notNull().default(0),
    /**
     * started (on Stripe's page), waiting (a payment that takes time to clear), paid, part-refunded, refunded,
     * disputed, dispute-lost, not-completed (the session expired) or failed (a delayed payment that did not clear).
     */
    state: text("state").notNull().default("started"),
    /** What it needs from the organisation: refund (paid twice, or did not match) or suspended; null for nothing. */
    needs: text("needs"),
    /** Why it needs that, in words for the purchases list. */
    needsWhy: text("needs_why"),
    disputeStatus: text("dispute_status"),
    /** Made with a test key: no real money. */
    testMode: boolean("test_mode").notNull(),
    /** Bought while signed in. */
    signedIn: boolean("signed_in").notNull(),
    /** The purchase made the person's account. */
    accountMade: boolean("account_made").notNull().default(false),
    /** How the site learned the payment was complete: webhook, return (the buyer came back) or check (hourly). */
    confirmedBy: text("confirmed_by"),
    /** When a message from Stripe about it last arrived. */
    messageAt: timestamp("message_at", { withTimezone: true }),
    stripeSessionId: text("stripe_session_id"),
    stripePaymentIntent: text("stripe_payment_intent"),
    stripeChargeId: text("stripe_charge_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    /** When this purchase put the person on the course; null when it did not (they had it already, say). */
    enrolledAt: timestamp("enrolled_at", { withTimezone: true }),
    /** When a full refund or a lost dispute took them off it. */
    accessEndedAt: timestamp("access_ended_at", { withTimezone: true }),
    refundedAt: timestamp("refunded_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("purchases_session").on(t.stripeSessionId),
    index("purchases_payment_intent").on(t.stripePaymentIntent),
    index("purchases_user").on(t.userId, t.courseId),
    index("purchases_state").on(t.state, t.createdAt),
    index("purchases_buyer").on(t.buyerHash),
  ],
);

/** The identifier of each message from Stripe already dealt with, for 30 days, so a repeat is ignored. */
export const purchaseMessages = pgTable("purchase_messages", {
  id: text("id").primaryKey(),
  kind: text("kind").notNull(),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
});
