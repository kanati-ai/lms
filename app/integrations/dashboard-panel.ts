/**
 * A panel an integration adds to the administrator dashboard (decision 62): plain data the core draws with its own
 * components (app/components/dash-integration.tsx), so the core still knows no integration by name. No server
 * code: safe everywhere, the browser included.
 *
 * A panel has a side for each outside service it reports on. Each side names the service, what it is for and the
 * plan it is on, a bar for each amount the plan includes, and its cost so far. Every money figure carries where it
 * came from in one of three words (`sourceWords`).
 */

/** Where a money figure came from: a bill issued, the provider's own count, or worked out by this site. */
export type PanelSource = "invoiced" | "provider" | "estimate";

/** One amount a plan includes, and how much of it is used this month. */
export type PanelIncluded = {
  key: string;
  /** Its short name on the bar: "Pages", "Storage". */
  label: string;
  used: number;
  included: number;
  /** "1.2 of 10 million", "820 of 3,000", "0.4 of 10 GB". */
  words: string;
  /** Worked out by this site from what the provider gives, not counted by it; said beside the figure. */
  estimated?: boolean;
};

/** A money figure in the panel's currency, and where it came from. */
export type PanelCost = {
  /** The plan's fixed price for the period. */
  plan: number;
  /** Use beyond what the plan includes. */
  extra: number;
  total: number;
  source: PanelSource;
  /** What the figure covers, after its source word, when the service bills more than this site: "for this database". */
  scope?: string;
};

/**
 * A bill that covers more than this site, such as an organisation's whole bill for all its databases. It is shown
 * apart, saying what it covers, and never added to this site's own figures.
 */
export type PanelWider = {
  amount: number;
  source: PanelSource;
  /** What it covers, in words: "PlanetScale's bill for the whole organisation, all its databases". */
  covers: string;
};

/** One outside service. */
export type PanelSide = {
  id: string;
  /** The provider's name: "Cloudflare". */
  name: string;
  /** What it does for the site, in a few words: "site and files". */
  what: string;
  /** The plan's name: "Workers Paid", "PS-5". Null when it could not be read. */
  plan: string | null;
  items: PanelIncluded[];
  /** This month's cost so far; null when nothing could be read or worked out. */
  cost: PanelCost | null;
  /** This month's bill for more than this site, when there is one: shown apart from `cost`, never added to it. */
  wider?: PanelWider | null;
  /** This month's cost at this month's pace, to its end. Always Our estimate. */
  forecast: number | null;
  /** Something the reader should know about these figures, as a full sentence ("Couldn't read ... today: ..."). */
  notes: string[];
  /**
   * The provider's own dashboard, where its account is signed in to and managed ("https://dash.cloudflare.com"):
   * the side and the detail offer "Open <name>", in a new tab. Only an https address is shown.
   */
  providerLink?: string | null;
};

/** One past month, as a line in the detail's list. */
export type PanelMonth = {
  /** "2026-11" */
  month: string;
  /** "November 2026" */
  label: string;
  /**
   * Each service's figure for the month. One with `wider` is a bill for more than this site (its words say what it
   * covers): it is shown apart and never added to the others.
   */
  parts: {
    side: string;
    name: string;
    amount: number;
    source: PanelSource;
    scope?: string;
    wider?: string;
  }[];
};

export type DashboardPanel = {
  /** Unique across the site; the detail opens as `panel:<id>` in the dashboard's address. */
  id: string;
  /** "Hosting this month" */
  title: string;
  /** When the figures were last read, in words ("today at 06:00"), or null before the first read. */
  checked: string | null;
  /** ISO 4217, upper case: "USD". */
  currency: string;
  /** This month's name, for "December so far". */
  monthName: string;
  sides: PanelSide[];
  /** Past months, newest first. */
  months: PanelMonth[];
  /** The date the included amounts and prices were checked against the providers' published ones, in words. */
  publishedOn: string;
  /** The page that sets the panel up, for people who may open it; null for others. */
  href: string | null;
  /** That page's name: "Hosting costs". Its link says what it opens: "Hosting costs settings". */
  hrefName: string;
};

/** A side's link to its provider's own dashboard, when it is an https address; null otherwise. */
export function providerHref(side: Pick<PanelSide, "providerLink">): string | null {
  const href = side.providerLink?.trim() ?? "";
  try {
    return new URL(href).protocol === "https:" ? href : null;
  } catch {
    return null;
  }
}

/** A money figure's source, in the words every panel uses. */
export function sourceWords(source: PanelSource, provider: string): string {
  if (source === "invoiced") return "Invoiced";
  if (source === "provider") return `${provider}'s figure`;
  return "Our estimate";
}

/** What each source word means, for the key under the panel. */
export function sourceMeaning(source: PanelSource): string {
  if (source === "invoiced") return "on a bill the provider has issued.";
  if (source === "provider") return "counted by the provider, not yet on a bill.";
  return "worked out by this site from the provider's published prices; the bill may differ.";
}

/** The least certain of several sources: an estimate, then a provider's figure, then a bill. */
export function weakest(sources: readonly PanelSource[]): PanelSource {
  if (sources.includes("estimate")) return "estimate";
  if (sources.includes("provider")) return "provider";
  return "invoiced";
}

/** An amount of money in words: "$5.31". */
export function moneyWords(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-GB", {
      style: "currency",
      currency,
      currencyDisplay: "narrowSymbol",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}
