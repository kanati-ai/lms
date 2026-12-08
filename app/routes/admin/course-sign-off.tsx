import { eq } from "drizzle-orm";
import { data, Form, Link, useNavigation } from "react-router";
import { CourseIcon } from "~/components/course-art";
import { DetailPage, DetailSection, DetailSummary } from "~/components/detail-parts";
import { PhoneHead } from "~/components/kanati";
import { Sure } from "~/components/review/sure";
import { RoleMenu } from "~/components/role-menu";
import { user as userTable } from "~/db/schema";
import type { FrameHandle } from "~/lib/frame";
import { requireCourseAccess } from "~/server/admin.server";
import { connectionStatus } from "~/server/course-claude.server";
import { getCourse } from "~/server/courses.server";
import { processEmailQueue } from "~/server/email-queue.server";
import { logError } from "~/server/log";
import { setMyClaude, signOff } from "~/server/review-stage.server";
import { latestRound, reviewersOf, rounds } from "~/server/reviews.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/course-sign-off";

export const handle: FrameHandle = {
  title: "Final sign-off",
  guides: ["ADM-RVW-EX-02"],
  frame: { title: "heading", sub: () => "Sign off a course, or send it back" },
};

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `Final sign-off | ${loaderData?.course.title ?? "Course"} | Administration` }];
}

const day = (d: Date | string) =>
  new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "Europe/London" });

/**
 * The final approver's page (decision 0075): one page with what they need to sign a version off. Whether it is ready,
 * the brief the designer wrote for them, links to the course, what changed and the review record, each round's
 * verdicts, and Sign off or Send back, each asked first. Their own Claude can be turned on here, privately. The
 * course's builders see the same page, without the buttons.
 */
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { user } = await requireCourseAccess(services, request, params.courseId);
  const course = await getCourse(services.db, params.courseId);
  if (!course || course.isTemplate) throw data("That course could not be found.", { status: 404 });
  const round = await latestRound(services.db, course.id);
  const mine = round?.approverId === user.id;
  if (!mine && !user.permissions.includes("courses.manage"))
    throw data("Only this course's final approver signs it off.", { status: 403 });
  const all = await rounds(services.db, course.id);
  const record = await Promise.all(
    [...all].reverse().map(async (r) => ({
      number: r.number,
      sentAt: r.sentAt.toISOString(),
      outcome: r.outcome,
      signoff: r.signoff,
      reviewers: (await reviewersOf(services.db, r.id)).map((v) => ({
        name: v.name,
        decision: v.decision,
        note: r.closedAt ? v.note : "",
      })),
    })),
  );
  const name = async (id: string | null) =>
    id
      ? ((
          await services.db.select({ n: userTable.name }).from(userTable).where(eq(userTable.id, id)).limit(1)
        )[0]?.n ?? "")
      : "";
  const status = (await connectionStatus(services.db, services.siteName, user)).state;
  return {
    course: {
      id: course.id,
      title: course.title,
      state: course.state,
      icon: course.doc.details.icon ?? null,
    },
    mine,
    // Every role this person has on the course, for the role menu (decision 0094).
    roles: [
      ...(mine ? (["approver"] as const) : []),
      ...(user.permissions.includes("courses.manage") ? (["designer"] as const) : []),
      ...(user.permissions.includes("courses.review") ? (["reviewer"] as const) : []),
    ],
    round: round
      ? {
          number: round.number,
          open: round.closedAt === null,
          outcome: round.outcome,
          approver: await name(round.approverId),
          designer: await name(round.sentBy),
          brief: round.approverBrief,
          signoff: round.signoff,
          signoffNote: round.signoffNote,
          signoffAt: round.signoffAt?.toISOString() ?? null,
          claude: round.approverClaude,
        }
      : null,
    ready: Boolean(
      round &&
        round.closedAt &&
        round.outcome === "approved" &&
        !round.signoff &&
        course.state === "approved",
    ),
    record,
    claudeConnected: status === "connected",
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor } = await requireCourseAccess(services, request, params.courseId);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  if (intent === "claude") {
    const r = await setMyClaude(services.db, actor, params.courseId, form.get("on") === "1");
    return { ok: r.ok, message: r.message };
  }
  if (intent !== "sign" && intent !== "return") return { ok: false, message: "That is not recognised." };
  const r = await signOff(
    services.db,
    actor,
    params.courseId,
    intent,
    String(form.get("note") ?? ""),
    services.siteName,
  );
  if (r.ok) await processEmailQueue(services, 25).catch((e) => logError("email.queue", e));
  return { ok: r.ok, message: r.message };
}

export default function SignOff({ loaderData, actionData }: Route.ComponentProps) {
  const { course, round, ready, record, mine, roles } = loaderData;
  const busy = useNavigation().state !== "idle";
  const version = round ? `round ${round.number}` : "";
  const lines = (round?.brief ?? "").split("\n").filter(Boolean);
  const reviewed = record.at(-1)?.reviewers.map((r) => r.name) ?? [];
  return (
    <DetailPage narrow>
      <PhoneHead title="Final sign-off" sub={course.title} />
      <div className="k-rolerow">
        <RoleMenu courseId={course.id} current="approver" roles={roles} />
      </div>
      <DetailSummary
        label="The course to sign off"
        mark={<CourseIcon icon={course.icon} courseId={course.id} size={44} />}
        lines={
          <>
            <p className="font-semibold text-lg">
              {course.title}
              {round ? ` · round ${round.number}` : ""}
            </p>
            <p className="text-(--tx2)">
              {round?.designer ? `Designed by ${round.designer}` : ""}
              {reviewed.length ? ` · reviewed by ${reviewed.join(", ")}` : ""}
              {round?.approver ? ` · final approver ${round.approver}` : ""}
            </p>
          </>
        }
      />
      {actionData && (
        <p
          role={actionData.ok ? "status" : "alert"}
          className={`k-note ${actionData.ok ? "k-note-ok" : "k-note-bad"}`}
        >
          {actionData.message}
        </p>
      )}
      <div
        className={`k-note ${ready || round?.signoff === "signed" ? "k-note-ok" : ""}`}
        data-signoff-state=""
      >
        <p className="font-semibold">
          {!round
            ? "This course has not been sent for review yet."
            : round.signoff === "signed"
              ? `Signed off${round.signoffAt ? ` on ${day(round.signoffAt)}` : ""}.`
              : round.signoff === "returned"
                ? `Sent back${round.signoffAt ? ` on ${day(round.signoffAt)}` : ""}.`
                : ready
                  ? mine
                    ? "Ready for your sign-off"
                    : "Ready for the final approver's sign-off"
                  : round.open
                    ? "Still with the reviewers"
                    : "Not ready for sign-off"}
        </p>
        <p className="text-sm">
          {!round
            ? ""
            : round.signoff === "signed"
              ? "Publish is open for the designer. Any later change needs reviewing and signing off again."
              : round.signoff === "returned"
                ? `The note: “${round.signoffNote}”`
                : ready
                  ? "Every reviewer has approved this version and every check has passed."
                  : round.open
                    ? "You are asked to sign it off once every reviewer has approved it. You are emailed when it is ready."
                    : "This version was not approved, so it has gone back to its designer."}
        </p>
      </div>
      <DetailSection id="brief-h" title="Sign-off brief">
        <div className="k-dp-pad" data-approver-brief="">
          {lines.length ? (
            <ul className="list-disc space-y-1 pl-5">
              {lines.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          ) : (
            <p className="text-(--tx2)">The designer has not written a brief yet.</p>
          )}
          <p className="mt-2 text-(--tx2) text-sm">
            From the designer, written for you from the review record.
          </p>
        </div>
      </DetailSection>
      <DetailSection id="look-h" title="What to look at">
        <div className="k-dp-pad flex flex-wrap gap-2">
          <Link className="k-btn k-btn-alt" to={`/admin/courses/${course.id}/review`}>
            See the course
          </Link>
          <Link className="k-btn k-btn-alt" to={`/admin/courses/${course.id}/review?at=overview`}>
            See what changed
          </Link>
          <Link className="k-btn k-btn-alt" to={`/admin/courses/${course.id}/review/report`}>
            See the review record
          </Link>
        </div>
      </DetailSection>
      <DetailSection id="record-h" title="Rounds and verdicts">
        <ol className="k-dp-pad space-y-3" data-record="">
          {record.map((r) => (
            <li key={r.number}>
              <p className="font-semibold">
                Round {r.number}, sent {day(r.sentAt)}:{" "}
                {r.outcome === "approved"
                  ? r.signoff === "signed"
                    ? "approved and signed off"
                    : r.signoff === "returned"
                      ? "approved, sent back at sign-off"
                      : "approved"
                  : r.outcome === "changes"
                    ? "changes asked for"
                    : r.outcome === "withdrawn"
                      ? "taken out of review"
                      : "in review"}
              </p>
              <ul className="pl-5 text-sm">
                {r.reviewers.map((v) => (
                  <li key={v.name}>
                    {v.name}:{" "}
                    {v.decision === "approve"
                      ? "approved"
                      : v.decision === "changes"
                        ? "asked for changes"
                        : "not decided"}
                    {v.note ? ` · “${v.note}”` : ""}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      </DetailSection>
      {mine && ready && (
        <div className="flex flex-wrap justify-end gap-2" data-signoff-actions="">
          <Sure
            label="Send back with a note"
            title="Send it back?"
            confirm="Send back"
            intent="return"
            Form={Form}
          >
            <p>
              Send this version back to the designer with a note? The course becomes a draft again, and they
              see your note.
            </p>
            <label htmlFor="send-back-note" className="font-semibold">
              What needs to change before you sign off?
            </label>
            <textarea
              id="send-back-note"
              name="note"
              required
              maxLength={1000}
              rows={4}
              className="k-field"
            />
          </Sure>
          <Sure
            label={`Sign off ${version}`}
            buttonClass="k-btn k-btn-pri"
            title={`Sign off ${version}?`}
            confirm="Sign off"
            intent="sign"
            Form={Form}
          >
            <p>
              Sign off {course.title}, {version}? Publish opens for the designer, and your sign-off is
              recorded with your name and the time. Any later change needs a new sign-off.
            </p>
          </Sure>
        </div>
      )}
      {mine && round && !round.signoff && (
        <DetailSection
          id="claude-h"
          title={round.claude ? "Your Claude" : "Use your Claude to check before you sign?"}
        >
          <div className="k-dp-pad space-y-2" data-approver-claude="">
            <p>
              {round.claude
                ? "Ask in your Claude app: it reads this version of the course, its brief and the review record. It cannot read any other course."
                : "Ask it anything about the course and how it was reviewed, in your Claude app."}
            </p>
            <p className="text-sm">
              <b>Private to you.</b> What you ask and what it answers stay in your Claude app. Nobody here
              sees them.
            </p>
            {!loaderData.claudeConnected && (
              <p className="text-sm">
                Claude is not connected.{" "}
                <Link className="k-lnk" to="/admin/claude">
                  Connect Claude
                </Link>
              </p>
            )}
            <Form method="post">
              <input type="hidden" name="intent" value="claude" />
              <input type="hidden" name="on" value={round.claude ? "0" : "1"} />
              <button type="submit" className="k-btn k-btn-alt" disabled={busy} aria-pressed={round.claude}>
                {round.claude ? "Turn off" : "Turn on"}
              </button>
            </Form>
          </div>
        </DetailSection>
      )}
    </DetailPage>
  );
}
