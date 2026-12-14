import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lte, ne, sql } from "drizzle-orm";
import { type CatalogueLists, categoryName, findEntry, tagNames } from "~/config/catalogue";
import { certificateExpiresAt } from "~/config/certificate-expiry";
import type { CourseCoverData, CourseIconData } from "~/config/course-icon";
import { type CourseLogo, type CourseScheme, shownLogo } from "~/config/course-look";
import { type Course, courseSchema, type Item, levelName } from "~/config/course-model";
import {
  type AboutView,
  aboutView,
  type CourseFigures,
  courseFigures,
  courseTime,
} from "~/config/course-view";
import {
  doneFrom,
  type EvidenceRecord,
  type SessionRecord,
  takenBackWords,
  type Waiting,
  waitingOn,
  withdrawnReasonWords,
} from "~/config/done-rule";
import {
  type CoursePart,
  courseParts,
  enrolledStanding,
  finalPassMark,
  inAssignedOrder,
  type LearningCounts,
  learningCounts,
  offeredStanding,
  type RecordSummary,
  recordSummary,
  type Standing,
} from "~/config/learner-pages";
import { planFrom } from "~/config/learner-plan";
import { sessionsAsPublished } from "~/config/live";
import { type Condition, type FieldDef, meetsRule, RULE_MESSAGE } from "~/config/profile-fields";
import {
  accessEnds,
  atSafePoint,
  courseProgress,
  dueDate,
  type LearnerStatus,
  learnerStatus,
  type Progress,
} from "~/config/progress";
import { walk } from "~/config/scenario";
import type { PackageInfo } from "~/config/scorm-package";
import { runtimeVersion } from "~/config/scorm-package";
import { type Actor, loadSettings } from "~/config/store.server";
import {
  auditEvents,
  certificates,
  courseGroups,
  courses,
  courseVersions,
  enrolments,
  evidenceSubmissions,
  examAdjustments,
  examAttempts,
  formResponses,
  groupMembers,
  groups,
  itemProgress,
  liveBookings,
  questionResponses,
  reviewRounds,
  scormPackages,
  user,
} from "~/db/schema";
import { emitAddonEvent } from "~/server/addons/events.server";
import { sealNote } from "~/server/adjustment-notes.server";
import type { Database } from "~/server/db";
import { inParts } from "~/server/in-parts";
import { byName, emailIn } from "~/server/people-store.server";
import { valuesOf } from "~/server/profile-fields.server";
import { itemResult } from "~/server/scorm.server";
import { versionContent } from "~/server/version-content.server";

/**
 * Enrolment and progress (docs/features/courses.md): who is on which course and version, what they have
 * done, whether the course's rules let them into each part, completion and certificates. Administrative
 * changes are audited; a learner's own actions are kept in their record.
 */

type Result<T = object> = ({ ok: true; message: string } & T) | { ok: false; message: string };
export type EnrolmentRow = typeof enrolments.$inferSelect;
type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
/** The database, or a transaction on it. */
type Db = Database | Tx;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function audit(db: Database, actor: Actor, action: string, target: string, details: object) {
  await db.insert(auditEvents).values({ actorId: actor.id, actorKind: actor.kind, action, target, details });
}

/** The published version of a course, and its content. */
export async function publishedCourse(db: Db, courseId: string) {
  if (!UUID.test(courseId)) return null;
  const [c] = await db.select().from(courses).where(eq(courses.id, courseId)).limit(1);
  if (!c || c.isTemplate || c.publishedVersion === null) return null;
  const doc = await versionDoc(db, courseId, c.publishedVersion);
  return doc ? { row: c, version: c.publishedVersion, doc } : null;
}

/**
 * A version of a course as a learner on it has it. Its live sessions are held when and where the published version
 * sets them (`sessionsAsPublished`), so every screen, reminder and staff list gives a session one date.
 */
export async function versionDoc(db: Db, courseId: string, version: number): Promise<Course | null> {
  const content = (v: number) => versionContent(db, courseId, v);
  const v = await content(version);
  if (!v) return null;
  const doc = courseSchema.parse(v);
  if (!doc.modules.some((m) => m.items.some((i) => i.kind === "live"))) return doc;
  const [c] = await db
    .select({ published: courses.publishedVersion })
    .from(courses)
    .where(eq(courses.id, courseId))
    .limit(1);
  if (!c?.published || c.published <= version) return doc;
  const pub = await content(c.published);
  return pub ? sessionsAsPublished(doc, courseSchema.parse(pub)) : doc;
}

async function userGroupIds(db: Database, userId: string): Promise<string[]> {
  return (
    await db.select({ id: groupMembers.groupId }).from(groupMembers).where(eq(groupMembers.userId, userId))
  ).map((r) => r.id);
}

/** What decides whether a course is open to someone: their groups and their profile field values. */
type Audience = { groupIds: string[]; values: Record<string, string>; fields: FieldDef[] };

async function audienceOf(db: Database, userId: string): Promise<Audience> {
  const fields = (await loadSettings(db)).profileFields.fields.filter((f) => !f.personal);
  const values = (await valuesOf(db, "", [userId], fields, { personal: false })).get(userId) ?? {};
  return { groupIds: await userGroupIds(db, userId), values, fields };
}

/** Whether a learner can see a published course in the catalogue (docs/features/profile-fields.md for rules). */
function visibleTo(doc: Course, who: Audience) {
  if (doc.access.visibility === "everyone") return true;
  if (doc.access.visibility === "rule")
    return meetsRule(doc.access.rule.conditions, { values: who.values, groupIds: who.groupIds }, who.fields);
  return doc.access.groupIds.some((g) => who.groupIds.includes(g));
}

/** How many active people meet a course rule today, and how many of them are enrolled on the course. */
export async function ruleAudience(
  db: Database,
  courseId: string,
  conditions: Condition[],
  now = new Date(),
) {
  if (conditions.length === 0) return { meets: 0, enrolled: 0 };
  const fields = (await loadSettings(db)).profileFields.fields.filter((f) => !f.personal);
  const people = await db
    .select({ id: user.id })
    .from(user)
    .where(sql`coalesce(${user.banned}, false) = false`);
  const ids = people.map((p) => p.id);
  const keys = conditions.flatMap((c) => (c.kind === "field" ? [c.field] : []));
  const values = await valuesOf(
    db,
    "",
    ids,
    fields.filter((f) => keys.includes(f.key)),
    { personal: false },
  );
  const groupIds = conditions.some((c) => c.kind === "group")
    ? (await db.select().from(groupMembers)).reduce(
        (m, r) => m.set(r.userId, [...(m.get(r.userId) ?? []), r.groupId]),
        new Map<string, string[]>(),
      )
    : new Map<string, string[]>();
  const meeting = ids.filter((id) =>
    meetsRule(conditions, { values: values.get(id) ?? {}, groupIds: groupIds.get(id) ?? [] }, fields, now),
  );
  const enrolledIds = new Set(
    UUID_RE.test(courseId)
      ? (
          await db
            .select({ id: enrolments.userId })
            .from(enrolments)
            .where(
              and(eq(enrolments.courseId, courseId), inArray(enrolments.status, ["active", "completed"])),
            )
        ).map((r) => r.id)
      : [],
  );
  return { meets: meeting.length, enrolled: meeting.filter((id) => enrolledIds.has(id)).length };
}
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// ---- Enrolling ----

async function enrolOne(
  db: Db,
  courseId: string,
  version: number,
  doc: Course,
  userId: string,
  source: "admin" | "group" | "self" | "purchase",
  by: string | null,
  reopen: boolean,
): Promise<"new" | "already" | "reopened" | "skipped"> {
  const [existing] = await db
    .select()
    .from(enrolments)
    .where(and(eq(enrolments.courseId, courseId), eq(enrolments.userId, userId)))
    .limit(1);
  const now = new Date();
  const values = {
    courseVersion: version,
    source,
    status: "active",
    enrolledBy: by,
    enrolledAt: now,
    dueAt: dueDate(doc, now),
    accessEndsAt: accessEnds(doc, now),
    endedAt: null,
  };
  if (!existing) {
    await db
      .insert(enrolments)
      .values({ courseId, userId, ...values })
      .onConflictDoNothing();
    return "new";
  }
  if (existing.status === "active" || existing.status === "completed") return "already";
  if (!reopen) return "skipped";
  await db
    .update(enrolments)
    .set({ ...values, completedAt: null, startedAt: existing.startedAt })
    .where(eq(enrolments.id, existing.id));
  return "reopened";
}

/**
 * Tells the add-ons that act on it (docs/features/add-ons.md) about the people just enrolled on a course, together,
 * once the enrolments are saved.
 */
const enrolled = (db: Database, courseId: string, userIds: readonly string[]) =>
  emitAddonEvent(
    db,
    "enrolment.created",
    userIds.map((userId) => ({ userId, courseId })),
  );

/** Enrols people by email address on a published course. */
export async function enrolPeople(
  db: Database,
  actor: Actor,
  courseId: string,
  emails: string[],
): Promise<Result<{ enrolled: number; already: number; unknown: string[] }>> {
  const pub = await publishedCourse(db, courseId);
  if (!pub) return { ok: false, message: "Publish the course before enrolling people." };
  const wanted = [...new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean))];
  if (wanted.length === 0) return { ok: false, message: "Give at least one email address." };
  if (wanted.length > 5_000) return { ok: false, message: "Enrol at most 5,000 people at a time." };
  const people = await db
    .select({ id: user.id, email: user.email })
    .from(user)
    .where(await emailIn(wanted));
  const found = new Map(people.map((p) => [p.email.toLowerCase(), p.id]));
  const fresh: string[] = [];
  let already = 0;
  for (const email of wanted) {
    const id = found.get(email);
    if (!id) continue;
    const r = await enrolOne(db, courseId, pub.version, pub.doc, id, "admin", actor.id, true);
    if (r === "already") already++;
    else fresh.push(id);
  }
  await enrolled(db, courseId, fresh);
  const count = fresh.length;
  const unknown = wanted.filter((e) => !found.has(e));
  if (count)
    await audit(db, actor, "course.enrol", pub.row.title, {
      courseId,
      enrolled: count,
      emails: wanted.filter((e) => found.has(e)).slice(0, 200),
      // Who was enrolled, by account: the addresses are stored encrypted, so a person's history finds this by id.
      userIds: fresh.slice(0, 200),
    });
  const parts = [`${count} ${count === 1 ? "person" : "people"} enrolled.`];
  if (already) parts.push(`${already} already enrolled.`);
  if (unknown.length)
    parts.push(`No account for: ${unknown.slice(0, 20).join(", ")}${unknown.length > 20 ? "…" : ""}.`);
  return { ok: true, enrolled: count, already, unknown, message: parts.join(" ") };
}

/**
 * Enrols people on a course only where the site would let each of them see it: published, not archived, and open to
 * them by the course's "who can see it" setting (chosen groups, everyone, or people who meet its rule). Used for group
 * managers (docs/features/group-managers.md), who may not reach past what the course itself allows.
 */
export async function enrolWhereOpen(
  db: Database,
  actor: Actor,
  courseId: string,
  userIds: string[],
): Promise<Result<{ enrolled: number; already: number; notOpen: string[] }>> {
  const pub = await publishedCourse(db, courseId);
  if (!pub || pub.row.archivedAt) return { ok: false, message: "That course is not available." };
  const ids = [...new Set(userIds.filter((id) => id && id.length <= 200))];
  if (ids.length === 0) return { ok: false, message: "Choose at least one person." };
  if (ids.length > 5_000) return { ok: false, message: "Enrol at most 5,000 people at a time." };
  const people = await db
    .select({ id: user.id, name: user.name, email: user.email })
    .from(user)
    .where(inArray(user.id, ids));
  byName(people, (p) => p.name);
  const fresh: string[] = [];
  const notOpen: string[] = [];
  let already = 0;
  for (const p of people) {
    if (!visibleTo(pub.doc, await audienceOf(db, p.id))) {
      notOpen.push(p.name);
      continue;
    }
    const r = await enrolOne(db, courseId, pub.version, pub.doc, p.id, "admin", actor.id, true);
    if (r === "already") already++;
    else fresh.push(p.id);
  }
  const title = pub.row.title;
  const closed = `${title} is not open to ${notOpen.slice(0, 20).join(", ")}${notOpen.length > 20 ? "…" : ""}, so they were not enrolled.`;
  if (fresh.length === 0 && already === 0)
    return { ok: false, message: notOpen.length ? closed : "Nobody could be enrolled." };
  await enrolled(db, courseId, fresh);
  const count = fresh.length;
  if (count)
    await audit(db, actor, "course.enrol", title, {
      courseId,
      enrolled: count,
      emails: people
        .filter((p) => fresh.includes(p.id))
        .map((p) => p.email)
        .slice(0, 200),
      userIds: fresh.slice(0, 200),
      ...(notOpen.length ? { notOpen: notOpen.length } : {}),
    });
  const parts = [`${count} ${count === 1 ? "person" : "people"} enrolled.`];
  if (already) parts.push(`${already} already enrolled.`);
  if (notOpen.length) parts.push(closed);
  return { ok: true, enrolled: count, already, notOpen, message: parts.join(" ") };
}

/** Enrols everyone in a group, now and when they join later. */
export async function assignGroup(
  db: Database,
  actor: Actor,
  courseId: string,
  groupId: string,
): Promise<Result<{ enrolled: number }>> {
  const pub = await publishedCourse(db, courseId);
  if (!pub) return { ok: false, message: "Publish the course before enrolling groups." };
  if (!UUID.test(groupId)) return { ok: false, message: "Choose a group." };
  const [g] = await db.select({ name: groups.name }).from(groups).where(eq(groups.id, groupId)).limit(1);
  if (!g) return { ok: false, message: "That group no longer exists." };
  await db.insert(courseGroups).values({ courseId, groupId, assignedBy: actor.id }).onConflictDoNothing();
  const members = await db
    .select({ id: groupMembers.userId })
    .from(groupMembers)
    .where(eq(groupMembers.groupId, groupId));
  const fresh: string[] = [];
  for (const m of members)
    if ((await enrolOne(db, courseId, pub.version, pub.doc, m.id, "group", actor.id, false)) === "new")
      fresh.push(m.id);
  await enrolled(db, courseId, fresh);
  const count = fresh.length;
  await audit(db, actor, "course.enrol-group", pub.row.title, {
    courseId,
    groupId,
    group: g.name,
    enrolled: count,
  });
  return {
    ok: true,
    enrolled: count,
    message: `Everyone in ${g.name} is enrolled (${count} new), including people who join later.`,
  };
}

export async function unassignGroup(
  db: Database,
  actor: Actor,
  courseId: string,
  groupId: string,
): Promise<Result> {
  if (!UUID.test(groupId) || !UUID.test(courseId)) return { ok: false, message: "Choose a group." };
  const [gone] = await db
    .delete(courseGroups)
    .where(and(eq(courseGroups.courseId, courseId), eq(courseGroups.groupId, groupId)))
    .returning();
  if (!gone) return { ok: false, message: "That group was not enrolled." };
  const [g] = await db.select({ name: groups.name }).from(groups).where(eq(groups.id, groupId)).limit(1);
  const [c] = await db
    .select({ title: courses.title })
    .from(courses)
    .where(eq(courses.id, courseId))
    .limit(1);
  await audit(db, actor, "course.unenrol-group", c?.title ?? "Course", { courseId, groupId, group: g?.name });
  return {
    ok: true,
    message: `New members of ${g?.name ?? "the group"} will no longer be enrolled. People already enrolled stay enrolled.`,
  };
}

/** Enrols a learner on any course assigned to a group they belong to (for people who joined the group later). */
export async function ensureGroupEnrolments(db: Database, userId: string) {
  const assigned = await db
    .select({ courseId: courseGroups.courseId })
    .from(courseGroups)
    .innerJoin(groupMembers, eq(groupMembers.groupId, courseGroups.groupId))
    .where(eq(groupMembers.userId, userId));
  for (const courseId of new Set(assigned.map((a) => a.courseId))) {
    const pub = await publishedCourse(db, courseId);
    if (
      pub &&
      !pub.row.archivedAt &&
      (await enrolOne(db, courseId, pub.version, pub.doc, userId, "group", null, false)) === "new"
    )
      await enrolled(db, courseId, [userId]);
  }
}

/** A learner enrols themselves from the catalogue, when the course allows it and they can see it. */
export async function selfEnrol(db: Database, userId: string, courseId: string): Promise<Result> {
  const pub = await publishedCourse(db, courseId);
  if (!pub || pub.row.archivedAt) return { ok: false, message: "That course is not available." };
  if (!pub.doc.access.selfEnrol || !visibleTo(pub.doc, await audienceOf(db, userId)))
    return {
      ok: false,
      message: "This course is assigned by an administrator, so you cannot enrol yourself.",
    };
  const r = await enrolOne(db, courseId, pub.version, pub.doc, userId, "self", userId, true);
  if (r !== "already") await enrolled(db, courseId, [userId]);
  return {
    ok: true,
    message: r === "already" ? "You are already enrolled." : `You are enrolled on ${pub.row.title}.`,
  };
}

/**
 * Enrols a buyer once Stripe has confirmed their payment (decision 42): an ordinary enrolment on the published
 * version, with the course's due date and access end from today, whatever the course's "who can see it" (paying is
 * the permission). An archived course still honours a payment already made. "already" when they were on it, so the
 * payment needs refunding; "unavailable" when the course is no longer published.
 */
export async function enrolFromPurchase(
  db: Db,
  userId: string,
  courseId: string,
): Promise<"new" | "reopened" | "already" | "unavailable"> {
  const pub = await publishedCourse(db, courseId);
  if (!pub) return "unavailable";
  const r = await enrolOne(db, courseId, pub.version, pub.doc, userId, "purchase", null, true);
  return r === "skipped" ? "already" : r;
}

/**
 * Takes a buyer off a course after a full refund or a lost dispute (decision 42), as when an administrator removes
 * someone: their record is kept and comes back if they buy it again. True when they were on it.
 */
export async function endPurchasedAccess(db: Db, userId: string, courseId: string): Promise<boolean> {
  const done = await db
    .update(enrolments)
    .set({ status: "removed", endedAt: new Date() })
    .where(
      and(
        eq(enrolments.courseId, courseId),
        eq(enrolments.userId, userId),
        inArray(enrolments.status, ["active", "completed"]),
      ),
    )
    .returning({ id: enrolments.id });
  return done.length > 0;
}

/** Tells the add-ons that act on it about a buyer enrolled, once the enrolment is saved. */
export const announcePurchaseEnrolment = (db: Database, courseId: string, userId: string) =>
  enrolled(db, courseId, [userId]);

/** A learner leaves a course, when it allows that. Their record is kept. */
export async function leaveCourse(db: Database, userId: string, courseId: string): Promise<Result> {
  const e = await enrolmentFor(db, userId, courseId);
  if (e?.status !== "active") return { ok: false, message: "You are not on this course." };
  const doc = await versionDoc(db, courseId, e.courseVersion);
  if (!doc?.access.canLeave)
    return {
      ok: false,
      message: "This course cannot be left. Ask an administrator if you think it should be.",
    };
  await db.update(enrolments).set({ status: "left", endedAt: new Date() }).where(eq(enrolments.id, e.id));
  return { ok: true, message: "You have left the course. Your progress is kept if you enrol again." };
}

/** How long after leaving a course Undo can put the learner back on it exactly as they were (decision 61). */
export const REJOIN_MINUTES = 30;

/** The course a learner left within the last `REJOIN_MINUTES`, for Learning to say so with Undo. */
export async function justLeft(db: Database, userId: string, courseId: string, now = new Date()) {
  const e = await enrolmentFor(db, userId, courseId);
  if (e?.status !== "left" || !e.endedAt || now.getTime() - e.endedAt.getTime() > REJOIN_MINUTES * 60_000)
    return null;
  const [c] = await db
    .select({ title: courses.title, archivedAt: courses.archivedAt })
    .from(courses)
    .where(eq(courses.id, courseId))
    .limit(1);
  return c && !c.archivedAt ? { courseId, title: c.title } : null;
}

/**
 * Undo of leaving a course, straight after: the same enrolment is active again with nothing else changed, so the
 * version, due date, access end, progress and where they were are all as they were before leaving. Refused once
 * `REJOIN_MINUTES` have passed, when enrolling again is the way back, as before.
 */
export async function rejoinCourse(
  db: Database,
  userId: string,
  courseId: string,
  now = new Date(),
): Promise<Result> {
  if (!(await justLeft(db, userId, courseId, now)))
    return {
      ok: false,
      message:
        "Leaving that course can no longer be undone. Enrol from the Catalogue if the course allows it.",
    };
  await db
    .update(enrolments)
    .set({ status: "active", endedAt: null })
    .where(
      and(eq(enrolments.courseId, courseId), eq(enrolments.userId, userId), eq(enrolments.status, "left")),
    );
  return { ok: true, message: "You are back on the course, where you left off." };
}

export async function enrolmentFor(db: Database, userId: string, courseId: string) {
  if (!UUID.test(courseId)) return null;
  const [e] = await db
    .select()
    .from(enrolments)
    .where(and(eq(enrolments.courseId, courseId), eq(enrolments.userId, userId)))
    .limit(1);
  return e ?? null;
}

// ---- Administrators' per-person changes ----

async function enrolmentWithCourse(db: Database, courseId: string, enrolmentId: string) {
  if (!UUID.test(enrolmentId)) return null;
  const [row] = await db
    .select({ e: enrolments, title: courses.title, name: user.name })
    .from(enrolments)
    .innerJoin(courses, eq(courses.id, enrolments.courseId))
    .innerJoin(user, eq(user.id, enrolments.userId))
    .where(and(eq(enrolments.id, enrolmentId), eq(enrolments.courseId, courseId)))
    .limit(1);
  return row ?? null;
}

export async function setDueDate(
  db: Database,
  actor: Actor,
  courseId: string,
  enrolmentId: string,
  date: string,
): Promise<Result> {
  const row = await enrolmentWithCourse(db, courseId, enrolmentId);
  if (!row) return { ok: false, message: "That enrolment could not be found." };
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date))
    return { ok: false, message: "Give the date as a calendar date." };
  const dueAt = date ? new Date(`${date}T23:59:59Z`) : null;
  await db.update(enrolments).set({ dueAt }).where(eq(enrolments.id, enrolmentId));
  await audit(db, actor, "course.due-date", row.title, {
    courseId,
    userId: row.e.userId,
    name: row.name,
    before: row.e.dueAt,
    after: dueAt,
  });
  return {
    ok: true,
    message: dueAt
      ? `${row.name} is now due by ${date.split("-").reverse().join("/")}.`
      : `${row.name} now has no due date.`,
  };
}

export async function removeEnrolment(
  db: Database,
  actor: Actor,
  courseId: string,
  enrolmentId: string,
): Promise<Result> {
  const row = await enrolmentWithCourse(db, courseId, enrolmentId);
  if (!row) return { ok: false, message: "That enrolment could not be found." };
  await db
    .update(enrolments)
    .set({ status: "removed", endedAt: new Date() })
    .where(eq(enrolments.id, enrolmentId));
  await audit(db, actor, "course.unenrol", row.title, { courseId, userId: row.e.userId, name: row.name });
  return { ok: true, message: `${row.name} has been removed from the course. Their record is kept.` };
}

/** Gives one person another attempt at an exam, on top of its limit. */
export async function extraAttempt(
  db: Database,
  actor: Actor,
  courseId: string,
  enrolmentId: string,
  itemId: string,
  reason: string,
  secret: string,
): Promise<Result> {
  const row = await enrolmentWithCourse(db, courseId, enrolmentId);
  if (!row) return { ok: false, message: "That enrolment could not be found." };
  const doc = await versionDoc(db, courseId, row.e.courseVersion);
  if (!doc?.modules.some((m) => m.items.some((i) => i.id === itemId && i.kind === "exam")))
    return { ok: false, message: "That exam is not part of the course." };
  await db
    .insert(examAdjustments)
    .values({
      courseId,
      itemId,
      userId: row.e.userId,
      extraAttempts: 1,
      note: await sealNote(secret, "Another attempt"),
      grantedBy: actor.id,
    })
    .onConflictDoUpdate({
      target: [examAdjustments.courseId, examAdjustments.itemId, examAdjustments.userId],
      set: {
        extraAttempts: sql`${examAdjustments.extraAttempts} + 1`,
        grantedBy: actor.id,
        grantedAt: new Date(),
      },
    });
  await audit(db, actor, "exam.extra-attempt", row.title, {
    courseId,
    itemId,
    userId: row.e.userId,
    name: row.name,
    reason: reason.trim().slice(0, 300),
  });
  return { ok: true, message: `${row.name} has another attempt at the exam.` };
}

// ---- A learner's progress ----

export interface LearnerCourse {
  enrolment: EnrolmentRow;
  doc: Course;
  progress: Progress;
  /** What is done, by the one rule (app/config/done-rule.ts, decision 0081), with when. */
  done: Record<string, string>;
  /** Items not done that wait on someone: evidence to be marked, a session's attendance, a session to go to. */
  waiting: Record<string, Waiting>;
}

/**
 * Everything done on an enrolment, by the one rule (`doneFrom`, decision 0081): from the learner's record of pages and
 * the like, practice checks answered, passed exams and finished packages, and from their evidence and their places on
 * live sessions; with what waits on someone at `now`.
 */
async function doneItems(
  db: Database,
  e: EnrolmentRow,
  doc: Course,
  now = new Date(),
): Promise<{ done: Record<string, string>; waiting: Record<string, Waiting> }> {
  // The record, the evidence and the places on live sessions are looked up at the same time.
  const [recorded, handedIn, booked] = await Promise.all([
    recordedItems(db, e, doc),
    db
      .select({
        itemId: evidenceSubmissions.itemId,
        status: evidenceSubmissions.status,
        decidedAt: evidenceSubmissions.decidedAt,
        handedInAt: evidenceSubmissions.handedInAt,
        updatedAt: evidenceSubmissions.updatedAt,
      })
      .from(evidenceSubmissions)
      .where(eq(evidenceSubmissions.enrolmentId, e.id)),
    db
      .select({
        itemId: liveBookings.itemId,
        attended: liveBookings.attended,
        markedAt: liveBookings.markedAt,
        bookedAt: liveBookings.bookedAt,
      })
      .from(liveBookings)
      .where(eq(liveBookings.enrolmentId, e.id)),
  ]);
  return doneFromRows(doc, recorded, handedIn, booked, now);
}

type EvidenceRow = {
  itemId: string;
  status: string;
  decidedAt: Date | null;
  handedInAt: Date | null;
  updatedAt: Date;
};
type BookingRow = { itemId: string; attended: string | null; markedAt: Date | null; bookedAt: Date };

/** What is done and what waits, by the one rule, from what was looked up for one enrolment. */
function doneFromRows(
  doc: Course,
  recorded: Record<string, string>,
  handedIn: EvidenceRow[],
  booked: BookingRow[],
  now: Date,
): { done: Record<string, string>; waiting: Record<string, Waiting> } {
  const evidence: Record<string, EvidenceRecord> = {};
  for (const s of handedIn)
    evidence[s.itemId] = {
      status: s.status as EvidenceRecord["status"],
      at: (s.decidedAt ?? s.handedInAt ?? s.updatedAt).toISOString(),
    };
  const sessions: Record<string, SessionRecord> = {};
  for (const b of booked)
    sessions[b.itemId] = {
      attended: (b.attended as SessionRecord["attended"]) ?? null,
      at: (b.markedAt ?? b.bookedAt).toISOString(),
    };
  const facts = { recorded, evidence, sessions };
  const done = doneFrom(doc, facts);
  return { done, waiting: waitingOn(doc, facts, done, now) };
}

/**
 * What the learner's record holds as done: pages and the like gone through, practice checks answered, SCORM items
 * done, exams passed.
 */
async function recordedItems(db: Database, e: EnrolmentRow, doc: Course): Promise<Record<string, string>> {
  const allItems = doc.modules.flatMap((m) => m.items);
  const checks = allItems.filter((i) => i.kind === "check").map((i) => i.id);
  const exams = allItems.filter((i) => i.kind === "exam").map((i) => i.id);
  const scorm = allItems.filter(
    (i): i is Extract<Item, { kind: "scorm" }> => i.kind === "scorm" && i.packageId !== "",
  );
  // Each kind of record is looked up at the same time (each waits on the database), then read in this order.
  const [progress, answered, passed, scormDone] = await Promise.all([
    db.select().from(itemProgress).where(eq(itemProgress.enrolmentId, e.id)),
    // A practice check is gone through once the learner has answered it since they last started the course, so going
    // back over earlier pages never undoes it.
    checks.length
      ? db
          .select({ itemId: questionResponses.itemId, at: sql<Date>`max(${questionResponses.answeredAt})` })
          .from(questionResponses)
          .where(
            and(
              eq(questionResponses.userId, e.userId),
              eq(questionResponses.courseId, e.courseId),
              eq(questionResponses.context, "check"),
              inArray(questionResponses.itemId, checks),
              e.resetAt ? gte(questionResponses.answeredAt, e.resetAt) : undefined,
            ),
          )
          .groupBy(questionResponses.itemId)
      : [],
    exams.length
      ? db
          .select({ itemId: examAttempts.itemId, at: examAttempts.submittedAt, passed: examAttempts.passed })
          .from(examAttempts)
          .where(
            and(
              eq(examAttempts.courseId, e.courseId),
              eq(examAttempts.userId, e.userId),
              inArray(examAttempts.itemId, exams),
              isNotNull(examAttempts.passed),
              e.resetAt ? gte(examAttempts.startedAt, e.resetAt) : undefined,
            ),
          )
      : [],
    scorm.length ? scormItemsDone(db, e, scorm) : [],
  ]);
  return recordedFrom(progress, answered, passed, scormDone);
}

/** The learner's record as done, from what was looked up: pages, checks answered, exams passed, SCORM items done. */
function recordedFrom(
  progress: { itemId: string; doneAt: Date }[],
  answered: { itemId: string | null; at: Date | string }[],
  passed: { itemId: string; at: Date | null; passed: boolean | null }[],
  scormDone: string[],
): Record<string, string> {
  const done: Record<string, string> = {};
  for (const r of progress) done[r.itemId] = r.doneAt.toISOString();
  for (const r of answered) if (r.itemId) done[r.itemId] ??= new Date(r.at).toISOString();
  // Whether each passed is stored encrypted, so it is read here (decision 0059).
  for (const p of passed) if (p.passed && p.at) done[p.itemId] = p.at.toISOString();
  for (const id of scormDone) done[id] = new Date().toISOString();
  return done;
}

/** The SCORM items of a course a learner has finished, each package's result looked up at the same time. */
async function scormItemsDone(
  db: Database,
  e: EnrolmentRow,
  scorm: Extract<Item, { kind: "scorm" }>[],
): Promise<string[]> {
  const pkgs = await db
    .select()
    .from(scormPackages)
    .where(
      inArray(
        scormPackages.id,
        scorm.map((s) => s.packageId),
      ),
    );
  const results = await Promise.all(
    scorm.map(async (it) => {
      const pkg = pkgs.find((p) => p.id === it.packageId);
      if (!pkg) return null;
      const r = await itemResult(
        db,
        { courseId: e.courseId, itemId: it.id, userId: e.userId, packageRev: it.packageRev },
        it,
        runtimeVersion(pkg.version),
        pkg.info as PackageInfo,
        e.resetAt,
      );
      return r.done ? it.id : null;
    }),
  );
  return results.filter((id): id is string => id !== null);
}

/**
 * Many of a person's courses at once, each as `learnerCourse` gives it, in the order given: what is done on all of
 * them is read together. A course whose newer version the person moves to now (at a safe point) is loaded on its own,
 * as that changes their enrolment.
 */
async function learnerCourses(
  db: Database,
  userId: string,
  list: readonly EnrolmentRow[],
  now: Date,
  readOnly: boolean,
): Promise<(LearnerCourse | null)[]> {
  const live = list.filter((e) => e.status === "active" || e.status === "completed");
  if (live.length === 0) return list.map(() => null);
  const keyOf = (e: EnrolmentRow) => `${e.courseId}:${e.courseVersion}`;
  const keys = [...new Set(live.map(keyOf))];
  const ids = [...new Set(live.map((e) => e.courseId))];
  const [read, rows] = await Promise.all([
    Promise.all(
      keys.map((k) => {
        const [courseId, version] = k.split(":");
        return versionDoc(db, courseId as string, Number(version));
      }),
    ),
    db.select().from(courses).where(inArray(courses.id, ids)),
  ]);
  const docs = new Map(keys.map((k, i) => [k, read[i] ?? null]));
  const course = new Map(rows.map((c) => [c.id, c]));
  const found = await doneMany(db, live, docs, now);
  // A course the person moves on to a newer version of now: its published version is needed to tell.
  const moving = async (e: EnrolmentRow, done: Record<string, string>) => {
    const c = course.get(e.courseId);
    if (readOnly || e.status !== "active" || !c || c.isTemplate || c.publishedVersion === null) return false;
    if (c.publishedVersion <= e.courseVersion) return false;
    const pub = await versionDoc(db, e.courseId, c.publishedVersion);
    return Boolean(pub && pub.rules.newVersion === "move" && atSafePoint(docs.get(keyOf(e)) as Course, done));
  };
  return Promise.all(
    list.map(async (e) => {
      const doc = docs.get(keyOf(e));
      const got = found.get(e.id);
      if (!doc || !got || (e.status !== "active" && e.status !== "completed")) return null;
      if (await moving(e, got.done)) return learnerCourse(db, userId, e.courseId, now, readOnly);
      const progress = courseProgress(doc, { done: got.done, now, accessEndsAt: e.accessEndsAt });
      return { enrolment: e, doc, progress, done: got.done, waiting: got.waiting };
    }),
  );
}

/** Loads a learner's course, moving them to the newest version at a safe point if the course says so. */
export async function learnerCourse(
  db: Database,
  userId: string,
  courseId: string,
  now = new Date(),
  /** True while an administrator views as the learner: nothing is changed. */
  readOnly = false,
): Promise<LearnerCourse | null> {
  let e = await enrolmentFor(db, userId, courseId);
  if (!e || (e.status !== "active" && e.status !== "completed")) return null;
  let doc = await versionDoc(db, courseId, e.courseVersion);
  if (!doc) return null;
  // What is done, and the published version (in case the person moves to it), at the same time.
  const [found, pub] = await Promise.all([doneItems(db, e, doc, now), publishedCourse(db, courseId)]);
  let { done, waiting } = found;
  if (
    !readOnly &&
    pub &&
    pub.version > e.courseVersion &&
    pub.doc.rules.newVersion === "move" &&
    e.status === "active" &&
    atSafePoint(doc, done)
  ) {
    [e] = await db
      .update(enrolments)
      .set({ courseVersion: pub.version })
      .where(eq(enrolments.id, e.id))
      .returning();
    if (!e) return null;
    doc = pub.doc;
    ({ done, waiting } = await doneItems(db, e, doc, now));
  }
  const progress = courseProgress(doc, { done, now, accessEndsAt: e.accessEndsAt });
  return { enrolment: e, doc, progress, done, waiting };
}

/**
 * Whether a person may see a course, and how. The course itself, its own page and the catalogue all go by this:
 * someone on the course sees it; anyone else sees it only while it is published, not archived and open to them,
 * and is told who a course is for when it is for people who meet a rule they do not meet.
 */
export type CourseAccess =
  | { kind: "enrolled"; lc: LearnerCourse }
  | { kind: "open"; pub: NonNullable<Awaited<ReturnType<typeof publishedCourse>>>; canEnrol: boolean }
  | { kind: "barred"; title: string; message: string }
  | { kind: "none" };

export async function courseAccess(
  db: Database,
  userId: string,
  courseId: string,
  now = new Date(),
  /** True while an administrator views as the learner: nothing is changed. */
  readOnly = false,
): Promise<CourseAccess> {
  const lc = await learnerCourse(db, userId, courseId, now, readOnly);
  if (lc) return { kind: "enrolled", lc };
  const pub = await publishedCourse(db, courseId);
  if (!pub || pub.row.archivedAt) return { kind: "none" };
  if (visibleTo(pub.doc, await audienceOf(db, userId)))
    return { kind: "open", pub, canEnrol: pub.doc.access.selfEnrol };
  if (pub.doc.access.visibility === "rule")
    return {
      kind: "barred",
      title: pub.doc.details.title,
      message: pub.doc.access.rule.message.trim() || RULE_MESSAGE,
    };
  return { kind: "none" };
}

/**
 * The kinds of item a learner records as done themselves, by reaching the end: a page, a video, a document, slides,
 * a recording or a worked example. A feedback form is done by sending it (`saveFormAnswers`), a scenario by a path of
 * choices that ends well (`finishScenario`), an evidence task once accepted and a live session once attended
 * (decision 0077); checks, exams and packages by their own results.
 */
export const LEARNER_DONE_KINDS: readonly Item["kind"][] = [
  "page",
  "video",
  "document",
  "slides",
  "audio",
  "example",
];

/**
 * Records a scenario as done when the learner's choices, followed from the first decision, reach a good ending (or the
 * end of a scenario without endings). Any other path is refused: a choice that is not the decision's own, choices
 * after an ending, or an ending that is not a good one, which the learner can try again.
 */
export async function finishScenario(
  db: Database,
  userId: string,
  courseId: string,
  itemId: string,
  raw: string,
  opts: { siteName: string },
): Promise<Result<{ completed: boolean }>> {
  const lc = await learnerCourse(db, userId, courseId);
  if (!lc) return { ok: false, message: "You are not on this course." };
  const it = lc.doc.modules.flatMap((m) => m.items).find((i) => i.id === itemId);
  if (it?.kind !== "scenario") return { ok: false, message: "That is not a scenario." };
  const status = lc.progress.items[itemId];
  if (status?.state === "locked")
    return { ok: false, message: status.reason ?? "That item is not open yet." };
  let path: unknown;
  try {
    path = JSON.parse(raw.slice(0, 4_000));
  } catch {
    return { ok: false, message: "Those choices could not be read." };
  }
  if (!Array.isArray(path) || path.some((c) => typeof c !== "string"))
    return { ok: false, message: "Those choices could not be read." };
  const r = walk(it, path as string[]);
  if (!r.ok || !r.finished) return { ok: false, message: "Those choices do not finish the scenario." };
  if (!r.good) return { ok: false, message: "That ending is not a good one yet: try the scenario again." };
  await db.insert(itemProgress).values({ enrolmentId: lc.enrolment.id, itemId }).onConflictDoNothing();
  await touch(db, lc.enrolment);
  const completed = await refreshCompletion(db, userId, courseId, opts);
  return { ok: true, completed, message: "Done." };
}

/** Marks an item done, if it is one the learner records and is open to them. Then checks for completion. */
export async function markDone(
  db: Database,
  userId: string,
  courseId: string,
  itemId: string,
  opts: { siteName: string },
): Promise<Result<{ completed: boolean }>> {
  const lc = await learnerCourse(db, userId, courseId);
  if (!lc) return { ok: false, message: "You are not on this course." };
  const it = lc.doc.modules.flatMap((m) => m.items).find((i) => i.id === itemId);
  if (!it || !LEARNER_DONE_KINDS.includes(it.kind))
    return { ok: false, message: "That item cannot be marked done." };
  const status = lc.progress.items[itemId];
  if (status?.state === "locked")
    return { ok: false, message: status.reason ?? "That item is not open yet." };
  await db.insert(itemProgress).values({ enrolmentId: lc.enrolment.id, itemId }).onConflictDoNothing();
  await touch(db, lc.enrolment);
  const completed = await refreshCompletion(db, userId, courseId, opts);
  return { ok: true, completed, message: "Done." };
}

/**
 * Saves a learner's answers to a feedback form (decision 0074) and records the form as done. Each answer must be one
 * of its question's own answers, every question answered, and the comment at most 1,000 characters where the form
 * asks for one; anything else is refused. Sending again replaces the answers.
 */
export async function saveFormAnswers(
  db: Database,
  userId: string,
  courseId: string,
  itemId: string,
  raw: string,
  opts: { siteName: string },
): Promise<Result<{ completed: boolean }>> {
  const lc = await learnerCourse(db, userId, courseId);
  if (!lc) return { ok: false, message: "You are not on this course." };
  const it = lc.doc.modules.flatMap((m) => m.items).find((i) => i.id === itemId);
  if (it?.kind !== "form") return { ok: false, message: "That is not a form." };
  const status = lc.progress.items[itemId];
  if (status?.state === "locked")
    return { ok: false, message: status.reason ?? "That item is not open yet." };
  let sent: unknown;
  try {
    sent = JSON.parse(raw.slice(0, 20_000));
  } catch {
    return { ok: false, message: "Those answers could not be read." };
  }
  const answersIn = (sent as { answers?: unknown })?.answers;
  const commentIn = (sent as { comment?: unknown })?.comment ?? "";
  if (typeof answersIn !== "object" || answersIn === null || typeof commentIn !== "string")
    return { ok: false, message: "Those answers could not be read." };
  const answers: Record<string, string> = {};
  for (const q of it.questions) {
    const a = (answersIn as Record<string, unknown>)[q.id];
    if (typeof a !== "string" || !q.choices.includes(a) || !a.trim())
      return { ok: false, message: "Answer every question with one of its answers." };
    answers[q.id] = a;
  }
  if (Object.keys(answersIn).some((k) => !(k in answers)))
    return { ok: false, message: "Those answers are not for this form." };
  const comment = it.comment ? commentIn.trim() : "";
  if (comment.length > 1_000) return { ok: false, message: "Keep the comment to 1,000 characters." };
  const value = { answers, comment };
  await db
    .insert(formResponses)
    .values({ enrolmentId: lc.enrolment.id, itemId, answers: value })
    .onConflictDoUpdate({
      target: [formResponses.enrolmentId, formResponses.itemId],
      set: { answers: value, answeredAt: new Date() },
    });
  await db.insert(itemProgress).values({ enrolmentId: lc.enrolment.id, itemId }).onConflictDoNothing();
  await touch(db, lc.enrolment);
  const completed = await refreshCompletion(db, userId, courseId, opts);
  return { ok: true, completed, message: "Thank you: your answers are in." };
}

/**
 * The answers to a course's feedback forms, counted (decision 0074): for each form, how many sent it, how many
 * chose each answer, and the comments, never with who wrote them.
 */
export async function formSummaries(
  db: Database,
  courseId: string,
  doc: Course,
): Promise<
  Record<string, { sent: number; counts: Record<string, Record<string, number>>; comments: string[] }>
> {
  const forms = doc.modules.flatMap((m) => m.items).filter((i) => i.kind === "form");
  if (forms.length === 0) return {};
  const rows = await db
    .select({ itemId: formResponses.itemId, answers: formResponses.answers })
    .from(formResponses)
    .innerJoin(enrolments, eq(enrolments.id, formResponses.enrolmentId))
    .where(
      and(
        eq(enrolments.courseId, courseId),
        inArray(
          formResponses.itemId,
          forms.map((f) => f.id),
        ),
      ),
    );
  const out: Record<
    string,
    { sent: number; counts: Record<string, Record<string, number>>; comments: string[] }
  > = {};
  for (const f of forms) out[f.id] = { sent: 0, counts: {}, comments: [] };
  for (const r of rows) {
    const sum = out[r.itemId];
    const v = r.answers as { answers?: Record<string, string>; comment?: string } | null;
    if (!sum || !v) continue;
    sum.sent += 1;
    for (const [q, a] of Object.entries(v.answers ?? {})) {
      const c = sum.counts[q] ?? {};
      c[a] = (c[a] ?? 0) + 1;
      sum.counts[q] = c;
    }
    if (v.comment?.trim()) sum.comments.push(v.comment.trim());
  }
  return out;
}

/**
 * Saves the learner's place (docs/features/course-view.md, section 4): the item they opened, when, and the device
 * it was on, described in words. Only an item of the version they are on is saved; nothing else changes.
 */
export async function savePlace(
  db: Database,
  userId: string,
  courseId: string,
  itemId: string,
  device: string,
  now = new Date(),
): Promise<boolean> {
  const e = await enrolmentFor(db, userId, courseId);
  if (!e || (e.status !== "active" && e.status !== "completed")) return false;
  const doc = await versionDoc(db, courseId, e.courseVersion);
  if (!doc?.modules.some((m) => m.items.some((i) => i.id === itemId))) return false;
  await db
    .update(enrolments)
    .set({ placeItemId: itemId, placeAt: now, placeDevice: device.slice(0, 80) })
    .where(eq(enrolments.id, e.id));
  return true;
}

/**
 * Starting again (docs/features/course-view.md, section 3): the place goes back to the course's first page. Nothing
 * else changes: what is done, results, records and certificates all stay.
 */
export async function startAgain(db: Database, userId: string, courseId: string): Promise<string | null> {
  const e = await enrolmentFor(db, userId, courseId);
  if (!e || (e.status !== "active" && e.status !== "completed")) return null;
  const doc = await versionDoc(db, courseId, e.courseVersion);
  const first = doc?.modules.flatMap((m) => m.items)[0];
  if (!first) return null;
  await db
    .update(enrolments)
    .set({ placeItemId: first.id, placeAt: new Date() })
    .where(eq(enrolments.id, e.id));
  return first.id;
}

/** Notes that a learner has started a course. */
export async function touch(db: Database, e: EnrolmentRow) {
  if (!e.startedAt) await db.update(enrolments).set({ startedAt: new Date() }).where(eq(enrolments.id, e.id));
}

/** Completes the course if its rules are now met, and issues the certificate. Returns true if it completed now. */
export async function refreshCompletion(
  db: Database,
  userId: string,
  courseId: string,
  opts: { siteName: string },
): Promise<boolean> {
  const lc = await learnerCourse(db, userId, courseId);
  if (lc?.enrolment.status !== "active" || !lc.progress.complete) return false;
  const now = new Date();
  const [updated] = await db
    .update(enrolments)
    .set({ status: "completed", completedAt: now })
    .where(and(eq(enrolments.id, lc.enrolment.id), eq(enrolments.status, "active")))
    .returning();
  if (!updated) return false;
  const certificateId =
    lc.doc.rules.certificate === "standard" ? await issueCertificate(db, updated, lc.doc, now) : null;
  void opts;
  // Add-ons that act on these events (docs/features/add-ons.md) are told once both are saved.
  await emitAddonEvent(db, "course.completed", { userId, courseId });
  if (certificateId) await emitAddonEvent(db, "certificate.issued", { userId, courseId, certificateId });
  return true;
}

/** The audit action that records finishing taken back; Home reads it to tell the learner. */
export const TAKEN_BACK = "course.completion-taken-back";

/**
 * Takes finishing back when what made the course done no longer is (decision 0081): staff marked a session Did not
 * attend after Attended, or evidence Needs more after it counted. The course is no longer finished, its certificate is
 * withdrawn, and it is recorded, which is how Home tells the learner. Nothing happens while the course is still done
 * by its rules, or was never finished. Returns what the learner is told when it was taken back, or null.
 */
export async function takeBackCompletion(
  db: Database,
  actor: Actor & { id: string },
  userId: string,
  courseId: string,
  why: { kind: "attendance" | "evidence"; itemId: string },
): Promise<string | null> {
  const lc = await learnerCourse(db, userId, courseId);
  if (lc?.enrolment.status !== "completed" || lc.progress.complete) return null;
  const [reopened] = await db
    .update(enrolments)
    .set({ status: "active", completedAt: null })
    .where(and(eq(enrolments.id, lc.enrolment.id), eq(enrolments.status, "completed")))
    .returning({ id: enrolments.id });
  if (!reopened) return null;
  // The certificate is kept and marked withdrawn, with when and why: its code then says so, and it is no longer
  // offered or counted. Finishing again issues a new one.
  const withdrawn = await db
    .update(certificates)
    .set({ withdrawnAt: new Date(), withdrawnReason: withdrawnReasonWords(why.kind) })
    .where(and(eq(certificates.enrolmentId, lc.enrolment.id), isNull(certificates.withdrawnAt)))
    .returning({ number: certificates.number });
  const item = lc.doc.modules.flatMap((m) => m.items).find((i) => i.id === why.itemId);
  const words = takenBackWords({
    why: why.kind,
    item: item?.title ?? "An item",
    course: lc.doc.details.title,
    certificate: withdrawn.length > 0,
  });
  await db.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: actor.kind,
    action: TAKEN_BACK,
    target: lc.doc.details.title,
    details: {
      userId,
      courseId,
      itemId: why.itemId,
      why: why.kind,
      // What the learner is told on Home, in the words it was taken back with.
      words,
      certificates: withdrawn.map((c) => c.number),
    },
  });
  return words;
}

/**
 * Finishing taken back in the last 30 days on courses the learner has not finished again since, with what they are
 * told (decision 0081): Home lists each under Actions.
 */
export async function takenBack(
  db: Database,
  userId: string,
  now = new Date(),
): Promise<{ courseId: string; title: string; words: string; at: string }[]> {
  const rows = await db
    .select({ at: auditEvents.occurredAt, target: auditEvents.target, details: auditEvents.details })
    .from(auditEvents)
    .where(
      and(
        eq(auditEvents.action, TAKEN_BACK),
        sql`${auditEvents.details}->>'userId' = ${userId}`,
        gte(auditEvents.occurredAt, new Date(now.getTime() - 30 * 86_400_000)),
      ),
    )
    .orderBy(desc(auditEvents.occurredAt));
  const out: { courseId: string; title: string; words: string; at: string }[] = [];
  for (const r of rows) {
    const d = (r.details ?? {}) as { courseId?: string; words?: string };
    if (!d.courseId || out.some((o) => o.courseId === d.courseId)) continue;
    const e = await enrolmentFor(db, userId, d.courseId);
    if (e?.status !== "active") continue;
    out.push({
      courseId: d.courseId,
      title: String(r.target ?? ""),
      words: d.words ?? "",
      at: r.at.toISOString(),
    });
  }
  return out;
}

const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
function certificateNumber(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const chars = [...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join("");
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}

/** Issues the certificate, with its expiry date when the course sets how long certificates last, and returns its id. */
async function issueCertificate(
  db: Database,
  e: EnrolmentRow,
  doc: Course,
  completedAt: Date,
): Promise<string> {
  const [person] = await db.select({ name: user.name }).from(user).where(eq(user.id, e.userId)).limit(1);
  const [org] = await db
    .select({ name: groups.name })
    .from(groupMembers)
    .innerJoin(groups, eq(groups.id, groupMembers.groupId))
    .where(eq(groupMembers.userId, e.userId))
    .orderBy(asc(groups.name))
    .limit(1);
  for (let i = 0; i < 5; i++) {
    const inserted = await db
      .insert(certificates)
      .values({
        number: certificateNumber(),
        enrolmentId: e.id,
        userId: e.userId,
        courseId: e.courseId,
        courseVersion: e.courseVersion,
        learnerName: person?.name ?? "",
        courseTitle: doc.details.title,
        organisation: org?.name ?? "",
        cpdHours: doc.details.cpdHours,
        courseLogoKey: shownLogo(doc.theme)?.imageKey ?? null,
        completedAt,
        // Fixed when it is issued, like everything else printed on it: changing the course later does not move it.
        expiresAt: certificateExpiresAt(completedAt, doc.rules.certificateMonths),
      })
      .onConflictDoNothing()
      .returning({ id: certificates.id });
    if (inserted[0]) return inserted[0].id;
  }
  throw new Error("A certificate number could not be found.");
}

// ---- Lists ----

/** The modules a learner's made plan says they know (decision 0073): passed over by what is next. */
export const knownModules = (plan: unknown): string[] => {
  const p = planFrom(plan);
  return p?.madeAt ? p.known : [];
};

export interface CourseCardData extends Omit<CourseFigures, "minutesLeft"> {
  courseId: string;
  title: string;
  imageKey: string;
  /** The time worked out from the content, as the course home gives it. */
  minutes: number | null;
  cpdHours: number | null;
  status: LearnerStatus;
  percent: number;
  due: string | null;
  shortDescription: string;
  /** Required items done, of those that count towards finishing. */
  requiredDone: number;
  requiredTotal: number;
  /** The course's own icon, or null for its automatic one. */
  icon: CourseIconData | null;
  /** Shown under the icon in place of the title, when the course has one. */
  shortName: string;
  /** True once the person has opened the course. */
  started: boolean;
  /** Roughly how many minutes are left, as the course home says it; null when the time is not known. */
  minutesLeft: number | null;
  /** When the course was assigned: Learning keeps courses in this order. */
  enrolledAt: string;
}

/** A learner's courses, finished and not, newest first: for Home, search and the pages that choose a next course. */
export async function myCourses(
  db: Database,
  userId: string,
  now = new Date(),
  readOnly = false,
): Promise<CourseCardData[]> {
  if (!readOnly) await ensureGroupEnrolments(db, userId);
  const rows = await db
    .select()
    .from(enrolments)
    .where(and(eq(enrolments.userId, userId), inArray(enrolments.status, ["active", "completed"])))
    .orderBy(desc(enrolments.enrolledAt), asc(enrolments.id));
  const out: CourseCardData[] = [];
  // All the person's courses are worked out together, from a few questions to the database rather than several for
  // each course (Home, Learning, the catalogue and search each show every course a person is on).
  const all = await learnerCourses(db, userId, rows, now, readOnly);
  for (const [i, e] of rows.entries()) {
    const lc = all[i];
    if (!lc) continue;
    const d = lc.doc.details;
    const finished = lc.enrolment.status === "completed";
    const requiredDone = finished ? lc.progress.requiredTotal : lc.progress.requiredDone;
    // Opened once is started: a lesson opened, even if not yet done, makes Start into Continue (decision 0081).
    const started = Boolean(lc.enrolment.startedAt) || Boolean(lc.enrolment.placeItemId) || requiredDone > 0;
    // The same lessons, progress and time as the course home (docs/features/course-view.md, section 2).
    const figures = courseFigures(lc.doc, {
      done: lc.done,
      placeId: lc.enrolment.placeItemId,
      finished,
      begun: started,
      known: knownModules(lc.enrolment.plan),
      locked: (id) => lc.progress.items[id]?.state === "locked",
      waiting: lc.waiting,
    });
    out.push({
      ...figures,
      courseId: e.courseId,
      title: d.title,
      imageKey: d.imageKey,
      cpdHours: d.cpdHours,
      status:
        lc.enrolment.status === "completed"
          ? "Complete"
          : learnerStatus(
              {
                complete: false,
                requiredDone: lc.progress.requiredDone,
                started,
              },
              lc.enrolment.dueAt,
              now,
            ),
      percent: lc.enrolment.status === "completed" ? 100 : lc.progress.percent,
      due: lc.enrolment.dueAt?.toISOString() ?? null,
      shortDescription: d.shortDescription,
      requiredDone,
      requiredTotal: lc.progress.requiredTotal,
      icon: d.icon,
      shortName: d.shortName,
      started,
      enrolledAt: lc.enrolment.enrolledAt.toISOString(),
    });
  }
  return out;
}

/**
 * Learning (docs/features/learner-design.md, section 5): only the courses still to do, in the order they were
 * assigned (oldest first), with how many there are, how many are overdue and how many are due this week.
 * Finished courses are on Record.
 */
export async function myLearning(
  db: Database,
  userId: string,
  now = new Date(),
  readOnly = false,
): Promise<{ courses: CourseCardData[]; counts: LearningCounts }> {
  const courses = inAssignedOrder(await myCourses(db, userId, now, readOnly));
  return { courses, counts: learningCounts(courses) };
}

/** Published courses a learner can see, with whether they can enrol themselves. */
export async function catalogue(
  db: Database,
  userId: string,
  lists: CatalogueLists = { categories: [], tags: [] },
) {
  // Who the person is, the published courses and their enrolments, at the same time; then each course's published
  // version, all at once.
  const [who, published, mine] = await Promise.all([
    audienceOf(db, userId),
    db
      .select()
      .from(courses)
      .where(
        and(
          eq(courses.isTemplate, false),
          isNotNull(courses.publishedVersion),
          sql`${courses.archivedAt} is null`,
        ),
      )
      .orderBy(asc(courses.title)),
    db
      .select({ courseId: enrolments.courseId, status: enrolments.status })
      .from(enrolments)
      .where(eq(enrolments.userId, userId)),
  ]);
  const docs = await Promise.all(published.map((c) => versionDoc(db, c.id, c.publishedVersion as number)));
  const out = [];
  for (const [i, c] of published.entries()) {
    const doc = docs[i];
    if (!doc || !visibleTo(doc, who)) continue;
    const e = mine.find((m) => m.courseId === c.id);
    out.push({
      ...catalogueEntry(c.id, doc, lists),
      enrolled: e?.status === "active" || e?.status === "completed",
      canEnrol: doc.access.selfEnrol,
    });
  }
  return out;
}

/** What a catalogue card shows about a course, from its published version. */
function catalogueEntry(courseId: string, doc: Course, lists: CatalogueLists) {
  return {
    courseId,
    title: doc.details.title,
    shortDescription: doc.details.shortDescription,
    imageKey: doc.details.imageKey,
    cpdHours: doc.details.cpdHours,
    icon: doc.details.icon,
    cover: doc.details.cover,
    // The time and parts as the course home gives them: worked out from the content, not counting an exam.
    ...length(doc),
    certificate: doc.rules.certificate === "standard",
    category: categoryName(lists, doc.details.category),
    categoryKey: findEntry(lists.categories, doc.details.category)?.key ?? "",
    tags: tagNames(lists, doc.details.tags),
    tagKeys: doc.details.tags.flatMap((t) => findEntry(lists.tags, t)?.key ?? []),
  };
}

/**
 * Courses as people who are not signed in may see them (decision 42, the public course pages): of the ids given,
 * those published, not archived and visible to everyone, in title order, with what their cards show.
 */
export async function publicCatalogue(db: Database, courseIds: string[], lists: CatalogueLists) {
  const out: ReturnType<typeof catalogueEntry>[] = [];
  const pubs = await Promise.all(courseIds.map((id) => publishedCourse(db, id)));
  for (const [i, id] of courseIds.entries()) {
    const pub = pubs[i];
    if (!pub || pub.row.archivedAt || pub.doc.access.visibility !== "everyone") continue;
    out.push(catalogueEntry(id, pub.doc, lists));
  }
  return out.sort((a, b) => a.title.localeCompare(b.title, "en-GB"));
}

/**
 * The course home for someone not signed in (decision 42): what the course home shows anyone not on the course,
 * from the published version, for a course everyone can see. Only what the page already shows: never the content.
 */
export async function publicCoursePage(
  db: Database,
  courseId: string,
  lists: CatalogueLists = { categories: [], tags: [] },
  now = new Date(),
): Promise<CoursePage | null> {
  const pub = await publishedCourse(db, courseId);
  if (!pub || pub.row.archivedAt || pub.doc.access.visibility !== "everyone") return null;
  const doc = pub.doc;
  const d = doc.details;
  const parts = courseParts(doc, {});
  return {
    courseId,
    title: d.title,
    summary: d.shortDescription,
    category: categoryName(lists, d.category),
    icon: d.icon,
    cover: d.cover,
    scheme: doc.theme?.scheme ?? null,
    logo: shownLogo(doc.theme),
    minutes: courseTime(doc),
    cpdHours: d.cpdHours,
    passMark: finalPassMark(doc),
    outcomes: d.outcomes.map((o) => o.trim()).filter(Boolean),
    certificate: doc.rules.certificate === "standard",
    certificateMonths: doc.rules.certificateMonths ?? null,
    audience: d.audience.trim(),
    level: levelName(d.level),
    ...(await versionDates(db, courseId, pub.version)),
    standing: offeredStanding(doc.access.selfEnrol),
    percent: 0,
    requiredDone: 0,
    requiredTotal: parts.length,
    started: false,
    minutesLeft: courseTime(doc),
    status: null,
    due: null,
    completedAt: null,
    parts,
    held: null,
    view: aboutView(doc, { done: {}, placeId: null, placeAt: null, finished: false, begun: false, now }),
  };
}

/** A course's time and number of parts as its course home gives them. */
function length(doc: Course) {
  const f = courseFigures(doc, { done: {}, placeId: null, finished: false, begun: false });
  return { minutes: f.minutes, atLeast: f.atLeast, parts: f.parts };
}

export type CatalogueCard = Awaited<ReturnType<typeof catalogue>>[number] & {
  /** Where the person stands with the course, which decides the card's button. */
  standing: Standing;
};

/**
 * The Catalogue's cards (docs/features/learner-design.md, section 5): every published course the person can see,
 * each with where they stand on it. A course they are on shows as the version they are on.
 */
export async function catalogueCards(
  db: Database,
  userId: string,
  lists: CatalogueLists = { categories: [], tags: [] },
  now = new Date(),
  readOnly = false,
): Promise<CatalogueCard[]> {
  // The person's courses and those on offer, at the same time.
  const [own, offered] = await Promise.all([
    myCourses(db, userId, now, readOnly),
    catalogue(db, userId, lists),
  ]);
  const mine = new Map(own.map((c) => [c.courseId, c]));
  return offered.map((c) => {
    const own = mine.get(c.courseId);
    return {
      ...c,
      // Someone on the course sees the version they are on, as its course home shows it.
      ...(own ? { minutes: own.minutes, atLeast: own.atLeast, parts: own.parts } : {}),
      standing: own ? enrolledStanding(own.status === "Complete", own.started) : offeredStanding(c.canEnrol),
    };
  });
}

/** The course home (docs/features/learner-design.md, section 5): everything it shows about one course to one person. */
export interface CoursePage {
  courseId: string;
  title: string;
  summary: string;
  /** The category's name, or "" when the course has none. */
  category: string;
  icon: CourseIconData | null;
  cover: CourseCoverData | null;
  /** The course's own colour scheme (decision 0089), or null for the site's colours. */
  scheme: CourseScheme | null;
  /** The course's logo, when it has one that learners are shown. */
  logo: CourseLogo | null;
  standing: Standing;
  /** Progress, for someone on the course; noughts for anyone else. */
  percent: number;
  requiredDone: number;
  requiredTotal: number;
  started: boolean;
  minutesLeft: number | null;
  /** The person's status on the course, or null when they are not on it. */
  status: LearnerStatus | null;
  due: string | null;
  /** When the person completed the course, once they have. */
  completedAt: string | null;
  minutes: number | null;
  cpdHours: number | null;
  /** The pass mark of the exam the course ends with; null when it has none. */
  passMark: number | null;
  outcomes: string[];
  parts: CoursePart[];
  /** Whether finishing the course gives a certificate. */
  certificate: boolean;
  /** How many months a certificate issued now lasts; null when it never expires. */
  certificateMonths: number | null;
  /** The certificate the person already holds for it, if any. */
  held: RecordCertificate | null;
  audience: string;
  /** The course's level in words ("Introductory"), or "" when none is set. */
  level: string;
  /** When the version shown was published. */
  publishedAt: string | null;
  /** When that version was approved in review, where it went through one. */
  approvedAt: string | null;
  /** What the course view adds (docs/features/course-view.md, section 2): time worked out from the content, the
   * parts, how it is assessed, and the learner's place. */
  view: AboutView;
}

/** When a version was published and, where it went through review, when it was approved. */
async function versionDates(db: Database, courseId: string, version: number) {
  const [v] = await db
    .select({ publishedAt: courseVersions.publishedAt })
    .from(courseVersions)
    .where(and(eq(courseVersions.courseId, courseId), eq(courseVersions.version, version)))
    .limit(1);
  if (!v) return { publishedAt: null, approvedAt: null };
  const [round] = await db
    .select({ closedAt: reviewRounds.closedAt })
    .from(reviewRounds)
    .where(
      and(
        eq(reviewRounds.courseId, courseId),
        eq(reviewRounds.outcome, "approved"),
        isNotNull(reviewRounds.closedAt),
        lte(reviewRounds.closedAt, v.publishedAt),
      ),
    )
    .orderBy(desc(reviewRounds.closedAt))
    .limit(1);
  return {
    publishedAt: v.publishedAt.toISOString(),
    approvedAt: round?.closedAt?.toISOString() ?? null,
  };
}

/**
 * The course home for one person, under the same rules as the course itself (`courseAccess`): the page for someone
 * on the course or able to see it, who the course is for when a rule bars them, and nothing otherwise. Someone on
 * the course sees the version they are on; anyone else sees the published one.
 */
export async function coursePage(
  db: Database,
  userId: string,
  courseId: string,
  opts: { now?: Date; readOnly?: boolean; lists?: CatalogueLists } = {},
): Promise<
  { kind: "page"; page: CoursePage } | { kind: "barred"; title: string; message: string } | { kind: "none" }
> {
  const now = opts.now ?? new Date();
  const access = await courseAccess(db, userId, courseId, now, opts.readOnly ?? false);
  if (access.kind === "none" || access.kind === "barred") return access;
  const lists = opts.lists ?? { categories: [], tags: [] };
  const doc = access.kind === "enrolled" ? access.lc.doc : access.pub.doc;
  const version = access.kind === "enrolled" ? access.lc.enrolment.courseVersion : access.pub.version;
  const d = doc.details;
  // The version's dates and, for someone on the course, their certificate, at the same time.
  const [dates, cert] = await Promise.all([
    versionDates(db, courseId, version),
    access.kind === "enrolled"
      ? db
          .select()
          .from(certificates)
          .where(and(eq(certificates.enrolmentId, access.lc.enrolment.id), isNull(certificates.withdrawnAt)))
          .orderBy(desc(certificates.issuedAt))
          .limit(1)
          .then((r) => r[0])
      : undefined,
  ]);
  const base = {
    courseId,
    title: d.title,
    summary: d.shortDescription,
    category: categoryName(lists, d.category),
    icon: d.icon,
    cover: d.cover,
    scheme: doc.theme?.scheme ?? null,
    logo: shownLogo(doc.theme),
    minutes: courseTime(doc),
    cpdHours: d.cpdHours,
    passMark: finalPassMark(doc),
    outcomes: d.outcomes.map((o) => o.trim()).filter(Boolean),
    certificate: doc.rules.certificate === "standard",
    certificateMonths: doc.rules.certificateMonths ?? null,
    audience: d.audience.trim(),
    level: levelName(d.level),
    ...dates,
  };
  if (access.kind === "open") {
    const parts = courseParts(doc, {});
    const view = aboutView(doc, {
      done: {},
      placeId: null,
      placeAt: null,
      finished: false,
      begun: false,
      now,
    });
    return {
      kind: "page",
      page: {
        ...base,
        standing: offeredStanding(access.canEnrol),
        percent: 0,
        requiredDone: 0,
        requiredTotal: parts.length,
        started: false,
        minutesLeft: courseTime(doc),
        status: null,
        due: null,
        completedAt: null,
        parts,
        held: null,
        view,
      },
    };
  }
  const { enrolment: e, progress, done } = access.lc;
  const finished = e.status === "completed";
  const requiredDone = finished ? progress.requiredTotal : progress.requiredDone;
  // Having opened a page counts as begun: the course home then offers Continue to that place.
  const started = Boolean(e.startedAt) || requiredDone > 0 || Boolean(e.placeItemId);
  const view = aboutView(doc, {
    done,
    placeId: e.placeItemId,
    placeAt: e.placeAt,
    finished,
    begun: started,
    now,
    known: knownModules(e.plan),
    locked: (id) => progress.items[id]?.state === "locked",
    waiting: access.lc.waiting,
  });
  return {
    kind: "page",
    page: {
      ...base,
      standing: enrolledStanding(finished, started),
      percent: finished ? 100 : progress.percent,
      requiredDone,
      requiredTotal: progress.requiredTotal,
      started,
      minutesLeft: finished ? 0 : view.minutesLeft,
      status: finished
        ? "Complete"
        : learnerStatus(
            { complete: false, requiredDone: progress.requiredDone, started: Boolean(e.startedAt) },
            e.dueAt,
            now,
          ),
      due: e.dueAt?.toISOString() ?? null,
      completedAt: e.completedAt?.toISOString() ?? null,
      parts: courseParts(doc, done, finished),
      // The hours on a certificate already held are the ones it was issued with.
      cpdHours: cert ? cert.cpdHours : d.cpdHours,
      held: cert
        ? {
            id: cert.id,
            number: cert.number,
            issuedAt: cert.issuedAt.toISOString(),
            expiresAt: cert.expiresAt?.toISOString() ?? null,
          }
        : null,
      view,
    },
  };
}

/**
 * The course home for a preview (docs/features/course-builder.md, "Preview"): a draft or a published version
 * shown as it would be to someone enrolled who has not started. It belongs to no enrolment and records nothing.
 */
export function coursePagePreview(courseId: string, doc: Course, lists: CatalogueLists): CoursePage {
  const d = doc.details;
  const parts = courseParts(doc, {});
  return {
    courseId,
    title: d.title,
    summary: d.shortDescription,
    category: categoryName(lists, d.category),
    icon: d.icon,
    cover: d.cover,
    scheme: doc.theme?.scheme ?? null,
    logo: shownLogo(doc.theme),
    minutes: courseTime(doc),
    cpdHours: d.cpdHours,
    passMark: finalPassMark(doc),
    outcomes: d.outcomes.map((o) => o.trim()).filter(Boolean),
    certificate: doc.rules.certificate === "standard",
    certificateMonths: doc.rules.certificateMonths ?? null,
    audience: d.audience.trim(),
    level: levelName(d.level),
    publishedAt: null,
    approvedAt: null,
    standing: "not-started",
    percent: 0,
    requiredDone: 0,
    requiredTotal: parts.length,
    started: false,
    minutesLeft: courseTime(doc),
    status: "Not started",
    due: null,
    completedAt: null,
    parts,
    held: null,
    view: aboutView(doc, {
      done: {},
      placeId: null,
      placeAt: null,
      finished: false,
      begun: false,
      now: new Date(),
    }),
  };
}

/** A course's learners, for its Learners page. */
export async function courseLearners(db: Database, courseId: string, now = new Date()) {
  if (!UUID.test(courseId)) return [];
  const rows = await db
    .select({ e: enrolments, name: user.name, email: user.email })
    .from(enrolments)
    .innerJoin(user, eq(user.id, enrolments.userId))
    .where(and(eq(enrolments.courseId, courseId), ne(enrolments.status, "removed")));
  byName(rows, (r) => r.name);
  const memberships = rows.length
    ? await db
        .select({ userId: groupMembers.userId, name: groups.name })
        .from(groupMembers)
        .innerJoin(groups, eq(groups.id, groupMembers.groupId))
        .where(
          inArray(
            groupMembers.userId,
            rows.map((r) => r.e.userId),
          ),
        )
    : [];
  const out = [];
  for (const r of rows) {
    const doc = await versionDoc(db, courseId, r.e.courseVersion);
    const done = doc ? (await doneItems(db, r.e, doc)).done : {};
    const p = doc ? courseProgress(doc, { done, now, accessEndsAt: r.e.accessEndsAt }) : null;
    out.push({
      enrolmentId: r.e.id,
      userId: r.e.userId,
      name: r.name,
      email: r.email,
      group: memberships
        .filter((m) => m.userId === r.e.userId)
        .map((m) => m.name)
        .sort()
        .join(", "),
      status:
        r.e.status === "left"
          ? ("Left" as const)
          : r.e.status === "completed"
            ? ("Complete" as const)
            : learnerStatus(
                { complete: false, requiredDone: p?.requiredDone ?? 0, started: Boolean(r.e.startedAt) },
                r.e.dueAt,
                now,
              ),
      percent: r.e.status === "completed" ? 100 : (p?.percent ?? 0),
      due: r.e.dueAt?.toISOString() ?? null,
      source: r.e.source,
      version: r.e.courseVersion,
      exams: doc
        ? doc.modules.flatMap((m) =>
            m.items.filter((i) => i.kind === "exam").map((i) => ({ id: i.id, title: i.title })),
          )
        : [],
    });
  }
  return out;
}

export async function courseGroupList(db: Database, courseId: string) {
  if (!UUID.test(courseId)) return [];
  return db
    .select({ id: groups.id, name: groups.name })
    .from(courseGroups)
    .innerJoin(groups, eq(groups.id, courseGroups.groupId))
    .where(eq(courseGroups.courseId, courseId))
    .orderBy(asc(groups.name));
}

/** A learner's certificates that stand: one withdrawn when finishing was taken back is not offered (decision 0081). */
export async function myCertificates(db: Database, userId: string) {
  return db
    .select()
    .from(certificates)
    .where(and(eq(certificates.userId, userId), isNull(certificates.withdrawnAt)))
    .orderBy(desc(certificates.issuedAt));
}

/** A certificate to view or download: only one that stands; a withdrawn one is checked by its code alone. */
export async function getCertificate(db: Database, id: string) {
  if (!UUID.test(id)) return null;
  const [c] = await db
    .select()
    .from(certificates)
    .where(and(eq(certificates.id, id), isNull(certificates.withdrawnAt)))
    .limit(1);
  return c ?? null;
}

/**
 * A certificate by its number, for the public check page. Numbers are typed as people see them, so case,
 * spaces and missing dashes are forgiven.
 */
export async function certificateByNumber(db: Database, raw: string) {
  const clean = raw.toUpperCase().replace(/[^0-9A-Z]/g, "");
  if (!/^[0-9A-Z]{12}$/.test(clean)) return null;
  const number = `${clean.slice(0, 4)}-${clean.slice(4, 8)}-${clean.slice(8, 12)}`;
  const [c] = await db.select().from(certificates).where(eq(certificates.number, number)).limit(1);
  return c ?? null;
}

/** True once the site has at least one published course (until then, learner pages show example content). */
export async function anyPublishedCourse(db: Database): Promise<boolean> {
  const [row] = await db
    .select({ id: courses.id })
    .from(courses)
    .where(and(eq(courses.isTemplate, false), isNotNull(courses.publishedVersion)))
    .limit(1);
  return Boolean(row);
}

export type RecordExam = { percent: number | null; passed: boolean; submittedAt: string };
export type RecordCertificate = { id: string; number: string; issuedAt: string; expiresAt: string | null };
export interface RecordRow {
  courseId: string;
  title: string;
  icon: CourseIconData | null;
  /** active, completed, left or removed. */
  status: string;
  enrolledAt: string;
  completedAt: string | null;
  /** The hours on the certificate when one was issued; otherwise the course's own. */
  cpdHours: number | null;
  /** The person's latest exam handed in on this course. */
  lastExam: RecordExam | null;
  certificate: RecordCertificate | null;
}

/**
 * Record (docs/features/learner-design.md, section 5): the courses a learner has completed, newest first, each with
 * its certificate; every other course they have been on, with its latest exam result; and what it adds up to.
 */
export async function myRecord(
  db: Database,
  userId: string,
): Promise<{ completed: RecordRow[]; others: RecordRow[]; summary: RecordSummary }> {
  const rows = await db
    .select({ e: enrolments, title: courses.title })
    .from(enrolments)
    .innerJoin(courses, eq(courses.id, enrolments.courseId))
    .where(eq(enrolments.userId, userId))
    .orderBy(desc(enrolments.enrolledAt), asc(enrolments.id));
  const attempts = rows.length
    ? await db
        .select({
          courseId: examAttempts.courseId,
          percent: examAttempts.percent,
          passed: examAttempts.passed,
          submittedAt: examAttempts.submittedAt,
        })
        .from(examAttempts)
        .where(and(eq(examAttempts.userId, userId), isNotNull(examAttempts.submittedAt)))
        .orderBy(desc(examAttempts.submittedAt), desc(examAttempts.number))
    : [];
  const certs = await myCertificates(db, userId);
  const docs = new Map<string, Course | null>();
  const all: RecordRow[] = [];
  for (const r of rows) {
    const key = `${r.e.courseId}:${r.e.courseVersion}`;
    // A version that can no longer be read costs the row its icon, never the person their record.
    if (!docs.has(key))
      docs.set(key, await versionDoc(db, r.e.courseId, r.e.courseVersion).catch(() => null));
    const details = docs.get(key)?.details;
    const exam = attempts.find((a) => a.courseId === r.e.courseId);
    const cert = certs.find((c) => c.enrolmentId === r.e.id);
    all.push({
      courseId: r.e.courseId,
      title: r.title,
      icon: details?.icon ?? null,
      status: r.e.status,
      enrolledAt: r.e.enrolledAt.toISOString(),
      completedAt: r.e.completedAt?.toISOString() ?? null,
      cpdHours: cert ? cert.cpdHours : (details?.cpdHours ?? null),
      lastExam: exam?.submittedAt
        ? {
            percent: exam.percent === null ? null : Math.round(exam.percent * 10) / 10,
            passed: Boolean(exam.passed),
            submittedAt: exam.submittedAt.toISOString(),
          }
        : null,
      certificate: cert
        ? {
            id: cert.id,
            number: cert.number,
            issuedAt: cert.issuedAt.toISOString(),
            expiresAt: cert.expiresAt?.toISOString() ?? null,
          }
        : null,
    });
  }
  const isDone = (r: RecordRow) => r.status === "completed";
  const completed = all
    .filter(isDone)
    .sort(
      (a, b) =>
        String(b.completedAt ?? "").localeCompare(String(a.completedAt ?? "")) ||
        a.title.localeCompare(b.title, "en-GB") ||
        a.courseId.localeCompare(b.courseId),
    );
  return {
    completed,
    others: all.filter((r) => !isDone(r)),
    summary: recordSummary(all.map((r) => ({ ...r, completed: isDone(r) }))),
  };
}

/** One enrolment's progress and status under its course version's rules (for reports). */
export async function enrolmentProgress(
  db: Database,
  e: EnrolmentRow,
  now = new Date(),
  docs = new Map<string, Course | null>(),
) {
  const key = `${e.courseId}:${e.courseVersion}`;
  if (!docs.has(key)) docs.set(key, await versionDoc(db, e.courseId, e.courseVersion));
  const doc = docs.get(key) ?? null;
  // A completed course is 100% whatever its items say, so its items are not looked up (reports list hundreds).
  const done = doc && e.status !== "completed" ? (await doneItems(db, e, doc)).done : {};
  const p =
    doc && e.status !== "completed" ? courseProgress(doc, { done, now, accessEndsAt: e.accessEndsAt }) : null;
  const status: LearnerStatus | "Left" =
    e.status === "left"
      ? "Left"
      : e.status === "completed"
        ? "Complete"
        : learnerStatus(
            { complete: false, requiredDone: p?.requiredDone ?? 0, started: Boolean(e.startedAt) },
            e.dueAt,
            now,
          );
  return { doc, percent: e.status === "completed" ? 100 : (p?.percent ?? 0), status };
}

/**
 * What is done and what waits on each of many enrolments, by the one rule, from a few questions to the database for
 * the whole list rather than several for each enrolment (`doneItems` gives the same for one). `docs` holds each
 * enrolment's course version, by "course:version"; an enrolment without one is left out.
 */
async function doneMany(
  db: Database,
  list: readonly EnrolmentRow[],
  docs: Map<string, Course | null>,
  now: Date,
): Promise<Map<string, { done: Record<string, string>; waiting: Record<string, Waiting> }>> {
  const keyOf = (e: EnrolmentRow) => `${e.courseId}:${e.courseVersion}`;
  const items = (doc: Course) => doc.modules.flatMap((m) => m.items);
  const hasScorm = new Map(
    [...docs].map(([k, d]) => [
      k,
      Boolean(d && items(d).some((i) => i.kind === "scorm" && i.packageId !== "")),
    ]),
  );
  const open = list.filter((e) => docs.get(keyOf(e)));
  // A course with SCORM items asks each package for its result, one enrolment at a time.
  const singly = open.filter((e) => hasScorm.get(keyOf(e)));
  const together = open.filter((e) => !hasScorm.get(keyOf(e)));
  const ids = together.map((e) => e.id);
  const people = together.map((e) => e.userId);
  const [progress, handedIn, booked, answered, passed, single] = await Promise.all([
    inParts(ids, (part) =>
      db
        .select({
          enrolmentId: itemProgress.enrolmentId,
          itemId: itemProgress.itemId,
          doneAt: itemProgress.doneAt,
        })
        .from(itemProgress)
        .where(inArray(itemProgress.enrolmentId, part)),
    ),
    inParts(ids, (part) =>
      db
        .select({
          enrolmentId: evidenceSubmissions.enrolmentId,
          itemId: evidenceSubmissions.itemId,
          status: evidenceSubmissions.status,
          decidedAt: evidenceSubmissions.decidedAt,
          handedInAt: evidenceSubmissions.handedInAt,
          updatedAt: evidenceSubmissions.updatedAt,
        })
        .from(evidenceSubmissions)
        .where(inArray(evidenceSubmissions.enrolmentId, part)),
    ),
    inParts(ids, (part) =>
      db
        .select({
          enrolmentId: liveBookings.enrolmentId,
          itemId: liveBookings.itemId,
          attended: liveBookings.attended,
          markedAt: liveBookings.markedAt,
          bookedAt: liveBookings.bookedAt,
        })
        .from(liveBookings)
        .where(inArray(liveBookings.enrolmentId, part)),
    ),
    // Practice checks: the latest answer to each, for each person and course.
    inParts(people, (part) =>
      db
        .select({
          userId: questionResponses.userId,
          courseId: questionResponses.courseId,
          itemId: questionResponses.itemId,
          at: sql<Date>`max(${questionResponses.answeredAt})`,
        })
        .from(questionResponses)
        .where(and(inArray(questionResponses.userId, part), eq(questionResponses.context, "check")))
        .groupBy(questionResponses.userId, questionResponses.courseId, questionResponses.itemId),
    ),
    inParts(people, (part) =>
      db
        .select({
          userId: examAttempts.userId,
          courseId: examAttempts.courseId,
          itemId: examAttempts.itemId,
          at: examAttempts.submittedAt,
          passed: examAttempts.passed,
          startedAt: examAttempts.startedAt,
        })
        .from(examAttempts)
        .where(and(inArray(examAttempts.userId, part), isNotNull(examAttempts.passed))),
    ),
    mapFew(singly, async (e) => [e.id, await doneItems(db, e, docs.get(keyOf(e)) as Course, now)] as const),
  ]);
  const group = <T, K>(rows: T[], key: (r: T) => K) => {
    const out = new Map<K, T[]>();
    for (const r of rows) {
      const k = key(r);
      const have = out.get(k);
      if (have) have.push(r);
      else out.set(k, [r]);
    }
    return out;
  };
  const progressOf = group(progress, (r) => r.enrolmentId);
  const evidenceOf = group(handedIn, (r) => r.enrolmentId);
  const bookingsOf = group(booked, (r) => r.enrolmentId);
  const answersOf = group(answered, (r) => `${r.userId}:${r.courseId}`);
  const attemptsOf = group(passed, (r) => `${r.userId}:${r.courseId}`);
  const doneOf = new Map<string, { done: Record<string, string>; waiting: Record<string, Waiting> }>(single);
  for (const e of together) {
    const doc = docs.get(keyOf(e)) as Course;
    const all = items(doc);
    const checks = new Set(all.filter((i) => i.kind === "check").map((i) => i.id));
    const exams = new Set(all.filter((i) => i.kind === "exam").map((i) => i.id));
    const since = (at: Date | string | null) => !e.resetAt || (at !== null && new Date(at) >= e.resetAt);
    const recorded = recordedFrom(
      progressOf.get(e.id) ?? [],
      (answersOf.get(`${e.userId}:${e.courseId}`) ?? []).filter(
        (r) => r.itemId !== null && checks.has(r.itemId) && since(r.at),
      ),
      (attemptsOf.get(`${e.userId}:${e.courseId}`) ?? []).filter(
        (r) => exams.has(r.itemId) && since(r.startedAt),
      ),
      [],
    );
    doneOf.set(
      e.id,
      doneFromRows(doc, recorded, evidenceOf.get(e.id) ?? [], bookingsOf.get(e.id) ?? [], now),
    );
  }
  return doneOf;
}

/**
 * Many enrolments' progress and status (for reports and the dashboard), the same as `enrolmentProgress` gives each,
 * worked out from a few questions to the database for the whole list rather than several for every enrolment: a
 * site with a hundred thousand learners has hundreds of thousands of enrolments.
 */
export async function enrolmentsProgress(
  db: Database,
  list: readonly EnrolmentRow[],
  now = new Date(),
  docs = new Map<string, Course | null>(),
) {
  const keyOf = (e: EnrolmentRow) => `${e.courseId}:${e.courseVersion}`;
  const missing = [...new Set(list.map(keyOf))].filter((k) => !docs.has(k));
  const read = await Promise.all(
    missing.map((k) => {
      const [courseId, version] = k.split(":");
      return versionDoc(db, courseId as string, Number(version));
    }),
  );
  for (const [i, k] of missing.entries()) docs.set(k, read[i] ?? null);
  // A completed course is 100% whatever its items say, so its items are not looked up.
  const found = await doneMany(
    db,
    list.filter((e) => e.status !== "completed"),
    docs,
    now,
  );
  const doneOf = new Map([...found].map(([id, d]) => [id, d.done]));
  return list.map((e) => {
    const doc = docs.get(keyOf(e)) ?? null;
    const p =
      doc && e.status !== "completed"
        ? courseProgress(doc, { done: doneOf.get(e.id) ?? {}, now, accessEndsAt: e.accessEndsAt })
        : null;
    const status: LearnerStatus | "Left" =
      e.status === "left"
        ? "Left"
        : e.status === "completed"
          ? "Complete"
          : learnerStatus(
              { complete: false, requiredDone: p?.requiredDone ?? 0, started: Boolean(e.startedAt) },
              e.dueAt,
              now,
            );
    return { doc, percent: e.status === "completed" ? 100 : (p?.percent ?? 0), status };
  });
}

/**
 * Runs `work` on every item, a few at a time, keeping the order: lists of hundreds of enrolments ask the database
 * several questions each, and asking them one after another made a report take seconds.
 */
export async function mapFew<T, R>(items: readonly T[], work: (item: T) => Promise<R>, at = 8): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const run = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await work(items[i] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.min(at, items.length) }, run));
  return out;
}
