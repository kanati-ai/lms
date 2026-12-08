import * as z from "zod";

/**
 * Course purchases' part of the configuration model (decision 42): the Payments settings and course prices, with
 * their words and the money rules. Shared by the server and the pages, so it holds no secrets and reads nothing.
 *
 * Both sections are changed only through the configuration model, so Preview the change, Change history and undo
 * work as for every other setting. The Stripe key and webhook secret are kept apart from them, encrypted
 * (app/integrations/payments/secrets.server.ts), and never appear in either.
 */

/** The currencies a site can sell in, with Stripe's smallest amount for each (docs.stripe.com/currencies). */
export const CURRENCIES = {
  gbp: { name: "Pounds sterling", symbol: "£", minimum: 30 },
  eur: { name: "Euros", symbol: "€", minimum: 50 },
  usd: { name: "US dollars", symbol: "$", minimum: 50 },
} as const;
export type Currency = keyof typeof CURRENCIES;
export const currencyKeys = Object.keys(CURRENCIES) as Currency[];
export const isCurrency = (v: unknown): v is Currency =>
  typeof v === "string" && Object.hasOwn(CURRENCIES, v);

/** The most a course can cost: 100,000 in the currency's main unit (Stripe's own limit is far higher). */
export const MOST_AMOUNT = 10_000_000;

/** An amount in the currency's smallest unit (pence, cents) as people read it: "£45" or "£45.50". */
export function formatMoney(amount: number, currency: Currency, options: { always?: boolean } = {}): string {
  const whole = amount % 100 === 0;
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: currency.toUpperCase(),
    minimumFractionDigits: whole && !options.always ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount / 100);
}

/**
 * A price as typed ("45", "45.5", "£45.50", "1,200") in the smallest unit, or null when it is not a price. Only
 * whole pence: three decimal places are refused rather than rounded.
 */
export function parseAmount(text: string): number | null {
  const clean = text
    .trim()
    .replace(/^[£€$]\s*/, "")
    .replace(/,(?=\d{3}(\D|$))/g, "");
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(clean)) return null;
  const [units = "0", fraction = ""] = clean.split(".");
  return Number(units) * 100 + Number(fraction.padEnd(2, "0"));
}

/**
 * What is wrong with a price as typed, in words that say why and what to type instead; empty when it can be saved.
 * The Price card says it under the box as it is typed, and the server refuses a price with the same words.
 */
export function priceProblem(text: string, currency: Currency): string {
  const typed = text.trim();
  if (typed === "") return "Enter a price, like 45.00.";
  const clean = typed.replace(/^[£€$]\s*/, "").replace(/,(?=\d{3}(\D|$))/g, "");
  const least = minimumText(currency);
  if (/^-/.test(clean)) return `A price can't be less than nothing. Enter one of at least ${least}.`;
  if (!/^\d+(\.\d+)?$/.test(clean))
    return `“${typed.slice(0, 20)}” is not a price. Use figures only, with a point before the pence, like 45.00.`;
  if (/\.\d{3,}$/.test(clean)) return "A price has at most two figures after the point, like 45.50.";
  const most = formatMoney(MOST_AMOUNT, currency, { always: true });
  const amount = parseAmount(typed);
  if (amount === null || amount > MOST_AMOUNT) return `A price can be at most ${most}.`;
  if (amount < CURRENCIES[currency].minimum)
    return `A price can't be below ${least}, the smallest amount Stripe takes in this currency.`;
  return "";
}

/** The smallest unit as typed in the price field: 4500 as "45.00". */
export const amountText = (amount: number) => (amount / 100).toFixed(2);

export const VAT_CHOICES = {
  including: "Prices include VAT (the price shown is the price paid)",
  plus: "Prices are plus VAT (needs Stripe Tax)",
  none: "No VAT (your organisation isn't registered for VAT)",
} as const;
export type VatChoice = keyof typeof VAT_CHOICES;

/** The words beside a price for each VAT choice: "including VAT", "plus VAT" or nothing. */
export const vatWords = (vat: VatChoice) =>
  vat === "including" ? "including VAT" : vat === "plus" ? "plus VAT" : "";

/** The tick box above Buy (docs/features/course-purchases.md, "Starting straight away"). */
export const START_NOW_TEXT =
  "Start straight away. I understand I lose my 14-day right to cancel once I start.";
/** Read with the unavailable Buy button. */
export const START_NOW_WHY = "Buy is available once this is ticked.";

export const paymentsSchema = z
  .object({
    /** Learners can buy courses. Off at first; switched on only once Stripe is connected. */
    selling: z.boolean("Choose whether learners can buy courses.").default(false),
    currency: z.enum(currencyKeys as [Currency, ...Currency[]], "Choose a currency.").default("gbp"),
    vat: z.enum(["including", "plus", "none"], "Choose how prices are shown.").default("including"),
    /** Stripe works out the tax for each buyer (Stripe Tax). */
    stripeTax: z.boolean("Choose whether Stripe works out the tax.").default(false),
    /** The tick box above Buy: access starts at once and the 14-day right to cancel goes. */
    startNow: z.boolean("Choose whether buyers tick the box.").default(true),
    /** An optional line above Buy, such as the organisation's refund terms. */
    buyText: z.string().trim().max(500, "Keep the text above Buy under 500 characters.").default(""),
  })
  .refine((p) => p.vat !== "plus" || p.stripeTax, {
    message: "Plus VAT needs Stripe Tax: switch Stripe Tax on, or choose another way of showing prices.",
    path: ["vat"],
  });
export type PaymentsSettings = z.infer<typeof paymentsSchema>;

export const defaultPayments = (): PaymentsSettings => ({
  selling: false,
  currency: "gbp",
  vat: "including",
  stripeTax: false,
  startNow: true,
  buyText: "",
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const priceSchema = z
  .object({
    /** The course's title when the price was set, for Change history. */
    title: z.string().max(300).default(""),
    amount: z
      .number("Enter a price, like 45.00.")
      .int("Enter the price in whole pence.")
      .max(MOST_AMOUNT, "A price can be at most 100,000."),
    currency: z.enum(currencyKeys as [Currency, ...Currency[]], "Choose a currency."),
    /** People who aren't signed in can see the course's public page and buy it there. */
    publicPage: z.boolean().default(false),
  })
  .refine((p) => p.amount >= CURRENCIES[p.currency].minimum, {
    message: "A price can't be below Stripe's smallest amount for the currency.",
    path: ["amount"],
  });
export type CoursePrice = z.infer<typeof priceSchema>;

export const coursePricesSchema = z.object({
  prices: z
    .record(z.string().regex(UUID, "That course could not be found."), priceSchema)
    .refine((r) => Object.keys(r).length <= 2000, "A site can have at most 2,000 priced courses.")
    .default({}),
});
export type CoursePrices = z.infer<typeof coursePricesSchema>;

export const defaultCoursePrices = (): CoursePrices => ({ prices: {} });

/** The smallest price for a currency, in words: "£0.30". */
export const minimumText = (currency: Currency) =>
  formatMoney(CURRENCIES[currency].minimum, currency, { always: true });

/** The fields' names, for Preview the change and Change history. */
export const paymentsLabels = {
  selling: "Selling courses",
  currency: "Currency",
  vat: "VAT",
  stripeTax: "Stripe Tax",
  startNow: "Ask buyers to agree that access starts straight away",
  buyText: "Text shown above Buy",
} as const;
export const coursePricesLabels = { prices: "Course prices" } as const;

const onOff = (v: boolean) => (v ? "on" : "off");

/** A value of the Payments settings in words. */
export function paymentsValue(field: keyof PaymentsSettings, value: unknown): string {
  if (field === "currency") return isCurrency(value) ? CURRENCIES[value].name : String(value);
  if (field === "vat") return VAT_CHOICES[value as VatChoice] ?? String(value);
  if (field === "buyText") return String(value || "(none)");
  return onOff(Boolean(value));
}

/** A change to the Payments settings, in words, for the preview and Change history. */
export function describePaymentsChange(before: PaymentsSettings, after: PaymentsSettings): string[] {
  const lines = (Object.keys(paymentsLabels) as (keyof PaymentsSettings)[])
    .filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]))
    .map((k) => `${paymentsLabels[k]}: ${paymentsValue(k, before[k])} → ${paymentsValue(k, after[k])}`);
  return lines.length ? lines : ["No visible change"];
}

const priceWords = (p: CoursePrice | undefined) =>
  p
    ? `${formatMoney(p.amount, p.currency, { always: true })}${p.publicPage ? ", with a public page" : ""}`
    : "free";

/** A change to course prices, in words: one line per course whose price changed. */
export function describePricesChange(before: CoursePrices, after: CoursePrices): string[] {
  const ids = [...new Set([...Object.keys(before.prices ?? {}), ...Object.keys(after.prices ?? {})])];
  const lines = ids
    .filter((id) => JSON.stringify(before.prices?.[id]) !== JSON.stringify(after.prices?.[id]))
    .map((id) => {
      const b = before.prices?.[id];
      const a = after.prices?.[id];
      const title = a?.title || b?.title || "A course";
      return `${title}: ${priceWords(b)} → ${priceWords(a)}`;
    });
  return lines.length ? lines : ["No visible change"];
}

/** What Stripe permissions the restricted key needs, in Stripe's words (docs.stripe.com/keys/permissions-reference). */
export const KEY_PERMISSIONS: readonly { resource: string; level: string; why: string }[] = [
  { resource: "Checkout Sessions", level: "Write", why: "to start a payment and read how it went" },
  { resource: "Charges", level: "Read", why: "to see refunds" },
  { resource: "Disputes", level: "Read", why: "to see disputes" },
  {
    resource: "Tax Settings",
    level: "Read",
    why: "only if you use Stripe Tax, so the check can say it is set up",
  },
];

/** The seven kinds of message from Stripe the webhook listens for, in Stripe's names. */
export const WEBHOOK_EVENTS = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "checkout.session.expired",
  "charge.refunded",
  "charge.dispute.created",
  "charge.dispute.closed",
] as const;

/** The webhook's address, under the site's own: versioned, as every address other systems call (decision 42). */
export const WEBHOOK_PATH = "/api/v1/integrations/stripe/webhook";

/** Why selling can't be switched on yet, and what to do. */
export const CONNECT_FIRST =
  "Selling can't be switched on until Stripe is connected. Enter the Stripe key and the signing secret under Your Stripe account, save them, then switch selling on.";

/** Sell courses, opened at its Go live section with that section marked: where every Go live button leads. */
export const GO_LIVE_PATH = "/admin/integrations/payments?go=live#go-live";
