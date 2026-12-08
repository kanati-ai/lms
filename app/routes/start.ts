import { redirect } from "react-router";
import { userTypeOf } from "~/config/permissions";
import { loadSettings } from "~/config/store.server";
import { landingFor } from "~/server/landing.server";
import { servicesContext } from "~/server/services";
import { requireUser } from "~/server/session.server";
import type { Route } from "./+types/start";

/** Where signing in lands: the Dashboard while the site is being set up, for those who set it up; else Home (rule A19). */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  const settings = await loadSettings(services.db, services.siteName);
  const type = userTypeOf(user.role, settings.userTypes.custom);
  throw redirect(
    await landingFor(services.db, type.permissions, {
      siteName: services.siteName,
      statisticsOff: services.statistics?.off ?? false,
    }),
  );
}
