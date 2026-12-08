import { servicesContext } from "~/server/services";
import { samlMetadata } from "../flow.server";
import type { Route } from "./+types/metadata";

/**
 * This site's SAML details for a connection, /sso/<connection>/metadata (decision 44, SAML): its entity ID and SAML
 * return address, for the login service to read or for an administrator to download. "Page not found" while the
 * hosting's Integrations switch is off, for an unknown connection and for one that isn't SAML.
 */
export async function loader({ context, params }: Route.LoaderArgs) {
  return samlMetadata(context.get(servicesContext), params.slug);
}
