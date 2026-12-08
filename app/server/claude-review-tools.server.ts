import { and, desc, eq } from "drizzle-orm";
import { rulesSummary } from "~/config/course-model";
import { anchorLabel, COMMENT_LABELS, QUESTION_LABELS } from "~/config/review-model";
import { cleanLines } from "~/config/review-stage";
import { claudeProposals, reviewRounds } from "~/db/schema";
import type { ClaudePerson } from "~/server/claude.server";
import { briefOf, itemForClaude, itemSummary } from "~/server/claude-course-tools.server";
import { PROPOSAL_HOURS, proposalPath, type ToolResult } from "~/server/claude-tools.server";
import { getCourse } from "~/server/courses.server";
import type { Database } from "~/server/db";
import {
  claudeReviews,
  claudeRound,
  type ReviewTextPayload,
  storeReviewDraft,
} from "~/server/review-stage.server";
import { listComments, reviewersOf, rounds } from "~/server/reviews.server";

/**
 * Claude's tools for reviewing (decision 0075). A reviewer's or final approver's own Claude reads only the reviews
 * they have turned it on for, the version as it was sent, and writes nothing but drafts of the reviewer's own
 * comments, which the reviewer keeps or discards. A designer's Claude prepares a round's summary and the final
 * approver's brief as changes the designer checks and saves on the site. What anyone talks to their Claude about
 * never reaches the site: these tools take structured work only.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_YOURS: ToolResult = {
  ok: false,
  text: "That isn't a review this person has turned Claude on for. Use list_my_reviews to see the ones you may read; the person turns Claude on for a review on its page.",
};
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const can = (person: ClaudePerson, p: "courses.review" | "courses.manage") =>
  person.access.permissions.includes(p);
const REFUSED: ToolResult = {
  ok: false,
  text: "Your user type doesn't allow this, so Claude can't do it for you either.",
};

export async function listMyReviewsTool(db: Database, person: ClaudePerson): Promise<ToolResult> {
  if (!can(person, "courses.review")) return REFUSED;
  const list = await claudeReviews(db, person.id);
  return {
    ok: true,
    text: list.length
      ? `${plural(list.length, "review")} you may read.`
      : "No reviews yet: the person turns Claude on for a review on the review's own page.",
    data: list.map((r) => ({ courseId: r.courseId, title: r.title, as: r.as })),
  };
}

export async function readReviewCourseTool(
  db: Database,
  person: ClaudePerson,
  courseId: string,
): Promise<ToolResult> {
  if (!can(person, "courses.review")) return REFUSED;
  const r = await claudeRound(db, person.id, courseId);
  if (!r) return NOT_YOURS;
  const doc = r.content;
  const all = await rounds(db, courseId);
  const record =
    r.as === "final approver"
      ? await Promise.all(
          [...all].reverse().map(async (x) => ({
            round: x.number,
            outcome: x.outcome ?? "in review",
            reviewers: (await reviewersOf(db, x.id)).map((v) => ({
              name: v.name,
              decision: v.decision ?? "not decided",
              note: x.closedAt ? v.note : "",
            })),
          })),
        )
      : undefined;
  return {
    ok: true,
    text: `Round ${r.round.number} of "${doc.details.title}", as it was sent for review. You are helping its ${r.as}.`,
    data: {
      courseId,
      round: r.round.number,
      as: r.as,
      dueAt: r.round.dueAt.toISOString(),
      briefFromDesigner: r.round.note,
      ...(r.as === "final approver" ? { briefForApprover: r.round.approverBrief, record } : {}),
      brief: briefOf(doc),
      rules: rulesSummary(doc),
      outline: doc.modules.map((m) => ({
        id: m.id,
        title: m.title,
        items: m.items.map((i) => ({ id: i.id, kind: i.kind, title: i.title, summary: itemSummary(i) })),
      })),
      labels: { comment: COMMENT_LABELS, question: QUESTION_LABELS },
    },
  };
}

export async function readReviewItemTool(
  db: Database,
  person: ClaudePerson,
  courseId: string,
  itemId: string,
  from?: number,
): Promise<ToolResult> {
  if (!can(person, "courses.review")) return REFUSED;
  const r = await claudeRound(db, person.id, courseId);
  if (!r) return NOT_YOURS;
  const item = r.content.modules.flatMap((m) => m.items).find((i) => i.id === itemId);
  if (!item)
    return { ok: false, text: "No item of the version under review has that id. Use read_review_course." };
  return itemForClaude(db, item, from);
}

/**
 * Every comment on a review, so a reviewer's Claude can say when a point is already made, and a designer's Claude
 * can summarise a round. A reviewer's Claude reads only the reviews they turned it on for; a designer's, any course
 * they build.
 */
export async function readReviewCommentsTool(
  db: Database,
  person: ClaudePerson,
  courseId: string,
): Promise<ToolResult> {
  let doc = null;
  if (can(person, "courses.manage") && UUID.test(courseId))
    doc = (await getCourse(db, courseId))?.doc ?? null;
  if (!doc && can(person, "courses.review"))
    doc = (await claudeRound(db, person.id, courseId))?.content ?? null;
  if (!doc) return can(person, "courses.review") ? NOT_YOURS : REFUSED;
  const comments = await listComments(db, courseId);
  return {
    ok: true,
    text: `${plural(comments.length, "comment")} on this course, round by round.`,
    data: comments.map((c) => ({
      n: c.n,
      round: c.round,
      by: c.author,
      where: anchorLabel(c.anchor, doc),
      label: c.label,
      mustFix: c.severity === "must",
      text: c.text,
      done: c.resolved,
      replies: c.replies.map((x) => ({ by: x.author, text: x.text })),
    })),
  };
}

export async function draftReviewCommentTool(
  db: Database,
  person: ClaudePerson,
  input: {
    courseId: string;
    itemId?: string;
    blockId?: string;
    on?: "item" | "details" | "rules";
    text: string;
    label?: string;
    mustFix?: boolean;
  },
  baseURL: string,
): Promise<ToolResult> {
  if (!can(person, "courses.review")) return REFUSED;
  const anchor =
    input.on === "details" || input.on === "rules"
      ? { kind: input.on }
      : { kind: "item", itemId: input.itemId ?? "", blockId: input.blockId ?? "", quote: "" };
  const r = await storeReviewDraft(db, person.id, input.courseId, {
    anchor,
    text: input.text,
    label: input.label,
    mustFix: input.mustFix,
  });
  if (!r.ok) return { ok: false, text: r.message };
  const link = `${baseURL}/admin/courses/${input.courseId}/review?at=overview&panel=claude`;
  return {
    ok: true,
    text: `Drafted for the reviewer to keep or discard; nothing is in the review until they keep it. They see it under Claude on the review: ${link}`,
    data: { keepOrDiscard: link },
    stored: { what: "A draft review comment", courseId: input.courseId, draftId: r.id },
  };
}

async function propose(db: Database, person: ClaudePerson, kind: string, title: string, payload: unknown) {
  const [row] = await db
    .insert(claudeProposals)
    .values({
      userId: person.id,
      kind,
      title,
      payload,
      expiresAt: new Date(Date.now() + PROPOSAL_HOURS * 60 * 60 * 1000),
    })
    .returning({ id: claudeProposals.id });
  return row?.id as string;
}

/**
 * Prepares the designer's summary of a round, or the final approver's brief, for the designer to check and save on
 * the site. A summary needs the designer to have turned Claude's summary on for the round.
 */
export async function prepareReviewTextTool(
  db: Database,
  person: ClaudePerson,
  baseURL: string,
  kind: "review-summary" | "approver-brief",
  courseId: string,
  linesIn: unknown,
): Promise<ToolResult> {
  if (!can(person, "courses.manage")) return REFUSED;
  if (!UUID.test(courseId)) return { ok: false, text: "That isn't a course on this site." };
  const course = await getCourse(db, courseId);
  if (!course) return { ok: false, text: "That isn't a course on this site." };
  const [round] = await db
    .select()
    .from(reviewRounds)
    .where(eq(reviewRounds.courseId, courseId))
    .orderBy(desc(reviewRounds.number))
    .limit(1);
  if (!round) return { ok: false, text: "This course has not been sent for review yet." };
  if (kind === "review-summary" && !round.summaryOn)
    return {
      ok: false,
      text: `Claude's summary of round ${round.number} is off. The person turns it on in the course builder's Review stage.`,
    };
  if (kind === "approver-brief" && round.signoff)
    return { ok: false, text: "The final approver has already given their verdict on this version." };
  const lines = cleanLines(linesIn);
  if (lines.length === 0) return { ok: false, text: "Give the lines: at most 12, each a sentence or two." };
  const title =
    kind === "review-summary"
      ? `Summary of round ${round.number} of ${course.title}`
      : `Brief for the final approver of ${course.title}`;
  const payload: ReviewTextPayload = {
    courseId,
    courseTitle: course.title,
    roundId: round.id,
    round: round.number,
    lines,
  };
  const id = await propose(db, person, kind, title, payload);
  return {
    ok: true,
    text: `Prepared, not yet saved: ${title}. Nothing has changed. Check and save it on the site: ${baseURL}${proposalPath(id)}`,
    data: { checkAndSave: `${baseURL}${proposalPath(id)}`, lines },
    stored: { what: title, courseId, proposalId: id },
  };
}
