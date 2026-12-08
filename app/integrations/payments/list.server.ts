import { and, desc, eq, gte, inArray, isNotNull, isNull, lt, or, type SQL, sql } from "drizzle-orm";
import type { Actor } from "~/config/store.server";
import { auditEvents, user } from "~/db/schema";
import type { Database } from "~/server/db";
import { emailHashesOf, peopleMatching } from "~/server/people-store.server";
import { type Currency, formatMoney, isCurrency, vatWords } from "./config";
import { type PurchaseState, STATE_LABELS } from "./purchases.server";
import { purchases } from "./schema";

/** The purchases list (decision 42): filters, the rows, totals for the filter and the spreadsheet. */

export type PurchaseFilters = {
  person: string;
  courseId: string;
  state: string;
  /** "refund": those needing a refund in Stripe. */
  needs: string;
  from: string;
  to: string;
};

export const filtersFrom = (p: URLSearchParams): PurchaseFilters => ({
  person: (p.get("person") ?? "").trim().slice(0, 100),
  courseId: /^[0-9a-f-]{36}$/.test(p.get("course") ?? "") ? String(p.get("course")) : "",
  state: (p.get("state") ?? "") in STATE_LABELS ? String(p.get("state")) : "",
  needs: p.get("needs") === "refund" ? "refund" : "",
  from: /^\d{4}-\d{2}-\d{2}$/.test(p.get("from") ?? "") ? String(p.get("from")) : "",
  to: /^\d{4}-\d{2}-\d{2}$/.test(p.get("to") ?? "") ? String(p.get("to")) : "",
});

async function where(f: PurchaseFilters): Promise<SQL | undefined> {
  const conds: SQL[] = [isNotNull(purchases.stripeSessionId)];
  if (f.courseId) conds.push(eq(purchases.courseId, f.courseId));
  if (f.state) conds.push(eq(purchases.state, f.state));
  if (f.needs === "refund")
    conds.push(
      and(
        inArray(purchases.needs, ["twice", "mismatch"]),
        inArray(purchases.state, ["paid", "part-refunded", "disputed"]),
      ) as SQL,
    );
  if (f.from) conds.push(gte(purchases.createdAt, new Date(`${f.from}T00:00:00Z`)));
  if (f.to)
    conds.push(lt(purchases.createdAt, new Date(new Date(`${f.to}T00:00:00Z`).getTime() + 86_400_000)));
  if (f.person)
    conds.push(
      or(
        await peopleMatching(f.person, purchases.userId),
        // An address given on the payment page is found whole, by its hash, as it is stored encrypted.
        inArray(purchases.buyerHash, await emailHashesOf(f.person)),
      ) as SQL,
    );
  return and(...conds);
}

export type PurchaseRow = {
  id: string;
  at: string;
  name: string;
  email: string;
  userId: string | null;
  course: string;
  courseId: string;
  amount: string;
  state: string;
  stateLabel: string;
  /** The line under the state: why it needs something, or what happened. */
  note: string;
  testMode: boolean;
  stripeLink: string | null;
};

/** The purchase's page in Stripe's Dashboard, in test mode's part of it for a test payment. */
export const stripeLink = (pi: string | null, test: boolean) =>
  pi ? `https://dashboard.stripe.com/${test ? "test/" : ""}payments/${encodeURIComponent(pi)}` : null;

const longDay = (d: Date) =>
  d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/London",
  });

export async function listPurchases(db: Database, f: PurchaseFilters, limit = 200) {
  const rows = await db
    .select({ p: purchases, name: user.name, email: user.email })
    .from(purchases)
    .leftJoin(user, eq(user.id, purchases.userId))
    .where(await where(f))
    .orderBy(desc(purchases.createdAt))
    .limit(limit);
  const out: PurchaseRow[] = rows.map(({ p, name, email }) => {
    const cur = (isCurrency(p.currency) ? p.currency : "gbp") as Currency;
    const vat = vatWords(p.vat as "including" | "plus" | "none");
    const state = p.state as PurchaseState;
    const note =
      p.needsWhy ??
      ((state === "refunded" || state === "dispute-lost") && p.accessEndedAt
        ? `Access ended on ${longDay(p.accessEndedAt)}`
        : state === "part-refunded"
          ? `${formatMoney(p.amountRefunded, cur, { always: true })} refunded`
          : state === "disputed"
            ? "Access continues while the dispute is open"
            : state === "not-completed"
              ? "Left Stripe's page without paying"
              : p.accountMade
                ? "New account, made by the purchase"
                : "");
    return {
      id: p.id,
      at: p.createdAt.toISOString(),
      name: name ?? "",
      email: email ?? p.buyerEmail ?? "",
      userId: p.userId,
      course: p.courseTitle,
      courseId: p.courseId,
      amount: `${formatMoney(p.amountPaid ?? p.amount, cur, { always: true })}${vat ? ` ${vat}` : ""}`,
      state,
      stateLabel: STATE_LABELS[state] ?? state,
      note,
      testMode: p.testMode,
      stripeLink: stripeLink(p.stripePaymentIntent, p.testMode),
    };
  });
  return out;
}

/** Totals for the filter: paid and refunded, by currency, in words. */
export async function totals(db: Database, f: PurchaseFilters) {
  const rows = await db
    .select({
      currency: purchases.currency,
      count: sql<number>`count(*)::int`,
      paid: sql<number>`coalesce(sum(case when ${purchases.state} in ('paid','part-refunded','disputed','refunded','dispute-lost') then coalesce(${purchases.amountPaid}, ${purchases.amount}) else 0 end), 0)::int`,
      refunded: sql<number>`coalesce(sum(${purchases.amountRefunded}), 0)::int`,
    })
    .from(purchases)
    .leftJoin(user, eq(user.id, purchases.userId))
    .where(await where(f))
    .groupBy(purchases.currency);
  const count = rows.reduce((n, r) => n + Number(r.count), 0);
  const money = (k: "paid" | "refunded") =>
    rows
      .filter((r) => isCurrency(r.currency))
      .map((r) => formatMoney(Number(r[k]), r.currency as Currency, { always: true }))
      .join(" + ") || formatMoney(0, "gbp", { always: true });
  return { count, paid: money("paid"), refunded: money("refunded") };
}

/** The courses that have purchases, for the filter. */
export async function purchasedCourses(db: Database) {
  return db
    .selectDistinct({ id: purchases.courseId, title: purchases.courseTitle })
    .from(purchases)
    .orderBy(purchases.courseTitle);
}

/** The spreadsheet download: the list's columns, and recorded in the audit log as personal data leaving the site. */
export async function purchasesSheet(db: Database, actor: Actor, f: PurchaseFilters) {
  const rows = await listPurchases(db, f, 50_000);
  await db.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: actor.kind,
    action: "purchases.download",
    target: `${rows.length} purchases`,
    details: { filters: f },
  });
  return [
    ["When", "Person", "Email", "Course", "Amount", "State", "Note", "Test mode", "In Stripe"],
    ...rows.map((r) => [
      r.at,
      r.name,
      r.email,
      r.course,
      r.amount,
      r.stateLabel,
      r.note,
      r.testMode ? "yes" : "no",
      r.stripeLink ?? "",
    ]),
  ];
}

/** Purchases still waiting on something from the organisation: the dashboard's Actions (see index.server.ts). */
export async function needsCounts(db: Database, now: Date) {
  const week = new Date(now.getTime() - 7 * 86_400_000);
  const tenMinutes = new Date(now.getTime() - 10 * 60_000);
  const disputed = await db
    .select({
      name: user.name,
      course: purchases.courseTitle,
      amount: purchases.amount,
      currency: purchases.currency,
    })
    .from(purchases)
    .leftJoin(user, eq(user.id, purchases.userId))
    .where(eq(purchases.state, "disputed"))
    .orderBy(desc(purchases.updatedAt))
    .limit(20);
  const [refund] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(purchases)
    .where(
      and(
        inArray(purchases.needs, ["twice", "mismatch"]),
        inArray(purchases.state, ["paid", "part-refunded", "disputed"]),
      ),
    );
  const [silent] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(purchases)
    .where(
      and(
        inArray(purchases.confirmedBy, ["return", "check"]),
        isNull(purchases.messageAt),
        gte(purchases.paidAt, week),
        lt(purchases.paidAt, tenMinutes),
      ),
    );
  const [suspended] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(purchases)
    .innerJoin(user, eq(user.id, purchases.userId))
    .where(
      and(
        eq(purchases.needs, "suspended"),
        sql`coalesce(${user.banned}, false) = true`,
        inArray(purchases.state, ["paid", "part-refunded", "disputed"]),
      ),
    );
  return {
    disputed,
    refund: Number(refund?.n ?? 0),
    silent: Number(silent?.n ?? 0),
    suspended: Number(suspended?.n ?? 0),
  };
}
