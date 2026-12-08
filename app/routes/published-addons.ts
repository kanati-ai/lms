import { servePublished } from "~/server/addons/published.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/published-addons";

/**
 * The list of published add-ons and their sealed packages (docs/features/published-add-ons.md), at /add-ons/list.json
 * and /add-ons/packages/<file>. Only a site that serves them (ADDON_LIST_SERVE=on) answers; every other answers Not
 * found. Nothing here is signed by the site: the list and packages carry the maker's own signatures.
 */
export async function loader({ params, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  return servePublished(services.storage, services.serveAddonList === true, params["*"] ?? "");
}
