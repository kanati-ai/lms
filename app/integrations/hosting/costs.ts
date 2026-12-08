import { whenWords } from "~/config/when";
import type {
  DashboardPanel,
  PanelCost,
  PanelIncluded,
  PanelMonth,
  PanelSide,
  PanelWider,
} from "~/integrations/dashboard-panel";
import {
  type Charges,
  HOSTING_NAME,
  HOSTING_PATH,
  type Invoice,
  PROVIDER_LINKS,
  PROVIDER_NAMES,
  type Provider,
} from "./config";
import { CLOUDFLARE, CURRENCY, PLANETSCALE, publishedOnWords } from "./prices";

/**
 * From the stored daily rows to the dashboard's Hosting panel (decision 62): the plan, a bar for each amount it
 * includes, the cost so far and where it came from, the month's forecast and the past months. No database and no
 * network here, so every rule about money and its source word is tested on its own.
 *
 * The source words: Invoiced when the provider has issued a bill for the month; the provider's figure when the
 * provider counted the charges (Cloudflare's billable usage); Our estimate otherwise, worked out from the
 * published prices (prices.ts). A forecast is always Our estimate.
 *
 * PlanetScale's invoices are the bill for the whole organisation, all its databases. This site's own figure for
 * PlanetScale is always this database's ("for this database"), and the organisation's bill is shown apart from it
 * and never added to it or to Cloudflare's.
 */

/** One stored day's figures for one provider, as the panel reads it. */
export type DayFigures = {
  day: string;
  provider: Provider;
  plan: string | null;
  usage: Record<string, number | null>;
  estimated: string[];
  charges: Charges | null;
  invoices: Invoice[];
  problems: string[];
  /** Why the day's read failed; the figures are then the last good ones, from `figuresFrom`. */
  error: string | null;
  figuresFrom: string;
  readAt: Date;
};

const GB = 1_000_000_000;
const cents = (v: number) => Math.round(v * 100) / 100;
const over = (used: number | null | undefined, included: number) => Math.max(0, (used ?? 0) - included);

/** A share of an amount in words: "1.2 of 10 million", "820 of 3,000", "0.4 of 10 GB". */
export function amountWords(
  used: number,
  included: number,
  unit: "count" | "million" | "million ms" | "GB",
): string {
  const one = (v: number) =>
    v > 0 && v < 0.1
      ? "under 0.1"
      : v < 10
        ? v.toFixed(1).replace(/\.0$/, "")
        : Math.round(v).toLocaleString("en-GB");
  if (unit === "count")
    return `${Math.round(used).toLocaleString("en-GB")} of ${included.toLocaleString("en-GB")}`;
  if (unit === "GB") return `${one(used / GB)} of ${included} GB`;
  return `${one(used / 1_000_000)} of ${(included / 1_000_000).toLocaleString("en-GB")} ${unit}`;
}

/** Cloudflare's use beyond Workers Paid, priced at the published rates. */
export function cloudflareExtra(u: Record<string, number | null>): number {
  const c = CLOUDFLARE;
  return cents(
    (over(u.requests, c.requests.included) / 1e6) * c.requests.perMillion +
      (over(u.cpuMs, c.cpuMs.included) / 1e6) * c.cpuMs.perMillion +
      over((u.storageBytes ?? 0) / GB, c.storage.includedGb) * c.storage.perGbMonth +
      (over(u.classA, c.classA.included) / 1e6) * c.classA.perMillion +
      (over(u.classB, c.classB.included) / 1e6) * c.classB.perMillion +
      (over(u.emails, c.emails.included) / 1000) * c.emails.perThousand,
  );
}

/** A PlanetScale size's published price and allowances; null for a size not in the list. */
export function planetscaleSize(plan: string | null, arm: boolean) {
  const size = plan ? PLANETSCALE.sizes[plan] : undefined;
  return size
    ? { price: arm ? size.arm : size.x86, storageGb: size.storageGb, egressGb: size.egressGb }
    : null;
}

/** PlanetScale's use beyond its size's allowances, priced at the published rates. */
export function planetscaleExtra(
  u: Record<string, number | null>,
  size: { storageGb: number; egressGb: number },
) {
  return cents(
    over((u.storageBytes ?? 0) / GB, size.storageGb) * PLANETSCALE.storagePerGb +
      over((u.egressBytes ?? 0) / GB, size.egressGb) * PLANETSCALE.egressPerGb,
  );
}

/** What PlanetScale's own figures cover: this site's database. */
export const PS_SCOPE = "for this database";
/** What PlanetScale's invoices cover: every database in the organisation, not only this site's. */
export const PS_WIDER = "PlanetScale's bill for the whole organisation, all its databases";

/**
 * The cost a day's figures give for its month so far, and where it came from. PlanetScale's is always this
 * database's own: its share of the month's invoice when the invoice's lines name it, or else Our estimate from its
 * size's price. The invoice's total covers the whole organisation and is kept apart (`widerOf`).
 */
export function costOf(f: DayFigures): PanelCost | null {
  if (f.provider === "cloudflare") {
    if (f.charges)
      return {
        plan: f.charges.plan,
        extra: f.charges.extra,
        total: cents(f.charges.plan + f.charges.extra),
        source: f.charges.source,
      };
    const extra = cloudflareExtra(f.usage);
    return {
      plan: CLOUDFLARE.plan.price,
      extra,
      total: cents(CLOUDFLARE.plan.price + extra),
      source: "estimate",
    };
  }
  const month = f.day.slice(0, 7);
  const bill = f.invoices.find((i) => i.month === month);
  if (bill && bill.plan !== null && bill.extra !== null)
    return {
      plan: bill.plan,
      extra: bill.extra,
      total: cents(bill.plan + bill.extra),
      source: "invoiced",
      scope: PS_SCOPE,
    };
  const size = planetscaleSize(f.plan, f.usage.arm === 1);
  if (!size) return null;
  const extra = planetscaleExtra(f.usage, size);
  return {
    plan: size.price,
    extra,
    total: cents(size.price + extra),
    source: "estimate",
    scope: PS_SCOPE,
  };
}

/** The month's bill for more than this site: PlanetScale's invoice for the whole organisation, once issued. */
export function widerOf(f: DayFigures): PanelWider | null {
  if (f.provider !== "planetscale") return null;
  const bill = f.invoices.find((i) => i.month === f.day.slice(0, 7));
  return bill ? { amount: bill.total, source: "invoiced", covers: PS_WIDER } : null;
}

/** The month's cost at its pace so far, to the month's end: plan price plus extra use carried forward. */
export function forecastOf(cost: PanelCost | null, day: string): number | null {
  if (!cost) return null;
  const d = new Date(`${day}T12:00:00Z`);
  const days = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  const so = d.getUTCDate();
  return cents(cost.plan + (cost.extra * days) / Math.max(1, so));
}

function items(f: DayFigures): PanelIncluded[] {
  const u = f.usage;
  const out: PanelIncluded[] = [];
  const add = (
    key: string,
    label: string,
    used: number | null | undefined,
    included: number,
    words: string,
  ) => {
    if (used === null || used === undefined) return;
    out.push({ key, label, used, included, words, estimated: f.estimated.includes(key) || undefined });
  };
  if (f.provider === "cloudflare") {
    const c = CLOUDFLARE;
    add(
      "requests",
      "Pages",
      u.requests,
      c.requests.included,
      amountWords(u.requests ?? 0, c.requests.included, "million"),
    );
    add(
      "cpuMs",
      "Processing",
      u.cpuMs,
      c.cpuMs.included,
      amountWords(u.cpuMs ?? 0, c.cpuMs.included, "million ms"),
    );
    add(
      "emails",
      "Emails",
      u.emails,
      c.emails.included,
      amountWords(u.emails ?? 0, c.emails.included, "count"),
    );
    const gb = c.storage.includedGb;
    add("storageBytes", "Files", u.storageBytes, gb * GB, amountWords(u.storageBytes ?? 0, gb, "GB"));
  } else {
    const size = planetscaleSize(f.plan, u.arm === 1);
    if (size) {
      add(
        "storageBytes",
        "Storage",
        u.storageBytes,
        size.storageGb * GB,
        amountWords(u.storageBytes ?? 0, size.storageGb, "GB"),
      );
      add(
        "egressBytes",
        "Data sent out",
        u.egressBytes,
        size.egressGb * GB,
        amountWords(u.egressBytes ?? 0, size.egressGb, "GB"),
      );
    }
  }
  return out;
}

const WHAT: Record<Provider, string> = { cloudflare: "site and files", planetscale: "database" };

const longDay = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });

function side(f: DayFigures): PanelSide {
  const cost = costOf(f);
  const notes = [...f.problems];
  if (f.error)
    notes.unshift(
      `Couldn't read ${PROVIDER_NAMES[f.provider]} on ${longDay(f.day)}: ${f.error} These are the figures from ${longDay(f.figuresFrom)}.`,
    );
  if (f.provider === "planetscale" && f.plan && !planetscaleSize(f.plan, f.usage.arm === 1))
    notes.push(
      `${f.plan} isn't in this site's list of PlanetScale's published prices, so its cost can't be worked out here.`,
    );
  return {
    id: f.provider,
    name: PROVIDER_NAMES[f.provider],
    what: WHAT[f.provider],
    plan: f.provider === "cloudflare" ? (f.plan ?? CLOUDFLARE.plan.name) : f.plan,
    items: items(f),
    cost,
    wider: widerOf(f),
    forecast: forecastOf(cost, f.day),
    notes,
    providerLink: PROVIDER_LINKS[f.provider],
  };
}

const monthLabel = (month: string) =>
  new Date(`${month}-15T12:00:00Z`).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

type Part = PanelMonth["parts"][number];

/**
 * Past months, newest first: for each provider, this site's own figure for the month (this database's share of
 * PlanetScale's bill where its lines name it, otherwise the last day's figures of that month), and apart from it
 * PlanetScale's bill for the whole organisation, which is never added in. PlanetScale's bills reach back before the
 * site kept its own rows.
 */
export function pastMonths(rows: readonly DayFigures[], current: string): PanelMonth[] {
  const byMonth = new Map<string, PanelMonth>();
  const put = (month: string, p: Provider, part: Omit<Part, "side" | "name">) => {
    if (month >= current) return;
    let m = byMonth.get(month);
    if (!m) {
      m = { month, label: monthLabel(month), parts: [] };
      byMonth.set(month, m);
    }
    // One figure of this site's own for each provider and month, and one bill for more than this site.
    if (m.parts.some((x) => x.side === p && Boolean(x.wider) === Boolean(part.wider))) return;
    m.parts.push({ side: p, name: PROVIDER_NAMES[p], ...part });
  };
  // Bills first, so a month with a bill shows the bill.
  const latestPs = rows
    .filter((r) => r.provider === "planetscale")
    .sort((a, b) => b.day.localeCompare(a.day))[0];
  for (const i of latestPs?.invoices ?? []) {
    put(i.month, "planetscale", { amount: i.total, source: "invoiced", wider: PS_WIDER });
    if (i.plan !== null && i.extra !== null)
      put(i.month, "planetscale", { amount: cents(i.plan + i.extra), source: "invoiced", scope: PS_SCOPE });
  }
  // Then each month's last day, for what has no bill of this site's own.
  const sorted = [...rows].sort((a, b) => b.day.localeCompare(a.day));
  for (const r of sorted) {
    const cost = costOf({ ...r, invoices: [] });
    if (cost)
      put(r.day.slice(0, 7), r.provider, {
        amount: cost.total,
        source: cost.source,
        ...(cost.scope ? { scope: cost.scope } : {}),
      });
  }
  // Cloudflare first, and a bill for more than this site last.
  const rank = (x: Part) => (x.wider ? 2 : 0) + (x.side === "cloudflare" ? 0 : 1);
  for (const m of byMonth.values()) m.parts.sort((a, b) => rank(a) - rank(b));
  return [...byMonth.values()].sort((a, b) => b.month.localeCompare(a.month));
}

/** The dashboard panel from the latest figures of each provider and the rows of past months. */
export function buildPanel(
  latest: readonly DayFigures[],
  history: readonly DayFigures[],
  options: { now: Date; mayManage: boolean },
): DashboardPanel {
  const current =
    latest
      .map((l) => l.day)
      .sort()
      .at(-1)
      ?.slice(0, 7) ?? options.now.toISOString().slice(0, 7);
  const lastRead = latest.map((l) => l.readAt.getTime()).sort((a, b) => b - a)[0];
  return {
    id: "hosting",
    title: "Hosting this month",
    checked: lastRead ? whenWords(new Date(lastRead), options.now) : null,
    currency: CURRENCY,
    monthName: monthLabel(current).split(" ")[0] ?? "",
    sides: [...latest].sort((a, b) => a.provider.localeCompare(b.provider)).map(side),
    months: pastMonths([...history, ...latest], current),
    publishedOn: publishedOnWords(),
    href: options.mayManage ? HOSTING_PATH : null,
    hrefName: HOSTING_NAME,
  };
}
