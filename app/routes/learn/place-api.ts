import { data } from "react-router";
import { describeDevice } from "~/config/device";
import { placeShape } from "~/config/request-shapes";
import { jsonInput } from "~/server/json-input";
import { savePlace } from "~/server/learning.server";
import { servicesContext } from "~/server/services";
import { requireUser } from "~/server/session.server";
import type { Route } from "./+types/place-api";

/** The course view saves the learner's place here each time a page opens (docs/features/course-view.md). */
export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  if (request.method !== "POST") throw data("Not allowed.", { status: 405 });
  // Someone viewing as the learner changes nothing.
  if (user.viewOnly) return new Response(null, { status: 204 });
  // Only a body of the right shape is read (app/config/request-shapes.ts).
  const input = await jsonInput(request, placeShape, 1_024);
  if (!input.ok) return new Response(null, { status: input.status });
  const { itemId } = input.data;
  const device = describeDevice(request.headers.get("user-agent"));
  await savePlace(services.db, user.id, params.courseId, itemId, device);
  return new Response(null, { status: 204 });
}
