import { and, eq, inArray, sql } from "drizzle-orm";
import { isEmailAddress } from "~/config/email-address";
import { type ImportKind, MAX_ROWS } from "~/config/import-fields";
import { allUserTypes, type UserType, within } from "~/config/permissions";
import { activeFields, checkValue, type FieldDef } from "~/config/profile-fields";
import type { Actor } from "~/config/store.server";
import { auditEvents, groupMembers, groups, personFields, session, settingChanges, user } from "~/db/schema";
import { emitAddonEvent } from "~/server/addons/events.server";
import { endClaudeConnections } from "~/server/claude-connect.server";
import { encryptText } from "~/server/crypto.server";
import type { Database } from "~/server/db";
import { type Rule, readRule } from "~/server/members.server";
import { type Access, grantable, notOffered } from "~/server/people.server";
import { emailIn, normalEmail, reindexPeople, sealedPerson } from "~/server/people-store.server";

/**
 * Importing people or groups from a spreadsheet. Every row is checked against the same rules as single
 * changes; Apply re-checks and saves everything in one transaction, recorded as one change for undo.
 */
type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Db = Database | Tx;

export type Status = "new" | "updated" | "unchanged" | "problem";
export type Outcome = { row: number; status: Status; who: string; group: string; detail: string };
export type Summary = {
  newPeople: number;
  updatedPeople: number;
  newGroups: number;
  updatedGroups: number;
  unchanged: number;
  problems: number;
};

type Snapshot = { name: string; ref: string; description: string; leadUserId: string | null };
type GroupRow = Snapshot & { id: string };
type Pair = { userId: string; groupId: string };

type Plan = {
  createGroups: GroupRow[];
  updateGroups: { id: string; before: Snapshot; after: Snapshot }[];
  createUsers: { id: string; name: string; email: string; role: string }[];
  updateUsers: {
    id: string;
    before: { name: string; role: string };
    after: { name: string; role: string };
  }[];
  addMembers: Pair[];
  removeMembers: Pair[];
  /** Profile field values to set, by person (docs/features/profile-fields.md). */
  setFields: { userId: string; values: Record<string, string> }[];
};

/** Profile fields for an import: the definitions, and the site secret for personal values. */
export type ImportProfile = { fields: FieldDef[]; secret: string };

export type CheckResult = { kind: ImportKind; outcomes: Outcome[]; summary: Summary; plan: Plan };

const lower = (s: string) => s.trim().toLowerCase();
const emptyPlan = (): Plan => ({
  createGroups: [],
  updateGroups: [],
  createUsers: [],
  updateUsers: [],
  addMembers: [],
  removeMembers: [],
  setFields: [],
});
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

function summarise(outcomes: Outcome[], plan: Plan): Summary {
  return {
    newPeople: plan.createUsers.length,
    updatedPeople: (() => {
      const created = new Set(plan.createUsers.map((u) => u.id));
      const touched = new Set([
        ...plan.updateUsers.map((u) => u.id),
        ...plan.addMembers.map((m) => m.userId),
      ]);
      return [...touched].filter((id) => !created.has(id)).length;
    })(),
    newGroups: plan.createGroups.length,
    updatedGroups: plan.updateGroups.length,
    unchanged: outcomes.filter((o) => o.status === "unchanged").length,
    problems: outcomes.filter((o) => o.status === "problem").length,
  };
}

async function loadGroups(db: Db) {
  const rows = await db
    .select({
      id: groups.id,
      name: groups.name,
      ref: groups.ref,
      description: groups.description,
      leadUserId: groups.leadUserId,
    })
    .from(groups);
  const byName = new Map(rows.map((g) => [lower(g.name), g]));
  const byRef = new Map(rows.filter((g) => g.ref).map((g) => [lower(g.ref), g]));
  return { byName, byRef };
}

// ---------- Groups ----------

async function checkGroups(db: Db, input: Record<string, unknown>[]): Promise<CheckResult> {
  const { byName, byRef } = await loadGroups(db);
  const leadEmails = [...new Set(input.map((r) => lower(str(r.leadEmail))).filter(Boolean))];
  const leads = new Map(
    leadEmails.length
      ? (
          await db
            .select({ id: user.id, email: user.email })
            .from(user)
            .where(await emailIn(leadEmails))
        ).map((u) => [normalEmail(u.email), u.id])
      : [],
  );
  const plan = emptyPlan();
  const outcomes: Outcome[] = [];
  const seenRef = new Map<string, number>();
  const seenName = new Map<string, number>();
  const finalNames = new Map<string, string>(); // lower final name -> group id or "new:n"
  const seenGroup = new Map<string, number>(); // existing group id -> row that changes it

  for (const [i, r] of input.entries()) {
    const row = i + 2;
    const name = str(r.name);
    const ref = str(r.ref);
    const description = str(r.description);
    const leadEmail = lower(str(r.leadEmail));
    const problem = (detail: string) =>
      outcomes.push({ row, status: "problem", who: "", group: name || ref, detail });
    if (!name) {
      problem("No group name.");
      continue;
    }
    if (name.length > 80) {
      problem("The name is over 80 characters.");
      continue;
    }
    if (ref.length > 50) {
      problem("The Ref No is over 50 characters.");
      continue;
    }
    if (description.length > 300) {
      problem("The description is over 300 characters.");
      continue;
    }
    if (leadEmail && !isEmailAddress(leadEmail)) {
      problem(`"${leadEmail}" isn't a valid email address.`);
      continue;
    }
    if (leadEmail && !leads.has(leadEmail)) {
      problem(`No one on the LMS has the email address ${leadEmail}. Add them first, then import again.`);
      continue;
    }
    if (ref && seenRef.has(lower(ref))) {
      problem(`The same Ref No as row ${seenRef.get(lower(ref))}.`);
      continue;
    }
    if (seenName.has(lower(name))) {
      problem(`The same group name as row ${seenName.get(lower(name))}.`);
      continue;
    }

    let match = ref ? byRef.get(lower(ref)) : undefined;
    if (!match) {
      const byN = byName.get(lower(name));
      if (byN && ref && byN.ref && lower(byN.ref) !== lower(ref)) {
        problem(`A group called ${byN.name} already has Ref No ${byN.ref}.`);
        continue;
      }
      match = byN;
    }
    if (match && seenGroup.has(match.id)) {
      problem(`The same group as row ${seenGroup.get(match.id)}.`);
      continue;
    }
    const target = match?.id ?? `new:${row}`;
    const clash = finalNames.get(lower(name)) ?? byName.get(lower(name))?.id;
    if (clash && clash !== target) {
      problem(`Another group is already called ${name}.`);
      continue;
    }
    if (ref) seenRef.set(lower(ref), row);
    seenName.set(lower(name), row);
    if (match) seenGroup.set(match.id, row);
    finalNames.set(lower(name), target);

    const leadUserId = leadEmail ? (leads.get(leadEmail) ?? null) : null;
    if (match) {
      const before: Snapshot = {
        name: match.name,
        ref: match.ref,
        description: match.description,
        leadUserId: match.leadUserId,
      };
      const after: Snapshot = {
        name,
        ref: ref || match.ref,
        description: description || match.description,
        leadUserId: leadEmail ? leadUserId : match.leadUserId,
      };
      const changes = [
        before.name !== after.name ? `name to ${after.name}` : "",
        before.ref !== after.ref ? `Ref No to ${after.ref}` : "",
        before.description !== after.description ? "description" : "",
        before.leadUserId !== after.leadUserId ? `group lead to ${leadEmail}` : "",
      ].filter(Boolean);
      if (changes.length === 0) {
        outcomes.push({ row, status: "unchanged", who: "", group: name, detail: "Already up to date." });
        continue;
      }
      if (before.name !== after.name) finalNames.delete(lower(before.name));
      plan.updateGroups.push({ id: match.id, before, after });
      outcomes.push({
        row,
        status: "updated",
        who: "",
        group: name,
        detail: `Changes ${changes.join(", ")}.`,
      });
      continue;
    }
    plan.createGroups.push({ id: crypto.randomUUID(), name, ref, description, leadUserId });
    outcomes.push({
      row,
      status: "new",
      who: "",
      group: name,
      detail: ["New group", ref ? `Ref No ${ref}` : "", leadEmail ? `group lead ${leadEmail}` : ""]
        .filter(Boolean)
        .join(", "),
    });
  }
  return { kind: "groups", outcomes, summary: summarise(outcomes, plan), plan };
}

// ---------- People ----------

function findType(value: string, types: UserType[]): UserType | undefined {
  const v = lower(value);
  return types.find((t) => lower(t.label) === v || t.key === v);
}

async function checkPeople(
  db: Db,
  access: Access,
  input: Record<string, unknown>[],
  rule: Rule,
  profile?: ImportProfile,
): Promise<CheckResult> {
  const pfields = profile ? activeFields(profile.fields) : [];
  // Values already held for unique fields, so an import cannot give two people the same one.
  const taken = new Map<string, Map<string, string>>();
  const uniqueKeys = pfields.filter((f) => f.unique).map((f) => f.key);
  if (uniqueKeys.length)
    for (const r of await db.select().from(personFields).where(inArray(personFields.fieldKey, uniqueKeys)))
      taken.set(r.fieldKey, (taken.get(r.fieldKey) ?? new Map()).set(r.value.toLowerCase(), r.userId));
  const types = allUserTypes(access.custom);
  const canGroups = access.permissions.includes("groups.manage");
  const emails = [...new Set(input.map((r) => lower(str(r.email))).filter((e) => isEmailAddress(e)))];
  const existing = new Map(
    emails.length
      ? (
          await db
            .select({ id: user.id, name: user.name, email: user.email, role: user.role })
            .from(user)
            .where(await emailIn(emails))
        ).map((u) => [normalEmail(u.email), u])
      : [],
  );
  const memberships = new Map<string, Set<string>>();
  if (existing.size) {
    const rows = await db
      .select({ userId: groupMembers.userId, groupId: groupMembers.groupId })
      .from(groupMembers)
      .where(
        inArray(
          groupMembers.userId,
          [...existing.values()].map((u) => u.id),
        ),
      );
    for (const r of rows) memberships.set(r.userId, (memberships.get(r.userId) ?? new Set()).add(r.groupId));
  }
  const { byName, byRef } = await loadGroups(db);
  const plan = emptyPlan();
  const outcomes: Outcome[] = [];
  const newGroupsByName = new Map<string, GroupRow>();
  const newGroupsByRef = new Map<string, GroupRow>();
  const people = new Map<string, { id: string; row: number; name: string; role: string; isNew: boolean }>();
  const joined = new Map<string, Set<string>>(); // userId -> groups joined in this file

  for (const [i, r] of input.entries()) {
    const row = i + 2;
    const name = str(r.name);
    const email = lower(str(r.email));
    const typeText = str(r.userType);
    const groupName = str(r.groupName);
    const groupRef = str(r.groupRef);
    const groupLabel = groupName || groupRef;
    const problem = (detail: string) =>
      outcomes.push({
        row,
        status: "problem",
        who: [name, email].filter(Boolean).join(", "),
        group: groupLabel,
        detail,
      });
    if (!email) {
      problem("No email address.");
      continue;
    }
    if (!isEmailAddress(email)) {
      problem(`"${email}" isn't a valid email address.`);
      continue;
    }
    if (!name) {
      problem("No name.");
      continue;
    }
    if (name.length > 120) {
      problem("The name is over 120 characters.");
      continue;
    }

    // Profile field values: a blank cell leaves the value as it is.
    const rowFields: Record<string, string> = {};
    let fieldProblem = "";
    for (const f of pfields) {
      const cell = str(r[`field:${f.key}`]);
      if (!cell) continue;
      const c = checkValue({ ...f, required: false }, cell);
      if (!c.ok) {
        fieldProblem = c.message;
        break;
      }
      if (c.value !== null) rowFields[f.key] = c.value;
    }
    if (fieldProblem) {
      problem(fieldProblem);
      continue;
    }

    let type: UserType | undefined;
    if (typeText) {
      type = findType(typeText, types);
      if (!type) {
        problem(`There is no user type called ${typeText}.`);
        continue;
      }
      if (!within(grantable(access), type.permissions)) {
        problem(`You can't give the user type ${type.label}, because it has rights you don't have.`);
        continue;
      }
      const refused = notOffered(access, type.key);
      if (refused) {
        problem(refused);
        continue;
      }
    }

    // The group, if any.
    let groupId: string | null = null;
    let groupDisplay = groupLabel;
    if (groupLabel) {
      if (!canGroups) {
        problem("You can't put people into groups. Ask someone who can manage groups.");
        continue;
      }
      if (groupName.length > 80 || groupRef.length > 50) {
        problem("The group name or Ref No is too long.");
        continue;
      }
      const g =
        (groupRef && (byRef.get(lower(groupRef)) ?? newGroupsByRef.get(lower(groupRef)))) ||
        (groupName && (byName.get(lower(groupName)) ?? newGroupsByName.get(lower(groupName)))) ||
        undefined;
      if (g) {
        if (groupName && lower(g.name) !== lower(groupName)) {
          problem(
            `Ref No ${groupRef} belongs to ${g.name}, but the name here is ${groupName}. Use one or the other.`,
          );
          continue;
        }
        if (groupRef && g.ref && lower(g.ref) !== lower(groupRef)) {
          problem(`${g.name} has Ref No ${g.ref}, not ${groupRef}.`);
          continue;
        }
        groupId = g.id;
        groupDisplay = g.name;
      } else if (!groupName) {
        problem(`No group has Ref No ${groupRef}. Add the group's name to create it.`);
        continue;
      } else {
        const created: GroupRow = {
          id: crypto.randomUUID(),
          name: groupName,
          ref: groupRef,
          description: "",
          leadUserId: null,
        };
        plan.createGroups.push(created);
        newGroupsByName.set(lower(groupName), created);
        if (groupRef) newGroupsByRef.set(lower(groupRef), created);
        groupId = created.id;
      }
    }

    const found = existing.get(email);
    const seen = people.get(email);
    if (seen) {
      if (lower(seen.name) !== lower(name)) {
        problem(`The same email address as row ${seen.row}, with a different name.`);
        continue;
      }
      if (type && type.key !== seen.role) {
        problem(`The same email address as row ${seen.row}, with a different user type.`);
        continue;
      }
      if (!groupId) {
        problem(`The same person as row ${seen.row}.`);
        continue;
      }
      if (rule === "single") {
        problem(`People can be in one group only, and this person is also on row ${seen.row}.`);
        continue;
      }
    }

    const userId = seen?.id ?? found?.id ?? crypto.randomUUID();
    let clash = "";
    for (const f of pfields) {
      const v = rowFields[f.key];
      if (!f.unique || !v) continue;
      const holder = taken.get(f.key)?.get(v.toLowerCase());
      if (holder && holder !== userId) clash = `${f.label} ${v} already belongs to someone else.`;
    }
    if (clash) {
      problem(clash);
      continue;
    }
    for (const f of pfields) {
      const v = rowFields[f.key];
      if (f.unique && v) taken.set(f.key, (taken.get(f.key) ?? new Map()).set(v.toLowerCase(), userId));
    }
    const changes: string[] = [];
    let status: Status = "unchanged";
    if (!seen) {
      if (!found) {
        const role = type?.key ?? "learner";
        plan.createUsers.push({ id: userId, name, email, role });
        people.set(email, { id: userId, row, name, role, isNew: true });
        status = "new";
        changes.push(`New person, ${types.find((t) => t.key === role)?.label ?? "Learner"}`);
      } else {
        const oldRole = found.role ?? "learner";
        const newRole = type?.key ?? oldRole;
        if (newRole !== oldRole) {
          const oldType = types.find((t) => t.key === oldRole);
          if (oldRole === "admin") {
            problem("Change administrators' user type on the People page, not by import.");
            continue;
          }
          if (!within(grantable(access), oldType?.permissions ?? [])) {
            problem(`You can't change this person's user type, because it has rights you don't have.`);
            continue;
          }
          changes.push(`user type to ${type?.label}`);
        }
        if (found.name !== name) {
          // Nobody renames someone whose user type has rights they don't have (security review S5).
          const theirs = types.find((t) => t.key === oldRole);
          if (!within(grantable(access), theirs?.permissions ?? [])) {
            problem(
              "You can't change this person's name, because their user type has rights you don't have.",
            );
            continue;
          }
          changes.push(`name to ${name}`);
        }
        if (changes.length) {
          plan.updateUsers.push({
            id: found.id,
            before: { name: found.name, role: oldRole },
            after: { name, role: newRole },
          });
          status = "updated";
        }
        people.set(email, { id: found.id, row, name, role: newRole, isNew: false });
      }
    }

    if (groupId) {
      const current = memberships.get(userId) ?? new Set<string>();
      const already = current.has(groupId) || joined.get(userId)?.has(groupId);
      if (!already) {
        plan.addMembers.push({ userId, groupId });
        joined.set(userId, (joined.get(userId) ?? new Set()).add(groupId));
        changes.push(`joins ${groupDisplay}`);
        if (rule === "single")
          for (const other of current) {
            if (other === groupId) continue;
            plan.removeMembers.push({ userId, groupId: other });
            changes.push("leaves their other group");
          }
        if (status === "unchanged") status = "updated";
      }
    }
    const setKeys = Object.keys(rowFields);
    if (setKeys.length) {
      plan.setFields.push({ userId, values: rowFields });
      changes.push(
        pfields
          .filter((f) => setKeys.includes(f.key))
          .map((f) => f.label)
          .join(", "),
      );
      if (status === "unchanged") status = "updated";
    }
    outcomes.push({
      row,
      status: seen ? (status === "unchanged" ? "unchanged" : "updated") : status,
      who: `${name}, ${email}`,
      group: groupLabel,
      detail: changes.length ? `${changes.join("; ")}.` : "Already up to date.",
    });
  }
  return { kind: "people", outcomes, summary: summarise(outcomes, plan), plan };
}

export type CheckError = { ok: false; message: string };

function guard(kind: ImportKind, access: Access, rows: unknown): CheckError | Record<string, unknown>[] {
  if (!Array.isArray(rows))
    return { ok: false, message: "The rows could not be read. Choose the file again." };
  if (rows.length === 0) return { ok: false, message: "There are no rows to import." };
  if (rows.length > MAX_ROWS)
    return { ok: false, message: `There are ${rows.length} rows. Import at most ${MAX_ROWS} at a time.` };
  if (kind !== "people" && !access.permissions.includes("groups.manage"))
    return { ok: false, message: "You can't import groups. Ask someone who can manage groups." };
  if (kind !== "groups" && !access.permissions.includes("people.manage"))
    return { ok: false, message: "You can't import people. Ask someone who can manage people." };
  const list = rows.filter((r): r is Record<string, unknown> => typeof r === "object" && r !== null);
  // "People" only: any group columns are ignored.
  return kind === "people" ? list.map(({ groupName: _g, groupRef: _r, ...rest }) => rest) : list;
}

/** Checks every row and says what would happen, without saving anything. */
export async function checkImport(
  db: Database,
  access: Access,
  kind: ImportKind,
  rows: unknown,
  profile?: ImportProfile,
): Promise<({ ok: true } & Omit<CheckResult, "plan">) | CheckError> {
  const input = guard(kind, access, rows);
  if (!Array.isArray(input)) return input;
  const r =
    kind === "groups"
      ? await checkGroups(db, input)
      : await checkPeople(db, access, input, await readRule(db), profile);
  return { ok: true, kind: r.kind, outcomes: r.outcomes, summary: r.summary };
}

const chunks = <T>(list: T[], size = 500): T[][] =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));

/** What an import changed, kept in the change history so one Undo can reverse it. */
type ImportRecord = {
  kind: ImportKind;
  summary: Summary;
  createGroups: GroupRow[];
  updateGroups: Plan["updateGroups"];
  createUsers: Plan["createUsers"];
  updateUsers: Plan["updateUsers"];
  addMembers: Pair[];
  removeMembers: Pair[];
  /** Earlier stored profile field values (encrypted ones as stored), for Undo. */
  fieldBefore?: { userId: string; key: string; value: string | null; encrypted: boolean }[];
};

/** Applies an import: re-checks every row, then saves all the rows without problems in one transaction. */
export async function applyImport(
  db: Database,
  actor: Actor,
  access: Access,
  kind: ImportKind,
  rows: unknown,
  profile?: ImportProfile,
): Promise<{ ok: true; changeId: string; summary: Summary } | CheckError> {
  const input = guard(kind, access, rows);
  if (!Array.isArray(input)) return input;
  const addedIds: string[] = [];
  const result = await db.transaction(async (tx) => {
    // Nobody else changes groups or membership while the import is written.
    await tx.execute(sql`lock table ${groups} in share row exclusive mode`);
    await tx.execute(sql`lock table ${groupMembers} in share row exclusive mode`);
    const rule = await readRule(tx, "share");
    const r =
      kind === "groups" ? await checkGroups(tx, input) : await checkPeople(tx, access, input, rule, profile);
    const p = r.plan;
    const total =
      p.createGroups.length +
      p.updateGroups.length +
      p.createUsers.length +
      p.updateUsers.length +
      p.addMembers.length +
      p.setFields.length;
    if (total === 0) return { ok: false as const, message: "Nothing would change, so nothing was saved." };
    const now = new Date();
    for (const part of chunks(p.createGroups))
      await tx.insert(groups).values(part.map((g) => ({ ...g, createdAt: now, updatedAt: now })));
    for (const g of p.updateGroups)
      await tx
        .update(groups)
        .set({ ...g.after, updatedAt: now })
        .where(eq(groups.id, g.id));
    for (const part of chunks(p.createUsers))
      await tx.insert(user).values(
        await Promise.all(
          part.map(async (u) => ({
            ...u,
            ...(await sealedPerson(u)),
            emailVerified: true,
            createdAt: now,
            updatedAt: now,
          })),
        ),
      );
    for (const u of p.updateUsers)
      await tx
        .update(user)
        .set({ ...u.after, ...(await sealedPerson({ name: u.after.name })), updatedAt: now })
        .where(eq(user.id, u.id));
    await reindexPeople(tx, [...p.createUsers.map((u) => u.id), ...p.updateUsers.map((u) => u.id)]);
    // A new user type ends the person's Claude connections (security review M12).
    await endClaudeConnections(
      tx,
      actor,
      { userIds: p.updateUsers.filter((u) => u.before.role !== u.after.role).map((u) => u.id) },
      "type-changed",
    );
    for (const m of p.removeMembers)
      await tx
        .delete(groupMembers)
        .where(and(eq(groupMembers.userId, m.userId), eq(groupMembers.groupId, m.groupId)));
    for (const part of chunks(p.addMembers)) await tx.insert(groupMembers).values(part).onConflictDoNothing();
    // Profile field values, keeping each earlier stored value so Undo can put it back.
    const fieldBefore: ImportRecord["fieldBefore"] = [];
    for (const s of p.setFields) {
      const keys = Object.keys(s.values);
      const old = await tx
        .select()
        .from(personFields)
        .where(and(eq(personFields.userId, s.userId), inArray(personFields.fieldKey, keys)));
      for (const key of keys) {
        const f = profile?.fields.find((x) => x.key === key);
        if (!f || !profile) continue;
        const was = old.find((o) => o.fieldKey === key);
        fieldBefore.push({
          userId: s.userId,
          key,
          value: was?.value ?? null,
          encrypted: was?.encrypted ?? false,
        });
        const stored = f.personal
          ? await encryptText(profile.secret, s.values[key] as string, "profile-field")
          : (s.values[key] as string);
        await tx
          .insert(personFields)
          .values({ userId: s.userId, fieldKey: key, value: stored, encrypted: f.personal, updatedAt: now })
          .onConflictDoUpdate({
            target: [personFields.userId, personFields.fieldKey],
            set: { value: stored, encrypted: f.personal, updatedAt: now },
          });
      }
    }
    const { setFields: _set, ...rest } = p;
    const record: ImportRecord = { kind, summary: r.summary, ...rest, fieldBefore };
    const [change] = await tx
      .insert(settingChanges)
      .values({ actorId: actor.id, actorKind: actor.kind, key: "import", before: { kind }, after: record })
      .returning({ id: settingChanges.id });
    if (!change) throw new Error("The import could not be recorded.");
    await tx.insert(auditEvents).values({
      actorId: actor.id,
      actorKind: actor.kind,
      action: `import.${kind}`,
      target: describeSummary(kind, r.summary),
      details: { changeId: change.id, rows: input.length, ...r.summary },
    });
    addedIds.push(...p.createUsers.map((u) => u.id));
    return { ok: true as const, changeId: change.id, summary: r.summary };
  });
  if (result.ok)
    await emitAddonEvent(
      db,
      "person.added",
      addedIds.map((userId) => ({ userId })),
    );
  return result;
}

export function describeSummary(kind: ImportKind, s: Summary): string {
  if (kind === "groups") return `Imported groups: ${s.newGroups} groups added, ${s.updatedGroups} updated`;
  if (kind === "people") return `Imported people: ${s.newPeople} people added, ${s.updatedPeople} updated`;
  return `Imported people into groups: ${s.newPeople} people added, ${s.updatedPeople} updated, ${s.newGroups} groups created`;
}

/** Reverses a whole import, refused if anything it changed has changed since or anyone it added has signed in. */
export async function undoImport(
  db: Database,
  actor: Actor,
  change: typeof settingChanges.$inferSelect,
): Promise<{ ok: true; message: string } | { ok: false; message: string }> {
  const rec = change.after as ImportRecord;
  const refuse = (message: string) => ({ ok: false as const, message });
  return db.transaction(async (tx) => {
    await tx.execute(sql`lock table ${groups} in share row exclusive mode`);
    await tx.execute(sql`lock table ${groupMembers} in share row exclusive mode`);
    const newUserIds = rec.createUsers.map((u) => u.id);
    if (newUserIds.length) {
      const [signedIn] = await tx
        .select({ n: sql<number>`count(distinct ${session.userId})::int` })
        .from(session)
        .where(inArray(session.userId, newUserIds));
      if ((signedIn?.n ?? 0) > 0)
        return refuse(
          `${signedIn?.n === 1 ? "1 person" : `${signedIn?.n} people`} added by this import ${signedIn?.n === 1 ? "has" : "have"} signed in since, so it can't be undone.`,
        );
    }
    const userIds = [...newUserIds, ...rec.updateUsers.map((u) => u.id)];
    const users = new Map(
      userIds.length
        ? (
            await tx
              .select({ id: user.id, name: user.name, role: user.role })
              .from(user)
              .where(inArray(user.id, userIds))
          ).map((u) => [u.id, u])
        : [],
    );
    for (const u of rec.createUsers) {
      const now = users.get(u.id);
      if (!now || now.name !== u.name || (now.role ?? "learner") !== u.role)
        return refuse("Someone added by this import has been changed since. Undo the later change first.");
    }
    for (const u of rec.updateUsers) {
      const now = users.get(u.id);
      if (!now || now.name !== u.after.name || (now.role ?? "learner") !== u.after.role)
        return refuse("Someone updated by this import has been changed since. Undo the later change first.");
    }
    const groupIds = [...rec.createGroups.map((g) => g.id), ...rec.updateGroups.map((g) => g.id)];
    const gs = new Map(
      groupIds.length
        ? (await tx.select().from(groups).where(inArray(groups.id, groupIds))).map((g) => [g.id, g])
        : [],
    );
    const same = (g: (typeof groups)["$inferSelect"] | undefined, s: Snapshot) =>
      g &&
      g.name === s.name &&
      g.ref === s.ref &&
      g.description === s.description &&
      g.leadUserId === s.leadUserId;
    for (const g of rec.createGroups)
      if (!same(gs.get(g.id), g))
        return refuse("A group added by this import has been changed since. Undo the later change first.");
    for (const g of rec.updateGroups)
      if (!same(gs.get(g.id), g.after))
        return refuse("A group updated by this import has been changed since. Undo the later change first.");
    const pairs = [...rec.addMembers, ...rec.removeMembers];
    if (pairs.length) {
      const present = new Set<string>();
      for (const part of chunks(pairs))
        for (const row of await tx
          .select({ userId: groupMembers.userId, groupId: groupMembers.groupId })
          .from(groupMembers)
          .where(
            sql`(${groupMembers.userId}, ${groupMembers.groupId}) in (${sql.join(
              part.map((p) => sql`(${p.userId}, ${p.groupId}::uuid)`),
              sql`, `,
            )})`,
          ))
          present.add(`${row.userId}|${row.groupId}`);
      if (
        rec.addMembers.some((m) => !present.has(`${m.userId}|${m.groupId}`)) ||
        rec.removeMembers.some((m) => present.has(`${m.userId}|${m.groupId}`))
      )
        return refuse("Group membership has changed since this import. Undo the later change first.");
    }
    const newGroupIds = rec.createGroups.map((g) => g.id);
    if (newGroupIds.length) {
      const [others] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(groupMembers)
        .where(inArray(groupMembers.groupId, newGroupIds));
      const fromImport = rec.addMembers.filter((m) => newGroupIds.includes(m.groupId)).length;
      if ((others?.n ?? 0) > fromImport)
        return refuse("People have been added since to a group this import created. Take them out first.");
    }

    // Reverse, in order: membership, people, groups.
    // Profile field values go back to how they were (people added by the import are removed below).
    const added = new Set(rec.createUsers.map((u) => u.id));
    for (const b of rec.fieldBefore ?? []) {
      if (added.has(b.userId)) continue;
      if (b.value === null)
        await tx
          .delete(personFields)
          .where(and(eq(personFields.userId, b.userId), eq(personFields.fieldKey, b.key)));
      else
        await tx
          .insert(personFields)
          .values({
            userId: b.userId,
            fieldKey: b.key,
            value: b.value,
            encrypted: b.encrypted,
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: [personFields.userId, personFields.fieldKey],
            set: { value: b.value, encrypted: b.encrypted, updatedAt: new Date() },
          });
    }
    for (const m of rec.addMembers)
      await tx
        .delete(groupMembers)
        .where(and(eq(groupMembers.userId, m.userId), eq(groupMembers.groupId, m.groupId)));
    for (const part of chunks(rec.removeMembers))
      if (part.length) await tx.insert(groupMembers).values(part).onConflictDoNothing();
    for (const part of chunks(newUserIds))
      if (part.length) await tx.delete(user).where(inArray(user.id, part));
    const now = new Date();
    for (const u of rec.updateUsers)
      await tx
        .update(user)
        .set({ ...u.before, ...(await sealedPerson({ name: u.before.name })), updatedAt: now })
        .where(eq(user.id, u.id));
    await reindexPeople(
      tx,
      rec.updateUsers.map((u) => u.id),
    );
    await endClaudeConnections(
      tx,
      actor,
      { userIds: rec.updateUsers.filter((u) => u.before.role !== u.after.role).map((u) => u.id) },
      "type-changed",
    );
    for (const part of chunks(newGroupIds))
      if (part.length) await tx.delete(groups).where(inArray(groups.id, part));
    for (const g of rec.updateGroups)
      await tx
        .update(groups)
        .set({ ...g.before, updatedAt: now })
        .where(eq(groups.id, g.id));

    const [undo] = await tx
      .insert(settingChanges)
      .values({
        actorId: actor.id,
        actorKind: actor.kind,
        key: "import-undo",
        before: rec,
        after: { kind: rec.kind },
        undoOf: change.id,
      })
      .returning({ id: settingChanges.id });
    await tx.insert(auditEvents).values({
      actorId: actor.id,
      actorKind: actor.kind,
      action: "import.undo",
      target: describeSummary(rec.kind, rec.summary),
      details: { changeId: undo?.id, undoOf: change.id },
    });
    return {
      ok: true as const,
      message: "Undone. Everything this import added or changed is back to how it was.",
    };
  });
}
