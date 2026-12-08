import { and, asc, eq, inArray, or, sql } from "drizzle-orm";
import { data, redirect } from "react-router";
import { isEmailAddress } from "~/config/email-address";
import { can } from "~/config/permissions";
import { checkValue, type FieldDef, RULE_FIELD } from "~/config/profile-fields";
import { filtersFrom } from "~/config/reports";
import { type Actor, loadSettings } from "~/config/store.server";
import {
  auditEvents,
  courses,
  emailSends,
  enrolments,
  examAttempts,
  groupManagers,
  groupMembers,
  groups,
  personActivity,
  settingChanges,
  user,
} from "~/db/schema";
import { emitAddonEvent } from "~/server/addons/events.server";
import { endClaudeConnections } from "~/server/claude-connect.server";
import type { Database } from "~/server/db";
import { enrolmentProgress, enrolPeople, enrolWhereOpen } from "~/server/learning.server";
import { applyMembership, undoMembership } from "~/server/members.server";
import { listPeoplePage, type PeopleOrder } from "~/server/people-admin.server";
import { byName, emailIn, emailIs, reindexPeople, sealedPerson } from "~/server/people-store.server";
import { ruleFieldKeys, saveFieldValues, valuesOf } from "~/server/profile-fields.server";
import { refusedAsNotFound } from "~/server/security-alerts.server";
import type { AppServices } from "~/server/services";
import { requireUser } from "~/server/session.server";

/**
 * Group managers (docs/features/group-managers.md): people who look after one or more groups and see and
 * manage only those groups' people. A group is managed by the people added as its managers, and by its
 * lead while "Group leads manage their own group" is on.
 */

type Result<T = object> = ({ ok: true; message: string } & T) | { ok: false; message: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function leadsManage(db: Database) {
  return (await loadSettings(db)).groupManagers.leadsManage;
}

/** The groups a person manages, by name. */
export async function managedGroups(db: Database, userId: string) {
  const leads = await leadsManage(db);
  return db
    .select({ id: groups.id, name: groups.name, ref: groups.ref })
    .from(groups)
    .where(
      or(
        sql`exists (select 1 from group_managers gm where gm.group_id = ${groups.id} and gm.user_id = ${userId})`,
        leads ? eq(groups.leadUserId, userId) : undefined,
      ),
    )
    .orderBy(asc(sql`lower(${groups.name})`));
}

export async function managesGroup(db: Database, userId: string, groupId: string) {
  if (!UUID.test(groupId)) return false;
  return (await managedGroups(db, userId)).some((g) => g.id === groupId);
}

export async function inGroup(db: Database, userId: string, groupId: string) {
  const [row] = await db
    .select({ id: groupMembers.userId })
    .from(groupMembers)
    .where(and(eq(groupMembers.userId, userId), eq(groupMembers.groupId, groupId)))
    .limit(1);
  return Boolean(row);
}

/** Signed in and managing this group, or refused. */
export async function requireGroupManager(services: AppServices, request: Request, groupId: string) {
  const me = await requireUser(services, request);
  if (!(await managesGroup(services.db, me.id, groupId)))
    throw data("You do not look after this group.", { status: 403 });
  const [group] = await services.db
    .select({ id: groups.id, name: groups.name, ref: groups.ref })
    .from(groups)
    .where(eq(groups.id, groupId))
    .limit(1);
  if (!group)
    throw await refusedAsNotFound(services, request, "a group not found", "That group could not be found.");
  const actor: Actor = { id: me.id, kind: "person" };
  return { me, actor, group };
}

/** As requireGroupManager, and the person must be in the group. */
export async function requireGroupPerson(
  services: AppServices,
  request: Request,
  groupId: string,
  userId: string,
) {
  const ctx = await requireGroupManager(services, request, groupId);
  if (!(await inGroup(services.db, userId, groupId)))
    throw data("That person is not in your group.", { status: 403 });
  return ctx;
}

/** Where "Your group" goes: straight to the group when there is only one. */
export async function groupHome(db: Database, userId: string) {
  const list = await managedGroups(db, userId);
  if (list.length === 1) throw redirect(`/manage/${list[0]?.id}`);
  return list;
}

// ---- Administrators: who manages a group ----

export async function listManagers(db: Database, groupId: string) {
  const [g] = await db
    .select({ leadUserId: groups.leadUserId })
    .from(groups)
    .where(eq(groups.id, groupId))
    .limit(1);
  const leads = await leadsManage(db);
  const added = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      lastSignedInAt: personActivity.lastSignedInAt,
    })
    .from(groupManagers)
    .innerJoin(user, eq(user.id, groupManagers.userId))
    .leftJoin(personActivity, eq(personActivity.userId, user.id))
    .where(eq(groupManagers.groupId, groupId));
  byName(added, (r) => r.name);
  const lead = g?.leadUserId
    ? (
        await db
          .select({
            id: user.id,
            name: user.name,
            email: user.email,
            lastSignedInAt: personActivity.lastSignedInAt,
          })
          .from(user)
          .leftJoin(personActivity, eq(personActivity.userId, user.id))
          .where(eq(user.id, g.leadUserId))
          .limit(1)
      )[0]
    : undefined;
  const welcomed = new Set(
    (
      await db
        .select({ id: emailSends.userId })
        .from(emailSends)
        .where(
          inArray(
            emailSends.userId,
            [...added.map((a) => a.id), lead?.id].filter((x): x is string => Boolean(x)),
          ),
        )
    ).map((r) => r.id),
  );
  const state = (p: { id: string; lastSignedInAt: Date | null }) =>
    p.lastSignedInAt ? "signed-in" : welcomed.has(p.id) ? "invited" : "none";
  return {
    leadsManage: leads,
    lead: lead ? { id: lead.id, name: lead.name, email: lead.email, welcome: state(lead) } : null,
    added: added.map((a) => ({ id: a.id, name: a.name, email: a.email, welcome: state(a) })),
  };
}

export async function addManager(
  db: Database,
  actor: Actor,
  groupId: string,
  emailInput: string,
): Promise<Result> {
  const email = emailInput.trim().toLowerCase();
  if (!isEmailAddress(email)) return { ok: false, message: "Enter a valid email address." };
  const [g] = await db.select({ name: groups.name }).from(groups).where(eq(groups.id, groupId)).limit(1);
  if (!g) return { ok: false, message: "That group could not be found." };
  const [u] = await db
    .select()
    .from(user)
    .where(await emailIs(email))
    .limit(1);
  if (!u) return { ok: false, message: `Nobody has an account with ${email}. Add them in People first.` };
  if (u.banned) return { ok: false, message: `${u.name} is deactivated. Reactivate them first.` };
  const [already] = await db
    .select({ id: groupManagers.userId })
    .from(groupManagers)
    .where(and(eq(groupManagers.groupId, groupId), eq(groupManagers.userId, u.id)))
    .limit(1);
  if (already) return { ok: false, message: `${u.name} already manages ${g.name}.` };
  await db.insert(groupManagers).values({ groupId, userId: u.id, addedBy: actor.id });
  const becomes = !u.role || u.role === "learner";
  if (becomes) {
    await db.update(user).set({ role: "group-manager", updatedAt: new Date() }).where(eq(user.id, u.id));
    // A new user type ends any Claude connection (security review M12).
    await endClaudeConnections(db, actor, { userIds: [u.id] }, "type-changed");
  }
  await db.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: actor.kind,
    action: "group.manager.add",
    target: g.name,
    details: { groupId, userId: u.id, name: u.name, typeChanged: becomes },
  });
  return {
    ok: true,
    message: `${u.name} now manages ${g.name}.${becomes ? " Their user type is now Group manager." : ""}`,
  };
}

export async function removeManager(
  db: Database,
  actor: Actor,
  groupId: string,
  userId: string,
): Promise<Result> {
  const [row] = await db
    .select({ name: user.name, role: user.role, group: groups.name })
    .from(groupManagers)
    .innerJoin(user, eq(user.id, groupManagers.userId))
    .innerJoin(groups, eq(groups.id, groupManagers.groupId))
    .where(and(eq(groupManagers.groupId, groupId), eq(groupManagers.userId, userId)))
    .limit(1);
  if (!row) return { ok: false, message: "That manager could not be found." };
  await db
    .delete(groupManagers)
    .where(and(eq(groupManagers.groupId, groupId), eq(groupManagers.userId, userId)));
  const [left] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(groupManagers)
    .where(eq(groupManagers.userId, userId));
  const back = row.role === "group-manager" && (left?.n ?? 0) === 0;
  if (back) {
    await db.update(user).set({ role: "learner", updatedAt: new Date() }).where(eq(user.id, userId));
    // A new user type ends any Claude connection (security review M12).
    await endClaudeConnections(db, actor, { userIds: [userId] }, "type-changed");
  }
  await db.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: actor.kind,
    action: "group.manager.remove",
    target: row.group,
    details: { groupId, userId, name: row.name, typeChanged: back },
  });
  return {
    ok: true,
    message: `${row.name} no longer manages ${row.group}.${back ? " Their user type is Learner again." : ""}`,
  };
}

// ---- The group manager's area ----

const startOfYear = (now: Date) => `${now.getUTCFullYear()}-01-01`;

/** The figures at the top of the group's People page. */
export async function groupFigures(db: Database, groupId: string, now = new Date()) {
  const members = db
    .select({ id: groupMembers.userId })
    .from(groupMembers)
    .where(eq(groupMembers.groupId, groupId));
  const [people] = await db
    .select({
      total: sql<number>`count(*)::int`,
      notSignedIn: sql<number>`count(*) filter (where ${personActivity.userId} is null)::int`,
    })
    .from(user)
    .leftJoin(personActivity, eq(personActivity.userId, user.id))
    .where(and(inArray(user.id, members), sql`coalesce(${user.banned}, false) = false`));
  const rows = await db
    .select()
    .from(enrolments)
    .where(and(inArray(enrolments.userId, members), inArray(enrolments.status, ["active", "completed"])));
  const docs = new Map();
  let inProgress = 0;
  let overdue = 0;
  for (const e of rows) {
    if (e.status !== "active") continue;
    const p = await enrolmentProgress(db, e, now, docs);
    if (p.status === "Overdue") overdue++;
    if (p.status !== "Not started") inProgress++;
  }
  const completedThisYear = rows.filter(
    (e) =>
      e.status === "completed" &&
      e.completedAt &&
      e.completedAt.toISOString().slice(0, 10) >= startOfYear(now),
  ).length;
  // Average of each person's latest attempt at each exam.
  const attempts = await db
    .select({
      userId: examAttempts.userId,
      courseId: examAttempts.courseId,
      itemId: examAttempts.itemId,
      percent: examAttempts.percent,
    })
    .from(examAttempts)
    .where(and(inArray(examAttempts.userId, members), sql`${examAttempts.submittedAt} is not null`))
    .orderBy(sql`${examAttempts.submittedAt} desc`, sql`${examAttempts.number} desc`);
  const seen = new Set<string>();
  const latest: number[] = [];
  for (const a of attempts) {
    const k = `${a.userId}:${a.courseId}:${a.itemId}`;
    if (seen.has(k)) continue;
    seen.add(k);
    latest.push(a.percent ?? 0);
  }
  return {
    people: people?.total ?? 0,
    notSignedIn: people?.notSignedIn ?? 0,
    inProgress,
    overdue,
    completedThisYear,
    averageExam: latest.length
      ? Math.round((latest.reduce((n, x) => n + x, 0) / latest.length) * 10) / 10
      : null,
  };
}

/** One page of the group's people, with their courses and how many are overdue. */
export async function groupPeople(
  db: Database,
  groupId: string,
  q: string,
  page: number,
  now = new Date(),
  /** The order the list is in, as People's list orders it (its address's `sort`). */
  sort?: PeopleOrder,
) {
  const list = await listPeoplePage(db, [], { group: groupId, q }, page, 50, sort, now);
  const ids = list.rows.map((r) => r.id);
  const rows = ids.length
    ? await db
        .select()
        .from(enrolments)
        .where(and(inArray(enrolments.userId, ids), inArray(enrolments.status, ["active", "completed"])))
    : [];
  const docs = new Map();
  const counts = new Map<string, { courses: number; overdue: number }>();
  for (const e of rows) {
    const c = counts.get(e.userId) ?? { courses: 0, overdue: 0 };
    c.courses++;
    if (e.status === "active" && (await enrolmentProgress(db, e, now, docs)).status === "Overdue")
      c.overdue++;
    counts.set(e.userId, c);
  }
  return {
    ...list,
    rows: list.rows.map((r) => ({
      id: r.id,
      name: r.name,
      email: r.email,
      welcome: r.welcome,
      lastSignedInAt: r.lastSignedInAt,
      courses: counts.get(r.id)?.courses ?? 0,
      overdue: counts.get(r.id)?.overdue ?? 0,
    })),
  };
}

export type NewPerson = { name: string; email: string };
export type AddOutcome = { row: number; who: string; status: "new" | "problem"; detail: string };

/** Checks people to add to a group: only new accounts can be added by a group manager. */
export async function checkGroupPeople(db: Database, rows: NewPerson[]) {
  const outcomes: AddOutcome[] = [];
  const seen = new Set<string>();
  const emails = rows.map((r) => r.email.trim().toLowerCase()).filter((e) => isEmailAddress(e));
  const existing = new Set(
    emails.length
      ? (
          await db
            .select({ email: user.email })
            .from(user)
            .where(await emailIn(emails))
        ).map((r) => r.email.toLowerCase())
      : [],
  );
  rows.forEach((r, i) => {
    const name = r.name.trim().slice(0, 200);
    const email = r.email.trim().toLowerCase();
    const who = [name, email].filter(Boolean).join(", ") || "(empty row)";
    const problem = !name
      ? "No name."
      : !isEmailAddress(email)
        ? "Not a valid email address."
        : seen.has(email)
          ? "This email address is in the list more than once."
          : existing.has(email)
            ? "Already has an account. Ask an administrator to add them to your group."
            : "";
    seen.add(email);
    outcomes.push({
      row: i + 1,
      who,
      status: problem ? "problem" : "new",
      detail: problem || "Will be added as a learner.",
    });
  });
  return outcomes;
}

/** Adds new people to a group as learners; rows with problems are left out. */
export async function addGroupPeople(
  db: Database,
  actor: Actor,
  groupId: string,
  rows: NewPerson[],
): Promise<Result<{ added: number }>> {
  if (rows.length === 0) return { ok: false, message: "There is nobody to add." };
  if (rows.length > 1000) return { ok: false, message: "Add at most 1,000 people at a time." };
  const [g] = await db.select({ name: groups.name }).from(groups).where(eq(groups.id, groupId)).limit(1);
  if (!g) return { ok: false, message: "That group could not be found." };
  const addedIds: string[] = [];
  const result = await db.transaction(async (tx) => {
    const outcomes = await checkGroupPeople(tx as unknown as Database, rows);
    const ok = outcomes.filter((o) => o.status === "new").map((o) => rows[o.row - 1] as NewPerson);
    if (ok.length === 0)
      return { ok: false as const, message: "Nobody could be added. See the problems listed." };
    const now = new Date();
    const made = ok.map((r) => ({
      id: crypto.randomUUID(),
      name: r.name.trim().slice(0, 200),
      email: r.email.trim().toLowerCase(),
      emailVerified: true,
      role: "learner",
      createdAt: now,
      updatedAt: now,
    }));
    await tx
      .insert(user)
      .values(await Promise.all(made.map(async (m) => ({ ...m, ...(await sealedPerson(m)) }))));
    await reindexPeople(
      tx,
      made.map((m) => m.id),
    );
    await tx.insert(groupMembers).values(made.map((m) => ({ userId: m.id, groupId })));
    await tx.insert(auditEvents).values({
      actorId: actor.id,
      actorKind: actor.kind,
      action: "group.people.add",
      target: g.name,
      details: { groupId, emails: made.map((m) => m.email).slice(0, 200), added: made.length },
    });
    addedIds.push(...made.map((m) => m.id));
    const skipped = outcomes.length - made.length;
    return {
      ok: true as const,
      added: made.length,
      message: `${made.length} ${made.length === 1 ? "person" : "people"} added to ${g.name}.${skipped ? ` ${skipped} not added (see the problems).` : ""}`,
    };
  });
  if (result.ok)
    await emitAddonEvent(
      db,
      "person.added",
      addedIds.map((userId) => ({ userId })),
    );
  return result;
}

export async function removeFromGroup(
  db: Database,
  actor: Actor,
  groupId: string,
  userId: string,
): Promise<Result<{ changeId: string }>> {
  if (!(await inGroup(db, userId, groupId)))
    return { ok: false, message: "That person is not in the group." };
  // The same recorded change as an administrator's, so it shows in the change history and can be undone there.
  const r = await applyMembership(db, actor, { add: [], remove: [{ userId, groupId }] });
  return r.ok
    ? { ok: true, changeId: r.changeId, message: `${r.message} Their account and learning are kept.` }
    : { ok: false, message: r.message };
}

/**
 * Undo, straight after a group manager takes someone out of their group (decision 61): puts that one person back.
 * Only the change the same manager just made, for this group, taking one person out, can be undone from here, so
 * the group's page can't be used to bring anyone else into the group; it is undone as the change history would
 * undo it, refused if the person has changed group since.
 */
export async function putBackInGroup(
  db: Database,
  actor: Actor,
  groupId: string,
  changeId: string,
): Promise<Result<{ userId: string }>> {
  const refused = { ok: false as const, message: "That change can't be undone from here." };
  if (!UUID.test(changeId)) return refused;
  const [change] = await db.select().from(settingChanges).where(eq(settingChanges.id, changeId)).limit(1);
  if (change?.key !== "membership" || change.actorId !== actor.id || change.undoOf !== null) return refused;
  const pairs =
    (change.after as { pairs?: { userId: string; groupId: string; member: boolean }[] }).pairs ?? [];
  const one = pairs[0];
  if (pairs.length !== 1 || one?.groupId !== groupId || one.member !== false) return refused;
  const r = await undoMembership(db, actor, change);
  return r.ok ? { ok: true, userId: one.userId, message: "Undone: they are back in the group." } : r;
}

/** An enrolment belonging to this person, so a group manager cannot act on anyone else's. */
export async function ownEnrolment(db: Database, userId: string, enrolmentId: string, courseId: string) {
  if (!UUID.test(enrolmentId) || !UUID.test(courseId)) return false;
  const [e] = await db
    .select({ id: enrolments.id })
    .from(enrolments)
    .where(
      and(eq(enrolments.id, enrolmentId), eq(enrolments.userId, userId), eq(enrolments.courseId, courseId)),
    )
    .limit(1);
  return Boolean(e);
}

// ---- A group manager acting on themselves (security review M10) ----

/** What a group manager is told when they try to change their own learning or details from the group pages. */
export const OWN_RECORD =
  "You cannot change your own courses, exam attempts or details from your group's pages. Ask an administrator.";

/**
 * Whether the group pages act with an administrator's powers for this person: only when their user type already
 * lets them manage people in administration, where they could do the same things anyway.
 */
export async function actsAsAdministrator(db: Database, me: { role?: string | null }) {
  return can(me.role, "people.manage", (await loadSettings(db)).userTypes.custom);
}

/**
 * Refuses a group manager who is not an administrator when the person they act on is themselves, so a manager in
 * their own group cannot give themselves attempts, due dates, courses or field values. Null when it may go ahead.
 */
export async function refuseOwnRecord(
  db: Database,
  me: { id: string; role?: string | null },
  userId: string,
) {
  if (me.id !== userId) return null;
  return (await actsAsAdministrator(db, me)) ? null : OWN_RECORD;
}

/**
 * Enrols the chosen people on a course for a group manager. Someone who is not an administrator is left out of their
 * own enrolment, and can use only courses that are published, not archived and open to each person; an administrator
 * keeps the administrators' enrolment.
 */
export async function managerEnrol(
  db: Database,
  actor: Actor,
  me: { id: string; role?: string | null },
  courseId: string,
  userIds: string[],
): Promise<Result> {
  if (await actsAsAdministrator(db, me)) {
    const emails = userIds.length
      ? (await db.select({ email: user.email }).from(user).where(inArray(user.id, userIds))).map(
          (r) => r.email,
        )
      : [];
    return enrolPeople(db, actor, courseId, emails);
  }
  const others = userIds.filter((id) => id !== me.id);
  const leftOut = others.length < userIds.length;
  if (others.length === 0)
    return { ok: false, message: leftOut ? OWN_RECORD : "Choose at least one person." };
  const r = await enrolWhereOpen(db, actor, courseId, others);
  if (!leftOut || !r.ok) return r;
  const you = "You were left out: ask an administrator if you need to be on it.";
  return { ...r, message: `${r.message} ${you}` };
}

/**
 * The fields a group manager may not change on someone's page: every field a group or course rule tests, so they
 * cannot move a person into a group or onto a course by editing a value. None for an administrator.
 */
export async function lockedFields(db: Database, me: { role?: string | null }) {
  return (await actsAsAdministrator(db, me)) ? new Set<string>() : ruleFieldKeys(db);
}

/**
 * Saves a person's non-personal fields from a group manager's page. A change to a field a rule tests is refused
 * (resending its current value is not a change); an administrator saves as on the administrators' page.
 */
export async function managerSaveFields(
  db: Database,
  secret: string,
  actor: Actor,
  me: { role?: string | null },
  userId: string,
  input: Record<string, unknown>,
  defs: FieldDef[],
) {
  const locked = await lockedFields(db, me);
  const sent = defs.filter((f) => !f.personal && locked.has(f.key) && Object.hasOwn(input, f.key));
  if (sent.length) {
    const current = (await valuesOf(db, secret, [userId], sent, { personal: false })).get(userId) ?? {};
    for (const f of sent) {
      const r = checkValue(f, input[f.key]);
      if (!r.ok || r.value !== (current[f.key] ?? null))
        return { ok: false as const, message: RULE_FIELD, errors: { [f.key]: RULE_FIELD } };
    }
  }
  return saveFieldValues(db, secret, actor, userId, input, (f) => !f.personal && !locked.has(f.key), {
    defs,
  });
}

/** The courses a group manager can offer on their group's page: published and not archived. */
export async function groupCourseChoices(db: Database) {
  return db
    .select({ id: courses.id, title: courses.title })
    .from(courses)
    .where(
      and(
        eq(courses.isTemplate, false),
        sql`${courses.publishedVersion} is not null`,
        sql`${courses.archivedAt} is null`,
      ),
    )
    .orderBy(asc(courses.title));
}

/** Report filters with the group fixed, whatever the address says. */
export function groupFilters(params: URLSearchParams, groupId: string) {
  const p = new URLSearchParams(params);
  p.set("group", groupId);
  // One group: results by topic compare its people, not groups.
  p.set("compare", "learner");
  return filtersFrom(p);
}
