import { and, desc, eq, inArray } from "drizzle-orm";
import { claudeArrivals, courses } from "~/db/schema";
import type { Database } from "~/server/db";

/**
 * Each person's own record of what their AI has sent the site (decision 0071, docs/claude-privacy.md): when, with
 * which tool, what it was in the site's own words, which course, its size and what became of it. The record never
 * holds what was sent, so when a draft is discarded and deleted, only its line here is left. Only the person it
 * belongs to sees it (Connect Claude, "What your Claude has sent").
 */

export type ArrivalOutcome = "waiting" | "kept" | "discarded" | "saved" | "cancelled" | "done" | "refused";

export type ArrivalInput = {
  userId: string;
  tool: string;
  what: string;
  bytes: number;
  outcome: ArrivalOutcome;
  reason?: string;
  courseId?: string | null;
  draftId?: string | null;
  proposalId?: string | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Notes one arrival. The course's title is the site's own, looked up from its id. */
export async function recordArrival(db: Database, a: ArrivalInput): Promise<void> {
  const courseId = a.courseId && UUID.test(a.courseId) ? a.courseId : null;
  const [course] = courseId
    ? await db.select({ title: courses.title }).from(courses).where(eq(courses.id, courseId))
    : [];
  await db.insert(claudeArrivals).values({
    userId: a.userId,
    tool: a.tool.slice(0, 60),
    what: a.what.slice(0, 300),
    courseId: course ? courseId : null,
    courseTitle: course?.title.slice(0, 300) ?? "",
    bytes: Math.max(0, Math.min(Math.round(a.bytes), 2_000_000_000)),
    outcome: a.outcome,
    reason: (a.reason ?? "").slice(0, 300),
    draftId: a.draftId && UUID.test(a.draftId) ? a.draftId : null,
    proposalId: a.proposalId && UUID.test(a.proposalId) ? a.proposalId : null,
    ...(a.outcome === "waiting" ? {} : { decidedAt: new Date() }),
  });
}

/** What became of a draft or a prepared change: kept, discarded, saved or cancelled by its person. */
export async function settleArrival(
  db: Database,
  userId: string,
  of: { draftId: string } | { proposalId: string },
  outcome: ArrivalOutcome,
): Promise<void> {
  await db
    .update(claudeArrivals)
    .set({ outcome, decidedAt: outcome === "waiting" ? null : new Date() })
    .where(
      and(
        eq(claudeArrivals.userId, userId),
        "draftId" in of
          ? eq(claudeArrivals.draftId, of.draftId)
          : eq(claudeArrivals.proposalId, of.proposalId),
      ),
    );
}

/** Whether this person's draft was discarded (its row is gone; its line in the record says so). */
export async function wasDiscarded(db: Database, userId: string, draftId: string): Promise<boolean> {
  if (!UUID.test(draftId)) return false;
  const [row] = await db
    .select({ id: claudeArrivals.id })
    .from(claudeArrivals)
    .where(
      and(
        eq(claudeArrivals.userId, userId),
        eq(claudeArrivals.draftId, draftId),
        eq(claudeArrivals.outcome, "discarded"),
      ),
    )
    .limit(1);
  return Boolean(row);
}

export type ArrivalView = {
  id: string;
  at: string;
  tool: string;
  what: string;
  courseId: string | null;
  courseTitle: string;
  bytes: number;
  outcome: ArrivalOutcome;
  reason: string;
};

/** The person's own record, newest first. Nobody else's is ever read here. */
export async function listArrivals(db: Database, userId: string, limit = 200): Promise<ArrivalView[]> {
  const rows = await db
    .select()
    .from(claudeArrivals)
    .where(eq(claudeArrivals.userId, userId))
    .orderBy(desc(claudeArrivals.createdAt), desc(claudeArrivals.id))
    .limit(Math.max(1, Math.min(limit, 1000)));
  return rows.map((r) => ({
    id: r.id,
    at: r.createdAt.toISOString(),
    tool: r.tool,
    what: r.what,
    courseId: r.courseId,
    courseTitle: r.courseTitle,
    bytes: r.bytes,
    outcome: r.outcome as ArrivalOutcome,
    reason: r.reason,
  }));
}

/** For the person's own download of what the site holds about them. */
export async function arrivalsOf(db: Database, userIds: string[]) {
  if (userIds.length === 0) return [];
  return db
    .select({
      at: claudeArrivals.createdAt,
      tool: claudeArrivals.tool,
      what: claudeArrivals.what,
      course: claudeArrivals.courseTitle,
      bytes: claudeArrivals.bytes,
      outcome: claudeArrivals.outcome,
      reason: claudeArrivals.reason,
    })
    .from(claudeArrivals)
    .where(inArray(claudeArrivals.userId, userIds))
    .orderBy(desc(claudeArrivals.createdAt));
}
