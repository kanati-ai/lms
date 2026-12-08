import { data, redirect } from "react-router";
import { loadSettings } from "~/config/store.server";
import { requireIntegrations } from "~/integrations/guard.server";
import { requireStaff } from "~/server/admin.server";
import { servicesContext } from "~/server/services";
import { startPath } from "../config";
import { newTest } from "../flow.server";
import type { Route } from "./+types/test";

/**
 * Test the connection (decision 44): a one-time test for this administrator, then the connection's start address.
 * Their own sign-in at the login service is checked as anyone's would be, and the result reported in plain words;
 * nobody is signed in by it. A link rather than a form, because a form's answer may only lead back to this site.
 */
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  requireIntegrations(services);
  const { user } = await requireStaff(services, request, "settings.manage");
  const { connections } = (await loadSettings(services.db, services.siteName)).singleSignOn;
  const c = connections.find((x) => x.id === params.connectionId);
  if (!c) throw data("Page not found", { status: 404 });
  const token = await newTest(services.db, c.id, user.id);
  throw redirect(`${startPath(c.slug)}?test=${encodeURIComponent(token)}`);
}
