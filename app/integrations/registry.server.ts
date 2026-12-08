import type { Permission } from "~/config/permissions";
import type { Retention } from "~/config/retention";
import { connectionsIntegration } from "~/integrations/connections/integration.server";
import type { DashboardPanel } from "~/integrations/dashboard-panel";
import { hostingCosts } from "~/integrations/hosting/index.server";
import { payments } from "~/integrations/payments/index.server";
import { singleSignOn } from "~/integrations/sso/index.server";
import { webhooksIntegration } from "~/integrations/webhooks/index.server";
import type { Database } from "~/server/db";
import type { EmailSender } from "~/server/email/types";
import { logError } from "~/server/log";
import type { AppServices } from "~/server/services";

/**
 * The Integrations registry (decision 42): the one list of the site's connections to outside services, and the
 * small, typed points through which each joins the rest of the site. Settings, Integrations lists whatever is
 * registered here; nothing else in the core knows any integration by name.
 *
 * Each integration is a self-contained module under app/integrations/<id>/ with its own settings card, switch,
 * status line, encrypted credentials and audit entries. It registers itself by being added to `integrations`
 * below, and uses only the points it needs. The whole package is absent while the release switch is off
 * (`services.integrations`), and every point here does nothing then, except the ones about people's data: a
 * person's data download and their deletion always include what an integration holds about them, and retention
 * always clears it out, because the data is still there when the package is hidden.
 */

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** How an integration stands, for its tile on the Integrations home (decision 47). */
export type IntegrationStatus = {
  /**
   * How it stands, as a full sentence an office administrator understands without help ("Selling is on in test
   * mode, so nobody is charged yet."). Shown on its tile on the Integrations home.
   */
  label: string;
  /** ok: working; warn: needs attention; off: not switched on or not set up. */
  tone: "ok" | "warn" | "off";
  /** The tile's tag: On, Off, Test mode or Actions. */
  state: "on" | "off" | "test" | "needs";
  /** Whether anything has been set up yet: the tile offers Manage if so, Set up if not. */
  setUp: boolean;
};

/**
 * A row an integration adds to Actions on the dashboard and to the Integrations home: its count, its words and the
 * page that deals with it. The count and `one` or `many` together make a sentence saying what happened ("2 payments
 * need refunding"); `detail` says what it means and what to do, in full sentences; `go` is a button that says what
 * it does ("Check the Stripe connection", never just "Check").
 */
export type IntegrationAttention = {
  /** Unique across the site, such as "payments.disputed". */
  id: string;
  tone: "red" | "amber" | "blue";
  count: number;
  /** Follows the count to make a sentence: "payment needs refunding" / "payments need refunding". */
  one: string;
  many: string;
  /** What it means and what to do, in one to three full sentences. */
  detail: string;
  /** The button's words, saying what it does. */
  go: string;
  href: string;
};

/** What the hourly jobs give an integration. */
export type HourlyContext = {
  db: Database;
  secret: string;
  baseURL: string;
  siteName: string;
  email: EmailSender;
  now: Date;
};

export interface Integration {
  /** Its id, the last part of its settings address: /admin/integrations/<id>. */
  id: string;
  /** Its name in plain words, as the Integrations home and its own page show it ("Tell other systems"). */
  name: string;
  /** The known technical term for it, under its name ("Webhooks"), so an IT team finds it. */
  term: string;
  /** One sentence about what it does. */
  description: string;
  /** Its own page. */
  path: string;
  /** How it stands, for the Integrations home. */
  status(services: AppServices): Promise<IntegrationStatus>;
  /** Rows for Actions, given what the person may do. */
  attention?(db: Database, can: (p: Permission) => boolean, now: Date): Promise<IntegrationAttention[]>;
  /**
   * A panel on the administrator dashboard (decision 62), as plain data the core draws itself, for people who see
   * the dashboard's figures; null when it has nothing to show (not set up). `can` says what the person may do.
   */
  dashboardPanel?(db: Database, can: (p: Permission) => boolean, now: Date): Promise<DashboardPanel | null>;
  /** Once an hour, while the package is on. */
  hourly?(context: HourlyContext): Promise<void>;
  /** What it holds about a person, for their data download, under keys of its own. */
  heldAbout?(db: Database, userId: string): Promise<Record<string, unknown>>;
  /** Removes the person's name and email address from its records, inside the deletion's transaction. */
  erase?(tx: Tx, userId: string): Promise<void>;
  /** Deletes its records past their keeping period; how many went, by kind, for the audit log. */
  clearOut?(db: Database, retention: Retention, now: Date): Promise<Record<string, number>>;
  /**
   * How much file storage the hosting plan includes, in GB, when the integration knows it, offered beside the File
   * storage setting (decision 0085); `from` names where the figure comes from. Null when it does not know.
   */
  storageIncluded?(db: Database): Promise<{ gb: number; from: string } | null>;
}

/** The first file storage allowance an integration knows, while the package is on; null when none does. */
export async function integrationsStorageIncluded(
  on: boolean,
  db: Database,
): Promise<{ gb: number; from: string } | null> {
  if (!on) return null;
  for (const i of integrations) {
    if (!i.storageIncluded) continue;
    try {
      const found = await i.storageIncluded(db);
      if (found) return found;
    } catch (error) {
      logError("integration.storage-included", error, { integration: i.id });
    }
  }
  return null;
}

/** Every integration the site has, in the order the Integrations page lists them. */
export const integrations: readonly Integration[] = [
  payments,
  connectionsIntegration,
  singleSignOn,
  webhooksIntegration,
  hostingCosts,
];

/** The integration with this id, or null. */
export const integrationById = (id: string) => integrations.find((i) => i.id === id) ?? null;

/** Actions rows from every integration, while the package is on. */
export async function integrationsAttention(
  on: boolean,
  db: Database,
  can: (p: Permission) => boolean,
  now: Date,
): Promise<IntegrationAttention[]> {
  if (!on) return [];
  const out: IntegrationAttention[] = [];
  for (const i of integrations) {
    if (!i.attention) continue;
    try {
      out.push(...(await i.attention(db, can, now)));
    } catch (error) {
      // One integration's fault never stops the dashboard.
      logError("integration.needs-you", error, { integration: i.id });
    }
  }
  return out;
}

/** The dashboard panels of every integration, while the package is on. One failing leaves the others shown. */
export async function integrationsPanels(
  on: boolean,
  db: Database,
  can: (p: Permission) => boolean,
  now: Date,
): Promise<DashboardPanel[]> {
  if (!on) return [];
  const out: DashboardPanel[] = [];
  for (const i of integrations) {
    if (!i.dashboardPanel) continue;
    try {
      const panel = await i.dashboardPanel(db, can, now);
      if (panel) out.push(panel);
    } catch (error) {
      logError("integration.dashboard-panel", error, { integration: i.id });
    }
  }
  return out;
}

/** The hourly jobs of every integration, while the package is on. Each runs on its own, so one failing stops none. */
export async function integrationsHourly(on: boolean, context: HourlyContext): Promise<void> {
  if (!on) return;
  for (const i of integrations) {
    if (!i.hourly) continue;
    try {
      await i.hourly(context);
    } catch (error) {
      logError("integration.hourly", error, { integration: i.id });
    }
  }
}

/** What every integration holds about a person, for their data download (whether or not the package is on). */
export async function integrationsHeldAbout(db: Database, userId: string): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  for (const i of integrations) if (i.heldAbout) Object.assign(out, await i.heldAbout(db, userId));
  return out;
}

/** Removes a deleted person's name and email address from every integration's records. */
export async function integrationsErase(tx: Tx, userId: string): Promise<void> {
  for (const i of integrations) if (i.erase) await i.erase(tx, userId);
}

/** Every integration's retention clear-out (whether or not the package is on). */
export async function integrationsClearOut(
  db: Database,
  retention: Retention,
  now: Date,
): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const i of integrations) if (i.clearOut) Object.assign(out, await i.clearOut(db, retention, now));
  return out;
}
