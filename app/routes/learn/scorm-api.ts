import { data } from "react-router";
import type { Item } from "~/config/course-model";
import { scormShape } from "~/config/request-shapes";
import { isXapiPackage, type PackageInfo, runtimeVersion } from "~/config/scorm-package";
import { jsonInput, refusedJson } from "~/server/json-input";
import { learnerCourse, refreshCompletion, touch } from "~/server/learning.server";
import { getPackage, launchAttempt, saveAttempt } from "~/server/scorm.server";
import { servicesContext } from "~/server/services";
import { requireUser } from "~/server/session.server";
import { launch } from "~/server/xapi/launch.server";
import type { Route } from "./+types/scorm-api";

/** Starts, resumes and saves a learner's SCORM attempts (decision 0008). */
const MAX_BODY = 1_200_000;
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
    | Extract<Item, { kind: "scorm" }>
    | undefined;
  if (item?.kind !== "scorm" || !item.packageId)
    return Response.json({ ok: false, message: "That package is not part of the course." }, { status: 404 });
  if (lc.progress.items[item.id]?.state === "locked")
    return Response.json({ ok: false, message: lc.progress.items[item.id]?.reason }, { status: 403 });
  const pkg = await getPackage(services.db, item.packageId);
  if (!pkg) return Response.json({ ok: false, message: "That package could not be found." }, { status: 404 });
  // Only a body of the right shape is read (app/config/request-shapes.ts).
  const input = await jsonInput(request, scormShape, MAX_BODY);
  if (!input.ok) return input.status === 413 ? TOO_MUCH() : refusedJson(input);
  const body = input.data;
  const key = {
    courseId: lc.enrolment.courseId,
    itemId: item.id,
    userId: user.id,
    packageId: item.packageId,
    packageRev: item.packageRev,
  };
  if (body.action === "launch") {
    await touch(services.db, lc.enrolment);
    const l = await launchAttempt(services.db, key, {
      attempts: item.attempts,
      again: Boolean(body.again),
      countFrom: lc.enrolment.resetAt,
    });
    // cmi5 and xAPI courses report to the site's record store; the attempt's id is their registration.
    const xapi = isXapiPackage(pkg.version)
      ? await launch(services, {
          userId: user.id,
          pkg,
          attemptId: l.attempt.id,
          place: `${lc.enrolment.courseId}/${item.id}`,
          mode: l.mode === "review" ? "Review" : "Normal",
          learner: { item, pkg },
        })
      : null;
    if (xapi && !xapi.ok) return Response.json({ ok: false, message: xapi.message }, { status: 400 });
    return Response.json({
      ok: true,
      ...(xapi?.ok ? { xapi } : {}),
      attemptId: l.attempt.id,
      number: l.attempt.number,
      mode: l.mode,
      entry: l.entry,
      data: l.attempt.data,
      totalSeconds: l.attempt.earlierSeconds,
      info: pkg.info as PackageInfo,
      version: pkg.version,
    });
  }
  if (body.action === "save") {
    const r = await saveAttempt(services.db, String(body.attemptId ?? ""), user.id, body.data, {
      terminated: Boolean(body.terminated),
      version: runtimeVersion(pkg.version),
      item,
      pkg,
    });
    if (!r.ok) return Response.json(r, { status: 400 });
    const completed = await refreshCompletion(services.db, user.id, lc.enrolment.courseId, {
      siteName: services.siteName,
    });
    return Response.json({ ok: true, ended: r.ended, completed });
  }
  return Response.json({ ok: false, message: "Unknown action." }, { status: 400 });
}
