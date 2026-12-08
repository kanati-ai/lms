import { Form, redirect } from "react-router";
import { userTypeOf } from "~/config/permissions";
import { loadSettings } from "~/config/store.server";
import { privacyPublished } from "~/server/policies.server";
import { servicesContext } from "~/server/services";
import { requireUser } from "~/server/session.server";
import type { Route } from "./+types/not-open";

export const handle = { bareLayout: true };

export function meta() {
  return [{ title: "Not open yet" }];
}

/**
 * Where learners are held until the organisation has published a privacy notice (ASVS 8.3.3): nothing about them is
 * used until people can read how it is used. Anyone else, or anyone once a notice is published, goes on.
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const me = await requireUser(services, request);
  const settings = await loadSettings(services.db, services.siteName);
  if (
    (await privacyPublished(services.db)) ||
    userTypeOf(me.role, settings.userTypes.custom).permissions.length > 0
  )
    throw redirect("/home");
  return { siteName: settings.site.name, supportEmail: settings.site.supportEmail };
}

export default function NotOpen({ loaderData }: Route.ComponentProps) {
  const { siteName, supportEmail } = loaderData;
  return (
    <div className="k-plain k-solo">
      <div className="k-solo-card space-y-4">
        <p className="k-solo-brand">{siteName}</p>
        <h1>{siteName} is not open yet</h1>
        <p className="k-solo-p">
          The site opens once your organisation has published its privacy notice, which says how your details
          are used. Please come back later.
        </p>
        {supportEmail && (
          <p className="k-solo-p">
            Questions: <a href={`mailto:${supportEmail}`}>{supportEmail}</a>
          </p>
        )}
        <Form method="post" reloadDocument action="/account">
          <input type="hidden" name="intent" value="sign-out" />
          <button type="submit" className="k-lnk min-h-11 cursor-pointer">
            Sign out
          </button>
        </Form>
      </div>
    </div>
  );
}
