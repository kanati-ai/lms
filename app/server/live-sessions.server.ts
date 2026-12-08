import { and, asc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { Course } from "~/config/course-model";
import {
  ATTENDANCE_LATER,
  FULL_WORDS,
  hasStarted,
  type LiveItem,
  placesLeft,
  sessionStart,
  sessionWhen,
} from "~/config/live";
import { type Actor, loadSettings } from "~/config/store.server";
import { user } from "~/db/auth-schema";
import { auditEvents, courses, enrolments, itemProgress, liveBookings } from "~/db/schema";
import type { Database } from "~/server/db";
import { queueEmails } from "~/server/email-queue.server";
import {
  learnerCourse,
  refreshCompletion,
  takeBackCompletion,
  touch,
  versionDoc,
} from "~/server/learning.server";

/**
 * Live sessions (decision 0077; docs/features/course-view.md, section 12): a learner books a place and can cancel
 * it until the session starts; the organiser marks who attended, and attending completes the item. Places are
 * counted across everyone on the course, whichever version they are on, as the session is the same.
 */

type Result<T = object> = ({ ok: true; message: string } & T) | { ok: false; message: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type SessionState = {
  booked: boolean;
  attended: "yes" | "no" | null;
  /** Places taken by everyone on the course. */
  taken: number;
  /** Places left, or null for no limit. */
  left: number | null;
  started: boolean;
};

/** How many have booked one session of a course. */
async function takenOn(db: Database, courseId: string, itemId: string): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(liveBookings)
    .innerJoin(enrolments, eq(enrolments.id, liveBookings.enrolmentId))
    .where(and(eq(enrolments.courseId, courseId), eq(liveBookings.itemId, itemId)));
  return Number(r?.n ?? 0);
}

async function stateOf(db: Database, enrolmentId: string, courseId: string, item: LiveItem, now: Date) {
  const [b] = await db
    .select()
    .from(liveBookings)
    .where(and(eq(liveBookings.enrolmentId, enrolmentId), eq(liveBookings.itemId, item.id)))
    .limit(1);
  const taken = await takenOn(db, courseId, item.id);
  return {
    booked: Boolean(b),
    attended: (b?.attended as SessionState["attended"]) ?? null,
    taken,
    left: placesLeft(item, taken),
    started: hasStarted(item, now),
  } satisfies SessionState;
}

async function placeFor(db: Database, userId: string, courseId: string, itemId: string) {
  if (!UUID.test(courseId)) return { ok: false as const, message: "You are not on this course." };
  const lc = await learnerCourse(db, userId, courseId);
  if (!lc) return { ok: false as const, message: "You are not on this course." };
  const item = lc.doc.modules.flatMap((m) => m.items).find((i) => i.id === itemId);
  if (item?.kind !== "live")
    return { ok: false as const, message: "That session is not part of the course." };
  return { ok: true as const, lc, item: item as LiveItem };
}

/** The learner's booking on a session, and its places, for their course view. */
export async function mySession(
  db: Database,
  userId: string,
  courseId: string,
  itemId: string,
  now = new Date(),
) {
  const p = await placeFor(db, userId, courseId, itemId);
  if (!p.ok) return p;
  return {
    ok: true as const,
    lc: p.lc,
    item: p.item,
    state: await stateOf(db, p.lc.enrolment.id, courseId, p.item, now),
  };
}

/**
 * Books a place: only on a session that is open to the learner, has a date and has not started, and only while
 * places are left. Places are counted and taken under a lock on the session, so two people never take the last one.
 */
export async function bookSession(
  db: Database,
  userId: string,
  courseId: string,
  itemId: string,
  now = new Date(),
): Promise<Result<{ state: SessionState }> | { ok: false; message: string; state: SessionState }> {
  const p = await placeFor(db, userId, courseId, itemId);
  if (!p.ok) return p;
  const status = p.lc.progress.items[itemId];
  if (status?.state === "locked")
    return { ok: false, message: status.reason ?? "That session is not open yet." };
  if (!sessionStart(p.item.startsAt)) return { ok: false, message: "This session has no date yet." };
  if (hasStarted(p.item, now))
    return {
      ok: false,
      message: "This session has started, so it can no longer be booked.",
      // How it stands now, so a page opened before it started stops offering a place (fault 14).
      state: await stateOf(db, p.lc.enrolment.id, courseId, p.item, now),
    };
  const outcome = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`live:${courseId}:${itemId}`}))`);
    const [mine] = await tx
      .select()
      .from(liveBookings)
      .where(and(eq(liveBookings.enrolmentId, p.lc.enrolment.id), eq(liveBookings.itemId, itemId)))
      .limit(1);
    if (mine) return "already";
    const [r] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(liveBookings)
      .innerJoin(enrolments, eq(enrolments.id, liveBookings.enrolmentId))
      .where(and(eq(enrolments.courseId, courseId), eq(liveBookings.itemId, itemId)));
    if (placesLeft(p.item, Number(r?.n ?? 0)) === 0) return "full";
    await tx.insert(liveBookings).values({ enrolmentId: p.lc.enrolment.id, itemId });
    return "booked";
  });
  if (outcome === "full")
    return {
      ok: false,
      message: FULL_WORDS,
      // The places as they are now, so a page opened while there was one shows it full (fault 14).
      state: await stateOf(db, p.lc.enrolment.id, courseId, p.item, now),
    };
  await touch(db, p.lc.enrolment);
  return {
    ok: true,
    message: outcome === "already" ? "You have a place already." : "Your place is booked.",
    state: await stateOf(db, p.lc.enrolment.id, courseId, p.item, now),
  };
}

/** Cancels the learner's place, until the session starts and while attendance is not yet marked. */
export async function cancelSession(
  db: Database,
  userId: string,
  courseId: string,
  itemId: string,
  now = new Date(),
): Promise<Result<{ state: SessionState }>> {
  const p = await placeFor(db, userId, courseId, itemId);
  if (!p.ok) return p;
  if (hasStarted(p.item, now))
    return { ok: false, message: "This session has started, so your place stays." };
  await db
    .delete(liveBookings)
    .where(
      and(
        eq(liveBookings.enrolmentId, p.lc.enrolment.id),
        eq(liveBookings.itemId, itemId),
        isNull(liveBookings.attended),
      ),
    );
  return {
    ok: true,
    message: "Your place is cancelled.",
    state: await stateOf(db, p.lc.enrolment.id, courseId, p.item, now),
  };
}

// ---- The organiser's side ----

export type SessionRow = {
  courseId: string;
  course: string;
  item: LiveItem;
  booked: number;
  attended: number;
  marked: number;
};

/** Every live session in the published courses, soonest first, with how many booked and have been marked. */
export async function sessionList(db: Database): Promise<SessionRow[]> {
  const list = await db
    .select({ id: courses.id, title: courses.title, version: courses.publishedVersion })
    .from(courses)
    .where(and(isNotNull(courses.publishedVersion), isNull(courses.archivedAt)));
  const rows: SessionRow[] = [];
  for (const c of list) {
    const doc = await versionDoc(db, c.id, c.version as number);
    for (const item of doc?.modules.flatMap((m) => m.items) ?? []) {
      if (item.kind !== "live") continue;
      const counts = await db
        .select({ attended: liveBookings.attended })
        .from(liveBookings)
        .innerJoin(enrolments, eq(enrolments.id, liveBookings.enrolmentId))
        .where(and(eq(enrolments.courseId, c.id), eq(liveBookings.itemId, item.id)));
      rows.push({
        courseId: c.id,
        course: c.title,
        item,
        booked: counts.length,
        attended: counts.filter((x) => x.attended === "yes").length,
        marked: counts.filter((x) => x.attended !== null).length,
      });
    }
  }
  return rows.sort((a, b) => (a.item.startsAt || "9").localeCompare(b.item.startsAt || "9"));
}

/** One session of a course, as published, with who has booked a place. */
export async function sessionRoster(db: Database, courseId: string, itemId: string) {
  if (!UUID.test(courseId)) return null;
  const [c] = await db
    .select({ title: courses.title, version: courses.publishedVersion })
    .from(courses)
    .where(eq(courses.id, courseId))
    .limit(1);
  if (!c?.version) return null;
  const doc: Course | null = await versionDoc(db, courseId, c.version);
  const item = doc?.modules.flatMap((m) => m.items).find((i) => i.id === itemId);
  if (item?.kind !== "live") return null;
  const people = await db
    .select({
      b: liveBookings,
      name: user.name,
      email: user.email,
      userId: enrolments.userId,
      status: enrolments.status,
    })
    .from(liveBookings)
    .innerJoin(enrolments, eq(enrolments.id, liveBookings.enrolmentId))
    .innerJoin(user, eq(user.id, enrolments.userId))
    .where(and(eq(enrolments.courseId, courseId), eq(liveBookings.itemId, itemId)))
    .orderBy(asc(liveBookings.bookedAt));
  return {
    course: c.title,
    courseId,
    item: item as LiveItem,
    people: people.map((p) => ({
      enrolmentId: p.b.enrolmentId,
      userId: p.userId,
      name: p.name,
      email: p.email,
      /** The learner has finished the course: marking Did not attend now takes finishing back. */
      finished: p.status === "completed",
      bookedAt: p.b.bookedAt.toISOString(),
      attended: (p.b.attended as "yes" | "no" | null) ?? null,
    })),
  };
}

/**
 * Records who attended: each booked place marked yes or no. Attending records the session as done for that learner,
 * which may complete their course. Only places booked on this session can be marked, only once it has started (marking
 * someone as attended a week early would complete it for them before it happened), and it is audited.
 */
export async function markAttendance(
  db: Database,
  actor: Actor & { id: string },
  courseId: string,
  itemId: string,
  marks: Record<string, string>,
  opts: { siteName: string; now?: Date },
): Promise<Result<{ changed: number }>> {
  const roster = await sessionRoster(db, courseId, itemId);
  if (!roster) return { ok: false, message: "That session could not be found." };
  const now = opts.now ?? new Date();
  if (!hasStarted(roster.item, now)) return { ok: false, message: ATTENDANCE_LATER };
  const booked = new Map(roster.people.map((p) => [p.enrolmentId, p]));
  const wanted = Object.entries(marks).filter(([, v]) => v === "yes" || v === "no");
  if (wanted.some(([id]) => !booked.has(id)))
    return { ok: false, message: "Only people with a place on this session can be marked." };
  let changed = 0;
  const told: Parameters<typeof queueEmails>[2] = [];
  for (const [enrolmentId, v] of wanted) {
    const p = booked.get(enrolmentId);
    if (!p || p.attended === v) continue;
    await db
      .update(liveBookings)
      .set({ attended: v, markedAt: now, markedBy: actor.id })
      .where(and(eq(liveBookings.enrolmentId, enrolmentId), eq(liveBookings.itemId, itemId)));
    let detail = "The session is done.";
    if (v === "yes") {
      await db.insert(itemProgress).values({ enrolmentId, itemId }).onConflictDoNothing();
      await refreshCompletion(db, p.userId, courseId, opts);
    } else {
      // Marked as not there after all: the session is no longer done, and finishing is taken back (decision 0081).
      await db
        .delete(itemProgress)
        .where(and(eq(itemProgress.enrolmentId, enrolmentId), eq(itemProgress.itemId, itemId)));
      const words = await takeBackCompletion(db, actor, p.userId, courseId, { kind: "attendance", itemId });
      detail = `${words ?? ""}${words ? " " : ""}If this is wrong, or you would like another date, ask for help.`;
    }
    // The learner is told either way, by email and in their notifications, as they are when evidence is marked.
    told.push({
      kind: "attendanceMarked",
      userId: p.userId,
      toEmail: p.email,
      ref: `${enrolmentId}:${itemId}:${v}:${now.getTime()}`,
      data: {
        courseId,
        itemId,
        course: roster.course,
        session: roster.item.title,
        verdict: v === "yes" ? "attended" : "did not attend",
        detail,
      },
    });
    changed++;
  }
  if (told.length && (await loadSettings(db, opts.siteName)).notifications.attendanceMarked.on)
    await queueEmails(db, actor.id, told);
  if (changed)
    await db.insert(auditEvents).values({
      actorId: actor.id,
      actorKind: actor.kind,
      action: "live.attendance",
      target: courseId,
      details: { courseId, itemId, marked: changed },
    });
  return { ok: true, changed, message: changed ? "Attendance saved." : "No changes." };
}

/**
 * Reminders due before booked sessions: for each place on a session starting within `days` days and not yet started,
 * once (its reference names the place and the start, so a session moved to another day is reminded again).
 */
export async function sessionReminders(db: Database, now: Date, days: number) {
  const bookings = await db
    .select({ b: liveBookings, e: enrolments, email: user.email, banned: user.banned, course: courses.title })
    .from(liveBookings)
    .innerJoin(enrolments, eq(enrolments.id, liveBookings.enrolmentId))
    .innerJoin(user, eq(user.id, enrolments.userId))
    .innerJoin(courses, eq(courses.id, enrolments.courseId))
    .where(and(isNull(liveBookings.attended), inArray(enrolments.status, ["active", "completed"])));
  const docs = new Map<string, Course | null>();
  const out: { userId: string; email: string; ref: string; data: Record<string, unknown> }[] = [];
  for (const r of bookings) {
    if (r.banned) continue;
    const k = `${r.e.courseId}:${r.e.courseVersion}`;
    if (!docs.has(k)) docs.set(k, await versionDoc(db, r.e.courseId, r.e.courseVersion));
    const item = docs
      .get(k)
      ?.modules.flatMap((m) => m.items)
      .find((i) => i.id === r.b.itemId);
    if (item?.kind !== "live") continue;
    const start = sessionStart(item.startsAt);
    if (!start || start <= now || start.getTime() - now.getTime() > days * 86_400_000) continue;
    out.push({
      userId: r.e.userId,
      email: r.email,
      ref: `live:${r.e.id}:${item.id}:${item.startsAt}`,
      data: {
        courseId: r.e.courseId,
        itemId: item.id,
        course: r.course,
        session: item.title,
        when: whenText(item),
        where:
          [item.place.trim(), item.joinLink ? `online: ${item.joinLink}` : ""].filter(Boolean).join(", ") ||
          "as the course says",
      },
    });
  }
  return out;
}

/** "Monday 1 February 2027 at 09:30 (UK time), for 60 minutes", as every screen gives a session's date (`sessionWhen`). */
export function whenText(item: LiveItem, now = new Date()): string {
  return `${sessionWhen(item.startsAt, now)}${item.minutes ? `, for ${item.minutes} minutes` : ""}`;
}
