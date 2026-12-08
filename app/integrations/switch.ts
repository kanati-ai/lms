/**
 * The Integrations release switch (decision 42): a hosting setting, KANATI_INTEGRATIONS, decides whether the
 * Integrations package exists on a site at all. Only the exact word "on" (any case, spaces ignored) switches it on;
 * anything else, including "true", "yes" and "1", leaves it off, so a site never gains it by accident.
 *
 * Read once by each entry point (Node.js and Cloudflare) from the site's environment, in the same way, into the
 * site's services. Nothing on the site, in its settings or in Claude's connection can change it.
 */
export function integrationsOn(value: string | undefined | null): boolean {
  return typeof value === "string" && value.trim().toLowerCase() === "on";
}

/** The name of the hosting setting, for messages and documentation. */
export const INTEGRATIONS_SETTING = "KANATI_INTEGRATIONS";

/**
 * Where the site's own forms may send a browser when the Integrations package is on: Buy posts to the site, which
 * answers with a redirect to Stripe's payment page, and browsers apply the page's form-action rule to that redirect
 * too. A Stripe account with its own payment-page address (a Stripe custom domain) is not covered yet.
 */
export const INTEGRATIONS_FORM_TARGETS: readonly string[] = ["https://checkout.stripe.com"];

/** The form destinations a site allows beyond itself, by the switch. */
export function integrationsFormTargets(on: boolean): readonly string[] {
  return on ? INTEGRATIONS_FORM_TARGETS : [];
}
