import { data } from "react-router";
import type { AppServices } from "~/server/services";

/**
 * Every page and address of the Integrations package answers "Page not found" while the release switch is off
 * (decision 42), exactly as an address the site has never had, so nothing shows that the package exists.
 */
export function requireIntegrations(services: AppServices): void {
  if (!services.integrations) throw data("Page not found", { status: 404 });
}

/** True when the Integrations package is on for this site (the hosting's KANATI_INTEGRATIONS=on). */
export const integrationsAvailable = (services: Pick<AppServices, "integrations">) =>
  services.integrations === true;
