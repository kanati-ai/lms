import { Link } from "react-router";
import { DetailPage, DetailSection } from "~/components/detail-parts";
import { PhoneHead } from "~/components/kanati";
import { menuPermission } from "~/config/admin-menu";
import type { FrameHandle } from "~/lib/frame";
import { requireStaff } from "~/server/admin.server";
import { sessionList, whenText } from "~/server/live-sessions.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/sessions";

type Loaded = Awaited<ReturnType<typeof loader>>;

/**
 * Live sessions (decision 0077): every live session in the published courses, soonest first, with how many places
 * are booked and how many have been marked. Each opens its list of people, to mark who attended.
 */
export const handle: FrameHandle<Loaded | undefined> = {
  title: "Live sessions",
  guides: ["ADM-CRS-EX-04"],
  frame: {
    title: "heading",
    sub: (l) =>
      l ? `${l.rows.length === 1 ? "1 session" : `${l.rows.length} sessions`}, soonest first` : null,
  },
};

export function meta() {
  return [{ title: "Live sessions | Administration" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  await requireStaff(services, request, menuPermission("/admin/sessions"));
  const rows = await sessionList(services.db);
  return {
    rows: rows.map((r) => ({
      courseId: r.courseId,
      course: r.course,
      itemId: r.item.id,
      title: r.item.title,
      when: r.item.startsAt ? whenText(r.item) : "No date yet",
      where: r.item.place.trim() || (r.item.joinLink ? "Online" : ""),
      capacity: r.item.capacity ?? null,
      booked: r.booked,
      attended: r.attended,
      marked: r.marked,
    })),
  };
}

export default function Sessions({ loaderData }: Route.ComponentProps) {
  const { rows } = loaderData;
  return (
    <DetailPage>
      <PhoneHead title="Live sessions" />
      <p className="st-lead">
        The live sessions in your published courses. Learners book a place from the course; open a session to
        see who booked and to mark who attended, which completes the session for them.
      </p>
      <DetailSection id="sessions-h" title="Sessions">
        {rows.length === 0 ? (
          <p className="k-dp-pad" data-sessions-empty="">
            No published course has a live session.
          </p>
        ) : (
          <div className="-mx-(--dp-in)">
            <table className="k-table" data-sessions="">
              <caption className="sr-only">Live sessions, soonest first</caption>
              <thead>
                <tr>
                  <th scope="col">Session</th>
                  <th scope="col">Course</th>
                  <th scope="col">When</th>
                  <th scope="col">Where</th>
                  <th scope="col">Booked</th>
                  <th scope="col">Attended</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={`${r.courseId}-${r.itemId}`} data-session-row={r.itemId}>
                    <td>
                      <Link to={`/admin/sessions/${r.courseId}/${r.itemId}`} className="k-lnk">
                        {r.title}
                      </Link>
                    </td>
                    <td>{r.course}</td>
                    <td>{r.when}</td>
                    <td>{r.where}</td>
                    <td data-wide>{r.capacity ? `${r.booked} of ${r.capacity}` : r.booked}</td>
                    <td data-wide>
                      {r.marked ? `${r.attended} of ${r.booked}` : r.booked ? "Not marked yet" : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </DetailSection>
    </DetailPage>
  );
}
