import { data } from "react-router";
import { anchorLabel } from "~/config/review-model";
import { requireCourseAccess } from "~/server/admin.server";
import { getCourse } from "~/server/courses.server";
import { courseAttachments } from "~/server/review-tools.server";
import { listComments, reviewersOf, roundContent, rounds } from "~/server/reviews.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/course-review-report-file";

/** A review round's comments as a structured file, for an AI assistant to use when producing the next draft. */
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  await requireCourseAccess(services, request, params.courseId);
  const course = await getCourse(services.db, params.courseId);
  if (!course) throw data("That course could not be found.", { status: 404 });
  const all = await rounds(services.db, course.id);
  const wanted = Number(new URL(request.url).searchParams.get("round") ?? all[0]?.number ?? 0);
  const round = all.find((r) => r.number === wanted);
  if (!round) throw data("That review round could not be found.", { status: 404 });
  const doc = roundContent(round);
  const comments = (await listComments(services.db, course.id)).filter((c) => c.round === round.number);
  const { references } = await courseAttachments(services.db, course.id);
  const body = {
    course: { id: course.id, title: course.title },
    round: round.number,
    sentAt: round.sentAt.toISOString(),
    outcome: round.outcome,
    sources: round.sources,
    comments: comments.map((c) => ({
      number: c.n,
      where: anchorLabel(c.anchor, doc),
      anchor: c.anchor,
      comment: c.text,
      by: c.author,
      status: c.resolved ? "resolved" : "open",
      hasImage: Boolean(c.imageKey),
      replies: c.replies.map((r) => ({ by: r.author, text: r.text })),
      // The reviewer's tools (decision 0057).
      mustFix: c.severity === "must",
      label: c.label || null,
      suggestedWording: c.suggestion,
      suggestionAccepted: c.accepted,
      attached: c.attachments.map((a) => ({ kind: a.kind, name: a.name, ...(a.url ? { url: a.url } : {}) })),
    })),
    // Each reviewer's decision and note, once the round has closed.
    decisions: round.closedAt
      ? (await reviewersOf(services.db, round.id)).map((r) => ({
          reviewer: r.name,
          decision: r.decision,
          note: r.note,
        }))
      : [],
    references: references
      .filter((r) => r.roundId === round.id)
      .map((r) => ({ kind: r.kind, name: r.name, ...(r.url ? { url: r.url } : {}) })),
  };
  return new Response(JSON.stringify(body, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="review-round-${round.number}.json"`,
      "Cache-Control": "private, no-store",
    },
  });
}
