import { data, Link, redirect } from "react-router";
import { CatalogueGrid } from "~/components/course-card";
import { loadSettings } from "~/config/store.server";
import { requireIntegrations } from "~/integrations/guard.server";
import { publicCatalogue } from "~/server/learning.server";
import { servicesContext } from "~/server/services";
import { getUser } from "~/server/session.server";
import { cardBuyName } from "../buy-panel";
import { offersFor, pricedCourseIds } from "../points.server";
import { PublicFrame } from "../public-header";
import type { Route } from "./+types/storefront";

/**
 * Courses for sale, /courses (decision 42): a simple storefront for people who are not signed in, listing the
 * priced courses everyone can see that have a public page, each opening that page. Present only while the
 * Integrations package and selling are on and there is at least one such course; "Page not found" otherwise.
 * Someone signed in goes to the Catalogue, which shows the same courses with their prices.
 */

export const handle = { bareLayout: true };

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  requireIntegrations(services);
  if (await getUser(services, request)) throw redirect("/catalogue");
  const priced = [...(await pricedCourseIds(services))];
  const offers = await offersFor(services, priced, { signedOut: true });
  if (offers.size === 0) throw data("Page not found", { status: 404 });
  const settings = await loadSettings(services.db, services.siteName);
  const cards = await publicCatalogue(services.db, [...offers.keys()], settings.catalogue);
  if (cards.length === 0) throw data("Page not found", { status: 404 });
  return {
    siteName: settings.site.name,
    logoKey: settings.branding.logoKey,
    testMode: [...offers.values()].some((o) => o.testMode),
    courses: cards.map((c) => {
      const o = offers.get(c.courseId);
      return { ...c, price: o?.price ?? "", vat: o?.vat ?? "" };
    }),
  };
}

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `Courses for sale | ${loaderData?.siteName ?? ""}` }];
}

export default function Storefront({ loaderData: d }: Route.ComponentProps) {
  return (
    <PublicFrame siteName={d.siteName} logoKey={d.logoKey} next="/catalogue">
      <div className="k-page" data-storefront="">
        <div className="k-hello">
          <h1>Courses for sale</h1>
          <p className="k-lead">
            Choose a course to see what's in it and buy it. You pay securely on Stripe's page, and the course
            is yours straight away.
          </p>
        </div>
        {d.testMode && (
          <p className="k-tag k-tag-warn mb-3" data-test-mode="">
            Test mode: no real money is taken
          </p>
        )}
        <p className="k-n2 mb-3">{d.courses.length === 1 ? "1 course" : `${d.courses.length} courses`}</p>
        <CatalogueGrid
          courses={d.courses.map((c) => ({
            courseId: c.courseId,
            title: c.title,
            summary: c.shortDescription,
            category: c.category,
            icon: c.icon,
            cover: c.cover,
            minutes: c.minutes,
            atLeast: c.atLeast,
            parts: c.parts,
            certificate: c.certificate,
            cpdHours: c.cpdHours,
            standing: "can-enrol",
            about: `/courses/${c.courseId}`,
            href: `/courses/${c.courseId}`,
            buy: (
              <Link
                to={`/courses/${c.courseId}#buy`}
                className="k-cbtn"
                aria-label={`${cardBuyName(c.title, c.price)}${c.vat ? `, ${c.vat}` : ""}`}
                data-card-buy=""
              >
                Buy · {c.price}
              </Link>
            ),
          }))}
        />
      </div>
    </PublicFrame>
  );
}
