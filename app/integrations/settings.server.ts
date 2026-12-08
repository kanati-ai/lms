import type { Actor } from "~/config/store.server";
import type { Database } from "~/server/db";
import { pricesProblem, sellingProblem } from "./payments/checks.server";
import { singleSignOnApplied, singleSignOnProblem } from "./sso/checks.server";
import { webhooksApplied, webhooksProblem } from "./webhooks/checks.server";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

/**
 * The Integrations package's checks on its own sections of the configuration model (decision 42), run inside the
 * core's one route for changing settings, so a change and its undo are checked the same way. Null when the change
 * is fine, or the problems by field.
 */
export async function integrationSettingProblem(
  tx: Tx,
  key: string,
  before: unknown,
  after: unknown,
): Promise<Record<string, string> | null> {
  if (key === "payments") return sellingProblem(tx, after);
  if (key === "coursePrices") return pricesProblem(tx, before, after);
  if (key === "singleSignOn") return singleSignOnProblem(tx, before, after);
  if (key === "webhooks") return webhooksProblem(tx, before, after);
  return null;
}

/**
 * What the package records once a change to one of its sections is saved, in the same transaction: entries of its
 * own in the audit log, beside the core's "settings changed".
 */
export async function integrationSettingApplied(
  tx: Tx,
  actor: Actor,
  key: string,
  before: unknown,
  after: unknown,
): Promise<void> {
  if (key === "singleSignOn") await singleSignOnApplied(tx, actor, before, after);
  if (key === "webhooks") await webhooksApplied(tx, actor, before, after);
}
