import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { type Course, courseSchema } from "~/config/course-model";
import type { CustomType, Permission } from "~/config/permissions";
import { type Anchor, anchorLabel, anchorSchema, changedParts, isLabel } from "~/config/review-model";
import { APPROVER_BRIEF_CHARS, actedOn, cleanLines, questionsInWords } from "~/config/review-stage";
import { type Actor, loadSettings } from "~/config/store.server";
import {
  auditEvents,
  courses,
  reviewChecks,
  reviewComments,
  reviewDrafts,
  reviewLeft,
  reviewReviewers,
  reviewRounds,
  user,
} from "~/db/schema";
import { settleArrival } from "~/server/claude-arrivals.server";
import { changeState } from "~/server/courses.server";
import type { Database } from "~/server/db";
import {
  addComment,
  closeIfDecided,
  latestRound,
  openRound,
  possibleReviewers,
  queueReviewEmail,
  tellVerdict,
} from "~/server/reviews.server";

/**
 * The Review stage's actions (decision 0075, docs/features/course-builder.md, "Review"): what the designer does to a
 * round's reviewers (remind, replace, withdraw), the final approver and their brief, the designer's questions sent in
 * one go, the final sign-off, and the comments a reviewer's own Claude drafts for them. Every action checks, here on
 * the server, who is asking and what they may do; the screens only draw what these allow.
 */

type Result<T = object> = ({ ok: true; message: string } & T) | { ok: false; message: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_ALLOWED: Result = { ok: false, message: "Your user type does not allow this." };

async function audit(db: Database, actor: Actor, action: string, courseId: string, details: object) {
  const [c] = await db
    .select({ title: courses.title })
    .from(courses)
    .where(eq(courses.id, courseId))
    .limit(1);
  await db.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: actor.kind,
    action,
    target: c?.title ?? "Course",
    details: { courseId, ...details },
  });
}

async function titleOf(db: Database, courseId: string) {
  const [c] = await db
    .select({ title: courses.title })
    .from(courses)
    .where(eq(courses.id, courseId))
    .limit(1);
  return c?.title ?? "Course";
}

export async function nameOf(db: Database, userId: string | null) {
  if (!userId) return "";
  const [u] = await db.select({ name: user.name }).from(user).where(eq(user.id, userId)).limit(1);
  return u?.name ?? "";
}

/** One reviewer's own row in a round: who they took over from, and whether their Claude is on for it. */
export async function reviewerRow(db: Database, roundId: string, userId: string) {
  return db
    .select({ handedFrom: reviewReviewers.handedFrom, claude: reviewReviewers.claude })
    .from(reviewReviewers)
    .where(and(eq(reviewReviewers.roundId, roundId), eq(reviewReviewers.userId, userId)))
    .limit(1);
}

const builds = (permissions: readonly Permission[]) => permissions.includes("courses.manage");

// ---- The designer and the round's reviewers ----

/** Reminds one reviewer of the open round that it is waiting for them (the email "Review reminder"). */
export async function remindReviewer(
  db: Database,
  actor: Actor,
  permissions: readonly Permission[],
  courseId: string,
  userId: string,
  siteName?: string,
): Promise<Result> {
  if (!builds(permissions)) return NOT_ALLOWED;
  const round = await openRound(db, courseId);
  if (!round) return { ok: false, message: "This course is not in review." };
  const r = round.reviewers.find((x) => x.userId === userId);
  if (!r) return { ok: false, message: "That person is not a reviewer in this round." };
  if (r.decision) return { ok: false, message: `${r.name ?? "They"} has already finished.` };
  const sent = await queueReviewEmail(
    db,
    "reviewReminder",
    userId,
    round.id,
    {
      courseId,
      course: await titleOf(db, courseId),
      round: String(round.number),
      reviewBy: round.dueAt.toISOString(),
      sender: (await nameOf(db, actor.id)) || "The designer",
    },
    siteName,
    actor.id,
  );
  await db
    .update(reviewReviewers)
    .set({ remindedAt: new Date() })
    .where(and(eq(reviewReviewers.roundId, round.id), eq(reviewReviewers.userId, userId)));
  await audit(db, actor, "review.remind", courseId, { round: round.number, reviewer: r.name });
  return {
    ok: true,
    message: sent
      ? `${r.name} has been sent a reminder.`
      : "Review reminders are switched off in Notifications, so remind them yourself.",
  };
}

/**
 * Takes a reviewer off the open round (Withdraw): their request is undone and they are told it is no longer needed.
 * Their comments stay with the course. A round keeps at least one reviewer; if everyone left has decided, the round
 * closes as it would have.
 */
export async function withdrawReviewer(
  db: Database,
  actor: Actor,
  permissions: readonly Permission[],
  courseId: string,
  userId: string,
  siteName?: string,
): Promise<Result> {
  if (!builds(permissions)) return NOT_ALLOWED;
  const round = await openRound(db, courseId);
  if (!round) return { ok: false, message: "This course is not in review." };
  const r = round.reviewers.find((x) => x.userId === userId);
  if (!r) return { ok: false, message: "That person is not a reviewer in this round." };
  if (round.reviewers.length === 1)
    return {
      ok: false,
      message: "A round needs at least one reviewer. Replace them, or take the course out of review.",
    };
  await takeOff(db, round.id, userId, null);
  await audit(db, actor, "review.withdraw-reviewer", courseId, { round: round.number, reviewer: r.name });
  await tellWithdrawn(db, actor, courseId, round, userId, siteName);
  const closed = await closeIfDecided(db, actor, courseId, siteName);
  return {
    ok: true,
    message: `${r.name}'s review is withdrawn. Their comments so far are kept.${
      closed
        ? closed.outcome === "approved"
          ? " Everyone left had approved, so the round has closed."
          : " Everyone left had decided, so the round has closed and the course is back in draft."
        : ""
    }`,
  };
}

/**
 * Passes a reviewer's part of the open round to someone else (Replace): the new reviewer picks up what was already
 * given, the comments made so far (which are the course's) and the pages already ticked off, and is asked to review;
 * the one replaced is told it is no longer needed.
 */
export async function replaceReviewer(
  db: Database,
  actor: Actor,
  permissions: readonly Permission[],
  custom: readonly CustomType[],
  courseId: string,
  fromId: string,
  toId: string,
  siteName?: string,
): Promise<Result> {
  if (!builds(permissions)) return NOT_ALLOWED;
  const round = await openRound(db, courseId);
  if (!round) return { ok: false, message: "This course is not in review." };
  const from = round.reviewers.find((x) => x.userId === fromId);
  if (!from) return { ok: false, message: "That person is not a reviewer in this round." };
  if (round.reviewers.some((x) => x.userId === toId))
    return { ok: false, message: "They are already a reviewer in this round." };
  const to = (await possibleReviewers(db, custom)).find((p) => p.id === toId);
  if (!to) return { ok: false, message: "Choose someone whose user type can review courses." };
  // The pages the reviewer ticked off go to the one who takes over, so they pick up where things were left.
  const ticks = await db
    .select({ itemId: reviewChecks.itemId })
    .from(reviewChecks)
    .where(and(eq(reviewChecks.roundId, round.id), eq(reviewChecks.userId, fromId)));
  await takeOff(db, round.id, fromId, toId);
  await db.insert(reviewReviewers).values({ roundId: round.id, userId: toId, handedFrom: fromId });
  if (ticks.length)
    await db
      .insert(reviewChecks)
      .values(ticks.map((t) => ({ roundId: round.id, userId: toId, itemId: t.itemId })))
      .onConflictDoNothing();
  await audit(db, actor, "review.replace-reviewer", courseId, {
    round: round.number,
    reviewer: from.name,
    replacedBy: to.name,
  });
  const title = await titleOf(db, courseId);
  const sender = (await nameOf(db, actor.id)) || "The designer";
  await queueReviewEmail(
    db,
    "reviewRequest",
    toId,
    round.id,
    {
      courseId,
      course: title,
      round: String(round.number),
      reviewBy: round.dueAt.toISOString(),
      note: `You take over from ${from.name ?? "another reviewer"}: their comments so far are with the course.${
        round.note ? `\n\n${round.note}` : ""
      }`,
      sender,
    },
    siteName,
    actor.id,
  );
  await tellWithdrawn(db, actor, courseId, round, fromId, siteName);
  return {
    ok: true,
    message: `${to.name} takes over from ${from.name}, with their comments so far, and has been asked to review.`,
  };
}

async function takeOff(db: Database, roundId: string, userId: string, replacedBy: string | null) {
  await db
    .delete(reviewReviewers)
    .where(and(eq(reviewReviewers.roundId, roundId), eq(reviewReviewers.userId, userId)));
  await db
    .delete(reviewChecks)
    .where(and(eq(reviewChecks.roundId, roundId), eq(reviewChecks.userId, userId)));
  // Drafts from their Claude for this round go with them: they were never shared.
  await db
    .delete(reviewDrafts)
    .where(and(eq(reviewDrafts.roundId, roundId), eq(reviewDrafts.authorId, userId)));
  await db
    .insert(reviewLeft)
    .values({ roundId, userId, replacedBy })
    .onConflictDoUpdate({
      target: [reviewLeft.roundId, reviewLeft.userId],
      set: { replacedBy, leftAt: new Date() },
    });
}

async function tellWithdrawn(
  db: Database,
  actor: Actor,
  courseId: string,
  round: { id: string; number: number },
  userId: string,
  siteName?: string,
) {
  await queueReviewEmail(
    db,
    "reviewWithdrawn",
    userId,
    round.id,
    {
      courseId,
      course: await titleOf(db, courseId),
      round: String(round.number),
      sender: (await nameOf(db, actor.id)) || "The designer",
    },
    siteName,
    actor.id,
  );
}

// ---- The final approver ----

/**
 * The round the final approver acts on: the latest, while it is open, or approved and not yet signed off or sent
 * back. Null when there is none.
 */
async function signoffRound(db: Database, courseId: string) {
  const round = await latestRound(db, courseId);
  if (!round) return null;
  if (round.closedAt && round.outcome !== "approved") return null;
  if (round.signoff) return null;
  return round;
}

/** Names (or changes) the final approver of the latest round, until they have given their verdict. */
export async function setApprover(
  db: Database,
  actor: Actor,
  permissions: readonly Permission[],
  custom: readonly CustomType[],
  courseId: string,
  approverId: string,
  siteName?: string,
): Promise<Result> {
  if (!builds(permissions)) return NOT_ALLOWED;
  const round = await signoffRound(db, courseId);
  if (!round) return { ok: false, message: "There is no round waiting for a final approver." };
  const who = (await possibleReviewers(db, custom)).find((p) => p.id === approverId);
  if (!who)
    return { ok: false, message: "The final approver must be someone whose user type can review courses." };
  if (round.approverId === approverId) return { ok: true, message: "No changes." };
  await db
    .update(reviewRounds)
    .set({ approverId, approverClaude: false })
    .where(eq(reviewRounds.id, round.id));
  await audit(db, actor, "review.approver", courseId, { round: round.number, approver: who.name });
  // Named once the reviewers have all approved: they are asked at once.
  if (round.closedAt && round.outcome === "approved")
    await queueReviewEmail(
      db,
      "reviewSignoff",
      approverId,
      round.id,
      {
        courseId,
        course: await titleOf(db, courseId),
        round: String(round.number),
        sender: (await nameOf(db, actor.id)) || "The designer",
      },
      siteName,
      actor.id,
    );
  return { ok: true, message: `${who.name} is the final approver.` };
}

/** Saves the brief the final approver reads on their page. */
export async function saveApproverBrief(
  db: Database,
  actor: Actor,
  permissions: readonly Permission[],
  courseId: string,
  text: string,
): Promise<Result> {
  if (!builds(permissions)) return NOT_ALLOWED;
  const round = await signoffRound(db, courseId);
  if (!round) return { ok: false, message: "There is no round waiting for a final approver." };
  const brief = text.replace(/\r\n?/g, "\n").trim();
  if (brief.length > APPROVER_BRIEF_CHARS)
    return {
      ok: false,
      message: `Keep the brief under ${APPROVER_BRIEF_CHARS.toLocaleString("en-GB")} characters.`,
    };
  await db.update(reviewRounds).set({ approverBrief: brief }).where(eq(reviewRounds.id, round.id));
  await audit(db, actor, "review.approver-brief", courseId, { round: round.number });
  return { ok: true, message: "The brief for the final approver is saved." };
}

/**
 * The final approver's verdict on the latest round, once every reviewer has approved: sign it off, which opens
 * Publish, or send it back with a note, which returns the course to its designer as a draft. Only the approver named
 * for the round gives it, and only once.
 */
export async function signOff(
  db: Database,
  actor: Actor,
  courseId: string,
  verdict: "sign" | "return",
  note: string,
  siteName?: string,
): Promise<Result> {
  const round = await latestRound(db, courseId);
  if (!round || !actor.id || round.approverId !== actor.id)
    return { ok: false, message: "Only this course's final approver signs it off." };
  if (round.signoff) return { ok: false, message: "You have already given your verdict on this version." };
  if (!round.closedAt || round.outcome !== "approved")
    return { ok: false, message: "This version can be signed off once every reviewer has approved it." };
  const [c] = await db
    .select({ state: courses.state, title: courses.title })
    .from(courses)
    .where(eq(courses.id, courseId))
    .limit(1);
  if (c?.state !== "approved")
    return { ok: false, message: "This version has changed since the reviewers approved it." };
  const words = note.replace(/\r\n?/g, "\n").trim().slice(0, 1_000);
  if (verdict === "return" && !words)
    return { ok: false, message: "Enter what needs to change before sign-off." };
  await db
    .update(reviewRounds)
    .set({ signoff: verdict === "sign" ? "signed" : "returned", signoffNote: words, signoffAt: new Date() })
    .where(and(eq(reviewRounds.id, round.id), isNull(reviewRounds.signoff)));
  if (verdict === "return")
    await changeState(db, actor, ["courses.review", "courses.manage"], courseId, "return");
  await audit(db, actor, verdict === "sign" ? "review.signoff" : "review.send-back", courseId, {
    round: round.number,
    note: words,
  });
  await tellVerdict(db, round, courseId, c.title, {
    reviewerId: actor.id,
    verdict: verdict === "sign" ? "signed it off, so it can be published" : "sent it back with a note",
    note: words,
    siteName,
  });
  return {
    ok: true,
    message:
      verdict === "sign"
        ? "Signed off. The designer can publish this version."
        : "Sent back. The course is a draft again, with your note for the designer.",
  };
}

// ---- The designer's questions, sent in one go ----

/** The designer's questions still held back, by the reviewer each is for. */
export async function heldQuestions(db: Database, courseId: string, designerId: string) {
  if (!UUID.test(courseId)) return [];
  const rows = await db
    .select({ id: reviewComments.id, text: reviewComments.text, parentId: reviewComments.parentId })
    .from(reviewComments)
    .where(
      and(
        eq(reviewComments.courseId, courseId),
        eq(reviewComments.held, true),
        eq(reviewComments.authorId, designerId),
      ),
    );
  const parents = rows.length
    ? await db
        .select({
          id: reviewComments.id,
          n: reviewComments.number,
          authorId: reviewComments.authorId,
          anchor: reviewComments.anchor,
        })
        .from(reviewComments)
        .where(
          inArray(
            reviewComments.id,
            rows.map((r) => r.parentId ?? ""),
          ),
        )
    : [];
  return rows.flatMap((r) => {
    const p = parents.find((x) => x.id === r.parentId);
    return p
      ? [
          {
            id: r.id,
            text: r.text,
            commentId: p.id,
            n: p.n ?? 0,
            reviewerId: p.authorId,
            anchor: p.anchor as Anchor,
          },
        ]
      : [];
  });
}

/** Sends a reviewer every question the designer has held for them, in one email, and shows them on the comments. */
export async function sendQuestions(
  db: Database,
  actor: Actor,
  permissions: readonly Permission[],
  courseId: string,
  reviewerId: string,
  doc: Course,
  siteName?: string,
): Promise<Result> {
  if (!builds(permissions) || !actor.id) return NOT_ALLOWED;
  const mine = (await heldQuestions(db, courseId, actor.id)).filter((q) => q.reviewerId === reviewerId);
  if (mine.length === 0) return { ok: false, message: "There are no questions waiting for this reviewer." };
  await db
    .update(reviewComments)
    .set({ held: false })
    .where(
      inArray(
        reviewComments.id,
        mine.map((q) => q.id),
      ),
    );
  const name = await nameOf(db, reviewerId);
  const sent = await queueReviewEmail(
    db,
    "reviewQuestions",
    reviewerId,
    null,
    {
      courseId,
      course: await titleOf(db, courseId),
      sender: (await nameOf(db, actor.id)) || "The designer",
      // The first comment asked about, so the email and the notification open the review at it.
      commentId: mine[0]?.commentId ?? "",
      questionList: questionsInWords(
        mine.map((q) => ({ n: q.n, where: anchorLabel(q.anchor, doc), text: q.text.slice(0, 1_000) })),
      ),
    },
    siteName,
    actor.id,
  );
  await audit(db, actor, "review.send-questions", courseId, { reviewer: name, questions: mine.length });
  return {
    ok: true,
    message: `${mine.length === 1 ? "Your question has" : `Your ${mine.length} questions have`} been sent to ${name || "the reviewer"}${
      sent ? "" : ". Emails with questions are switched off, so they see them when they next open the review"
    }.`,
  };
}

// ---- What the designer's changes answer ----

/**
 * Marks done the open comments of closed rounds that a designer's save has acted on (decision 0075): the place each
 * is about changed. Comments of the round still open are left, as the course is locked while it is reviewed.
 */
export async function markActedOn(
  db: Database,
  actor: Actor,
  courseId: string,
  before: Course,
  after: Course,
): Promise<number> {
  const changed = changedParts(before, after);
  if (changed.ids.size === 0 && !changed.details && !changed.rules) return 0;
  const open = await db
    .select({ id: reviewComments.id, anchor: reviewComments.anchor, n: reviewComments.number })
    .from(reviewComments)
    .innerJoin(reviewRounds, eq(reviewRounds.id, reviewComments.roundId))
    .where(
      and(
        eq(reviewComments.courseId, courseId),
        isNull(reviewComments.parentId),
        isNull(reviewComments.resolvedAt),
        sql`${reviewRounds.closedAt} is not null`,
      ),
    );
  const blocksOf = (itemId: string) => {
    const it = after.modules.flatMap((m) => m.items).find((i) => i.id === itemId);
    return it?.kind === "page" ? it.blocks.map((b) => b.id) : [];
  };
  const done = open.filter((c) => {
    const a = anchorSchema.safeParse(c.anchor);
    return a.success && actedOn(a.data, changed, blocksOf);
  });
  if (done.length === 0) return 0;
  await db
    .update(reviewComments)
    .set({ resolvedAt: new Date(), resolvedBy: actor.id, resolvedHow: "changed" })
    .where(
      inArray(
        reviewComments.id,
        done.map((c) => c.id),
      ),
    );
  await audit(db, actor, "review.done-by-change", courseId, { comments: done.map((c) => c.n) });
  return done.length;
}

// ---- Claude, turned on for one review ----

/** Turns the designer's Claude summary of the latest round on or off. */
export async function setSummaryOn(
  db: Database,
  actor: Actor,
  permissions: readonly Permission[],
  courseId: string,
  on: boolean,
): Promise<Result> {
  if (!builds(permissions)) return NOT_ALLOWED;
  const round = await latestRound(db, courseId);
  if (!round) return { ok: false, message: "This course has not been sent for review yet." };
  await db.update(reviewRounds).set({ summaryOn: on }).where(eq(reviewRounds.id, round.id));
  await audit(db, actor, on ? "review.summary-on" : "review.summary-off", courseId, { round: round.number });
  return {
    ok: true,
    message: on
      ? `Claude's summary of round ${round.number} is on. Ask your Claude for it.`
      : "Claude's summary is off.",
  };
}

/**
 * Turns a reviewer's own Claude on or off for the review they are on, or the final approver's for their sign-off.
 * While it is off, their Claude cannot read this course at all.
 */
export async function setMyClaude(
  db: Database,
  actor: Actor,
  courseId: string,
  on: boolean,
): Promise<Result> {
  if (!actor.id) return NOT_ALLOWED;
  const round = await openRound(db, courseId);
  if (round?.reviewers.some((r) => r.userId === actor.id)) {
    await db
      .update(reviewReviewers)
      .set({ claude: on })
      .where(and(eq(reviewReviewers.roundId, round.id), eq(reviewReviewers.userId, actor.id)));
    return {
      ok: true,
      message: on ? "Your Claude can read this review now." : "Your Claude is off for this review.",
    };
  }
  const waiting = await signoffRound(db, courseId);
  if (waiting && waiting.approverId === actor.id) {
    await db.update(reviewRounds).set({ approverClaude: on }).where(eq(reviewRounds.id, waiting.id));
    return {
      ok: true,
      message: on ? "Your Claude can read this sign-off now." : "Your Claude is off for this sign-off.",
    };
  }
  return { ok: false, message: "You are not reviewing or signing off this course now." };
}

/**
 * The reviews a person's own Claude may read now (decision 0075): the open rounds they review with Claude turned on,
 * and the version they are to sign off with Claude turned on. Nothing else, whatever else they can open on the site.
 */
export async function claudeReviews(db: Database, userId: string) {
  const reviewing = await db
    .select({ courseId: reviewRounds.courseId, roundId: reviewRounds.id, title: courses.title })
    .from(reviewReviewers)
    .innerJoin(reviewRounds, eq(reviewRounds.id, reviewReviewers.roundId))
    .innerJoin(courses, eq(courses.id, reviewRounds.courseId))
    .where(
      and(
        eq(reviewReviewers.userId, userId),
        eq(reviewReviewers.claude, true),
        isNull(reviewRounds.closedAt),
        isNull(courses.binnedAt),
      ),
    );
  const approving = await db
    .select({ courseId: reviewRounds.courseId, roundId: reviewRounds.id, title: courses.title })
    .from(reviewRounds)
    .innerJoin(courses, eq(courses.id, reviewRounds.courseId))
    .where(
      and(
        eq(reviewRounds.approverId, userId),
        eq(reviewRounds.approverClaude, true),
        eq(reviewRounds.outcome, "approved"),
        isNull(reviewRounds.signoff),
        eq(courses.state, "approved"),
        isNull(courses.binnedAt),
      ),
    );
  return [
    ...reviewing.map((r) => ({ ...r, as: "reviewer" as const })),
    ...approving.map((r) => ({ ...r, as: "final approver" as const })),
  ];
}

/** The round of a course a person's Claude may read, or null: the check every reviewer tool makes first. */
export async function claudeRound(db: Database, userId: string, courseId: string) {
  if (!UUID.test(courseId)) return null;
  const hit = (await claudeReviews(db, userId)).find((r) => r.courseId === courseId);
  if (!hit) return null;
  const [round] = await db.select().from(reviewRounds).where(eq(reviewRounds.id, hit.roundId)).limit(1);
  return round ? { round, as: hit.as, content: courseSchema.parse(round.content) } : null;
}

// ---- Comments a reviewer's Claude drafts, kept or discarded by the reviewer ----

export const DRAFTS_PER_REVIEW = 50;

/** Stores a comment a reviewer's Claude drafted. Only for a review it may read, and only as the reviewer's own draft. */
export async function storeReviewDraft(
  db: Database,
  userId: string,
  courseId: string,
  input: { anchor: unknown; text: string; label?: string; mustFix?: boolean },
): Promise<Result<{ id: string }>> {
  const r = await claudeRound(db, userId, courseId);
  if (!r || r.as !== "reviewer")
    return { ok: false, message: "That is not a course this person is reviewing with Claude turned on." };
  const anchor = anchorSchema.safeParse(input.anchor);
  if (!anchor.success) return { ok: false, message: "Specify the item and block the comment belongs to." };
  if ("itemId" in anchor.data) {
    const itemId = anchor.data.itemId;
    const item = r.content.modules.flatMap((m) => m.items).find((i) => i.id === itemId);
    if (!item) return { ok: false, message: "That item is not in the version being reviewed." };
    if (anchor.data.kind === "item" && anchor.data.blockId) {
      const blockId = anchor.data.blockId;
      if (item.kind !== "page" || !item.blocks.some((b) => b.id === blockId))
        return { ok: false, message: "That block is not on that page." };
    }
  }
  const text = input.text.trim();
  if (!text) return { ok: false, message: "Write the comment." };
  if (text.length > 2_000) return { ok: false, message: "Keep a comment under 2,000 characters." };
  const label = (input.label ?? "").trim();
  if (!isLabel(label)) return { ok: false, message: "Use one of the review labels, or none." };
  const [count] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(reviewDrafts)
    .where(and(eq(reviewDrafts.roundId, r.round.id), eq(reviewDrafts.authorId, userId)));
  if ((count?.n ?? 0) >= DRAFTS_PER_REVIEW)
    return {
      ok: false,
      message: "There are already 50 drafts waiting: the reviewer keeps or discards those first.",
    };
  const [row] = await db
    .insert(reviewDrafts)
    .values({
      courseId,
      roundId: r.round.id,
      authorId: userId,
      anchor: anchor.data,
      text,
      label,
      severity: input.mustFix ? "must" : "suggestion",
    })
    .returning({ id: reviewDrafts.id });
  if (!row) throw new Error("The draft could not be stored.");
  return {
    ok: true,
    id: row.id,
    message: "Drafted. Nothing is added to the review until the reviewer keeps it.",
  };
}

/** The drafts a reviewer's Claude has sent for this course, for that reviewer alone. */
export async function myReviewDrafts(db: Database, userId: string, courseId: string) {
  if (!UUID.test(courseId)) return [];
  const rows = await db
    .select()
    .from(reviewDrafts)
    .where(and(eq(reviewDrafts.authorId, userId), eq(reviewDrafts.courseId, courseId)))
    .orderBy(desc(reviewDrafts.createdAt));
  return rows.map((d) => ({
    id: d.id,
    anchor: d.anchor as Anchor,
    text: d.text,
    label: d.label,
    mustFix: d.severity === "must",
    createdAt: d.createdAt.toISOString(),
  }));
}

/**
 * Keeps one of the reviewer's drafts as their comment (through the same route as any comment, with its checks) or
 * discards it. Either way the draft is deleted; only its writer can do either.
 */
export async function decideReviewDraft(
  db: Database,
  actor: Actor,
  permissions: readonly Permission[],
  courseId: string,
  draftId: string,
  keep: boolean,
  site?: string,
): Promise<Result> {
  if (!UUID.test(draftId) || !actor.id) return { ok: false, message: "That draft could not be found." };
  const [d] = await db
    .select()
    .from(reviewDrafts)
    .where(
      and(
        eq(reviewDrafts.id, draftId),
        eq(reviewDrafts.courseId, courseId),
        eq(reviewDrafts.authorId, actor.id),
      ),
    )
    .limit(1);
  if (!d) return { ok: false, message: "That draft could not be found." };
  if (keep) {
    const r = await addComment(db, actor, permissions, courseId, {
      anchor: d.anchor,
      text: d.text,
      label: d.label,
      severity: d.severity,
      site,
    });
    if (!r.ok) return r;
  }
  await db.delete(reviewDrafts).where(eq(reviewDrafts.id, draftId));
  // The person's own record of what their Claude sent says what became of it (decision 0071).
  await settleArrival(db, actor.id, { draftId }, keep ? "kept" : "discarded");
  return { ok: true, message: keep ? "Kept as your comment." : "Discarded." };
}

// ---- What the designer's Claude prepared, saved by the designer ----

/** A round's summary, or the final approver's brief, as the designer's Claude prepares it (decision 0075). */
export type ReviewTextPayload = {
  courseId: string;
  courseTitle: string;
  roundId: string;
  round: number;
  lines: string[];
};

/**
 * Saves a prepared summary or brief once the designer has checked it on Check before saving: the summary only while
 * they have it turned on, the brief only until the final approver has given their verdict.
 */
export async function saveReviewText(
  db: Database,
  permissions: readonly Permission[],
  kind: "review-summary" | "approver-brief",
  p: ReviewTextPayload,
): Promise<{ ok: boolean; message: string }> {
  if (!builds(permissions)) return NOT_ALLOWED;
  if (!UUID.test(String(p.roundId)) || !UUID.test(String(p.courseId)))
    return { ok: false, message: "That round no longer exists." };
  const [round] = await db
    .select()
    .from(reviewRounds)
    .where(and(eq(reviewRounds.id, p.roundId), eq(reviewRounds.courseId, p.courseId)))
    .limit(1);
  if (!round) return { ok: false, message: "That round no longer exists." };
  const lines = cleanLines(p.lines).join("\n");
  if (kind === "review-summary") {
    if (!round.summaryOn) return { ok: false, message: "Claude's summary is off for this round." };
    await db.update(reviewRounds).set({ summary: lines }).where(eq(reviewRounds.id, round.id));
  } else {
    if (round.signoff) return { ok: false, message: "The final approver has already given their verdict." };
    await db.update(reviewRounds).set({ approverBrief: lines }).where(eq(reviewRounds.id, round.id));
  }
  return { ok: true, message: "" };
}
