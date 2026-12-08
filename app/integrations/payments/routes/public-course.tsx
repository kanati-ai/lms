import { data, redirect } from "react-router";
import { loadSettings } from "~/config/store.server";
import { requireIntegrations } from "~/integrations/guard.server";
import { CourseAbout } from "~/routes/learn/about";
import { checkPageUrl, scanCode } from "~/server/certificates.server";
import { publicCoursePage } from "~/server/learning.server";
import { servicesContext } from "~/server/services";
import { getUser } from "~/server/session.server";
import { BuyPanel } from "../buy-panel";
import { buyProblem, offersFor } from "../points.server";
import { PublicFrame } from "../public-header";
import type { Route } from "./+types/public-course";

/**
 * A course's public page, /courses/<course> (decision 42): for people who are not signed in, a priced course that
 * everyone can see and that has a public page. It holds only what the course home already shows to someone allowed
 * to see it, plus the price and Buy, and never any of the course's content. Every other course answers "Page not
 * found", and someone signed in goes to the course's own page.
 */

export const handle = { bareLayout: true };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  requireIntegrations(services);
  const courseId = params.courseId;
  if (!UUID.test(courseId)) throw data("Page not found", { status: 404 });
  if (await getUser(services, request)) throw redirect(`/learn/${courseId}/about`);
  const offer = (await offersFor(services, [courseId], { signedOut: true })).get(courseId);
  if (!offer) throw data("Page not found", { status: 404 });
  const settings = await loadSettings(services.db, services.siteName);
  const now = new Date();
  const page = await publicCoursePage(services.db, courseId, settings.catalogue, now);
  if (!page) throw data("Page not found", { status: 404 });
  const url = new URL(request.url);
  return {
    page,
    check: page.certificate ? scanCode(checkPageUrl(services.baseURL)) : null,
    now: now.toISOString(),
    learnerName: "",
    preview: null,
    tour: false,
    offer,
    cancelled: url.searchParams.get("cancelled") === "1",
    problem: buyProblem(url.searchParams.get("problem")),
    siteName: settings.site.name,
    logoKey: settings.branding.logoKey,
  };
}

export function meta({ loaderData }: Route.MetaArgs) {
  return [
    { title: loaderData ? `${loaderData.page.title} | ${loaderData.siteName}` : "Course" },
    ...(loaderData?.page.summary ? [{ name: "description", content: loaderData.page.summary }] : []),
  ];
}

export default function PublicCourse({ loaderData: d }: Route.ComponentProps) {
  return (
    <PublicFrame siteName={d.siteName} logoKey={d.logoKey} next={`/learn/${d.page.courseId}`}>
      <CourseAbout
        data={d}
        back={{ to: "/courses", label: "Courses for sale" }}
        signedOut
        buy={<BuyPanel offer={d.offer} cancelled={d.cancelled} error={d.problem} signedOut />}
      />
    </PublicFrame>
  );
}
