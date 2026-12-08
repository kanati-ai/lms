import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { courseSchema } from "~/config/course-model";
import { loadSettings } from "~/config/store.server";
import { courses, courseVersions, settingChanges, user } from "~/db/schema";
import type { Database } from "~/server/db";
import type { AppServices } from "~/server/services";
import { formatMoney, isCurrency, vatWords } from "./config";
import { purchases } from "./schema";
import { connected, keyMode } from "./secrets.server";
import { STRIPE_API, stripeBase } from "./stripe.server";
import type { Offer, PriceCardData } from "./types";

/**
 * Course purchases' named points for the core's server code (decision 42). Each is small and typed, does nothing
 * while the release switch is off, and is the only way the core learns anything about purchases.
 */

type Services = Pick<AppServices, "db" | "secret" | "siteName" | "integrations" | "baseURL">;

/** The Payments settings and prices, and whether Stripe is connected and in which mode. */
async function setup(services: Services) {
  const settings = await loadSettings(services.db, services.siteName);
  const isConnected = await connected(services.db);
  const mode = isConnected ? await keyMode(services.db, services.secret) : null;
  return {
    payments: settings.payments,
    prices: settings.coursePrices.prices,
    connected: isConnected,
    mode,
    sellable: Boolean(services.integrations && settings.payments.selling && isConnected && mode),
  };
}

/** Published, not archived courses' access settings, by id. */
async function published(db: Database, ids: string[]) {
  if (ids.length === 0) return new Map<string, { selfEnrol: boolean; everyone: boolean; title: string }>();
  const rows = await db
    .select({ id: courses.id, content: courseVersions.content })
    .from(courses)
    .innerJoin(
      courseVersions,
      and(eq(courseVersions.courseId, courses.id), eq(courseVersions.version, courses.publishedVersion)),
    )
    .where(and(inArray(courses.id, ids), isNull(courses.archivedAt), eq(courses.isTemplate, false)));
  const out = new Map<string, { selfEnrol: boolean; everyone: boolean; title: string }>();
  for (const r of rows) {
    const doc = courseSchema.safeParse(r.content);
    if (doc.success)
      out.set(r.id, {
        selfEnrol: doc.data.access.selfEnrol,
        everyone: doc.data.access.visibility === "everyone",
        title: doc.data.details.title,
      });
  }
  return out;
}

/**
 * Point 4, "how can this person get this course": for each course given (ones the person can already see), Buy
 * with its price when it is sold, by course id. `signedOut` asks for a public page's offer, which only priced
 * courses everyone can see, with a public page, have. Empty while the package is off or selling is off.
 */
export async function offersFor(
  services: Services,
  courseIds: string[],
  options: { signedOut?: boolean } = {},
): Promise<Map<string, Offer>> {
  const out = new Map<string, Offer>();
  if (!services.integrations || courseIds.length === 0) return out;
  const s = await setup(services);
  if (!s.sellable) return out;
  const priced = courseIds.filter((id) => s.prices[id]);
  const access = await published(services.db, priced);
  for (const id of priced) {
    const p = s.prices[id];
    const a = access.get(id);
    if (!p || !a?.selfEnrol || !isCurrency(p.currency)) continue;
    if (options.signedOut && !(p.publicPage && a.everyone)) continue;
    out.set(id, {
      courseId: id,
      title: a.title,
      amount: p.amount,
      currency: p.currency,
      price: formatMoney(p.amount, p.currency),
      vat: vatWords(s.payments.vat),
      testMode: s.mode === "test",
      startNow: s.payments.startNow,
      buyText: s.payments.buyText,
      action: `/buy/${id}`,
    });
  }
  return out;
}

/**
 * Whether enrolling oneself on this course needs a payment: true whenever it has a price, even while selling or the
 * whole package is off, so switching selling off never gives a priced course away free. The course then shows no
 * Buy and no Start, as a course only an administrator can enrol people on.
 */
export async function paymentNeeded(services: Pick<AppServices, "db" | "siteName">, courseId: string) {
  const settings = await loadSettings(services.db, services.siteName);
  return Boolean(settings.coursePrices.prices[courseId]);
}

/** The ids of every priced course, for the core to leave Start off them (see `paymentNeeded`). */
export async function pricedCourseIds(services: Pick<AppServices, "db" | "siteName">): Promise<Set<string>> {
  const settings = await loadSettings(services.db, services.siteName);
  return new Set(Object.keys(settings.coursePrices.prices));
}

/** Why a payment did not start, from the `problem` the buy step sends the buyer back with. */
export function buyProblem(problem: string | null): string | null {
  if (problem === "tick") return "Tick the box to agree that access starts straight away, then choose Buy.";
  if (problem === "unavailable")
    return "Payments aren't working at the moment. You haven't been charged. Please try again later.";
  if (problem === "quick")
    return "That was faster than a person could choose. Wait a moment, then choose Buy again.";
  if (problem === "reload") return "This page has been open too long. Reload the page, then choose Buy.";
  return null;
}

/** The public buy link of a course and a plain button for the organisation's own website (no scripts). */
export function buyLinkFor(baseURL: string, courseId: string, title: string, price: string) {
  const link = `${baseURL.replace(/\/$/, "")}/buy/${courseId}`;
  const text = `Buy ${title} for ${price}`.replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const snippet = `<a href="${link}" style="display:inline-block;padding:12px 20px;border-radius:10px;background:#0a66e8;color:#ffffff;font:600 16px/1.2 system-ui,sans-serif;text-decoration:none">${text}</a>`;
  return { link, snippet };
}

/** A price in words for its history: "£45.00", or "free". */
const priceText = (p: { amount: number; currency: string } | undefined) =>
  p && isCurrency(p.currency) ? formatMoney(p.amount, p.currency, { always: true }) : "free";

/**
 * A course's price over time, newest first (decision 0072): each change to it in Change history, who made it, when,
 * and the price before and after. Read from the course prices' own changes, so an undo is listed too.
 */
export async function priceHistory(
  db: Database,
  courseId: string,
  limit = 10,
): Promise<{ at: string; by: string; from: string; to: string }[]> {
  const rows = await db
    .select({
      at: settingChanges.changedAt,
      before: settingChanges.before,
      after: settingChanges.after,
      by: user.name,
    })
    .from(settingChanges)
    .leftJoin(user, eq(user.id, settingChanges.actorId))
    .where(eq(settingChanges.key, "coursePrices"))
    .orderBy(desc(settingChanges.changedAt))
    .limit(500);
  type Prices = { prices?: Record<string, { amount: number; currency: string }> };
  const out: { at: string; by: string; from: string; to: string }[] = [];
  for (const r of rows) {
    const from = priceText((r.before as Prices | null)?.prices?.[courseId]);
    const to = priceText((r.after as Prices | null)?.prices?.[courseId]);
    if (from === to) continue;
    out.push({ at: r.at.toISOString(), by: r.by || "Someone", from, to });
    if (out.length >= limit) break;
  }
  return out;
}

/** Point 5, the Price card in the course builder's Design settings; null while the package is off. */
export async function priceCard(
  services: Services,
  course: { id: string; title: string; isTemplate: boolean },
  canEdit: boolean,
): Promise<PriceCardData | null> {
  if (!services.integrations || course.isTemplate) return null;
  const s = await setup(services);
  const saved = s.prices[course.id] ?? null;
  const [c] = await services.db
    .select({ draft: courses.draft, version: courses.publishedVersion })
    .from(courses)
    .where(eq(courses.id, course.id))
    .limit(1);
  let content: unknown = c?.draft;
  if (c?.version !== null && c?.version !== undefined) {
    const [v] = await services.db
      .select({ content: courseVersions.content })
      .from(courseVersions)
      .where(and(eq(courseVersions.courseId, course.id), eq(courseVersions.version, c.version)))
      .limit(1);
    if (v) content = v.content;
  }
  const doc = courseSchema.safeParse(content);
  const price = saved && isCurrency(saved.currency) ? formatMoney(saved.amount, saved.currency) : "";
  const { link, snippet } = buyLinkFor(services.baseURL, course.id, course.title, price);
  return {
    courseId: course.id,
    title: course.title,
    price: saved ? { amount: saved.amount, currency: saved.currency, publicPage: saved.publicPage } : null,
    siteCurrency: s.payments.currency,
    vatWords: vatWords(s.payments.vat),
    testMode: s.mode === "test",
    selling: s.payments.selling,
    connected: s.connected,
    selfEnrol: doc.success ? doc.data.access.selfEnrol : false,
    everyone: doc.success ? doc.data.access.visibility === "everyone" : false,
    canEdit,
    buyLink: link,
    snippet,
    published: c?.version !== null && c?.version !== undefined,
    history: await priceHistory(services.db, course.id),
  };
}

/** For Learning's "Payment received": whether this person has a paid purchase of this course. */
export async function boughtCourse(services: Services, userId: string, courseId: string): Promise<boolean> {
  if (!services.integrations || !/^[0-9a-f-]{36}$/.test(courseId)) return false;
  const [p] = await services.db
    .select({ id: purchases.id })
    .from(purchases)
    .where(
      and(
        eq(purchases.userId, userId),
        eq(purchases.courseId, courseId),
        inArray(purchases.state, ["paid", "part-refunded", "disputed"]),
      ),
    )
    .limit(1);
  return Boolean(p);
}

/** A person's purchases, newest first, for their page in administration. */
export async function purchasesOf(services: Services, userId: string) {
  if (!services.integrations) return [];
  return services.db
    .select({
      id: purchases.id,
      course: purchases.courseTitle,
      amount: purchases.amount,
      currency: purchases.currency,
      state: purchases.state,
      at: purchases.createdAt,
      testMode: purchases.testMode,
    })
    .from(purchases)
    .where(eq(purchases.userId, userId))
    .orderBy(desc(purchases.createdAt))
    .limit(50);
}

/**
 * The browser tests' stand-in for Stripe's payment page, honoured only on this computer (`stripeBase`): a form
 * destination for the test site's security policy, as Stripe's own page is on a live site (CJ53). None elsewhere.
 */
export function stripeStandInTargets(): string[] {
  const base = stripeBase();
  return base === STRIPE_API ? [] : [base];
}
