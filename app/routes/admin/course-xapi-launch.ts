import { xapiLaunchShape } from "~/config/request-shapes";
import { requireCourseAccess } from "~/server/admin.server";
import { getCourse } from "~/server/courses.server";
import { jsonInput, refusedJson } from "~/server/json-input";
import { getPackage } from "~/server/scorm.server";
import { servicesContext } from "~/server/services";
import { launch } from "~/server/xapi/launch.server";
import type { Route } from "./+types/course-xapi-launch";

/** Launches a cmi5 or xAPI package for a preview or test run: nothing is kept against anyone (decision 0016). */
export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { user } = await requireCourseAccess(services, request, params.courseId);
  const course = await getCourse(services.db, params.courseId);
  if (!course)
    return Response.json({ ok: false, message: "That course could not be found." }, { status: 404 });
  // Only a body of the right shape is read (app/config/request-shapes.ts).
  const input = await jsonInput(request, xapiLaunchShape, 1_024);
  if (!input.ok) return refusedJson(input);
  const pkg = await getPackage(services.db, input.data.packageId);
  if (!pkg || pkg.courseId !== course.id || pkg.state !== "ready")
    return Response.json({ ok: false, message: "That package isn't part of this course." }, { status: 404 });
  const r = await launch(services, {
    userId: user.id,
    pkg,
    attemptId: null,
    place: `preview/${pkg.id}`,
    mode: "Normal",
  });
  return Response.json(r, { status: r.ok ? 200 : 400 });
}
