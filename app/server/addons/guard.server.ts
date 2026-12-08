import { data } from "react-router";
import type { AppServices } from "~/server/services";

/**
 * Every page of add-ons and skins answers "Page not found" while their release switch is off (decision 64), exactly
 * as an address the site has never had, so nothing shows that they exist.
 */
export function requireAddons(services: Pick<AppServices, "addons">): void {
  if (!services.addons) throw data("Page not found", { status: 404 });
}
