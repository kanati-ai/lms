import "~/review.css";
import { data, Link } from "react-router";
import { anchorLabel, severityLabel } from "~/config/review-model";
import type { FrameHandle } from "~/lib/frame";
import { courseStep } from "~/lib/trail";
import { requireCourseAccess } from "~/server/admin.server";
import { getCourse } from "~/server/courses.server";
import { courseAttachments } from "~/server/review-tools.server";
import { listComments, reviewersOf, roundContent, rounds } from "~/server/reviews.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/course-review-report";

export const handle: FrameHandle<{ id: string; title: string; round: number } | undefined> = {
  title: "Review report",
  guides: ["ADM-RVW-EX-01"],
  frame: {
    trail: (l) =>
      l
        ? {
            path: [courseStep(l), { label: "Review", to: `/admin/courses/${l.id}/review` }],
            name: `Round ${l.round} report`,
          }
        : undefined,
  },
};

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `Round ${loaderData?.round ?? ""} report | ${loaderData?.title ?? "Course"}` }];
}

/**
 * A review round's comments collated as a readable report (this page, which prints cleanly). The same
 * comments as a structured file, for an AI assistant, are at review/report-file.
 */
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  await requireCourseAccess(services, request, params.courseId);
  const course = await getCourse(services.db, params.courseId);
  if (!course) throw data("That course could not be found.", { status: 404 });
  const all = await rounds(services.db, course.id);
  const url = new URL(request.url);
  const wanted = Number(url.searchParams.get("round") ?? all[0]?.number ?? 0);
  const round = all.find((r) => r.number === wanted);
  if (!round) throw data("That review round could not be found.", { status: 404 });
  const doc = roundContent(round);
  // Each comment keeps the number it has on the review screen, given when it was made.
  const comments = (await listComments(services.db, course.id)).filter((c) => c.round === round.number);
  const entries = comments.map((c) => ({
    n: c.n,
    where: anchorLabel(c.anchor, doc),
    anchor: c.anchor,
    comment: c.text,
    quote: c.anchor.kind === "item" ? c.anchor.quote : "",
    by: c.author,
    status: c.resolved ? "resolved" : "open",
    hasImage: Boolean(c.imageKey),
    replies: c.replies.map((r) => ({ by: r.author, text: r.text })),
    label: c.label,
    severity: c.severity,
    suggestion: c.suggestion,
    accepted: c.accepted,
    attached: c.attachments.map((a) => ({ kind: a.kind, name: a.name, url: a.url })),
  }));
  // The reviewers' own references for the round (decision 0057).
  const { references } = await courseAttachments(services.db, course.id);
  return {
    id: course.id,
    title: course.title,
    round: round.number,
    outcome: round.outcome,
    sentAt: round.sentAt.toISOString(),
    entries,
    references: references
      .filter((r) => r.roundId === round.id)
      .map((r) => ({ id: r.id, kind: r.kind, name: r.name, url: r.url })),
    // Each reviewer's decision and note, once the round has closed.
    decisions: round.closedAt ? await reviewersOf(services.db, round.id) : [],
  };
}

const KIND_WORD: Record<string, string> = {
  file: "File",
  picture: "Picture",
  link: "Link",
  recording: "Spoken comment",
};

const outcomeText: Record<string, string> = {
  approved: "Approved",
  changes: "Changes asked for",
  withdrawn: "Taken out of review",
};

/** The report as a document in a reading column, in the review screen's language (docs/features/course-reviews.md). */
export default function ReviewReport({ loaderData }: Route.ComponentProps) {
  const d = loaderData;
  const groups = new Map<string, typeof d.entries>();
  for (const e of d.entries) groups.set(e.where, [...(groups.get(e.where) ?? []), e]);
  const open = d.entries.filter((e) => e.status === "open").length;
  return (
    <div className="k-page rv-report">
      <p className="rv-rtop">
        <Link className="cv-tbtn" to={`/admin/courses/${d.id}/review`}>
          Back to the review
        </Link>
        <a className="cv-tbtn" href={`/admin/courses/${d.id}/review/report-file?round=${d.round}`}>
          Download the structured file (for AI)
        </a>
      </p>
      <p className="rv-rkick">Review report · round {d.round}</p>
      <h1>
        {d.title}: review round {d.round}
      </h1>
      <p className="rv-rmeta">
        Sent{" "}
        {new Date(d.sentAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}.{" "}
        {d.outcome ? outcomeText[d.outcome] : "Still in review"}. {d.entries.length} comment
        {d.entries.length === 1 ? "" : "s"}, {open} open.
      </p>
      {d.entries.length === 0 && <p className="rv-empty">No comments in this round.</p>}
      {[...groups.entries()].map(([where, list]) => (
        <section key={where} className="rv-rsec">
          <h2>{where}</h2>
          <ol className="rv-rlist">
            {list.map((e) => (
              <li key={e.n} className={`rv-cc${e.status === "open" ? "" : " res"}`} data-comment={e.n}>
                <div className="rv-ch">
                  <span className={`rv-pinn tabular-nums${e.status === "open" ? "" : " off"}`}>
                    <span className="sr-only">Comment </span>
                    {e.n}
                  </span>
                  <b>{e.by}</b>
                  <small>
                    {e.status === "open" ? "Open" : "Resolved"}
                    {e.hasImage ? " · image attached" : ""}
                  </small>
                </div>
                <p className="rv-tags">
                  <span className="rv-tag">{severityLabel(e.severity)}</span>
                  {e.label && <span className="rv-tag">{e.label}</span>}
                  {e.suggestion !== null && (
                    <span className="rv-tag">
                      {e.accepted ? "Suggested edit, accepted" : "Suggested edit"}
                    </span>
                  )}
                </p>
                {e.suggestion !== null ? (
                  <div className="rv-cq rv-sg">
                    {e.quote && (
                      <>
                        <span className="rv-sgk">Now</span>
                        <del>{e.quote}</del>
                      </>
                    )}
                    <span className="rv-sgk">
                      {e.quote ? "Suggested" : "Suggested wording for the whole block"}
                    </span>
                    <ins>{e.suggestion}</ins>
                  </div>
                ) : (
                  e.quote && <blockquote className="rv-cq">{e.quote}</blockquote>
                )}
                {e.comment && <p className="rv-ct">{e.comment}</p>}
                {e.attached.length > 0 && (
                  <p className="rv-cw">
                    Attached: {e.attached.map((a) => `${KIND_WORD[a.kind] ?? a.kind} "${a.name}"`).join(", ")}
                  </p>
                )}
                {e.replies.map((r, j) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: replies in a printed report have no other identity here.
                  <div key={j} className="rv-rep">
                    <b>{r.by}</b>
                    <p>{r.text}</p>
                  </div>
                ))}
              </li>
            ))}
          </ol>
        </section>
      ))}
      {d.decisions.length > 0 && (
        <section className="rv-rsec" data-report-decisions="">
          <h2>The reviewers' decisions</h2>
          <ul className="rv-rlist">
            {d.decisions.map((r) => (
              <li key={r.id} className="rv-cc">
                <p className="rv-ct">
                  <b>{r.name}</b>{" "}
                  {r.decision === "approve"
                    ? "approved"
                    : r.decision === "changes"
                      ? "asked for changes"
                      : "did not decide"}
                  {r.note ? ":" : "."}
                </p>
                {r.note && <blockquote className="rv-cq">{r.note}</blockquote>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {d.references.length > 0 && (
        <section className="rv-rsec" data-report-references="">
          <h2>The reviewers' references</h2>
          <ul className="rv-rlist">
            {d.references.map((r) => (
              <li key={r.id} className="rv-cc">
                <p className="rv-ct">
                  {KIND_WORD[r.kind] ?? r.kind}:{" "}
                  {r.url ? (
                    <a href={r.url} rel="noopener noreferrer nofollow">
                      {r.name}
                    </a>
                  ) : (
                    <a href={`/admin/courses/${d.id}/review/files/${r.id}`}>{r.name}</a>
                  )}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
