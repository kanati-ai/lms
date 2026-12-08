import { Link } from "react-router";
import { DetailPage, DetailSection } from "~/components/detail-parts";
import { PhoneHead, Tag } from "~/components/kanati";
import { menuPermission } from "~/config/admin-menu";
import type { FrameHandle } from "~/lib/frame";
import { requireStaff } from "~/server/admin.server";
import { evidenceQueue } from "~/server/evidence.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/evidence";

type Loaded = Awaited<ReturnType<typeof loader>>;

/**
 * Evidence to mark (decision 0077): what learners have handed in for evidence tasks, oldest first, and what has been
 * marked already. Each opens the evidence with its files and the task it answers, to accept or ask for more.
 */
export const handle: FrameHandle<Loaded | undefined> = {
  title: "Evidence to mark",
  guides: ["ADM-CRS-EX-04"],
  frame: {
    title: "heading",
    sub: (l) =>
      l
        ? l.show === "waiting"
          ? `${l.rows.length === 1 ? "1 piece" : `${l.rows.length} pieces`} of evidence waiting, oldest first`
          : "Marked, newest first"
        : null,
  },
};

export function meta() {
  return [{ title: "Evidence to mark | Administration" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  await requireStaff(services, request, menuPermission("/admin/evidence"));
  const show = new URL(request.url).searchParams.get("show") === "marked" ? "marked" : "waiting";
  return { show, rows: await evidenceQueue(services.db, show) } as const;
}

const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Europe/London",
      })
    : "";

export default function EvidenceQueue({ loaderData }: Route.ComponentProps) {
  const { show, rows } = loaderData;
  return (
    <DetailPage>
      <PhoneHead title="Evidence to mark" />
      <p className="st-lead">
        Evidence learners have handed in for evidence tasks. Open one to see its files and note beside the
        task, then accept it or say what more is needed. A required task counts as done once accepted, or as
        soon as it is handed in where its designer chose that; Needs more takes it back either way.
      </p>
      <nav aria-label="Which evidence" className="k-seg k-seg-lg mb-3">
        <Link to="?show=waiting" aria-current={show === "waiting" ? "page" : undefined}>
          Waiting
        </Link>
        <Link to="?show=marked" aria-current={show === "marked" ? "page" : undefined}>
          Marked
        </Link>
      </nav>
      <DetailSection id="ev-h" title={show === "waiting" ? "Waiting to be marked" : "Marked"}>
        {rows.length === 0 ? (
          <p className="k-dp-pad" data-evidence-empty="">
            {show === "waiting" ? "Nothing is waiting to be marked." : "Nothing has been marked yet."}
          </p>
        ) : (
          <div className="-mx-(--dp-in)">
            <table className="k-table" data-evidence-queue={show}>
              <caption className="sr-only">
                {show === "waiting"
                  ? "Evidence waiting to be marked, oldest first"
                  : "Evidence marked, newest first"}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Learner</th>
                  <th scope="col">Task</th>
                  <th scope="col">Course</th>
                  <th scope="col">{show === "waiting" ? "Handed in" : "Marked"}</th>
                  <th scope="col">Files</th>
                  <th scope="col">
                    <span className="sr-only">Open</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} data-evidence-row={r.status}>
                    <td>{r.learner}</td>
                    <td>{r.task}</td>
                    <td>{r.course}</td>
                    <td>
                      {when(show === "waiting" ? r.handedInAt : r.decidedAt)}
                      {show === "marked" && (
                        <Tag tone={r.status === "accepted" ? "ok" : "warn"}>
                          {r.status === "accepted" ? "Accepted" : "Needs more"}
                        </Tag>
                      )}
                    </td>
                    <td data-wide>{r.files}</td>
                    <td>
                      <Link to={`/admin/evidence/${r.id}`} className="k-lnk">
                        {show === "waiting" ? "Mark" : "Open"}
                        <span className="sr-only">
                          {" "}
                          {r.learner}'s evidence for {r.task}
                        </span>
                      </Link>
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
