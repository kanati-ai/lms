import { data } from "react-router";
import { checkShape } from "~/config/request-shapes";
import { jsonInput, refusedJson } from "~/server/json-input";
import { learnerCourse } from "~/server/learning.server";
import { markPageQuestion, markPracticeAnswer, markWarmUp, practiceSet } from "~/server/practice.server";
import { servicesContext } from "~/server/services";
import { requireUser } from "~/server/session.server";
import type { Route } from "./+types/check-api";

/**
 * A learner's practice, marked here so their page never holds the answers (security review M4):
 * - "draw": a fresh set of questions for a knowledge check;
 * - "mark": an answer in a knowledge check, recorded against the version shown (it never counts);
 * - "warm-up": the carry-on screen's question from last time, never recorded;
 * - "quick": a quick question inside a page, never recorded.
 * Nothing is recorded for an administrator viewing as the learner or on the visitor demo.
 */
export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  if (request.method !== "POST") throw data("Not allowed.", { status: 405 });
  if (Number(request.headers.get("content-length") ?? 0) > 20_000)
    return Response.json({ ok: false }, { status: 413 });
  const lc = await learnerCourse(services.db, user.id, params.courseId, new Date(), Boolean(user.viewOnly));
  if (!lc) return Response.json({ ok: false }, { status: 403 });
  // Only a body of the right shape is read (app/config/request-shapes.ts).
  const input = await jsonInput(request, checkShape, 20_000);
  if (!input.ok) return refusedJson(input);
  const body = input.data;
  const item = lc.doc.modules.flatMap((m) => m.items).find((i) => i.id === body.itemId);
  // Nothing is drawn or marked for an item the learner cannot open yet; on the visitor demo, where parts finished
  // on screen open the next without the server knowing, every item is open.
  if (!item || (!services.demoVisitors && lc.progress.items[item.id]?.state === "locked"))
    return Response.json({ ok: false }, { status: 400 });
  const action = body.action ?? "mark";
  if (action === "quick") {
    const r = markPageQuestion(item, String(body.blockId ?? ""), String(body.optionId ?? ""));
    return r ? Response.json({ ok: true, ...r }) : Response.json({ ok: false }, { status: 400 });
  }
  if (item.kind !== "check") return Response.json({ ok: false }, { status: 400 });
  if (action === "draw") return Response.json({ ok: true, questions: await practiceSet(services.db, item) });
  const asked = { questionId: String(body.questionId ?? ""), version: Number(body.version) };
  if (action === "warm-up") {
    const r = await markWarmUp(services.db, item, { ...asked, optionId: String(body.optionId ?? "") });
    return r ? Response.json({ ok: true, ...r }) : Response.json({ ok: false }, { status: 400 });
  }
  if (action !== "mark") return Response.json({ ok: false }, { status: 400 });
  const keep = !user.viewOnly && !services.demoVisitors;
  const r = await markPracticeAnswer(
    services.db,
    item,
    { ...asked, response: body.response, attempt: Number(body.attempt) },
    keep ? { userId: user.id, courseId: lc.enrolment.courseId } : null,
  );
  return r ? Response.json({ ok: true, ...r }) : Response.json({ ok: false }, { status: 400 });
}
