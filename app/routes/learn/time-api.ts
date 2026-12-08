import { data } from "react-router";
import { timeShape } from "~/config/request-shapes";
import { recordTime } from "~/server/activity.server";
import { jsonInput } from "~/server/json-input";
import { enrolmentFor } from "~/server/learning.server";
import { servicesContext } from "~/server/services";
import { requireUser } from "~/server/session.server";
import type { Route } from "./+types/time-api";

/** The course home reports active time here every half minute while the learner is using it. */
export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  if (request.method !== "POST") throw data("Not allowed.", { status: 405 });
  const e = await enrolmentFor(services.db, user.id, params.courseId);
  if (!e || (e.status !== "active" && e.status !== "completed")) return new Response(null, { status: 204 });
  // Only a body of the right shape is read (app/config/request-shapes.ts).
  const input = await jsonInput(request, timeShape, 1_024);
  if (!input.ok) return new Response(null, { status: input.status });
  await recordTime(services.db, user.id, params.courseId, input.data.seconds);
  return new Response(null, { status: 204 });
}
