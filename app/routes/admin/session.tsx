import { data, Form, useNavigation } from "react-router";
import { DetailPage, DetailSection } from "~/components/detail-parts";
import { PhoneHead } from "~/components/kanati";
import { menuPermission } from "~/config/admin-menu";
import { ATTENDANCE_LATER, hasStarted } from "~/config/live";
import type { FrameHandle } from "~/lib/frame";
import { requireStaff } from "~/server/admin.server";
import { markAttendance, sessionRoster, whenText } from "~/server/live-sessions.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/session";

type Loaded = Awaited<ReturnType<typeof loader>>;

/**
 * One live session (decision 0077): when and where, who has booked a place, and the organiser marking each as
 * attended or not. Attending completes the session for that learner.
 */
export const handle: FrameHandle<Loaded | undefined> = {
  title: "Live session",
  guides: ["ADM-CRS-EX-04"],
  frame: {
    title: "heading",
    // The session is named under the heading on every screen, with its course (decision 0081, fault 7).
    sub: (d) => (d ? `${d.title} · ${d.course}` : null),
    trail: (d) => (d ? { name: d.title } : undefined),
  },
};

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData?.title ?? "Live session"} | Administration` }];
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  await requireStaff(services, request, menuPermission("/admin/sessions"));
  const r = await sessionRoster(services.db, params.courseId, params.itemId);
  if (!r) throw data("That session could not be found.", { status: 404 });
  return {
    course: r.course,
    title: r.item.title,
    when: r.item.startsAt ? whenText(r.item) : "No date yet",
    place: r.item.place,
    joinLink: r.item.joinLink,
    capacity: r.item.capacity ?? null,
    /** Attendance is marked once the session has started, never before (it completes the session). */
    started: hasStarted(r.item, new Date()),
    people: r.people.map((p) => ({
      enrolmentId: p.enrolmentId,
      name: p.name,
      attended: p.attended,
      finished: p.finished,
    })),
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor, user } = await requireStaff(services, request, menuPermission("/admin/sessions"));
  const form = await request.formData();
  const marks: Record<string, string> = {};
  for (const [k, v] of form.entries())
    if (k.startsWith("attended:") && typeof v === "string") marks[k.slice("attended:".length)] = v;
  const r = await markAttendance(
    services.db,
    { ...actor, id: user.id },
    params.courseId,
    params.itemId,
    marks,
    {
      siteName: services.siteName,
    },
  );
  return data(r, { status: r.ok ? 200 : 400 });
}

export default function Session({ loaderData, actionData }: Route.ComponentProps) {
  const d = loaderData;
  const busy = useNavigation().state !== "idle";
  return (
    <DetailPage narrow>
      <PhoneHead title={d.title} />
      <dl className="st-lead grid gap-1" data-session-facts="">
        <div>
          <dt className="inline font-semibold">Session: </dt>
          <dd className="inline" data-session-name="">
            {d.title}, in {d.course}
          </dd>
        </div>
        <div>
          <dt className="inline font-semibold">When: </dt>
          <dd className="inline">{d.when}</dd>
        </div>
        {d.place.trim() && (
          <div>
            <dt className="inline font-semibold">Where: </dt>
            <dd className="inline">{d.place}</dd>
          </div>
        )}
        {d.joinLink && (
          <div>
            <dt className="inline font-semibold">Online: </dt>
            <dd className="inline">
              <a href={d.joinLink} className="k-lnk" target="_blank" rel="noreferrer">
                Join link (opens in a new tab)
              </a>
            </dd>
          </div>
        )}
        <div>
          <dt className="inline font-semibold">Places: </dt>
          <dd className="inline">
            {d.capacity
              ? `${d.people.length} of ${d.capacity} booked`
              : `${d.people.length} booked, no limit`}
          </dd>
        </div>
      </dl>
      <DetailSection id="who-h" title="Who attended">
        {d.people.length === 0 ? (
          <p className="k-dp-pad" data-session-empty="">
            Nobody has booked a place yet.
          </p>
        ) : !d.started ? (
          <div className="k-dp-pad grid gap-3" data-attendance-later="">
            <p>{ATTENDANCE_LATER}</p>
            <ul className="grid gap-1">
              {d.people.map((p) => (
                <li key={p.enrolmentId} data-person={p.name}>
                  {p.name}: has a place
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <Form method="post" className="k-dp-pad grid gap-3" data-attendance="">
            {d.people.some((p) => p.attended === "yes") && (
              // As on evidence: a change of mind after Attended takes the session back, and finishing with it.
              <p className="k-em2" id="attendance-hint" data-attendance-warning="">
                Changing Attended to Did not attend means the session is no longer done. If the learner had
                finished the course, it is not finished any more and its certificate is withdrawn. The learner
                is told by email and in their notifications.
              </p>
            )}
            {d.people.map((p) => (
              <fieldset
                key={p.enrolmentId}
                className="flex flex-wrap items-center gap-x-4 gap-y-1"
                data-person={p.name}
              >
                <legend className="w-full font-semibold sm:w-auto sm:min-w-48">
                  {p.name}
                  {p.finished && (
                    <span className="k-em2 block font-normal" data-person-finished="">
                      Has finished the course
                    </span>
                  )}
                </legend>
                <label className="flex min-h-11 items-center gap-2">
                  <input
                    type="radio"
                    className="k-check"
                    name={`attended:${p.enrolmentId}`}
                    value="yes"
                    defaultChecked={p.attended === "yes"}
                  />
                  <span>Attended</span>
                </label>
                <label className="flex min-h-11 items-center gap-2">
                  <input
                    type="radio"
                    className="k-check"
                    name={`attended:${p.enrolmentId}`}
                    value="no"
                    defaultChecked={p.attended === "no"}
                  />
                  <span>Did not attend</span>
                </label>
              </fieldset>
            ))}
            {actionData && (
              <p
                role={actionData.ok ? "status" : "alert"}
                className={`k-note ${actionData.ok ? "k-note-ok" : "k-note-warn"}`}
              >
                {actionData.message}
              </p>
            )}
            <div>
              <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
                Save attendance
              </button>
            </div>
          </Form>
        )}
      </DetailSection>
    </DetailPage>
  );
}
