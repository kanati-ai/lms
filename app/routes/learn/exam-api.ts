import { and, eq, inArray } from "drizzle-orm";
import { data } from "react-router";
import { ownTitle } from "~/config/course-model";
import { viewParts } from "~/config/course-view";
import type { ExamItem } from "~/config/exam-engine";
import type { Response as Answer } from "~/config/questions";
import { examShape } from "~/config/request-shapes";
import { itemProgress } from "~/db/schema";
import { recordEvents, saveAnswer, startExam, submitExam } from "~/server/exams.server";
import { checkAttempt } from "~/server/integrity.server";
import { jsonInput, refusedJson } from "~/server/json-input";
import { learnerCourse, refreshCompletion, touch } from "~/server/learning.server";
import { logError } from "~/server/log";
import { servicesContext } from "~/server/services";
import { requireUser } from "~/server/session.server";
import type { Route } from "./+types/exam-api";

/** A learner's exam: start or carry on, answer, hand in. The server keeps the clock and does the marking. */
const MAX_BODY = 200_000;
const TOO_MUCH = () => Response.json({ ok: false, message: "Too much to save at once." }, { status: 413 });

export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  if (request.method !== "POST") throw data("Not allowed.", { status: 405 });
  // Refused at once if it says it is too large, before anything else is looked up; counted as it is read below.
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return TOO_MUCH();
  const lc = await learnerCourse(services.db, user.id, params.courseId, new Date(), Boolean(user.viewOnly));
  if (!lc) return Response.json({ ok: false, message: "You are not on this course." }, { status: 403 });
  const item = lc.doc.modules.flatMap((m) => m.items).find((i) => i.id === params.itemId) as
    | ExamItem
    | undefined;
  if (item?.kind !== "exam")
    return Response.json({ ok: false, message: "That exam is not part of the course." }, { status: 404 });
  // Only a body of the right shape is read (app/config/request-shapes.ts).
  const input = await jsonInput(request, examShape, MAX_BODY);
  if (!input.ok) return input.status === 413 ? TOO_MUCH() : refusedJson(input);
  const body = input.data as typeof input.data & { response?: Answer | null };
  const db = services.db;
  if (body.action === "start") {
    if (lc.progress.items[item.id]?.state === "locked")
      return Response.json(
        { ok: false, message: lc.progress.items[item.id]?.reason ?? "The exam is not open yet." },
        { status: 403 },
      );
    await touch(db, lc.enrolment);
    const r = await startExam(db, {
      courseId: lc.enrolment.courseId,
      courseVersion: lc.enrolment.courseVersion,
      item,
      userId: user.id,
      countFrom: lc.enrolment.resetAt,
      // After a fail, the modules the exam names must be gone through again first.
      beforeNew: async (lastFail) => {
        if (!lastFail || item.retakeModules.length === 0) return null;
        const items = lc.doc.modules
          .filter((m) => item.retakeModules.includes(m.id))
          .flatMap((m) =>
            m.items.filter((i) => ["page", "video", "document"].includes(i.kind) && i.required),
          );
        if (items.length === 0) return null;
        const rows = await db
          .select()
          .from(itemProgress)
          .where(
            and(
              eq(itemProgress.enrolmentId, lc.enrolment.id),
              inArray(
                itemProgress.itemId,
                items.map((i) => i.id),
              ),
            ),
          );
        const redone = items.every((i) => rows.some((r) => r.itemId === i.id && r.doneAt > lastFail));
        if (redone) return null;
        // Each module by its own title, or by the number the course home gives it while it has none.
        const names = viewParts(lc.doc)
          .filter((p) => item.retakeModules.includes(p.module.id))
          .map((p) => (ownTitle(p.module.title) ? `"${ownTitle(p.module.title)}"` : `Module ${p.number}`));
        return `Before your next attempt, go through ${names.join(" and ")} again.`;
      },
    });
    return Response.json(r, { status: r.ok ? 200 : 400 });
  }
  if (body.action === "events") {
    const r = await recordEvents(db, {
      attemptId: String(body.attemptId ?? ""),
      userId: user.id,
      courseId: lc.enrolment.courseId,
      item,
      events: (body as { events?: unknown }).events,
    });
    return Response.json(r, { status: r.ok ? 200 : 409 });
  }
  if (body.action === "answer") {
    const r = await saveAnswer(db, {
      attemptId: String(body.attemptId ?? ""),
      userId: user.id,
      courseId: lc.enrolment.courseId,
      item,
      questionId: String(body.questionId ?? ""),
      response: body.response ?? null,
      moveTo: typeof body.moveTo === "number" ? body.moveTo : undefined,
    });
    return Response.json(r, { status: r.ok ? 200 : 409 });
  }
  if (body.action === "submit") {
    const r = await submitExam(db, {
      attemptId: String(body.attemptId ?? ""),
      userId: user.id,
      courseId: lc.enrolment.courseId,
      item,
      countFrom: lc.enrolment.resetAt,
    });
    if (!r.ok) return Response.json(r, { status: 400 });
    // Answer-pattern checks: only ever flag the attempt for a person to look at, never change the result.
    try {
      await checkAttempt(db, String(body.attemptId ?? ""), item);
    } catch (error) {
      logError("exam.integrity-checks", error);
    }
    if (!r.result.passed && item.retakeModules.length) {
      // Modules to go through again: their pages, videos and documents are no longer marked done.
      const ids = lc.doc.modules
        .filter((m) => item.retakeModules.includes(m.id))
        .flatMap((m) => m.items.map((i) => i.id));
      if (ids.length)
        await db
          .delete(itemProgress)
          .where(and(eq(itemProgress.enrolmentId, lc.enrolment.id), inArray(itemProgress.itemId, ids)));
    }
    const completed = r.result.passed
      ? await refreshCompletion(db, user.id, lc.enrolment.courseId, { siteName: services.siteName })
      : false;
    return Response.json({ ...r, completed });
  }
  return Response.json({ ok: false, message: "Unknown action." }, { status: 400 });
}
