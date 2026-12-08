import { Link } from "react-router";
import { ClaudeReceives } from "~/components/claude-receives";
import { DetailPage, DetailSection } from "~/components/detail-parts";
import { PhoneHead, Tag } from "~/components/kanati";
import { menuPermission } from "~/config/admin-menu";
import type { FrameHandle } from "~/lib/frame";
import { integrationsTrail } from "~/lib/trail";
import { requireStaff } from "~/server/admin.server";
import { type ArrivalOutcome, listArrivals } from "~/server/claude-arrivals.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/claude-sent";

type Loaded = Awaited<ReturnType<typeof loader>>;

/**
 * What your Claude has sent (decision 0071): each person's own record of everything their AI sent the site, newest
 * first, with what became of it. Only ever the person's own; it never holds what was sent.
 */
export const handle: FrameHandle<Loaded | undefined> = {
  title: "What your Claude has sent",
  guides: ["ADM-AIS-EX-01"],
  frame: {
    title: "heading",
    sub: (l) =>
      l ? `${l.rows.length === 1 ? "1 thing" : `${l.rows.length} things`} sent, newest first` : null,
    trail: () =>
      integrationsTrail([{ label: "Connect Claude", to: "/admin/claude" }], "What your Claude has sent"),
  },
};

export function meta() {
  return [{ title: "What your Claude has sent | Administration" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { user: me } = await requireStaff(services, request, menuPermission("/admin/claude"));
  return { rows: await listArrivals(services.db, me.id, 500) };
}

const OUTCOME: Record<ArrivalOutcome, { text: string; tone: "ok" | "warn" | "bad" | "plain" }> = {
  waiting: { text: "Waiting for you", tone: "warn" },
  kept: { text: "Kept", tone: "ok" },
  saved: { text: "Saved", tone: "ok" },
  done: { text: "Done", tone: "ok" },
  discarded: { text: "Discarded and deleted", tone: "plain" },
  cancelled: { text: "Cancelled", tone: "plain" },
  refused: { text: "Refused", tone: "bad" },
};

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const size = (bytes: number) =>
  bytes < 1024
    ? `${bytes} bytes`
    : `${(bytes / 1024).toLocaleString("en-GB", { maximumFractionDigits: 1 })} KB`;

export default function ClaudeSent({ loaderData }: Route.ComponentProps) {
  const { rows } = loaderData;
  return (
    <DetailPage narrow>
      <PhoneHead title="What your Claude has sent" />
      <p className="st-lead">
        Everything your own Claude has sent this site, and what became of it. Only you see this list. It names
        what arrived; it never keeps what it said, so a draft you discard leaves only its line here.
      </p>
      <DetailSection id="sent-h" title="Sent by your Claude">
        {rows.length === 0 ? (
          <p className="k-dp-pad" data-claude-sent-empty="">
            Your Claude has sent nothing yet.
          </p>
        ) : (
          <div className="-mx-(--dp-in)">
            <table className="k-table" data-claude-sent="">
              <caption className="sr-only">What your Claude has sent, newest first</caption>
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">What</th>
                  <th scope="col">Course</th>
                  <th scope="col">Size</th>
                  <th scope="col">What became of it</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} data-outcome={r.outcome}>
                    <td>{when(r.at)}</td>
                    <td>{r.what}</td>
                    <td>
                      {r.courseId ? (
                        <Link to={`/admin/courses/${r.courseId}`} className="k-lnk">
                          {r.courseTitle}
                        </Link>
                      ) : (
                        r.courseTitle || "None"
                      )}
                    </td>
                    <td data-wide>{size(r.bytes)}</td>
                    <td>
                      <Tag tone={OUTCOME[r.outcome]?.tone ?? "plain"}>
                        {OUTCOME[r.outcome]?.text ?? r.outcome}
                      </Tag>
                      {r.reason && <span className="k-em2 mt-1 block">{r.reason}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </DetailSection>
      <DetailSection id="receives-h" title="What Kanati receives from your Claude">
        <div className="k-dp-pad">
          <ClaudeReceives />
        </div>
      </DetailSection>
    </DetailPage>
  );
}
