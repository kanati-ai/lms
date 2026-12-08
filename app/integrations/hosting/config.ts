import type { PanelSource } from "~/integrations/dashboard-panel";

/**
 * Hosting costs (decision 62): what the readers return and the daily rows keep. Shared by the server and the page,
 * so it holds no secrets and reads nothing.
 */

export const HOSTING_PATH = "/admin/integrations/hosting";
export const HOSTING_NAME = "Hosting costs";

/** The providers, in the order the panel shows them. */
export const PROVIDERS = ["cloudflare", "planetscale"] as const;
export type Provider = (typeof PROVIDERS)[number];
export const PROVIDER_NAMES: Record<Provider, string> = {
  cloudflare: "Cloudflare",
  planetscale: "PlanetScale",
};

/** Each provider's own dashboard, where the account is signed in to: the panel's "Open Cloudflare" and "Open PlanetScale". */
export const PROVIDER_LINKS: Record<Provider, string> = {
  cloudflare: "https://dash.cloudflare.com",
  planetscale: "https://app.planetscale.com",
};

/** The site's time zone, in which the day's read is made at the first hourly run after 06:00. */
export const SITE_TIME_ZONE = "Europe/London";
export const READ_HOUR = 6;

/** How long a token that passed Check keys is kept waiting for Save. */
export const PENDING_MINUTES = 30;

/** How long the daily rows are kept: two years and a month, so a Year view always has its year and the one before. */
export const KEEP_MONTHS = 25;

/** Money a provider charged or this site worked out, in the provider's currency. */
export type Charges = {
  /** Use beyond the plan, for the month or billing period so far. */
  extra: number;
  /** The plan's fixed price for the period, when it is known. */
  plan: number;
  currency: string;
  source: PanelSource;
};

/**
 * A month's bill, as the provider issued it: its total for the whole account (for PlanetScale, every database in
 * the organisation), and this database's plan and extra use from the bill's lines, when they name it.
 */
export type Invoice = { month: string; total: number; plan: number | null; extra: number | null };

/** What one read of a provider found. Figures it could not read are null, with the reason in `problems`. */
export type Reading = {
  plan: string | null;
  usage: Record<string, number | null>;
  /** Usage figures worked out by this site rather than counted by the provider (CPU time from its middle value). */
  estimated: string[];
  /** The provider's own charges for the period so far, or null when it gives none. */
  charges: Charges | null;
  /** Past bills, by month (PlanetScale). */
  invoices: Invoice[];
  /** What could not be read, each as a full sentence an administrator understands. */
  problems: string[];
};

/** A read: what it found, or why nothing could be read. */
export type ReadResult = { ok: true; reading: Reading } | { ok: false; reason: string };

/** The fetch a reader uses: the site's own, or the tests' recorded answers. */
export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

/** Cloudflare's details: the account and a read-only API token. */
export type CloudflareKeys = { accountId: string; token: string };
/** PlanetScale's details: where the database is, and a service token with its ID (empty for a single-value token). */
export type PlanetScaleKeys = {
  organisation: string;
  database: string;
  branch: string;
  tokenId: string;
  token: string;
};

/** A Cloudflare account ID: 32 hexadecimal characters. */
export const ACCOUNT_ID = /^[0-9a-f]{32}$/;
/** A PlanetScale organisation, database or branch name, as PlanetScale allows them. */
export const PS_NAME = /^[a-z0-9][a-z0-9_-]{0,62}$/;
