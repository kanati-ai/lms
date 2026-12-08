import { data } from "react-router";
import { servicesContext } from "~/server/services";
import { returnPath } from "../config";
import { finishSamlSignIn } from "../flow.server";
import type { Route } from "./+types/saml";

/**
 * The SAML return address of a sign-in connection, /sign-in/sso/<connection>/saml (decision 44, SAML): the
 * assertion consumer service the login service posts its answer to. Signed in and sent on, or sent to the sign-in
 * return page to be told plainly what went wrong. "Page not found" while the hosting's Integrations switch is off,
 * for an unknown connection, one that isn't SAML, and anything but a posted answer.
 */
export async function loader() {
  throw data("Page not found", { status: 404 });
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const finished = await finishSamlSignIn(context.get(servicesContext), request, params.slug);
  if (finished.done) return finished.response;
  const headers = new Headers({
    Location: `${returnPath(params.slug)}?problem=${finished.kind}`,
    "Cache-Control": "no-store",
  });
  headers.append(
    "Set-Cookie",
    "kanati-sso-saml=; Path=/sign-in/sso/; HttpOnly; SameSite=None; Secure; Max-Age=0",
  );
  return new Response(null, { status: 303, headers });
}
