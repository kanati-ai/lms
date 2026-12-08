import { and, eq, inArray, sql } from "drizzle-orm";
import type { Course } from "~/config/course-model";
import { anchorLabel, anchorSpot } from "~/config/review-model";
import { reviewerStanding } from "~/config/review-stage";
import { reviewChecks, reviewLeft, reviewReviewers, user } from "~/db/schema";
import type { Database } from "~/server/db";
import { byName } from "~/server/people-store.server";
import { heldQuestions } from "~/server/review-stage.server";
import { listComments, rounds } from "~/server/reviews.server";

/**
 * Reviewers' feedback on a course, round by round, as the designer works through it (decision 0075): every comment
 * as a conversation with its replies, whether it is done, and the designer's questions still waiting to send. Read
 * by the Review stage and by the Design screen's Feedback tab, so both show the same thing; it only reads.
 */

export type FeedbackReply = { id: string; author: string; mine: boolean; text: string; held: boolean };
export type FeedbackThread = {
  id: string;
  n: number;
  round: number | null;
  /** Where it is, in words: "Module 3 · Rescue plan template". */
  where: string;
  itemId: string | null;
  /** The block it is on, where it is on one ("" otherwise): Go to it selects it. */
  blockId: string;
  author: string;
  authorId: string;
  text: string;
  mustFix: boolean;
  label: string;
  done: boolean;
  /** Marked done because the designer changed the place it is about. */
  doneByChange: boolean;
  replies: FeedbackReply[];
  /** Questions to its writer the designer has not sent yet. */
  waiting: number;
};
export type FeedbackReviewer = {
  id: string;
  name: string;
  decision: string | null;
  /** Their note, once the round has closed (or to the reviewer themselves). */
  note: string;
  takenOverFrom: string;
  remindedAt: string | null;
  standing: ReturnType<typeof reviewerStanding>;
  checked: number;
  /** The items in the round, for "n of m pages checked". */
  pages: number;
  threads: FeedbackThread[];
};

export async function reviewFeedback(db: Database, courseId: string, viewerId: string, doc: Course) {
  const [all, comments, held] = await Promise.all([
    rounds(db, courseId),
    listComments(db, courseId, viewerId),
    heldQuestions(db, courseId, viewerId),
  ]);
  const thread = (c: (typeof comments)[number]): FeedbackThread => ({
    id: c.id,
    n: c.n,
    round: c.round,
    where: anchorLabel(c.anchor, doc),
    itemId: "itemId" in c.anchor ? c.anchor.itemId : null,
    blockId: anchorSpot(c.anchor).blockId,
    author: c.author,
    authorId: c.authorId,
    text: c.text,
    mustFix: c.severity === "must",
    label: c.label,
    done: c.resolved,
    doneByChange: c.resolvedHow === "changed",
    replies: c.replies.map((r) => ({
      id: r.id,
      author: r.author,
      mine: r.authorId === viewerId,
      text: r.text,
      held: r.held,
    })),
    waiting: held.filter((q) => q.commentId === c.id).length,
  });
  const threads = comments.map(thread);
  const latest = all[0] ?? null;
  let reviewers: FeedbackReviewer[] = [];
  let left: { id: string; name: string; leftAt: string; replacedBy: string; comments: number }[] = [];
  if (latest) {
    const rows = await db
      .select({
        id: reviewReviewers.userId,
        name: user.name,
        decision: reviewReviewers.decision,
        note: reviewReviewers.note,
        handedFrom: reviewReviewers.handedFrom,
        remindedAt: reviewReviewers.remindedAt,
      })
      .from(reviewReviewers)
      .leftJoin(user, eq(user.id, reviewReviewers.userId))
      .where(eq(reviewReviewers.roundId, latest.id));
    byName(rows, (r) => r.name);
    const ticks = await db
      .select({ userId: reviewChecks.userId, n: sql<number>`count(*)::int` })
      .from(reviewChecks)
      .where(eq(reviewChecks.roundId, latest.id))
      .groupBy(reviewChecks.userId);
    const gone = await db
      .select({
        id: reviewLeft.userId,
        name: user.name,
        leftAt: reviewLeft.leftAt,
        replacedBy: reviewLeft.replacedBy,
      })
      .from(reviewLeft)
      .leftJoin(user, eq(user.id, reviewLeft.userId))
      .where(eq(reviewLeft.roundId, latest.id));
    const ids = [
      ...new Set([...rows.map((r) => r.handedFrom), ...gone.map((g) => g.replacedBy)].filter(Boolean)),
    ];
    const names = new Map(
      ids.length
        ? (
            await db
              .select({ id: user.id, name: user.name })
              .from(user)
              .where(and(inArray(user.id, ids as string[])))
          ).map((u) => [u.id, u.name])
        : [],
    );
    const content = latest.content as Course;
    const pages = (content.modules ?? []).reduce((n, m) => n + (m.items?.length ?? 0), 0);
    const inRound = threads.filter((t) => t.round === latest.number);
    reviewers = rows.map((r) => {
      const checked = ticks.find((t) => t.userId === r.id)?.n ?? 0;
      return {
        id: r.id,
        name: r.name ?? "Someone",
        decision: r.decision,
        note: latest.closedAt || r.id === viewerId ? r.note : "",
        takenOverFrom: r.handedFrom ? (names.get(r.handedFrom) ?? "a reviewer no longer on the site") : "",
        remindedAt: r.remindedAt?.toISOString() ?? null,
        standing: reviewerStanding({
          decision: r.decision,
          checked,
          pages,
          comments: inRound.filter((t) => t.authorId === r.id).length,
        }),
        checked,
        pages,
        // A reviewer's threads include those of the one they took over from: theirs to pick up.
        threads: inRound.filter((t) => t.authorId === r.id || (r.handedFrom && t.authorId === r.handedFrom)),
      };
    });
    left = gone.map((g) => ({
      id: g.id,
      name: g.name ?? "Someone",
      leftAt: g.leftAt.toISOString(),
      replacedBy: g.replacedBy ? (names.get(g.replacedBy) ?? "someone else") : "",
      comments: inRound.filter((t) => t.authorId === g.id).length,
    }));
  }
  const questions = [...new Set(held.map((q) => q.reviewerId))].map((reviewerId) => ({
    reviewerId,
    name: threads.find((t) => t.authorId === reviewerId)?.author ?? "the reviewer",
    count: held.filter((q) => q.reviewerId === reviewerId).length,
  }));
  return {
    rounds: [...all].reverse().map((r) => {
      const mine = threads.filter((t) => t.round === r.number);
      return {
        number: r.number,
        sentAt: r.sentAt.toISOString(),
        dueAt: r.dueAt.toISOString(),
        open: r.closedAt === null,
        outcome: r.outcome,
        signoff: r.signoff,
        comments: mine.length,
        done: mine.filter((t) => t.done).length,
      };
    }),
    latest: latest
      ? {
          id: latest.id,
          number: latest.number,
          open: latest.closedAt === null,
          outcome: latest.outcome,
          sentAt: latest.sentAt.toISOString(),
          dueAt: latest.dueAt.toISOString(),
          note: latest.note,
          approverId: latest.approverId,
          approverBrief: latest.approverBrief,
          signoff: latest.signoff,
          signoffNote: latest.signoffNote,
          signoffAt: latest.signoffAt?.toISOString() ?? null,
          summaryOn: latest.summaryOn,
          summary: latest.summary,
        }
      : null,
    reviewers,
    left,
    threads,
    questions,
  };
}
export type ReviewFeedback = Awaited<ReturnType<typeof reviewFeedback>>;
