import { and, desc, eq, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { loadSettings } from "~/config/store.server";
import { auditEvents, user } from "~/db/schema";
import { queuePaid, queueRefunded } from "~/integrations/webhooks/points.server";
import {
  announceNewPerson,
  emailSignInLink,
  findOrCreateLearner,
  type Person,
} from "~/server/accounts.server";
import type { Auth } from "~/server/auth";
import type { Database } from "~/server/db";
import type { EmailSender } from "~/server/email/types";
import { processEmailQueue, queueEmails } from "~/server/email-queue.server";
import { announcePurchaseEnrolment, endPurchasedAccess, enrolFromPurchase } from "~/server/learning.server";
import { logError } from "~/server/log";
import { emailHashOf } from "~/server/people-store.server";
import { type Currency, formatMoney, isCurrency, type VatChoice } from "./config";
import { type PaymentProvider, type PaymentSnapshot, ProviderError, type SessionSnapshot } from "./provider";
import { purchases } from "./schema";
import { keyMode, noteReach, readSecrets } from "./secrets.server";
import { stripeProvider } from "./stripe.server";
import type { PurchaseState } from "./types";

/**
 * Purchases (decision 42): starting a payment, and the one step that brings a purchase up to date with what Stripe
 * says, which every way of hearing about a payment goes through: a signed message from Stripe, the buyer coming
 * back to the site, and the hourly check of purchases still waiting. What a browser says is never enough: the step
 * always asks Stripe itself, and acts on Stripe's current state, so messages arriving twice, late or out of order
 * change nothing that has already been done, and the enrolment happens once.
 */

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type Purchase = typeof purchases.$inferSelect;

export type { PurchaseState } from "./types";
export { STATE_LABELS } from "./types";

/** The states in which the buyer has the course. */
const HOLDS_ACCESS: readonly PurchaseState[] = ["paid", "part-refunded", "disputed"];
/** The states that end access given by the purchase. */
const ENDS_ACCESS: readonly PurchaseState[] = ["refunded", "dispute-lost"];
/** Dispute statuses that are over (docs.stripe.com/api/disputes/object). */
const DISPUTE_OVER = ["won", "lost", "warning_closed", "prevented"];

/** What the purchase step needs from the site. */
export type PurchaseContext = {
  db: Database;
  secret: string;
  baseURL: string;
  siteName?: string;
  /** For the sign-in link in "Course bought"; without it (the hourly check) the email links to the site. */
  auth?: Auth;
  /**
   * Sends the purchase's queued emails ("Access ended", "Payment didn't go through", and "Course bought" when it is
   * queued) straight after the change, as the review emails are; without it (the hourly check) they wait for the
   * scheduled run, which also picks up any that could not be sent at once.
   */
  email?: EmailSender;
  /** The visitor demo (decision 0030), which sends nothing. */
  demoVisitors?: boolean;
};

// ---- The provider ----

let standIn: ((key: string) => PaymentProvider) | null = null;

/** The automated tests' stand-in for Stripe; null puts Stripe back. */
export function useProviderForTests(make: ((key: string) => PaymentProvider) | null) {
  standIn = make;
}

/** The provider for the site's saved key, or null when no key is saved. */
export async function providerFor(db: Database | Tx, secret: string): Promise<PaymentProvider | null> {
  const { key } = await readSecrets(db, secret);
  if (!key) return null;
  return standIn ? standIn(key) : stripeProvider(key);
}

// ---- What a purchase should be, from Stripe's word ----

/**
 * The state Stripe's current word puts a purchase in. `failedHint` is a signed message saying a payment that takes
 * time to clear failed: Stripe's session then still reads complete and unpaid, so the message decides.
 */
export function stateFrom(
  s: SessionSnapshot,
  pay: PaymentSnapshot | null,
  current: PurchaseState,
  failedHint = false,
): PurchaseState {
  if (s.status === "expired") return current === "started" ? "not-completed" : current;
  if (s.status === "open") return current;
  if (s.paymentStatus === "unpaid") return failedHint || current === "failed" ? "failed" : "waiting";
  if (pay?.refunded) return "refunded";
  if (pay?.dispute?.status === "lost") return "dispute-lost";
  if (pay?.dispute && !DISPUTE_OVER.includes(pay.dispute.status)) return "disputed";
  if ((pay?.amountRefunded ?? 0) > 0) return "part-refunded";
  return "paid";
}

/** Whether Stripe's session is the one the site made for this purchase: reference, course, amount and currency. */
export function matches(p: Purchase, s: SessionSnapshot): boolean {
  return (
    s.id === p.stripeSessionId &&
    s.clientReferenceId === p.id &&
    (s.metadata.course ?? "") === p.courseId &&
    s.currency === p.currency &&
    s.amountSubtotal === p.amount &&
    s.livemode === !p.testMode
  );
}

export type Via = "webhook" | "return" | "check";

type AfterCommit = {
  granted?: { person: Person; created: boolean; enrolment: "new" | "reopened" };
  ended?: { userId: string; reason: "refund" | "dispute" };
  failed?: { userId: string };
  /** For webhooks (decision 45): the payment first confirmed, or more of it refunded. */
  paid?: true;
  refunded?: { fully: boolean };
};

/**
 * Brings one purchase up to date with Stripe, once, however many times and from however many places it is asked
 * at once: the row is locked while it changes, and enrolling or ending access happens only on the change of state
 * that calls for it. Throws ProviderError when Stripe can't be reached (the caller says so, and Stripe or the hourly
 * check tries again).
 */
export async function refreshPurchase(
  ctx: PurchaseContext,
  purchaseId: string,
  via: Via,
  options: { failedHint?: boolean } = {},
): Promise<Purchase | null> {
  const [found] = await ctx.db.select().from(purchases).where(eq(purchases.id, purchaseId)).limit(1);
  if (!found?.stripeSessionId) return found ?? null;
  const provider = await providerFor(ctx.db, ctx.secret);
  if (!provider) throw new ProviderError("refused", "Stripe is not connected.");
  let s: SessionSnapshot;
  let pay: PaymentSnapshot | null = null;
  try {
    s = await provider.readSession(found.stripeSessionId);
    if (s.status === "complete" && s.paymentStatus !== "unpaid" && s.paymentIntent)
      pay = await provider.readPayment(s.paymentIntent);
    await noteReach(ctx.db, true);
  } catch (error) {
    if (error instanceof ProviderError && error.kind === "unreachable") await noteReach(ctx.db, false);
    throw error;
  }
  const after: AfterCommit = {};
  const updated = await ctx.db.transaction(async (tx) => {
    const [p] = await tx.select().from(purchases).where(eq(purchases.id, purchaseId)).for("update");
    if (!p) return null;
    const current = p.state as PurchaseState;
    const target = stateFrom(s, pay, current, options.failedHint);
    const ok = matches(p, s);
    const now = new Date();
    const set: Partial<Purchase> = {
      state: target,
      updatedAt: now,
      ...(via === "webhook" ? { messageAt: now } : {}),
    };
    if (s.paymentIntent) set.stripePaymentIntent = s.paymentIntent;
    if (pay?.chargeId) set.stripeChargeId = pay.chargeId;
    if (s.status === "complete" && s.paymentStatus !== "unpaid") {
      set.amountPaid = s.amountTotal;
      set.taxAmount = s.taxAmount;
      set.paidAt = p.paidAt ?? now;
      if (!p.confirmedBy) set.confirmedBy = via;
    }
    if (ok && !p.paidAt && set.paidAt) after.paid = true;
    if (ok && pay && pay.amountRefunded > p.amountRefunded) after.refunded = { fully: target === "refunded" };
    if (pay) {
      set.amountRefunded = pay.amountRefunded;
      set.disputeStatus = pay.dispute?.status ?? null;
      if (pay.amountRefunded > 0 && !p.refundedAt) set.refundedAt = now;
    }
    if (s.email && !p.buyerEmail) {
      set.buyerEmail = s.email.trim().toLowerCase();
      set.buyerHash = await emailHashOf(s.email);
    }
    // A payment that doesn't match what the site asked for is never enrolled; it is shown as needing a refund.
    if (!ok && s.status === "complete") {
      set.needs = "mismatch";
      set.needsWhy =
        "The payment didn't match the course's price, so nobody was enrolled. Refund it in Stripe.";
    }
    const needsPerson = ok && (HOLDS_ACCESS.includes(target) || target === "waiting" || target === "failed");
    let person: Person | null = null;
    if (needsPerson) {
      if (p.userId) {
        const [u] = await tx
          .select({ id: user.id, email: user.email, name: user.name, banned: user.banned })
          .from(user)
          .where(eq(user.id, p.userId))
          .limit(1);
        if (u)
          person = { userId: u.id, email: u.email, name: u.name, banned: Boolean(u.banned), created: false };
      } else if (s.email) {
        // Matched to an existing person, or a learner account made with the address given to Stripe.
        person = await findOrCreateLearner(tx, {
          email: s.email,
          // The name the buyer gave Stripe, for an account the purchase makes.
          name: s.name,
          reason: `a purchase of ${p.courseTitle}`,
          details: { purchaseId: p.id, courseId: p.courseId },
        });
        set.userId = person.userId;
        if (person.created) set.accountMade = true;
      }
    }
    // Enrol, once: only on the first time the purchase reaches a state that holds access.
    if (
      ok &&
      person &&
      HOLDS_ACCESS.includes(target) &&
      !p.enrolledAt &&
      !p.accessEndedAt &&
      p.needs !== "twice"
    ) {
      const r = await enrolFromPurchase(tx, person.userId, p.courseId);
      if (r === "already") {
        set.needs = "twice";
        set.needsWhy = "They already had this course, so this payment needs refunding in Stripe.";
      } else if (r === "unavailable") {
        set.needs = "mismatch";
        set.needsWhy = "The course is no longer published, so nobody was enrolled. Refund it in Stripe.";
      } else {
        set.enrolledAt = now;
        if (person.banned) {
          set.needs = "suspended";
          set.needsWhy = "The account this purchase was for is deactivated.";
        }
        await tx.insert(auditEvents).values({
          actorId: null,
          actorKind: "system",
          action: "purchase.enrol",
          target: p.courseTitle,
          details: { purchaseId: p.id, courseId: p.courseId, userId: person.userId, confirmedBy: via },
        });
        after.granted = { person, created: person.created, enrolment: r };
      }
    }
    // End access, once, when a full refund or a lost dispute takes back a payment that gave it.
    if (ENDS_ACCESS.includes(target) && p.enrolledAt && !p.accessEndedAt && p.userId) {
      await endPurchasedAccess(tx, p.userId, p.courseId);
      set.accessEndedAt = now;
      const reason = target === "refunded" ? "refund" : "dispute";
      await tx.insert(auditEvents).values({
        actorId: null,
        actorKind: "system",
        action: "purchase.access-ended",
        target: p.courseTitle,
        details: { purchaseId: p.id, courseId: p.courseId, userId: p.userId, reason },
      });
      after.ended = { userId: p.userId, reason };
    }
    if (target === "failed" && current !== "failed" && person) after.failed = { userId: person.userId };
    const [row] = await tx.update(purchases).set(set).where(eq(purchases.id, p.id)).returning();
    return row ?? null;
  });
  if (updated) await afterwards(ctx, updated, after);
  return updated;
}

/** The emails and add-on events that follow a change, once it is saved. */
async function afterwards(ctx: PurchaseContext, p: Purchase, after: AfterCommit) {
  const settings = await loadSettings(ctx.db, ctx.siteName);
  const amount = isCurrency(p.currency)
    ? formatMoney(p.amountPaid ?? p.amount, p.currency, { always: true })
    : "";
  const base = ctx.baseURL.replace(/\/$/, "");
  let queued = false;
  if (after.granted) {
    const { person, created } = after.granted;
    if (created) await announceNewPerson(ctx.db, person.userId);
    await announcePurchaseEnrolment(ctx.db, p.courseId, person.userId);
    const data = { courseId: p.courseId, course: p.courseTitle, amount, purchaseId: p.id };
    // Someone who bought while signed out gets the sign-in link inside "Course bought", so one email does both.
    let sent = false;
    if (!p.signedIn && !person.banned && ctx.auth) {
      sent = await emailSignInLink(
        { auth: ctx.auth },
        {
          email: person.email,
          next: `/learn/${p.courseId}`,
          message: {
            kind: "courseBought",
            template: settings.notifications.courseBought,
            values: {
              name: person.name,
              firstName: person.name.trim().split(/\s+/)[0] ?? person.name,
              course: p.courseTitle,
              amount,
              contact: settings.site.supportEmail || `the people who run ${settings.site.name}`,
              signInLink: `${base}/`,
            },
            linkField: "courseLink",
            reason: `You got this email because you bought a course on ${settings.site.name}.`,
          },
        },
      );
    }
    if (!sent && !person.banned) {
      await queueEmails(ctx.db, null, [
        { kind: "courseBought", userId: person.userId, toEmail: person.email, ref: `purchase:${p.id}`, data },
      ]);
      queued = true;
    }
  }
  if (after.ended) {
    const [u] = await ctx.db.select({ email: user.email }).from(user).where(eq(user.id, after.ended.userId));
    if (u) {
      // Its own wording for each: a refund the organisation made, or a payment the buyer's bank took back.
      await queueEmails(ctx.db, null, [
        {
          kind: after.ended.reason === "dispute" ? "accessEndedDispute" : "accessEnded",
          userId: after.ended.userId,
          toEmail: u.email,
          ref: `purchase-ended:${p.id}`,
          data: { courseId: p.courseId, course: p.courseTitle, amount },
        },
      ]);
      queued = true;
    }
  }
  if (after.failed) {
    const [u] = await ctx.db.select({ email: user.email }).from(user).where(eq(user.id, after.failed.userId));
    if (u) {
      await queueEmails(ctx.db, null, [
        {
          kind: "paymentFailed",
          userId: after.failed.userId,
          toEmail: u.email,
          ref: `purchase-failed:${p.id}`,
          data: { courseId: p.courseId, course: p.courseTitle, amount },
        },
      ]);
      queued = true;
    }
  }
  // Other systems told through webhooks (decision 45), queued now and sent from the queue, never while this waits.
  if ((after.paid || after.refunded) && p.userId) {
    const [u] = await ctx.db
      .select({ id: user.id, email: user.email })
      .from(user)
      .where(eq(user.id, p.userId));
    const course = { id: p.courseId, title: p.courseTitle };
    if (u && after.paid && p.paidAt)
      await queuePaid(
        ctx.db,
        { id: p.id, amount: p.amountPaid ?? p.amount, currency: p.currency, paidAt: p.paidAt },
        u,
        course,
      );
    if (u && after.refunded)
      await queueRefunded(
        ctx.db,
        {
          id: p.id,
          amountRefunded: p.amountRefunded,
          currency: p.currency,
          fullyRefunded: after.refunded.fully,
        },
        u,
        course,
      );
  }
  // Sent now, not at the next scheduled run; if sending fails, the email stays queued and the scheduled run retries.
  if (queued && ctx.email)
    await processEmailQueue(
      {
        db: ctx.db,
        email: ctx.email,
        baseURL: ctx.baseURL,
        siteName: ctx.siteName ?? settings.site.name,
        demoVisitors: ctx.demoVisitors,
      },
      25,
    ).catch((error) => logError("purchase.email", error));
}

// ---- Starting a payment ----

export type StartInput = {
  courseId: string;
  courseTitle: string;
  amount: number;
  currency: Currency;
  vat: VatChoice;
  stripeTax: boolean;
  /** The signed-in buyer, or null for someone signed out. */
  buyer: { id: string; email: string } | null;
};

export type StartResult =
  | { ok: true; url: string }
  | { ok: false; reason: "unreachable" | "refused" | "not-ready" };

/**
 * Makes the purchase and its payment session with Stripe, and gives the address of Stripe's payment page. Sends
 * Stripe only what a payment needs: the course's title, the amount and currency, the signed-in buyer's email
 * address, and the site's own reference.
 */
export async function startPurchase(ctx: PurchaseContext, input: StartInput): Promise<StartResult> {
  const provider = await providerFor(ctx.db, ctx.secret);
  const mode = await keyMode(ctx.db, ctx.secret);
  if (!provider || !mode) return { ok: false, reason: "not-ready" };
  const [p] = await ctx.db
    .insert(purchases)
    .values({
      courseId: input.courseId,
      courseTitle: input.courseTitle,
      userId: input.buyer?.id ?? null,
      amount: input.amount,
      currency: input.currency,
      vat: input.vat,
      testMode: mode === "test",
      signedIn: Boolean(input.buyer),
    })
    .returning();
  if (!p) return { ok: false, reason: "not-ready" };
  const base = ctx.baseURL.replace(/\/$/, "");
  const back = input.buyer ? `${base}/learn/${input.courseId}/about` : `${base}/courses/${input.courseId}`;
  try {
    const s = await provider.startSession({
      purchaseId: p.id,
      courseId: input.courseId,
      courseTitle: input.courseTitle,
      amount: input.amount,
      currency: input.currency,
      taxBehavior: input.stripeTax ? (input.vat === "plus" ? "exclusive" : "inclusive") : "unspecified",
      automaticTax: input.stripeTax,
      email: input.buyer?.email ?? null,
      // Stripe puts the session's id in place of {CHECKOUT_SESSION_ID} (docs.stripe.com/checkout/fulfillment).
      successUrl: `${base}/buy/${input.courseId}/done?session={CHECKOUT_SESSION_ID}`,
      cancelUrl: `${back}?cancelled=1#buy`,
    });
    await ctx.db
      .update(purchases)
      .set({ stripeSessionId: s.id, updatedAt: new Date() })
      .where(eq(purchases.id, p.id));
    await noteReach(ctx.db, true);
    return { ok: true, url: s.url };
  } catch (error) {
    // Nothing was charged: the purchase that never reached Stripe is not kept.
    await ctx.db.delete(purchases).where(eq(purchases.id, p.id));
    const kind = error instanceof ProviderError ? error.kind : "unreachable";
    logError("payment.not-started", error, { kind });
    if (kind === "unreachable") {
      await noteReach(ctx.db, false);
      return { ok: false, reason: "unreachable" };
    }
    return { ok: false, reason: "refused" };
  }
}

// ---- Messages from Stripe ----

/** The purchase a message is about: by its payment session, or by the payment for refunds and disputes. */
export async function purchaseForMessage(
  db: Database,
  type: string,
  objectId: string,
  paymentIntent: string | null,
): Promise<Purchase | null> {
  if (type.startsWith("checkout.session.")) {
    const [p] = await db.select().from(purchases).where(eq(purchases.stripeSessionId, objectId)).limit(1);
    return p ?? null;
  }
  if (type === "charge.refunded" || type.startsWith("charge.dispute.")) {
    if (!paymentIntent) return null;
    const [p] = await db
      .select()
      .from(purchases)
      .where(eq(purchases.stripePaymentIntent, paymentIntent))
      .orderBy(desc(purchases.createdAt))
      .limit(1);
    return p ?? null;
  }
  return null;
}

// ---- The hourly check ----

/**
 * Once an hour: purchases still waiting are checked with Stripe (catching messages that never arrived), sessions
 * past Stripe's 24 hours are marked Not completed, and what is past keeping is deleted: Not completed purchases
 * after 30 days, purchases that never reached Stripe after a day, and the identifiers of messages after 30 days.
 */
export async function hourlyCheck(ctx: PurchaseContext, now = new Date()) {
  const ago = (ms: number) => new Date(now.getTime() - ms);
  const MIN = 60_000;
  const DAY = 86_400_000;
  const due = await ctx.db
    .select({ id: purchases.id })
    .from(purchases)
    .where(
      and(
        inArray(purchases.state, ["started", "waiting"]),
        isNotNull(purchases.stripeSessionId),
        lt(purchases.createdAt, ago(10 * MIN)),
      ),
    )
    .orderBy(purchases.createdAt)
    .limit(100);
  for (const d of due) {
    try {
      await refreshPurchase(ctx, d.id, "check");
    } catch (error) {
      if (error instanceof ProviderError && error.kind === "unreachable") break;
      logError("purchase.check", error);
    }
  }
  await ctx.db
    .delete(purchases)
    .where(
      or(
        and(eq(purchases.state, "not-completed"), lt(purchases.updatedAt, ago(30 * DAY))),
        and(isNull(purchases.stripeSessionId), lt(purchases.createdAt, ago(DAY))),
      ),
    );
  await ctx.db.execute(sql`delete from purchase_messages where received_at < ${ago(30 * DAY)}`);
}
