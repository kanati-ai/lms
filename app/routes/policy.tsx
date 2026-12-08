import { data } from "react-router";
import { CourseText } from "~/components/course-text";
import { PlainPage } from "~/components/plain-page";
import { DOC_LABELS, type Doc } from "~/config/policies";
import { loadSettings } from "~/config/store.server";
import { addonSends } from "~/server/addons/run.server";
import { currentVersion } from "~/server/policies.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/policy";

export const handle = { bareLayout: true };

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData?.label ?? "Terms"} | ${loaderData?.siteName ?? "Kanati LMS"}` }];
}

/** The current terms of use or privacy notice, readable without signing in (docs/features/terms-and-privacy.md). */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const doc: Doc = new URL(request.url).pathname.startsWith("/privacy") ? "privacy" : "terms";
  const v = await currentVersion(services.db, doc);
  if (!v) throw data(`The ${DOC_LABELS[doc].toLowerCase()} has not been published yet.`, { status: 404 });
  const settings = await loadSettings(services.db, services.siteName);
  return {
    label: DOC_LABELS[doc],
    siteName: settings.site.name,
    version: v.version,
    publishedAt: v.publishedAt.toISOString(),
    body: v.body,
    // What add-ons that are switched on send off the site (docs/features/add-ons.md): written by the site beside
    // the privacy notice, never into the organisation's own text or its versions.
    sends: doc === "privacy" ? addonSends(settings) : [],
  };
}

export default function Policy({ loaderData: d }: Route.ComponentProps) {
  return (
    <PlainPage
      siteName={d.siteName}
      title={d.label}
      sub={`Version ${d.version}, published ${new Date(d.publishedAt).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "Europe/London",
      })}`}
    >
      <div className="k-so k-prose">
        <CourseText text={d.body} />
      </div>
      {d.sends.length > 0 && (
        <section className="k-so k-prose" aria-labelledby="addon-sends-h" data-addon-sends="">
          <h2 id="addon-sends-h">Add-ons on this site that send information elsewhere</h2>
          <p>
            This site uses add-ons: extra features made by others. Those listed here send some information to
            another organisation. The list is kept by the site itself and changes as add-ons are switched on
            and off.
          </p>
          <ul>
            {d.sends.map((s) => (
              <li key={`${s.addon} ${s.host} ${s.what}`}>
                <b>{s.addon}</b> sends {s.what} to {s.to} ({s.host}), {s.when}.
              </li>
            ))}
          </ul>
        </section>
      )}
    </PlainPage>
  );
}
