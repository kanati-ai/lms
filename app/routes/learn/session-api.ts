import { data } from "react-router";
import { sessionCalendar } from "~/config/live";
import { attachment } from "~/server/download-name";
import { bookSession, cancelSession, mySession } from "~/server/live-sessions.server";
import { servicesContext } from "~/server/services";
import { readOnly, requireUser } from "~/server/session.server";
import type { Route } from "./+types/session-api";

/**
 * A learner's place on a live session (decision 0077): how it stands, book or cancel it, and `?calendar` downloads
 * the session as a calendar file. Only someone on the course reaches it; places are counted on the server.
 */
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  const r = await mySession(services.db, user.id, params.courseId, params.itemId);
  if (!r.ok) return Response.json({ ok: false, message: r.message }, { status: 404 });
  if (new URL(request.url).searchParams.has("calendar")) {
    const base = services.baseURL.replace(/\/$/, "");
    const ics = sessionCalendar(r.item, {
      courseTitle: r.lc.doc.details.title,
      courseUrl: `${base}/learn/${params.courseId}?at=${r.item.id}`,
      site: services.siteName,
      uid: `${r.item.id}.${params.courseId}@${new URL(base).host}`,
      now: new Date(),
    });
    if (!ics) return new Response("This session has no date yet.", { status: 404 });
    return new Response(ics, {
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": attachment(`${r.item.title || "session"}.ics`, "text/calendar"),
        "Cache-Control": "private, no-store",
      },
    });
  }
  return Response.json({ ok: true, state: r.state });
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  if (request.method !== "POST") throw data("Not allowed.", { status: 405 });
  if (readOnly(user))
    return Response.json(
      { ok: false, message: "Nothing can be changed while viewing as someone." },
      { status: 403 },
    );
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const r =
    intent === "book"
      ? await bookSession(services.db, user.id, params.courseId, params.itemId)
      : intent === "cancel"
        ? await cancelSession(services.db, user.id, params.courseId, params.itemId)
        : { ok: false as const, message: "That is not recognised." };
  return Response.json(r, { status: r.ok ? 200 : 400 });
}
