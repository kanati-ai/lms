import { servicesContext } from "~/server/services";
import { startSignIn } from "../flow.server";
import type { Route } from "./+types/start";

/**
 * The start address of a sign-in connection, /sso/<connection>/start (decision 44): another site links to it, and
 * the sign-in page's buttons lead to it. "Page not found" while the hosting's Integrations switch is off, for an
 * unknown connection and for one that is off.
 */
export async function loader({ request, context, params }: Route.LoaderArgs) {
  return startSignIn(context.get(servicesContext), request, params.slug);
}

export async function action({ request, context, params }: Route.ActionArgs) {
  return startSignIn(context.get(servicesContext), request, params.slug);
}
