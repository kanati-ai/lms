import { redirectDocument } from "react-router";
import { servicesContext } from "~/server/services";
import { requireUser } from "~/server/session.server";
import type { Route } from "./+types/connect-continue";

/**
 * After signing in for Claude's connection (decision 0015): carry on with the original sign-in request, which the
 * sign-in library then sends to the approval page. Its signature and expiry were for the hand-over to the sign-in
 * page; the request itself is checked again in full.
 *
 * The page arrives here from within the site too (after the authenticator code, or the backup codes), where the
 * browser is already running the site's pages. The sign-in library's address is not one of those pages, so the
 * browser is told to load it afresh: left to the site's pages it asks that address for page data, which it
 * doesn't have, and shows an empty page.
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  await requireUser(context.get(servicesContext), request);
  const params = new URL(request.url).searchParams;
  params.delete("sig");
  params.delete("exp");
  throw redirectDocument(`/api/auth/oauth2/authorize?${params.toString()}`);
}
