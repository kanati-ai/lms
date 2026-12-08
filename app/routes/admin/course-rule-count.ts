import { data } from "react-router";
import * as z from "zod";
import { conditionSchema } from "~/config/profile-fields";
import { requireStaff } from "~/server/admin.server";
import { jsonInput } from "~/server/json-input";
import { ruleAudience } from "~/server/learning.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/course-rule-count";

/** How many people meet a course rule today, and how many of them are enrolled, for the course editor. */
export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  await requireStaff(services, request, "courses.manage");
  // Only a body of the right shape is read (app/server/json-input.ts).
  const input = await jsonInput(request, z.array(conditionSchema).max(20), 64 * 1024);
  if (!input.ok) throw data("That rule could not be read.", { status: input.status });
  return Response.json(await ruleAudience(services.db, params.courseId, input.data));
}
