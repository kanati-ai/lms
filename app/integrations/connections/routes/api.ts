import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { handleApi } from "~/integrations/connections/api.server";
import { servicesContext } from "~/server/services";

/**
 * /api/v1/*: the site's API for other systems (decision 43, docs/api/openapi.yaml). Answers "Page not found", as
 * an address the site has never had, while the hosting's Integrations switch is off.
 *
 * Typed with React Router's general argument types rather than the generated ones, because this folder's .ts files
 * are also checked as Cloudflare code, where the generated page types are not available.
 */

export async function loader({ request, context, params }: LoaderFunctionArgs) {
  return handleApi(context.get(servicesContext), request, params["*"] ?? "");
}

export async function action({ request, context, params }: ActionFunctionArgs) {
  return handleApi(context.get(servicesContext), request, params["*"] ?? "");
}
