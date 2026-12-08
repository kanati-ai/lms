import { redirect } from "react-router";
import { requireCourseAccess } from "~/server/admin.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/course-preview";

/**
 * Preview as a learner now opens the learner's own course pages in their no-records preview state
 * (docs/features/course-builder.md, "Preview"), so it follows whatever those pages become. This address is kept
 * for links made before the course builder: it goes to the player, as it always did.
 */
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  await requireCourseAccess(services, request, params.courseId);
  const version = Number(new URL(request.url).searchParams.get("version") ?? 0);
  throw redirect(`/learn/${params.courseId}?preview=${version > 0 ? Math.floor(version) : "draft"}`);
}
