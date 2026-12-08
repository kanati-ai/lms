import { problem } from "~/server/problem";
import { readWithin } from "~/server/request-body";
import { servicesContext } from "~/server/services";
import { handleWebhook, MAX_MESSAGE_BYTES } from "../webhook.server";
import type { Route } from "./+types/webhook";

/**
 * Stripe's messages to the site (decision 42): POST /api/v1/integrations/stripe/webhook. Described in
 * docs/api/openapi.yaml. "Not found" while the Integrations package is off; Stripe retries for up to three days.
 */

const notFound = () => problem(404, "Not found");

export async function loader({ context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  if (!services.integrations) return notFound();
  return problem(405, "Method not allowed", {
    detail: "Send Stripe's messages with POST.",
    headers: { Allow: "POST" },
  });
}

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  if (!services.integrations) return notFound();
  if (request.method !== "POST")
    return problem(405, "Method not allowed", {
      detail: "Send Stripe's messages with POST.",
      headers: { Allow: "POST" },
    });
  const body = await readWithin(
    request,
    MAX_MESSAGE_BYTES,
    async (r) => new Uint8Array(await r.arrayBuffer()),
  );
  return handleWebhook(
    {
      db: services.db,
      secret: services.secret,
      baseURL: services.baseURL,
      siteName: services.siteName,
      auth: services.auth,
      email: services.email,
      demoVisitors: services.demoVisitors,
    },
    body,
    request.headers.get("stripe-signature"),
  );
}
