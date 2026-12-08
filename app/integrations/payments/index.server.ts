import { eq, lt } from "drizzle-orm";
import { loadSettings } from "~/config/store.server";
import type { Integration, IntegrationAttention } from "~/integrations/registry.server";
import { type Currency, formatMoney, isCurrency } from "./config";
import { needsCounts } from "./list.server";
import { hourlyCheck } from "./purchases.server";
import { purchases } from "./schema";
import { connected, keyMode, unreachableSince } from "./secrets.server";

/**
 * Course purchases as an integration (decision 42): its entry in the registry, and the registry's points it uses.
 * Everything else about it is in this folder.
 */

const PAYMENTS = "/admin/integrations/payments";

export const payments: Integration = {
  id: "payments",
  name: "Sell courses",
  term: "Payments through Stripe",
  description: "Learners buy courses on Stripe's payment page, paid into your own Stripe account.",
  path: PAYMENTS,

  async status(services) {
    const settings = (await loadSettings(services.db, services.siteName)).payments;
    if (!(await connected(services.db)))
      return {
        label: "Not set up yet: no Stripe account is connected.",
        tone: "off",
        state: "off",
        setUp: false,
      };
    if (await unreachableSince(services.db))
      return {
        label: "This site can't reach Stripe at the moment, so nobody can buy a course.",
        tone: "warn",
        state: "needs",
        setUp: true,
      };
    const mode = await keyMode(services.db, services.secret);
    if (settings.selling)
      return mode === "test"
        ? {
            label: "Selling is on in test mode, so nobody is charged yet.",
            tone: "ok",
            state: "test",
            setUp: true,
          }
        : {
            label: "Selling is on: buyers pay real money into your Stripe account.",
            tone: "ok",
            state: "on",
            setUp: true,
          };
    return {
      label: `Stripe is connected${mode === "test" ? " in test mode" : ""}, but selling is switched off.`,
      tone: "off",
      state: "off",
      setUp: true,
    };
  },

  async attention(db, can, now) {
    if (!can("purchases.view") && !can("settings.manage")) return [];
    const out: IntegrationAttention[] = [];
    const n = await needsCounts(db, now);
    const unreachable = await unreachableSince(db);
    if (unreachable && can("settings.manage"))
      out.push({
        id: "payments.unreachable",
        tone: "red",
        count: 1,
        one: "problem with payments: this site can't reach Stripe, so nobody can buy a course",
        many: "problems with payments: this site can't reach Stripe, so nobody can buy a course",
        detail:
          "Anyone who tries to buy is told they have not been charged. Open Sell courses and press Check the Stripe connection to see what is wrong. This clears by itself once Stripe answers again.",
        go: "Check the Stripe connection",
        href: PAYMENTS,
      });
    if (n.silent && can("settings.manage"))
      out.push({
        id: "payments.silent",
        tone: "amber",
        count: n.silent,
        one: "payment was confirmed only by asking Stripe, because Stripe's own messages aren't reaching this site",
        many: "payments were confirmed only by asking Stripe, because Stripe's own messages aren't reaching this site",
        detail:
          "The buyers have their courses, so nothing is lost yet. Without Stripe's messages, refunds and disputes made in Stripe may not show here. On Sell courses, check that the address and the signing secret saved in Stripe match the ones shown there.",
        go: "Check the Stripe messages",
        href: PAYMENTS,
      });
    if (can("purchases.view")) {
      if (n.disputed.length) {
        const first = n.disputed[0];
        const amount =
          first && isCurrency(first.currency)
            ? formatMoney(first.amount, first.currency as Currency, { always: true })
            : "";
        out.push({
          id: "payments.disputed",
          tone: "red",
          count: n.disputed.length,
          one: "payment is disputed: the buyer has asked their bank to take the money back",
          many: "payments are disputed: the buyers have asked their banks to take the money back",
          detail: `${first ? `The latest is ${first.name ?? "a buyer"}'s payment of ${amount} for ${first.course}. ` : ""}The buyer keeps the course while the dispute is open. Answer the dispute in your Stripe account before Stripe's deadline, or the money goes back to the buyer.`,
          go: "See the disputed payments",
          href: "/admin/purchases?state=disputed",
        });
      }
      if (n.refund)
        out.push({
          id: "payments.refund",
          tone: "amber",
          count: n.refund,
          one: "payment needs refunding",
          many: "payments need refunding",
          detail:
            "Someone paid twice for the same course, or paid an amount that didn't match the price. Refund the payment in your Stripe account.",
          go: "See the payments to refund",
          href: "/admin/purchases?needs=refund",
        });
      if (n.suspended)
        out.push({
          id: "payments.suspended",
          tone: "blue",
          count: n.suspended,
          one: "person paid for a course while their account here is deactivated",
          many: "people paid for courses while their accounts here are deactivated",
          detail:
            "The course was added to their account, but they can't sign in while it is deactivated. Reactivate the account on its person page, or refund the payment in Stripe.",
          go: "See the purchases",
          href: "/admin/purchases",
        });
    }
    return out;
  },

  async hourly(context) {
    await hourlyCheck(
      { db: context.db, secret: context.secret, baseURL: context.baseURL, siteName: context.siteName },
      context.now,
    );
  },

  async heldAbout(db, userId) {
    const rows = await db.select().from(purchases).where(eq(purchases.userId, userId));
    return {
      purchases: rows.map((p) => ({
        course: p.courseTitle,
        amount: p.amount,
        currency: p.currency,
        vat: p.vat,
        tax: p.taxAmount,
        paid: p.amountPaid,
        refunded: p.amountRefunded,
        state: p.state,
        emailGiven: p.buyerEmail,
        testMode: p.testMode,
        made: p.createdAt,
        paidAt: p.paidAt,
        refundedAt: p.refundedAt,
        stripePaymentSession: p.stripeSessionId,
        stripePayment: p.stripePaymentIntent,
      })),
    };
  },

  async erase(tx, userId) {
    // The amounts and dates stay for the organisation's accounts; nothing that names the person does.
    await tx
      .update(purchases)
      .set({ buyerEmail: null, buyerHash: null, updatedAt: new Date() })
      .where(eq(purchases.userId, userId));
  },

  async clearOut(db, retention, now): Promise<Record<string, number>> {
    const months = retention.purchases;
    if (months === null || months === undefined) return {};
    const cutoff = new Date(now);
    cutoff.setUTCMonth(cutoff.getUTCMonth() - months);
    const gone = await db
      .delete(purchases)
      .where(lt(purchases.createdAt, cutoff))
      .returning({ id: purchases.id });
    // Not completed purchases go after 30 days anyway (the hourly check).
    return gone.length ? { purchases: gone.length } : {};
  },
};
