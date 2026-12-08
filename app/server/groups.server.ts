import { and, asc, count, eq, ilike, inArray, ne, sql } from "drizzle-orm";
import * as z from "zod";
import { isEmailAddress } from "~/config/email-address";
import type { Actor } from "~/config/store.server";
import { auditEvents, groupMembers, groups, settingChanges, user } from "~/db/schema";
import type { Database } from "~/server/db";
import { emailIs } from "~/server/people-store.server";

/**
 * Groups: customer organisations, such as client companies or departments. This is the single route by which groups
 * change: it validates, writes, records the change for undo and writes the audit log in one transaction.
 */
export const groupInput = z.object({
  name: z.string().trim().min(1, "Enter a name for the group.").max(80, "Keep the name under 80 characters."),
  ref: z.string().trim().max(50, "Keep the Ref No under 50 characters."),
  description: z.string().trim().max(300, "Keep the description under 300 characters."),
  leadEmail: z
    .string()
    .trim()
    .toLowerCase()
    .refine((v) => v === "" || isEmailAddress(v), "Enter the group lead's email address, or leave it blank."),
});
export type GroupInput = z.input<typeof groupInput>;

/** A group as recorded in the change history. `absent` means the group did not exist. */
export type Snapshot = { name: string; ref: string; description: string; leadUserId: string | null };
type Recorded = Snapshot | { absent: true };
const ABSENT = { absent: true } as const;
const isAbsent = (r: Recorded): r is { absent: true } => "absent" in r;

export type GroupChange =
  | { op: "add"; values: GroupInput }
  | { op: "edit"; id: string; values: GroupInput }
  | { op: "delete"; id: string };

export type Errors = Record<string, string>;
export type GroupPreview = { ok: true; lines: string[] } | { ok: false; errors: Errors };
export type GroupResult = { ok: true; changeId: string; message: string } | { ok: false; errors: Errors };

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Db = Database | Tx;

const snapshotOf = (row: typeof groups.$inferSelect): Snapshot => ({
  name: row.name,
  ref: row.ref,
  description: row.description,
  leadUserId: row.leadUserId,
});

async function leadNames(db: Db, ids: (string | null)[]): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((i): i is string => Boolean(i)))];
  if (wanted.length === 0) return new Map();
  const rows = await db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, wanted));
  return new Map(rows.map((r) => [r.id, r.name]));
}

/** A change to a group, in words, for previews and the change history. */
export function describeGroupChange(
  before: Recorded,
  after: Recorded,
  lead: (id: string | null) => string,
): string[] {
  if (isAbsent(before) && isAbsent(after)) return [];
  if (isAbsent(before)) {
    const a = after as Snapshot;
    const details = [
      a.ref ? `Ref No ${a.ref}` : "",
      a.leadUserId ? `group lead ${lead(a.leadUserId)}` : "no group lead",
      a.description,
    ].filter(Boolean);
    return [`Add the group ${a.name}: ${details.join(", ")}`];
  }
  if (isAbsent(after)) return [`Delete the group ${before.name}`];
  const lines: string[] = [];
  const show = (v: string) => v || "(blank)";
  if (before.name !== after.name) lines.push(`Name: ${before.name} → ${after.name}`);
  if (before.ref !== after.ref) lines.push(`${after.name}, Ref No: ${show(before.ref)} → ${show(after.ref)}`);
  if (before.leadUserId !== after.leadUserId)
    lines.push(
      `${after.name}, group lead: ${before.leadUserId ? lead(before.leadUserId) : "none"} → ${after.leadUserId ? lead(after.leadUserId) : "none"}`,
    );
  if (before.description !== after.description)
    lines.push(`${after.name}, description: ${show(before.description)} → ${show(after.description)}`);
  return lines;
}

function errorsFrom(issues: { path: PropertyKey[]; message: string }[]): Errors {
  const errors: Errors = {};
  for (const issue of issues) errors[String(issue.path[0] ?? "_")] ??= issue.message;
  return errors;
}

/** Works out what a change would make the group, checking every rule, without writing anything. */
async function resolve(
  db: Db,
  change: GroupChange,
): Promise<
  | { ok: true; id: string | null; before: Recorded; after: Recorded; names: Map<string, string> }
  | { ok: false; errors: Errors }
> {
  let before: Recorded = ABSENT;
  if (change.op !== "add" && !/^[0-9a-f-]{36}$/.test(change.id))
    return { ok: false, errors: { _: "That group could not be found. It may have been deleted." } };
  if (change.op !== "add") {
    const [row] = await db.select().from(groups).where(eq(groups.id, change.id)).limit(1);
    if (!row) return { ok: false, errors: { _: "That group could not be found. It may have been deleted." } };
    before = snapshotOf(row);
  }
  if (change.op === "delete") {
    const people = await peopleIn(db, change.id);
    if (people > 0)
      return {
        ok: false,
        errors: {
          _: `${people === 1 ? "1 person is" : `${people} people are`} in ${(before as Snapshot).name}. Take them out of the group first.`,
        },
      };
    return {
      ok: true,
      id: change.id,
      before,
      after: ABSENT,
      names: await leadNames(db, [(before as Snapshot).leadUserId]),
    };
  }
  const parsed = groupInput.safeParse(change.values);
  if (!parsed.success) return { ok: false, errors: errorsFrom(parsed.error.issues) };
  const v = parsed.data;
  const errors: Errors = {};
  const [clash] = await db
    .select({ id: groups.id })
    .from(groups)
    .where(
      change.op === "edit"
        ? and(sql`lower(${groups.name}) = lower(${v.name})`, ne(groups.id, change.id))
        : sql`lower(${groups.name}) = lower(${v.name})`,
    )
    .limit(1);
  if (clash) errors.name = `There is already a group called ${v.name}. Choose another name.`;
  let leadUserId: string | null = null;
  if (v.leadEmail) {
    const [lead] = await db
      .select({ id: user.id })
      .from(user)
      .where(await emailIs(v.leadEmail))
      .limit(1);
    if (!lead)
      errors.leadEmail = `No one on the LMS has the email address ${v.leadEmail}. Add them on the People page first.`;
    else leadUserId = lead.id;
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  const after: Snapshot = { name: v.name, ref: v.ref, description: v.description, leadUserId };
  const names = await leadNames(db, [leadUserId, isAbsent(before) ? null : before.leadUserId]);
  return { ok: true, id: change.op === "edit" ? change.id : null, before, after, names };
}

const leadLabel = (names: Map<string, string>) => (id: string | null) =>
  id ? (names.get(id) ?? "a person no longer on the site") : "none";

/** Validates a change and says what it would do, without saving anything. */
export async function previewGroupChange(db: Database, change: GroupChange): Promise<GroupPreview> {
  const r = await resolve(db, change);
  if (!r.ok) return r;
  const lines = describeGroupChange(r.before, r.after, leadLabel(r.names));
  return lines.length > 0 ? { ok: true, lines } : { ok: false, errors: { _: "Nothing has changed." } };
}

/** Writes a group to match `target` (or deletes it), inside a transaction. */
async function write(tx: Tx, id: string | null, target: Recorded): Promise<string> {
  if (isAbsent(target)) {
    if (id) await tx.delete(groups).where(eq(groups.id, id));
    return id ?? "";
  }
  // A group lead whose account has since been removed is left blank rather than refused.
  let leadUserId = target.leadUserId;
  if (leadUserId) {
    const [exists] = await tx.select({ id: user.id }).from(user).where(eq(user.id, leadUserId)).limit(1);
    if (!exists) leadUserId = null;
  }
  const values = { ...target, leadUserId, updatedAt: new Date() };
  if (id) {
    const updated = await tx.update(groups).set(values).where(eq(groups.id, id)).returning({ id: groups.id });
    if (updated.length > 0) return id;
    await tx.insert(groups).values({ id, ...values });
    return id;
  }
  const [row] = await tx.insert(groups).values(values).returning({ id: groups.id });
  if (!row) throw new Error("The group could not be saved.");
  return row.id;
}

async function record(
  tx: Tx,
  actor: Actor,
  id: string,
  before: Recorded,
  after: Recorded,
  undoOf: string | null,
): Promise<string> {
  const [change] = await tx
    .insert(settingChanges)
    .values({ actorId: actor.id, actorKind: actor.kind, key: `group:${id}`, before, after, undoOf })
    .returning({ id: settingChanges.id });
  const name = isAbsent(after) ? (before as Snapshot).name : after.name;
  const action = undoOf
    ? "group.undo"
    : isAbsent(before)
      ? "group.add"
      : isAbsent(after)
        ? "group.delete"
        : "group.edit";
  await tx.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: actor.kind,
    action,
    target: name,
    details: { groupId: id, changeId: change?.id, undoOf },
  });
  if (!change) throw new Error("The change could not be recorded.");
  return change.id;
}

const isUniqueViolation = (e: unknown) =>
  (e as { code?: string; cause?: { code?: string } }).code === "23505" ||
  (e as { cause?: { code?: string } }).cause?.code === "23505";

/** Applies a change to a group: validated, saved, recorded for undo and audited, all together. */
export async function applyGroupChange(
  db: Database,
  actor: Actor,
  change: GroupChange,
): Promise<GroupResult> {
  try {
    return await db.transaction(async (tx) => {
      if (change.op !== "add" && /^[0-9a-f-]{36}$/.test(change.id))
        await tx.select({ id: groups.id }).from(groups).where(eq(groups.id, change.id)).for("update");
      const r = await resolve(tx, change);
      if (!r.ok) return r;
      const lines = describeGroupChange(r.before, r.after, leadLabel(r.names));
      if (lines.length === 0) return { ok: false as const, errors: { _: "Nothing has changed." } };
      const id = await write(tx, r.id, r.after);
      const changeId = await record(tx, actor, id, r.before, r.after, null);
      const verb = change.op === "add" ? "added" : change.op === "delete" ? "deleted" : "changed";
      const name = isAbsent(r.after) ? (r.before as Snapshot).name : r.after.name;
      return { ok: true as const, changeId, message: `Saved: ${name} ${verb}.` };
    });
  } catch (e) {
    if (isUniqueViolation(e))
      return { ok: false, errors: { name: "There is already a group with that name." } };
    throw e;
  }
}

/** Undoes a recorded group change, as a new recorded change. Refused if the group has changed since. */
export async function undoGroupChange(
  db: Database,
  actor: Actor,
  change: typeof settingChanges.$inferSelect,
): Promise<{ ok: true; message: string } | { ok: false; message: string }> {
  const id = change.key.slice("group:".length);
  try {
    return await db.transaction(async (tx) => {
      const [row] = await tx.select().from(groups).where(eq(groups.id, id)).for("update");
      const current: Recorded = row ? snapshotOf(row) : ABSENT;
      if (JSON.stringify(current) !== JSON.stringify(normalise(change.after as Recorded)))
        return {
          ok: false as const,
          message: "This group has changed again since. Undo the later change first.",
        };
      const target = normalise(change.before as Recorded);
      if (isAbsent(target) && (await peopleIn(tx, id)) > 0)
        return {
          ok: false as const,
          message:
            "This group has people in it now, so it cannot be removed. Take them out of the group first.",
        };
      if (!isAbsent(target)) {
        const [clash] = await tx
          .select({ id: groups.id })
          .from(groups)
          .where(and(sql`lower(${groups.name}) = lower(${target.name})`, ne(groups.id, id)))
          .limit(1);
        if (clash)
          return {
            ok: false as const,
            message: `Another group is now called ${target.name}, so this cannot be undone. Rename that group first.`,
          };
      }
      await write(tx, id, target);
      await record(tx, actor, id, current, target, change.id);
      return { ok: true as const, message: "Undone. The group is back to how it was before that change." };
    });
  } catch (e) {
    if (isUniqueViolation(e))
      return { ok: false, message: "Another group now has that name, so this cannot be undone." };
    throw e;
  }
}

function normalise(r: Recorded): Recorded {
  return isAbsent(r)
    ? ABSENT
    : { name: r.name, ref: r.ref, description: r.description, leadUserId: r.leadUserId ?? null };
}

/** History lines for recorded group changes, with lead names looked up. */
export async function describeGroupChanges(
  db: Database,
  rows: { before: unknown; after: unknown }[],
): Promise<string[][]> {
  const ids = rows.flatMap((r) =>
    [r.before, r.after].map((x) => (isAbsent(x as Recorded) ? null : (x as Snapshot).leadUserId)),
  );
  const names = await leadNames(db, ids);
  return rows.map((r) =>
    describeGroupChange(r.before as Recorded, r.after as Recorded, leadLabel(names)).map((l) =>
      l.replace(/^Add the group/, "Added the group").replace(/^Delete the group/, "Deleted the group"),
    ),
  );
}

export const PAGE_SIZE = 50;

/** The groups list, searched by part of the name and paged. */
export async function listGroups(db: Database, options: { q?: string; page?: number } = {}) {
  const q = (options.q ?? "").trim().slice(0, 80);
  const where = q ? ilike(groups.name, `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`) : undefined;
  const [{ total } = { total: 0 }] = await db.select({ total: count() }).from(groups).where(where);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(Math.max(1, Math.floor(options.page ?? 1)), pages);
  const rows = await db
    .select({
      id: groups.id,
      name: groups.name,
      ref: groups.ref,
      description: groups.description,
      leadName: user.name,
      leadEmail: user.email,
      createdAt: groups.createdAt,
      people: sql<number>`(select count(*)::int from ${groupMembers} where ${groupMembers.groupId} = ${groups.id})`,
    })
    .from(groups)
    .leftJoin(user, eq(user.id, groups.leadUserId))
    .where(where)
    .orderBy(asc(sql`lower(${groups.name})`))
    .limit(PAGE_SIZE)
    .offset((page - 1) * PAGE_SIZE);
  return { rows, total, page, pages, q };
}

export async function getGroup(db: Database, id: string) {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const [row] = await db
    .select({
      id: groups.id,
      name: groups.name,
      ref: groups.ref,
      description: groups.description,
      leadEmail: user.email,
      leadName: user.name,
    })
    .from(groups)
    .leftJoin(user, eq(user.id, groups.leadUserId))
    .where(eq(groups.id, id))
    .limit(1);
  return row ?? null;
}

async function peopleIn(db: Db, groupId: string): Promise<number> {
  const [row] = await db.select({ n: count() }).from(groupMembers).where(eq(groupMembers.groupId, groupId));
  return row?.n ?? 0;
}
