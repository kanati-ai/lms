import { and, asc, eq, inArray, isNull, or, type SQL, sql } from "drizzle-orm";
import {
  type CustomType,
  permissionChange,
  permissionLabels,
  userTypeOf,
  within,
} from "~/config/permissions";
import { activeFields, type FieldDef, showValue } from "~/config/profile-fields";
import type { Actor } from "~/config/store.server";
import { auditEvents, courses, enrolments, personActivity, session, settingChanges, user } from "~/db/schema";
import { endClaudeConnections } from "~/server/claude-connect.server";
import type { Database } from "~/server/db";
import { queueEmails } from "~/server/email-queue.server";
import { enrolmentProgress } from "~/server/learning.server";
import { groupsOf } from "~/server/members.server";
import { type Access, grantable, named, notOffered } from "~/server/people.server";
import { byName, compareKeys, compareNames, peopleMatching } from "~/server/people-store.server";
import { valuesOf } from "~/server/profile-fields.server";

/** The People list: search, filters, paging, selections and bulk actions. */
export type PeopleFilters = {
  q?: string;
  welcome?: string;
  type?: string;
  group?: string;
  status?: string;
  /** A profile field (not a personal one: callers check), with "empty", "filled" or "equals" and a value. */
  field?: string;
  fop?: string;
  fval?: string;
  /** Where the person stands (`STANDINGS`): the strip above the list filters by it. */
  stand?: string;
};
export const PAGE_SIZES = [25, 50, 100] as const;
export const pageSize = (v: unknown) => (PAGE_SIZES.includes(Number(v) as 25) ? Number(v) : 50);

// Sub-queries name their tables in full: Drizzle leaves column names unqualified in single-table queries.
const welcomeSent = () =>
  sql`exists (select 1 from email_sends es where es.user_id = "user"."id" and es.kind = 'welcome' and es.status in ('sent', 'queued'))`;
const signedIn = () => sql`exists (select 1 from person_activity pa where pa.user_id = "user"."id")`;

/**
 * Where a person stands, each person counted once, the first that fits: deactivated; behind (a course under way
 * is past its due date, as the dashboard counts overdue); not signed in yet; not started (has courses and has
 * opened none); otherwise up to date. One piece of SQL, so the strip's counts, its filter and each row's status
 * can never disagree.
 */
export const STANDINGS = ["up-to-date", "not-started", "behind", "not-signed-in", "deactivated"] as const;
export type Standing = (typeof STANDINGS)[number];
const standingOf = (now: Date) => sql`case
  when coalesce("user"."banned", false) then 'deactivated'
  when exists (select 1 from enrolments se where se.user_id = "user"."id" and se.status = 'active' and se.due_at < ${now.toISOString()}::timestamptz) then 'behind'
  when not exists (select 1 from person_activity sa where sa.user_id = "user"."id") then 'not-signed-in'
  when exists (select 1 from enrolments se where se.user_id = "user"."id" and se.status = 'active')
    and not exists (select 1 from enrolments se where se.user_id = "user"."id" and (se.status = 'completed' or (se.status = 'active' and se.started_at is not null))) then 'not-started'
  else 'up-to-date' end`;

export async function peopleWhere(f: PeopleFilters, now = new Date()): Promise<SQL | undefined> {
  const parts: (SQL | undefined)[] = [];
  if (STANDINGS.includes(f.stand as Standing)) parts.push(sql`(${standingOf(now)}) = ${f.stand}`);
  const q = (f.q ?? "").trim().slice(0, 80);
  // Names and addresses are stored encrypted: whole words of a name, a whole address or a domain (decision 0059).
  if (q) parts.push(await peopleMatching(q));
  if (f.status === "deactivated") parts.push(eq(user.banned, true));
  else if (f.status !== "all") parts.push(sql`coalesce(${user.banned}, false) = false`);
  if (f.type === "learner") parts.push(or(eq(user.role, "learner"), isNull(user.role)));
  else if (f.type) parts.push(eq(user.role, f.type));
  if (f.group === "none")
    parts.push(sql`not exists (select 1 from group_members gm where gm.user_id = "user"."id")`);
  else if (f.group && /^[0-9a-f-]{36}$/.test(f.group))
    parts.push(
      sql`exists (select 1 from group_members gm where gm.user_id = "user"."id" and gm.group_id = ${f.group}::uuid)`,
    );
  if (f.field && /^f-[0-9a-f]{8}$/.test(f.field)) {
    const has = sql`exists (select 1 from person_fields pf where pf.user_id = "user"."id" and pf.field_key = ${f.field}`;
    if (f.fop === "empty") parts.push(sql`not ${has})`);
    else if (f.fop === "equals" && f.fval?.trim())
      parts.push(
        sql`${has} and (lower(pf.value) = lower(${f.fval.trim()}) or pf.value ilike ${`%"${f.fval.trim().replace(/[\\%_"]/g, "")}"%`}))`,
      );
    else if (f.fop === "filled") parts.push(sql`${has})`);
  }
  if (f.welcome === "none") parts.push(sql`not ${welcomeSent()} and not ${signedIn()}`);
  if (f.welcome === "invited") parts.push(sql`${welcomeSent()} and not ${signedIn()}`);
  if (f.welcome === "signed-in") parts.push(signedIn());
  const list = parts.filter((p): p is SQL => Boolean(p));
  return list.length ? and(...list) : undefined;
}

export type WelcomeState = "none" | "sending" | "invited" | "signed-in" | "deactivated";

/** The columns the People list can be put in order by; a leading "-" on the address's `sort` turns it round. */
export const PEOPLE_SORTS = ["name", "type", "courses", "status", "last"] as const;
export type PeopleSort = (typeof PEOPLE_SORTS)[number];
export type PeopleOrder = { by: PeopleSort; down: boolean };
export function peopleSort(v: unknown): PeopleOrder {
  const text = String(v ?? "");
  const by = text.replace(/^-/, "") as PeopleSort;
  return PEOPLE_SORTS.includes(by) ? { by, down: text.startsWith("-") } : { by: "name", down: false };
}

/** How many people stand where, among those the other filters leave: the strip above the list. */
export async function peopleStandings(db: Database, filters: PeopleFilters, now = new Date()) {
  const standing = sql<Standing>`${standingOf(now)}`;
  const rows = await db
    .select({ standing, n: sql<number>`count(*)::int` })
    .from(user)
    .where(await peopleWhere({ ...filters, stand: "" }, now))
    // By its place in the list: written out again, the same words would carry a second copy of the date.
    .groupBy(sql`1`);
  return Object.fromEntries(
    STANDINGS.map((k) => [k, Number(rows.find((r) => r.standing === k)?.n ?? 0)]),
  ) as Record<Standing, number>;
}

export async function listPeoplePage(
  db: Database,
  custom: CustomType[],
  filters: PeopleFilters,
  page: number,
  size: number,
  sort: PeopleOrder = { by: "name", down: false },
  now = new Date(),
  /** Only this person, whatever the filters say: for the panel beside the list. */
  only?: string,
) {
  const where = only ? eq(user.id, only) : await peopleWhere(filters, now);
  const coursesDone = sql`(select count(*) from enrolments ce where ce.user_id = "user"."id" and ce.status = 'completed')`;
  // User types go in the order of their names, which is what the column shows.
  const typeName = sql.join(
    [
      sql`case coalesce(${user.role}, 'learner')`,
      ...[...new Set(["learner", "admin", ...custom.map((t) => t.key)])].map(
        (k) => sql`when ${k} then ${userTypeOf(k, custom).label.toLowerCase()}`,
      ),
      sql`else lower(coalesce(${user.role}, '')) end`,
    ],
    sql` `,
  );
  const key =
    sort.by === "type"
      ? typeName
      : sort.by === "courses"
        ? coursesDone
        : sort.by === "status"
          ? sql`array_position(array['behind', 'not-signed-in', 'not-started', 'up-to-date', 'deactivated'], (${standingOf(now)})::text)`
          : sort.by === "last"
            ? sql`${personActivity.lastSignedInAt}`
            : sql`null`;
  const [{ total } = { total: 0 }] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(user)
    .where(where);
  const pages = Math.max(1, Math.ceil(total / size));
  const current = Math.min(Math.max(1, Math.floor(page) || 1), pages);
  // Names are stored encrypted, so the list is put in order here, from the opened names (decision 0059): every
  // matching person's id, name, address and the column sorted by, then the one page asked for.
  const keys = await db
    .select({ id: user.id, name: user.name, email: user.email, key: sort.by === "name" ? sql`null` : key })
    .from(user)
    .leftJoin(personActivity, eq(personActivity.userId, user.id))
    .where(where);
  const flip = sort.down ? -1 : 1;
  keys.sort((a, b) => {
    if (sort.by === "name") return flip * (compareNames(a.name, b.name) || compareNames(a.email, b.email));
    // People who have never signed in come last when the newest sign-in is first, and first the other way.
    return flip * compareKeys(a.key, b.key) || compareNames(a.name, b.name) || compareNames(a.email, b.email);
  });
  const ids = keys.slice((current - 1) * size, current * size).map((k) => k.id);
  const at = new Map(ids.map((id, i) => [id, i]));
  const rows = (
    ids.length
      ? await db
          .select({
            id: user.id,
            name: user.name,
            email: user.email,
            role: user.role,
            banned: user.banned,
            lastSignedInAt: personActivity.lastSignedInAt,
            invitedAt: sql<Date | null>`(select max(es.sent_at) from email_sends es where es.user_id = "user"."id" and es.kind = 'welcome' and es.status = 'sent')`,
            sending: sql<boolean>`exists (select 1 from email_sends es where es.user_id = "user"."id" and es.kind = 'welcome' and es.status = 'queued')`,
            standing: sql<Standing>`${standingOf(now)}`,
            courses: sql<number>`(select count(*)::int from enrolments ce where ce.user_id = "user"."id" and ce.status in ('active', 'completed'))`,
            coursesDone: sql<number>`${coursesDone}::int`,
          })
          .from(user)
          .leftJoin(personActivity, eq(personActivity.userId, user.id))
          .where(inArray(user.id, ids))
      : []
  ).sort((a, b) => (at.get(a.id) ?? 0) - (at.get(b.id) ?? 0));
  const memberships = await groupsOf(
    db,
    rows.map((r) => r.id),
  );
  return {
    total,
    page: current,
    pages,
    rows: rows.map((r) => {
      const type = userTypeOf(r.role, custom);
      const state: WelcomeState = r.banned
        ? "deactivated"
        : r.lastSignedInAt
          ? "signed-in"
          : r.sending
            ? "sending"
            : r.invitedAt
              ? "invited"
              : "none";
      return {
        id: r.id,
        name: r.name,
        email: r.email,
        role: type.key,
        typeLabel: type.label,
        groups: memberships.get(r.id) ?? [],
        standing: r.standing,
        courses: Number(r.courses),
        coursesDone: Number(r.coursesDone),
        welcome: state,
        invitedAt: r.invitedAt ? new Date(r.invitedAt).toISOString() : null,
        lastSignedInAt: r.lastSignedInAt ? r.lastSignedInAt.toISOString() : null,
      };
    }),
  };
}

/** A selection: the ticked rows, or every row matching the filters. */
/**
 * One person at a glance, for the panel beside the People list: who they are, where they stand and their
 * courses, each with what is late. The same statuses as their own page (`personOverview`), without its figures.
 */
export async function personGlance(db: Database, custom: CustomType[], id: string, now = new Date()) {
  const [found] = (await listPeoplePage(db, custom, {}, 1, 1, undefined, now, id)).rows;
  if (!found) return null;
  const rows = await db
    .select({ e: enrolments, title: courses.title })
    .from(enrolments)
    .innerJoin(courses, eq(courses.id, enrolments.courseId))
    .where(and(eq(enrolments.userId, id), inArray(enrolments.status, ["active", "completed"])))
    .orderBy(asc(courses.title))
    .limit(200);
  const docs = new Map();
  const courseList = [];
  for (const r of rows) {
    const p = await enrolmentProgress(db, r.e, now, docs);
    const late = r.e.status === "active" && r.e.dueAt !== null && r.e.dueAt < now;
    courseList.push({
      id: r.e.courseId,
      title: r.title,
      status: p.status,
      percent: p.percent,
      due: r.e.dueAt ? r.e.dueAt.toISOString() : null,
      daysLate:
        late && r.e.dueAt ? Math.max(1, Math.floor((now.getTime() - r.e.dueAt.getTime()) / 86_400_000)) : 0,
    });
  }
  return { ...found, courseList };
}

export type Selection = { ids: string[]; all: boolean; filters: PeopleFilters };
export const MAX_SELECTION = 10000;

export async function resolvePeople(db: Database, sel: Selection): Promise<string[]> {
  if (sel.all) {
    const rows = await db
      .select({ id: user.id })
      .from(user)
      .where(await peopleWhere(sel.filters))
      .limit(MAX_SELECTION);
    return rows.map((r) => r.id);
  }
  const ids = [...new Set(sel.ids)].slice(0, MAX_SELECTION);
  if (ids.length === 0) return [];
  return (await db.select({ id: user.id }).from(user).where(inArray(user.id, ids))).map((r) => r.id);
}

// ---------- Welcome emails ----------

export async function previewWelcome(db: Database, ids: string[], again: boolean) {
  if (ids.length === 0) return { toSend: 0, alreadySent: 0, deactivated: 0 };
  const rows = await db
    .select({ id: user.id, banned: user.banned, sent: welcomeSent() })
    .from(user)
    .where(inArray(user.id, ids));
  const deactivated = rows.filter((r) => r.banned).length;
  const alreadySent = rows.filter((r) => !r.banned && r.sent).length;
  return { toSend: rows.length - deactivated - (again ? 0 : alreadySent), alreadySent, deactivated };
}

export async function sendWelcome(db: Database, actor: Actor, ids: string[], again: boolean) {
  if (ids.length === 0) return { batchId: null, count: 0 };
  const rows = await db
    .select({ id: user.id, email: user.email, banned: user.banned, sent: welcomeSent() })
    .from(user)
    .where(inArray(user.id, ids));
  const to = rows.filter((r) => !r.banned && (again || !r.sent));
  if (to.length === 0) return { batchId: null, count: 0 };
  const batchId = await queueEmails(
    db,
    actor.id,
    to.map((r) => ({ kind: "welcome" as const, userId: r.id, toEmail: r.email })),
  );
  return { batchId, count: to.length };
}

// ---------- Bulk changes to people: user type, deactivate, reactivate ----------

type PersonState = { role: string; banned: boolean };
type BulkPeopleRecord = {
  action: "type" | "deactivate" | "reactivate";
  label: string;
  users: { id: string; name: string; before: PersonState; after: PersonState }[];
};

export type BulkChange =
  | { action: "type"; role: string }
  | { action: "deactivate" }
  | { action: "reactivate" };

type Planned = { ok: true; record: BulkPeopleRecord; skipped: string[] } | { ok: false; message: string };

async function plan(
  db: Database | Tx,
  actor: Actor,
  access: Access,
  ids: string[],
  change: BulkChange,
): Promise<Planned> {
  if (ids.length === 0) return { ok: false, message: "Choose at least one person." };
  const people = await db
    .select({ id: user.id, name: user.name, role: user.role, banned: user.banned })
    .from(user)
    .where(inArray(user.id, ids));
  const target = change.action === "type" ? userTypeOf(change.role, access.custom) : null;
  if (change.action === "type" && target?.key !== change.role)
    return { ok: false, message: "Choose a user type." };
  const refused = change.action === "type" ? notOffered(access, change.role) : null;
  if (refused) return { ok: false, message: refused };
  if (target && !within(grantable(access), target.permissions))
    return {
      ok: false,
      message: `You can't give the user type ${target.label}, because it has rights you don't have.`,
    };
  const users: BulkPeopleRecord["users"] = [];
  const skipped: string[] = [];
  for (const p of people) {
    const before: PersonState = { role: p.role ?? "learner", banned: Boolean(p.banned) };
    const after: PersonState =
      change.action === "type"
        ? { ...before, role: change.role }
        : { ...before, banned: change.action === "deactivate" };
    if (before.role === after.role && before.banned === after.banned) continue;
    const old = userTypeOf(before.role, access.custom);
    if (!within(grantable(access), old.permissions)) {
      skipped.push(`${p.name} has a user type with rights you don't have`);
      continue;
    }
    if (change.action === "deactivate" && p.id === actor.id) {
      skipped.push("you can't deactivate yourself");
      continue;
    }
    users.push({ id: p.id, name: p.name, before, after });
  }
  if (users.length === 0)
    return {
      ok: false,
      message: skipped.length ? `Nothing to change: ${skipped.join("; ")}.` : "Nothing has changed.",
    };
  const label =
    change.action === "type"
      ? `User type changed to ${target?.label} for ${users.length} ${users.length === 1 ? "person" : "people"}`
      : `${change.action === "deactivate" ? "Deactivated" : "Reactivated"} ${users.length} ${users.length === 1 ? "person" : "people"}`;
  return { ok: true, record: { action: change.action, label, users }, skipped };
}

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** Thrown inside a transaction to undo it when no active administrator would be left. */
class NoAdminLeft extends Error {}

async function adminsLeft(tx: Tx): Promise<number> {
  const [row] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(user)
    .where(and(eq(user.role, "admin"), sql`coalesce(${user.banned}, false) = false`));
  return row?.n ?? 0;
}

async function write(tx: Tx, actor: Actor, users: { id: string; state: PersonState; was: PersonState }[]) {
  const now = new Date();
  for (const u of users) {
    await tx
      .update(user)
      .set({ role: u.state.role, banned: u.state.banned, updatedAt: now })
      .where(eq(user.id, u.id));
    const deactivated = u.state.banned && !u.was.banned;
    // Deactivating ends their sessions at once.
    if (deactivated) await tx.delete(session).where(eq(session.userId, u.id));
    // Deactivating or a new user type ends their Claude connections, approved for what they could do before
    // (security review M12).
    if (deactivated || u.state.role !== u.was.role)
      await endClaudeConnections(
        tx,
        actor,
        { userIds: [u.id] },
        deactivated ? "deactivated" : "type-changed",
      );
  }
}

export async function previewBulkPeople(
  db: Database,
  actor: Actor,
  access: Access,
  ids: string[],
  change: BulkChange,
) {
  const p = await plan(db, actor, access, ids, change);
  if (!p.ok) return p;
  const names = p.record.users.map((u) => u.name);
  const shown =
    names.length > 10 ? `${names.slice(0, 10).join(", ")} and ${names.length - 10} others` : names.join(", ");
  // For a change of user type, say what each group of people gains and loses.
  const effects: string[] = [];
  if (change.action === "type") {
    const target = userTypeOf(change.role, access.custom);
    const byOld = new Map<string, number>();
    for (const u of p.record.users) byOld.set(u.before.role, (byOld.get(u.before.role) ?? 0) + 1);
    for (const [old, n] of byOld) {
      const from = userTypeOf(old, access.custom);
      const { gains, loses } = permissionChange(from.permissions, target.permissions);
      const parts = [
        named(gains, access).length
          ? `gain ${named(gains, access)
              .map((g) => permissionLabels[g])
              .join(", ")}`
          : "",
        named(loses, access).length
          ? `lose ${named(loses, access)
              .map((l) => permissionLabels[l])
              .join(", ")}`
          : "",
      ].filter(Boolean);
      effects.push(
        `${n === 1 ? "1 person" : `${n} people`} from ${from.label}: ${parts.length ? parts.join("; ") : "no change in rights"}`,
      );
    }
  }
  return {
    ok: true as const,
    lines: [`${p.record.label}: ${shown}`, ...effects, ...p.skipped.map((s) => `Skipped: ${s}`)],
  };
}

export async function applyBulkPeople(
  db: Database,
  actor: Actor,
  access: Access,
  ids: string[],
  change: BulkChange,
) {
  return db
    .transaction(async (tx) => {
      await tx.execute(sql`select id from "user" where role = 'admin' for update`);
      const p = await plan(tx, actor, access, ids, change);
      if (!p.ok) return p;
      await write(
        tx,
        actor,
        p.record.users.map((u) => ({ id: u.id, state: u.after, was: u.before })),
      );
      if ((await adminsLeft(tx)) < 1) throw new NoAdminLeft();
      const [c] = await tx
        .insert(settingChanges)
        .values({
          actorId: actor.id,
          actorKind: actor.kind,
          key: "bulk-people",
          before: { action: p.record.action },
          after: p.record,
        })
        .returning({ id: settingChanges.id });
      await tx.insert(auditEvents).values({
        actorId: actor.id,
        actorKind: actor.kind,
        action: `people.bulk.${p.record.action}`,
        target: p.record.label,
        details: { changeId: c?.id, people: p.record.users.length },
      });
      return { ok: true as const, changeId: c?.id ?? "", message: `Saved: ${p.record.label}.` };
    })
    .catch((e) => {
      if (e instanceof NoAdminLeft)
        return { ok: false as const, message: "There must always be at least one active administrator." };
      throw e;
    });
}

export async function undoBulkPeople(
  db: Database,
  actor: Actor,
  access: Access,
  change: typeof settingChanges.$inferSelect,
) {
  const rec = change.after as BulkPeopleRecord;
  return db
    .transaction(async (tx) => {
      await tx.execute(sql`select id from "user" where role = 'admin' for update`);
      const ids = rec.users.map((u) => u.id);
      const now = new Map(
        (
          await tx
            .select({ id: user.id, role: user.role, banned: user.banned })
            .from(user)
            .where(inArray(user.id, ids))
        ).map((r) => [r.id, { role: r.role ?? "learner", banned: Boolean(r.banned) }]),
      );
      for (const u of rec.users) {
        const n = now.get(u.id);
        if (!n || n.role !== u.after.role || n.banned !== u.after.banned)
          return {
            ok: false as const,
            message: "Some of these people have been changed since. Undo the later change first.",
          };
        const types = [userTypeOf(u.before.role, access.custom), userTypeOf(u.after.role, access.custom)];
        if (!types.every((t) => within(grantable(access), t.permissions)))
          return {
            ok: false as const,
            message: "You can't undo this, because it involves rights you don't have.",
          };
      }
      await write(
        tx,
        actor,
        rec.users.map((u) => ({ id: u.id, state: u.before, was: u.after })),
      );
      if ((await adminsLeft(tx)) < 1) throw new NoAdminLeft();
      const [c] = await tx
        .insert(settingChanges)
        .values({
          actorId: actor.id,
          actorKind: actor.kind,
          key: "bulk-people-undo",
          before: rec,
          after: { action: rec.action },
          undoOf: change.id,
        })
        .returning({ id: settingChanges.id });
      await tx.insert(auditEvents).values({
        actorId: actor.id,
        actorKind: actor.kind,
        action: "people.bulk.undo",
        target: rec.label,
        details: { changeId: c?.id, undoOf: change.id },
      });
      return { ok: true as const, message: `Undone: ${rec.label}.` };
    })
    .catch((e) => {
      if (e instanceof NoAdminLeft)
        return { ok: false as const, message: "There must always be at least one active administrator." };
      throw e;
    });
}

export function bulkPeopleLabel(after: unknown): string {
  return (after as BulkPeopleRecord).label ?? "Changed people";
}

// ---------- Export ----------

const csvCell = (v: string) => {
  // Cells starting with = + - @ are prefixed so spreadsheets don't run them as formulas.
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
export const toCsv = (rows: string[][]) => `﻿${rows.map((r) => r.map(csvCell).join(",")).join("\r\n")}\r\n`;

export async function exportPeople(
  db: Database,
  custom: CustomType[],
  ids: string[],
  profile?: { secret: string; fields: FieldDef[] },
) {
  const fields = profile ? activeFields(profile.fields) : [];
  const rows: string[][] = [
    [
      "Name",
      "Email",
      "User type",
      "Groups",
      "Welcome email",
      "Last signed in",
      ...fields.map((f) => f.label),
    ],
  ];
  for (let i = 0; i < ids.length; i += 500) {
    const part = ids.slice(i, i + 500);
    const people = await db
      .select({
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        banned: user.banned,
        last: personActivity.lastSignedInAt,
        sent: welcomeSent(),
      })
      .from(user)
      .leftJoin(personActivity, eq(personActivity.userId, user.id))
      .where(inArray(user.id, part));
    byName(
      people,
      (p) => p.name,
      (p) => p.email,
    );
    const memberships = await groupsOf(db, part);
    const values = profile ? await valuesOf(db, profile.secret, part, fields, { personal: true }) : new Map();
    for (const p of people)
      rows.push([
        p.name,
        p.email,
        userTypeOf(p.role, custom).label,
        (memberships.get(p.id) ?? []).map((g) => g.name).join("; "),
        p.banned ? "Deactivated" : p.last ? "Signed in" : p.sent ? "Invited" : "Not invited",
        p.last ? p.last.toISOString().slice(0, 10) : "",
        ...fields.map((f) => showValue(f, values.get(p.id)?.[f.key])),
      ]);
  }
  return toCsv(rows);
}
