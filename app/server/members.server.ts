import { and, asc, eq, inArray, or, sql } from "drizzle-orm";
import { membershipLabels, settingsSchema } from "~/config/model";
import { type CustomType, userTypeOf } from "~/config/permissions";
import type { Actor } from "~/config/store.server";
import { auditEvents, groupMembers, groups, settingChanges, settings, user } from "~/db/schema";
import type { Database } from "~/server/db";
import { byName, compareNames, peopleMatching } from "~/server/people-store.server";
import { forget } from "~/server/request-cache";

/**
 * Who is in which group. A person can be in several groups. This is the single route by which
 * membership changes: validated, written, recorded for undo (one entry per Apply) and audited together.
 */
export type Pair = { userId: string; groupId: string };
export type MembershipChange = { add: Pair[]; remove: Pair[] };
type RecordedPair = Pair & { member: boolean };
export type Rule = "multiple" | "single";
type Recorded = { pairs: RecordedPair[]; rule?: Rule };

/** Whether people can be in several groups or one, from the configuration model. */
export async function readRule(db: Db, lock?: "share" | "update"): Promise<Rule> {
  const q = db.select().from(settings).where(eq(settings.key, "groupRules"));
  const [row] = lock ? await q.for(lock) : await q;
  const parsed = row ? settingsSchema.groupRules.safeParse(row.value) : null;
  return parsed?.success ? parsed.data.membership : "multiple";
}

class RuleBroken extends Error {}

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Db = Database | Tx;

const UUID = /^[0-9a-f-]{36}$/;
const keyOf = (p: Pair) => `${p.userId}|${p.groupId}`;

function dedupe(pairs: Pair[]): Pair[] {
  const seen = new Map<string, Pair>();
  for (const p of pairs) if (p.userId && UUID.test(p.groupId)) seen.set(keyOf(p), p);
  return [...seen.values()];
}

async function names(db: Db, pairs: Pair[]) {
  const userIds = [...new Set(pairs.map((p) => p.userId))];
  const groupIds = [...new Set(pairs.map((p) => p.groupId))];
  const people = userIds.length
    ? await db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, userIds))
    : [];
  const gs = groupIds.length
    ? await db.select({ id: groups.id, name: groups.name }).from(groups).where(inArray(groups.id, groupIds))
    : [];
  return {
    person: new Map(people.map((p) => [p.id, p.name])),
    group: new Map(gs.map((g) => [g.id, g.name])),
  };
}

async function present(db: Db, pairs: Pair[]): Promise<Set<string>> {
  if (pairs.length === 0) return new Set();
  const rows = await db
    .select({ userId: groupMembers.userId, groupId: groupMembers.groupId })
    .from(groupMembers)
    .where(
      or(...pairs.map((p) => and(eq(groupMembers.userId, p.userId), eq(groupMembers.groupId, p.groupId)))),
    );
  return new Set(rows.map(keyOf));
}

/** Up to ten names, then a count, so a change to hundreds of people stays readable. */
const listNames = (list: string[]) =>
  list.length > 10 ? `${list.slice(0, 10).join(", ")} and ${list.length - 10} others` : list.join(", ");

/** A membership change in words: "Add Alex Hart, Jess Harper to Harbourside", grouped by group. */
export function describeMembership(
  before: Recorded,
  after: Recorded,
  label: { person: Map<string, string>; group: Map<string, string> },
  tense: "preview" | "done" = "preview",
): string[] {
  const was = new Map(before.pairs.map((p) => [keyOf(p), p.member]));
  const adds = new Map<string, string[]>();
  const removes = new Map<string, string[]>();
  for (const p of after.pairs) {
    if (was.get(keyOf(p)) === p.member) continue;
    const target = p.member ? adds : removes;
    const list = target.get(p.groupId) ?? [];
    list.push(label.person.get(p.userId) ?? "a person no longer on the site");
    target.set(p.groupId, list);
  }
  const g = (id: string) => label.group.get(id) ?? "a group since deleted";
  const ruleLine =
    before.rule && after.rule && before.rule !== after.rule
      ? [`People can be in: ${membershipLabels[before.rule]} → ${membershipLabels[after.rule]}`]
      : [];
  const [add, remove] = tense === "preview" ? ["Add", "Remove"] : ["Added", "Removed"];
  return [
    ...ruleLine,
    ...[...adds].map(([id, people]) => `${add} ${listNames(people)} to ${g(id)}`),
    ...[...removes].map(([id, people]) => `${remove} ${listNames(people)} from ${g(id)}`),
  ];
}

type Resolved =
  | { ok: true; before: Recorded; after: Recorded; label: Awaited<ReturnType<typeof names>> }
  | { ok: false; message: string };

async function resolve(db: Db, change: MembershipChange, rule: Rule): Promise<Resolved> {
  const add = dedupe(change.add);
  let remove = dedupe(change.remove).filter((r) => !add.some((a) => keyOf(a) === keyOf(r)));
  if (rule === "single") {
    // One group only: adding someone to a group takes them out of any other.
    const users = add.map((a) => a.userId);
    if (new Set(users).size !== users.length)
      return { ok: false, message: "People can be in one group only. Choose one group for each person." };
    if (users.length) {
      const others = await db
        .select({ userId: groupMembers.userId, groupId: groupMembers.groupId })
        .from(groupMembers)
        .where(inArray(groupMembers.userId, users));
      for (const o of others)
        if (!add.some((a) => a.userId === o.userId && a.groupId === o.groupId)) remove.push(o);
      remove = dedupe(remove);
    }
  }
  const all = [...add, ...remove];
  if (all.length === 0) return { ok: false, message: "Choose at least one person." };
  const label = await names(db, all);
  if (all.some((p) => !label.person.has(p.userId)))
    return { ok: false, message: "That person could not be found." };
  if (all.some((p) => !label.group.has(p.groupId)))
    return { ok: false, message: "That group could not be found. It may have been deleted." };
  const now = await present(db, all);
  const changing = all.filter((p) => now.has(keyOf(p)) !== add.some((a) => keyOf(a) === keyOf(p)));
  if (changing.length === 0) return { ok: false, message: "Nothing has changed." };
  const before = { pairs: changing.map((p) => ({ ...p, member: now.has(keyOf(p)) })) };
  const after = { pairs: changing.map((p) => ({ ...p, member: !now.has(keyOf(p)) })) };
  return { ok: true, before, after, label };
}

export async function previewMembership(
  db: Database,
  change: MembershipChange,
): Promise<{ ok: true; lines: string[] } | { ok: false; message: string }> {
  const r = await resolve(db, change, await readRule(db));
  return r.ok ? { ok: true, lines: describeMembership(r.before, r.after, r.label) } : r;
}

async function write(tx: Tx, after: Recorded) {
  const add = after.pairs.filter((p) => p.member);
  const remove = after.pairs.filter((p) => !p.member);
  if (add.length)
    await tx
      .insert(groupMembers)
      .values(add.map(({ userId, groupId }) => ({ userId, groupId })))
      .onConflictDoNothing();
  for (const p of remove)
    await tx
      .delete(groupMembers)
      .where(and(eq(groupMembers.userId, p.userId), eq(groupMembers.groupId, p.groupId)));
}

/** Under "one group only", nobody touched by a change may end up in more than one group. */
async function checkRule(tx: Tx, rule: Rule, pairs: Pair[]) {
  if (rule !== "single") return;
  const users = [...new Set(pairs.map((p) => p.userId))];
  if (users.length === 0) return;
  const over = await tx
    .select({ userId: groupMembers.userId })
    .from(groupMembers)
    .where(inArray(groupMembers.userId, users))
    .groupBy(groupMembers.userId)
    .having(sql`count(*) > 1`);
  if (over.length > 0) throw new RuleBroken();
}

/** Thrown when another change to the same people is under way: under "one group only" two changes at once could
 *  each see the person in no other group and together put them in two (rule F9), so the later one is refused. */
class PeopleBusy extends Error {}

const lockNotAvailable = (e: unknown) =>
  (e as { code?: string }).code === "55P03" || (e as { cause?: { code?: string } }).cause?.code === "55P03";

/** Under "one group only", hold the people being added, refusing at once if another change holds any of them. */
async function lockPeople(tx: Tx, rule: Rule, pairs: Pair[]) {
  if (rule !== "single") return;
  const ids = [...new Set(pairs.map((p) => p.userId))].sort();
  if (ids.length === 0) return;
  try {
    await tx
      .select({ id: user.id })
      .from(user)
      .where(inArray(user.id, ids))
      .orderBy(asc(user.id))
      .for("update", {
        noWait: true,
      });
  } catch (e) {
    if (lockNotAvailable(e)) throw new PeopleBusy();
    throw e;
  }
}

async function lockGroups(tx: Tx, pairs: Pair[]) {
  const ids = [...new Set(pairs.map((p) => p.groupId))];
  if (ids.length) await tx.select({ id: groups.id }).from(groups).where(inArray(groups.id, ids)).for("share");
}

async function record(tx: Tx, actor: Actor, r: Extract<Resolved, { ok: true }>, undoOf: string | null) {
  const [change] = await tx
    .insert(settingChanges)
    .values({
      actorId: actor.id,
      actorKind: actor.kind,
      key: "membership",
      before: r.before,
      after: r.after,
      undoOf,
    })
    .returning({ id: settingChanges.id });
  if (!change) throw new Error("The change could not be recorded.");
  const lines = describeMembership(r.before, r.after, r.label, "done");
  await tx.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: actor.kind,
    action: undoOf ? "group.members.undo" : "group.members",
    target: [...new Set(r.after.pairs.map((p) => r.label.group.get(p.groupId)))].join(", "),
    details: { changeId: change.id, undoOf, people: r.after.pairs.length },
  });
  return { changeId: change.id, lines };
}

export async function applyMembership(
  db: Database,
  actor: Actor,
  change: MembershipChange,
): Promise<{ ok: true; changeId: string; message: string } | { ok: false; message: string }> {
  try {
    return await db.transaction(async (tx) => {
      const rule = await readRule(tx, "share");
      await lockPeople(
        tx,
        rule,
        change.add.filter((p) => UUID.test(p.userId) && UUID.test(p.groupId)),
      );
      // Hold the groups so they cannot be deleted while people are being added to them.
      await lockGroups(
        tx,
        [...change.add, ...change.remove].filter((p) => UUID.test(p.groupId)),
      );
      const r = await resolve(tx, change, rule);
      if (!r.ok) return r;
      await write(tx, r.after);
      await checkRule(tx, rule, r.after.pairs);
      const { changeId, lines } = await record(tx, actor, r, null);
      return { ok: true as const, changeId, message: `Saved: ${lines.join("; ")}.` };
    });
  } catch (e) {
    if (e instanceof RuleBroken)
      return { ok: false, message: "People can be in one group only, and this would put someone in two." };
    if (e instanceof PeopleBusy)
      return {
        ok: false,
        message: "Someone else is changing the groups of the same people just now. Try again in a moment.",
      };
    throw e;
  }
}

/** Undoes one recorded membership change, as a new recorded change; refused if any of it has changed since. */
export async function undoMembership(
  db: Database,
  actor: Actor,
  change: typeof settingChanges.$inferSelect,
): Promise<{ ok: true; message: string } | { ok: false; message: string }> {
  const after = change.after as Recorded;
  const before = change.before as Recorded;
  try {
    return await db.transaction(async (tx) => {
      const rule = await readRule(tx, after.rule ? "update" : "share");
      if (after.rule && rule !== after.rule)
        return {
          ok: false as const,
          message: "The group rule has changed again since. Undo the later change first.",
        };
      await lockGroups(tx, after.pairs);
      const now = await present(tx, after.pairs);
      if (after.pairs.some((p) => now.has(keyOf(p)) !== p.member))
        return {
          ok: false as const,
          message: "Some of these people have changed group since. Undo the later change first.",
        };
      const label = await names(tx, after.pairs);
      if (before.pairs.some((p) => p.member && !label.group.has(p.groupId)))
        return {
          ok: false as const,
          message: "A group in this change has been deleted, so it cannot be undone.",
        };
      if (before.pairs.some((p) => p.member && !label.person.has(p.userId)))
        return {
          ok: false as const,
          message: "A person in this change no longer has an account, so it cannot be undone.",
        };
      const r = { ok: true as const, before: after, after: before, label };
      await write(tx, before);
      if (before.rule) await writeRule(tx, before.rule);
      await checkRule(tx, before.rule ?? rule, before.pairs);
      await record(tx, actor, r, change.id);
      return {
        ok: true as const,
        message: "Undone. Group membership is back to how it was before that change.",
      };
    });
  } catch (e) {
    if (e instanceof RuleBroken)
      return {
        ok: false,
        message: "People can be in one group only now, and undoing this would put someone in two.",
      };
    throw e;
  }
}

/** History lines for recorded membership changes. */
export async function describeMembershipChanges(db: Database, rows: { before: unknown; after: unknown }[]) {
  const label = await names(
    db,
    rows.flatMap((r) => (r.after as Recorded).pairs ?? []),
  );
  return rows.map((r) => describeMembership(r.before as Recorded, r.after as Recorded, label, "done"));
}

/** The people in a group, by name. */
export async function listMembers(db: Database, groupId: string, custom: CustomType[]) {
  if (!UUID.test(groupId)) return [];
  const rows = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      addedAt: groupMembers.addedAt,
    })
    .from(groupMembers)
    .innerJoin(user, eq(user.id, groupMembers.userId))
    .where(eq(groupMembers.groupId, groupId));
  // Names are stored encrypted, so the first thousand by name are chosen here (decision 0059).
  return byName(
    rows,
    (r) => r.name,
    (r) => r.email,
  )
    .slice(0, 1000)
    .map((r) => ({ ...r, typeLabel: userTypeOf(r.role, custom).label }));
}

/** People matching a search, with the groups they are already in, for adding to a group. */
export async function findPeople(db: Database, groupId: string, q: string) {
  const term = q.trim().slice(0, 80);
  if (term.length < 2 || !UUID.test(groupId)) return [];
  const people = byName(
    await db
      .select({ id: user.id, name: user.name, email: user.email })
      .from(user)
      .where(await peopleMatching(term))
      .limit(200),
    (p) => p.name,
    (p) => p.email,
  ).slice(0, 20);
  const memberships = await groupsOf(
    db,
    people.map((p) => p.id),
  );
  return people.map((p) => {
    const mine = memberships.get(p.id) ?? [];
    return {
      ...p,
      inThisGroup: mine.some((g) => g.id === groupId),
      otherGroups: mine.filter((g) => g.id !== groupId).map((g) => g.name),
    };
  });
}

/** The groups each of these people is in. */
export async function groupsOf(db: Database, userIds: string[]) {
  const result = new Map<string, { id: string; name: string }[]>();
  if (userIds.length === 0) return result;
  const rows = await db
    .select({ userId: groupMembers.userId, id: groups.id, name: groups.name })
    .from(groupMembers)
    .innerJoin(groups, eq(groups.id, groupMembers.groupId))
    .where(inArray(groupMembers.userId, userIds))
    .orderBy(asc(sql`lower(${groups.name})`));
  for (const r of rows) result.set(r.userId, [...(result.get(r.userId) ?? []), { id: r.id, name: r.name }]);
  return result;
}

export async function memberCount(db: Db, groupId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(groupMembers)
    .where(eq(groupMembers.groupId, groupId));
  return row?.n ?? 0;
}

async function writeRule(tx: Tx, rule: Rule) {
  await tx
    .insert(settings)
    .values({ key: "groupRules", value: { membership: rule } })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value: { membership: rule }, updatedAt: new Date() },
    });
  forget("settings:");
}

export type Conflict = {
  userId: string;
  name: string;
  email: string;
  groups: { id: string; name: string }[];
  keep: string;
};

/** Everyone in more than one group, each with the group they joined first suggested as the one to keep. */
export async function peopleInSeveralGroups(db: Db): Promise<Conflict[]> {
  const rows = await db
    .select({
      userId: groupMembers.userId,
      name: user.name,
      email: user.email,
      groupId: groups.id,
      groupName: groups.name,
      addedAt: groupMembers.addedAt,
    })
    .from(groupMembers)
    .innerJoin(user, eq(user.id, groupMembers.userId))
    .innerJoin(groups, eq(groups.id, groupMembers.groupId))
    .where(
      inArray(
        groupMembers.userId,
        db
          .select({ id: groupMembers.userId })
          .from(groupMembers)
          .groupBy(groupMembers.userId)
          .having(sql`count(*) > 1`),
      ),
    )
    .orderBy(asc(groupMembers.addedAt));
  // In name order, each person's groups by when they joined (names are stored encrypted, decision 0059).
  rows.sort((a, b) => compareNames(a.name, b.name) || a.userId.localeCompare(b.userId) || 0);
  const byUser = new Map<string, Conflict>();
  for (const r of rows) {
    const c = byUser.get(r.userId) ?? {
      userId: r.userId,
      name: r.name,
      email: r.email,
      groups: [],
      keep: r.groupId,
    };
    c.groups.push({ id: r.groupId, name: r.groupName });
    byUser.set(r.userId, c);
  }
  return [...byUser.values()];
}

type RuleResolved =
  | { ok: true; before: Recorded; after: Recorded; label: Awaited<ReturnType<typeof names>> }
  | { ok: false; message: string; conflicts?: Conflict[] };

async function resolveRule(
  db: Db,
  current: Rule,
  next: Rule,
  keep: Record<string, string>,
): Promise<RuleResolved> {
  if (current === next) return { ok: false, message: "Nothing has changed." };
  const remove: Pair[] = [];
  if (next === "single") {
    const conflicts = await peopleInSeveralGroups(db);
    for (const c of conflicts) {
      const chosen = keep[c.userId];
      if (!chosen || !c.groups.some((g) => g.id === chosen))
        return {
          ok: false,
          message: "Some people are in more than one group. Choose the group each of them keeps.",
          conflicts,
        };
      for (const g of c.groups) if (g.id !== chosen) remove.push({ userId: c.userId, groupId: g.id });
    }
  }
  const label = await names(db, remove);
  return {
    ok: true,
    before: { pairs: remove.map((p) => ({ ...p, member: true })), rule: current },
    after: { pairs: remove.map((p) => ({ ...p, member: false })), rule: next },
    label,
  };
}

/** Shows what changing the group rule would do, including who leaves which groups. */
export async function previewGroupRule(db: Database, next: Rule, keep: Record<string, string>) {
  const r = await resolveRule(db, await readRule(db), next, keep);
  return r.ok ? { ok: true as const, lines: describeMembership(r.before, r.after, r.label) } : r;
}

/**
 * Changes the group rule. Switching to one group only takes everyone in several groups out of all but
 * the group chosen for them, in the same step, recorded as one change so one Undo restores it all.
 */
export async function applyGroupRule(db: Database, actor: Actor, next: Rule, keep: Record<string, string>) {
  return db.transaction(async (tx) => {
    const current = await readRule(tx, "update");
    // Hold every membership row so nobody joins a second group while the rule changes.
    await tx.execute(sql`lock table group_members in share row exclusive mode`);
    const r = await resolveRule(tx, current, next, keep);
    if (!r.ok) return r;
    await write(tx, r.after);
    await writeRule(tx, next);
    const { changeId, lines } = await record(tx, actor, r, null);
    return { ok: true as const, changeId, message: `Saved: ${lines.join("; ")}.` };
  });
}
