import { data, Form, Link, useNavigation } from "react-router";
import { DetailPage, DetailSection } from "~/components/detail-parts";
import { PhoneHead, Tag } from "~/components/kanati";
import { menuPermission } from "~/config/admin-menu";
import { evidenceDoneWhen } from "~/config/done-rule";
import type { FrameHandle } from "~/lib/frame";
import { requireStaff } from "~/server/admin.server";
import { EVIDENCE, evidenceToMark, markEvidence } from "~/server/evidence.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/evidence-mark";

type Loaded = Awaited<ReturnType<typeof loader>>;

/**
 * One learner's evidence (decision 0077): the task it answers and what it is judged against, the learner's note and
 * files, and the marking: Accepted, or Needs more with a comment saying what. Nobody marks their own.
 */
export const handle: FrameHandle<Loaded | undefined> = {
  title: "Mark evidence",
  guides: ["ADM-CRS-EX-04"],
  frame: {
    title: "heading",
    sub: (d) => (d ? `${d.ev.learner} · ${d.ev.course}` : null),
    trail: (d) => (d ? { name: d.ev.task?.title ?? "Evidence" } : undefined),
  },
};

export function meta() {
  return [{ title: "Mark evidence | Administration" }];
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { user } = await requireStaff(services, request, menuPermission("/admin/evidence"));
  const ev = await evidenceToMark(services.db, params.submissionId);
  if (!ev) throw data("That evidence could not be found.", { status: 404 });
  return { ev, own: ev.learnerId === user.id, commentLetters: EVIDENCE.commentLetters };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor, user } = await requireStaff(services, request, menuPermission("/admin/evidence"));
  const form = await request.formData();
  const r = await markEvidence(
    services,
    { ...actor, id: user.id },
    params.submissionId,
    String(form.get("decision") ?? ""),
    String(form.get("comment") ?? ""),
  );
  return data(r, { status: r.ok ? 200 : 400 });
}

const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Europe/London",
      })
    : "";
const size = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

const STATUS = {
  waiting: { text: "Waiting to be marked", tone: "warn" },
  accepted: { text: "Accepted", tone: "ok" },
  more: { text: "Needs more", tone: "warn" },
  draft: { text: "Not handed in", tone: "plain" },
  none: { text: "Not handed in", tone: "plain" },
} as const;

export default function MarkEvidence({ loaderData, actionData }: Route.ComponentProps) {
  const { ev, own } = loaderData;
  const busy = useNavigation().state !== "idle";
  const status = STATUS[ev.status];
  const criteria = ev.task?.criteria.filter((c) => c.trim()) ?? [];
  // Needs more on a task already counted towards a finished course takes the course back (decision 0081).
  const takesBack = ev.finished && ev.task !== null && evidenceDoneWhen(ev.task) === "handed-in";
  return (
    <DetailPage narrow>
      <PhoneHead title="Mark evidence" />
      <p className="st-lead" data-evidence-status={ev.status}>
        <Tag tone={status.tone}>{status.text}</Tag> {ev.learner}
        {ev.handedInAt ? `, handed in ${when(ev.handedInAt)}` : ""}.{" "}
        <Link to="/admin/evidence" className="k-lnk">
          Back to evidence to mark
        </Link>
      </p>
      <DetailSection id="task-h" title={ev.task?.title ?? "An evidence task no longer in the course"}>
        <div className="k-dp-pad">
          {ev.task ? (
            <>
              <p className="whitespace-pre-line">{ev.task.task}</p>
              {criteria.length > 0 && (
                <>
                  <h3 className="mt-3 font-semibold">What it is judged against</h3>
                  <ul className="list-disc pl-5" data-evidence-criteria="">
                    {criteria.map((c) => (
                      <li key={c}>{c}</li>
                    ))}
                  </ul>
                </>
              )}
            </>
          ) : (
            <p>The course has changed since this was handed in.</p>
          )}
        </div>
      </DetailSection>
      <DetailSection id="handed-h" title={`What ${ev.learner} handed in`}>
        <div className="k-dp-pad">
          {ev.note ? (
            <blockquote className="whitespace-pre-line" data-evidence-note="">
              {ev.note}
            </blockquote>
          ) : (
            <p>No note.</p>
          )}
          {ev.files.length > 0 ? (
            <ul className="mt-3 grid gap-3" data-evidence-files="">
              {ev.files.map((f) => (
                <li key={f.id}>
                  {f.contentType.startsWith("image/") ? (
                    <a href={`/evidence-files/${f.id}`} target="_blank" rel="noreferrer" className="k-lnk">
                      <img
                        src={`/evidence-files/${f.id}`}
                        alt={`${f.name}, from ${ev.learner}`}
                        className="max-h-64 max-w-full rounded-lg"
                        loading="lazy"
                      />
                      <span className="block">
                        {f.name} ({size(f.size)}, opens in a new tab)
                      </span>
                    </a>
                  ) : (
                    <a href={`/evidence-files/${f.id}`} className="k-lnk" download>
                      Download {f.name} ({size(f.size)})
                    </a>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3">No files.</p>
          )}
        </div>
      </DetailSection>
      <DetailSection id="mark-h" title="Marking">
        <div className="k-dp-pad">
          {ev.status === "waiting" && !own ? (
            <Form method="post" className="grid gap-3" data-evidence-mark="">
              {ev.comment && (
                // Handed in again after Needs more: the earlier comment, so the marker sees what was asked for.
                <div className="k-note" data-evidence-earlier="">
                  <p className="font-semibold">
                    {`Earlier: Needs more${ev.decidedBy ? `, from ${ev.decidedBy}` : ""}${ev.decidedAt ? ` on ${when(ev.decidedAt)}` : ""}`}
                  </p>
                  <p className="whitespace-pre-line">{ev.comment}</p>
                </div>
              )}
              {takesBack && (
                // The task counted as soon as it was handed in and the course is finished: say what Needs more does.
                <p className="k-note k-note-warn" id="ev-takes-back" data-evidence-takes-back="">
                  {`This task counts as soon as it is handed in, so ${ev.learner} has finished ${ev.course}. Needs more takes that back: the course is no longer finished and its certificate is withdrawn. ${ev.learner} is told.`}
                </p>
              )}
              <fieldset
                className="grid gap-2"
                aria-describedby={
                  [takesBack ? "ev-takes-back" : "", actionData?.ok === false ? "ev-said" : ""]
                    .filter(Boolean)
                    .join(" ") || undefined
                }
              >
                <legend className="font-semibold">Your decision</legend>
                <label className="flex items-center gap-2">
                  <input type="radio" name="decision" value="accepted" className="k-check" />
                  <span>Accepted: it meets what it is judged against</span>
                </label>
                <label className="flex items-center gap-2">
                  <input type="radio" name="decision" value="more" className="k-check" />
                  <span>Needs more: the learner adds to it and hands it in again</span>
                </label>
              </fieldset>
              <label htmlFor="ev-comment" className="font-semibold">
                Comment for {ev.learner}
              </label>
              <p className="k-em2" id="ev-comment-hint">
                Needed for Needs more: say what to add or change. The learner sees it, and it is emailed to
                them.
              </p>
              <textarea
                id="ev-comment"
                name="comment"
                className="k-field"
                rows={4}
                maxLength={loaderData.commentLetters}
                aria-describedby="ev-comment-hint"
              />
              {actionData && (
                <p
                  id="ev-said"
                  role={actionData.ok ? "status" : "alert"}
                  className={`k-note ${actionData.ok ? "k-note-ok" : "k-note-warn"}`}
                  data-evidence-said=""
                >
                  {actionData.message}
                </p>
              )}
              <div>
                <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
                  Save the decision
                </button>
              </div>
            </Form>
          ) : (
            <div data-evidence-decided="">
              {actionData?.ok && (
                <p role="status" className="k-note k-note-ok">
                  {actionData.message}
                </p>
              )}
              {own && ev.status === "waiting" ? (
                <p>This is your own evidence, so someone else marks it.</p>
              ) : ev.status === "accepted" || ev.status === "more" ? (
                <>
                  <p>
                    {ev.status === "accepted" ? "Accepted" : "Needs more"}
                    {ev.decidedBy ? ` by ${ev.decidedBy}` : ""}
                    {ev.decidedAt ? ` on ${when(ev.decidedAt)}` : ""}.
                  </p>
                  {ev.comment && <p className="whitespace-pre-line">{ev.comment}</p>}
                  {ev.status === "accepted" && !own && (
                    // Accepted by mistake: sending it back takes back the task, and the course if it was finished.
                    <Form method="post" className="mt-3 grid gap-2" data-evidence-reopen="">
                      <input type="hidden" name="decision" value="more" />
                      <label htmlFor="ev-reopen" className="font-semibold">
                        Send it back for more
                      </label>
                      <p className="k-em2" id="ev-reopen-hint">
                        Describe what to add or change. The task is then no longer done, so if the course was
                        finished it is not any more and its certificate is withdrawn. The learner is told.
                      </p>
                      <textarea
                        id="ev-reopen"
                        name="comment"
                        className="k-field"
                        rows={3}
                        maxLength={loaderData.commentLetters}
                        aria-describedby="ev-reopen-hint"
                      />
                      {actionData && !actionData.ok && (
                        <p role="alert" className="k-note k-note-warn">
                          {actionData.message}
                        </p>
                      )}
                      <div>
                        <button type="submit" className="k-btn k-btn-alt" disabled={busy}>
                          Send it back
                        </button>
                      </div>
                    </Form>
                  )}
                </>
              ) : (
                <p>This evidence has not been handed in yet.</p>
              )}
            </div>
          )}
        </div>
      </DetailSection>
    </DetailPage>
  );
}
