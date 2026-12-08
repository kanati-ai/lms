import {
  oauthProviderAuthServerMetadata,
  oauthProviderOpenIdConfigMetadata,
} from "@better-auth/oauth-provider";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/well-known";

/**
 * The discovery documents Claude's app reads to find how to sign in to the site (decision 0015): the authorization
 * server's metadata, the OpenID configuration, and the MCP connection's protected-resource metadata (which the
 * sign-in library answers itself).
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const { auth } = context.get(servicesContext);
  const path = new URL(request.url).pathname;
  if (path.startsWith("/.well-known/oauth-authorization-server"))
    return oauthProviderAuthServerMetadata(auth)(request);
  if (path.startsWith("/.well-known/openid-configuration"))
    return oauthProviderOpenIdConfigMetadata(auth)(request);
  if (path.startsWith("/.well-known/oauth-protected-resource")) return auth.handler(request);
  return new Response("Not found", { status: 404 });
}
