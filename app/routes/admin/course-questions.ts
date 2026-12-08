import { data } from "react-router";
import { BLANK_QUESTION, questionIsBlank } from "~/config/questions";
import { builderQuestionShape } from "~/config/request-shapes";
import { requireStaff } from "~/server/admin.server";
import { getCourse } from "~/server/courses.server";
import { jsonInput, refusedJson } from "~/server/json-input";
import { createBank, getQuestion, saveQuestion } from "~/server/questions.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/course-questions";

/**
 * Questions written inside a test's pop-up in the course builder (docs/features/course-builder.md, "Writing questions
 * in the pop-up"; decision 0078). The questions live in their question banks, as ever: this address reads one
 * question for editing and saves it to its bank through the same `saveQuestion` the question bank's own page uses,
 * with the same checks, versions and change history. Only someone who may manage courses can use it.
 *
 * `?make=bank` makes a question bank for the course, named after it, for a site with none yet, so a test's
 * questions can be written without leaving the builder; it goes through the bank's own `createBank`, with its
 * change history.
 */

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  await requireStaff(services, request, "courses.manage");
  const course = await getCourse(services.db, params.courseId);
  if (!course) throw data({ ok: false, message: "This course no longer exists." }, { status: 404 });
  const id = new URL(request.url).searchParams.get("id") ?? "";
  const q = await getQuestion(services.db, id);
  if (!q) return Response.json({ ok: false, message: "This question no longer exists." }, { status: 404 });
  return Response.json({ ok: true, id: q.id, bankId: q.bankId, status: q.status, content: q.content });
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor } = await requireStaff(services, request, "courses.manage");
  if (request.method !== "POST") throw data("Not allowed.", { status: 405 });
  const course = await getCourse(services.db, params.courseId);
  if (!course) return Response.json({ ok: false, message: "This course no longer exists." }, { status: 404 });
  if (new URL(request.url).searchParams.get("make") === "bank") {
    const title = `${course.doc.details.title.trim() || "Course"} questions`.slice(0, 200);
    const made = await createBank(services.db, actor, title);
    return Response.json(made, { status: made.ok ? 200 : 400 });
  }
  const input = await jsonInput(request, builderQuestionShape, 256 * 1024);
  if (!input.ok) return refusedJson(input);
  // A question with no words is never kept from here, so it can't sit in a test unseen (the test plan, EQ5).
  if (questionIsBlank(input.data.content))
    return Response.json({ ok: false, message: BLANK_QUESTION }, { status: 400 });
  const r = await saveQuestion(services.db, actor, input.data.bankId, input.data.questionId, {
    content: input.data.content,
    status: input.data.status,
  });
  return Response.json(r, { status: r.ok ? 200 : 400 });
}
