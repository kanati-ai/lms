import { data } from "react-router";
import { courseSchema } from "~/config/course-model";
import { courseSaveShape } from "~/config/request-shapes";
import { requireStaff } from "~/server/admin.server";
import { getCourse, saveDraft } from "~/server/courses.server";
import { jsonInput } from "~/server/json-input";
import { logError } from "~/server/log";
import { markActedOn } from "~/server/review-stage.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/course-save";

const MAX_BYTES = 2 * 1024 * 1024;

/** Saves the course draft as the author types (JSON from the editor). */
export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor } = await requireStaff(services, request, "courses.manage");
  if (request.method !== "POST") throw data("Not allowed.", { status: 405 });
  // Only a body of the right shape is read (app/config/request-shapes.ts); the course is then checked against the
  // course model before anything is saved.
  const input = await jsonInput(request, courseSaveShape, MAX_BYTES);
  if (!input.ok)
    return Response.json(
      {
        ok: false,
        message:
          input.status === 413
            ? "This course is too large to save in one go."
            : "The changes could not be read. Reload and try again.",
      },
      { status: input.status },
    );
  const before = await getCourse(services.db, params.courseId);
  const result = await saveDraft(services.db, actor, params.courseId, input.data.rev, input.data.doc);
  // A reviewer's comment on a place the designer has now changed is marked done (decision 0075).
  let markedDone = 0;
  if (result.ok && before && !before.isTemplate) {
    const after = courseSchema.safeParse(input.data.doc);
    if (after.success)
      markedDone = await markActedOn(services.db, actor, params.courseId, before.doc, after.data).catch(
        (e) => {
          logError("review.done-by-change", e);
          return 0;
        },
      );
  }
  // How many comments the change marked done, so the builder's Comments stop offering Resolve on them at once.
  return Response.json(
    { ...result, ...(markedDone ? { markedDone } : {}) },
    { status: result.ok ? 200 : result.conflict ? 409 : 400 },
  );
}
