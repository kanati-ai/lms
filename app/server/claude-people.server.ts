import { eq, sql } from "drizzle-orm";
import { isEmailAddress } from "~/config/email-address";
import { isUserType, userTypeOf } from "~/config/permissions";
import { groups, user } from "~/db/schema";
import type { ClaudePerson } from "~/server/claude.server";
import type { Database } from "~/server/db";
import { applyGroupChange, type GroupChange, previewGroupChange } from "~/server/groups.server";
import { applyMembership, type MembershipChange, previewMembership } from "~/server/members.server";
import { addPerson } from "~/server/people.server";
import { applyBulkPeople, type BulkChange, previewBulkPeople } from "~/server/people-admin.server";
import { emailIn } from "~/server/people-store.server";
import { editPerson } from "~/server/person.server";

/**
 * Claude preparing changes to people and groups (docs/features/admin-assistant.md, section 3): adding, editing,
 * deactivating and reactivating people and changing their user type; creating and editing groups; adding people
 * to groups and taking them out. Each is described with the same words the pages use and stored as a proposal; it
 * is applied, through the same functions as the pages, only when the person saves it on Check before saving.
 */

export type PeoplePayload =
  | { op: "add"; name: string; email: string; role: string; lines: string[] }
  | { op: "edit"; userId: string; name: string; email: string; lines: string[] }
  | { op: "bulk"; userIds: string[]; change: BulkChange; lines: string[] };
export type GroupPayload = { change: GroupChange; lines: string[] };
export type MembershipPayload = { change: MembershipChange; lines: string[] };

type Prepared = { ok: true; title: string; payload: unknown } | { ok: false; text: string };

const has = (person: ClaudePerson, p: string) =>
  person.access.permissions.includes(p as ClaudePerson["access"]["permissions"][number]);
const NOT_ALLOWED = "Your user type doesn't allow this, so Claude can't do it for you either.";

async function peopleByEmail(db: Database, emails: string[]) {
  const wanted = [...new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean))];
  const rows = wanted.length
    ? await db
        .select({ id: user.id, name: user.name, email: user.email })
        .from(user)
        .where(await emailIn(wanted))
    : [];
  const found = new Map(rows.map((r) => [r.email.toLowerCase(), r]));
  return { found, unknown: wanted.filter((e) => !found.has(e)) };
}

async function groupByName(db: Database, name: string) {
  const [g] = await db
    .select()
    .from(groups)
    .where(sql`lower(${groups.name}) = ${name.trim().toLowerCase()}`)
    .limit(1);
  return g ?? null;
}

/** Adding one person, changing one person's name or email, or deactivating, reactivating or retyping several. */
export async function preparePeople(
  db: Database,
  person: ClaudePerson,
  input: {
    action: "add" | "edit" | "deactivate" | "reactivate" | "change_user_type";
    emails?: string[];
    name?: string;
    email?: string;
    newName?: string;
    newEmail?: string;
    userType?: string;
  },
): Promise<Prepared> {
  if (!has(person, "people.manage")) return { ok: false, text: NOT_ALLOWED };
  const custom = person.access.custom;
  if (input.action === "add") {
    const name = (input.name ?? "").trim();
    const email = (input.email ?? "").trim().toLowerCase();
    const role = input.userType ?? "learner";
    if (!name) return { ok: false, text: "Give the person's name." };
    if (!isEmailAddress(email)) return { ok: false, text: "Give a valid email address." };
    if (!isUserType(role, custom))
      return {
        ok: false,
        text: `"${role}" isn't one of the site's user types. Use get_settings to see them.`,
      };
    if ((await peopleByEmail(db, [email])).found.size)
      return { ok: false, text: `${email} already has an account.` };
    const label = userTypeOf(role, custom).label;
    return {
      ok: true,
      title: `Add ${name}`,
      payload: { op: "add", name, email, role, lines: [`Add ${name} (${email}) as ${label}`] },
    };
  }
  if (input.action === "edit") {
    const { found } = await peopleByEmail(db, [input.email ?? ""]);
    const who = found.values().next().value;
    if (!who) return { ok: false, text: `No one on the site has the email address ${input.email ?? ""}.` };
    const name = (input.newName ?? who.name).trim();
    const email = (input.newEmail ?? who.email).trim().toLowerCase();
    if (!name) return { ok: false, text: "The new name can't be blank." };
    if (!isEmailAddress(email)) return { ok: false, text: "Give a valid new email address." };
    const lines = [
      ...(name !== who.name ? [`${who.name}: name ${who.name} → ${name}`] : []),
      ...(email !== who.email.toLowerCase()
        ? [`${who.name}: email ${who.email} → ${email} (they will be signed out everywhere)`]
        : []),
    ];
    if (lines.length === 0)
      return { ok: false, text: "That's already how their details are; nothing to change." };
    return {
      ok: true,
      title: `Change ${who.name}'s details`,
      payload: { op: "edit", userId: who.id, name, email, lines },
    };
  }
  const { found, unknown } = await peopleByEmail(db, input.emails ?? []);
  if (found.size === 0) return { ok: false, text: "Give the email addresses of people on the site." };
  const change: BulkChange =
    input.action === "change_user_type"
      ? { action: "type", role: input.userType ?? "" }
      : { action: input.action };
  if (change.action === "type" && !isUserType(change.role, custom))
    return { ok: false, text: "Give one of the site's user types. Use get_settings to see them." };
  const ids = [...found.values()].map((p) => p.id);
  const preview = await previewBulkPeople(db, person.actor, person.access, ids, change);
  if (!preview.ok) return { ok: false, text: preview.message };
  const lines = [...preview.lines, ...(unknown.length ? [`No account for: ${unknown.join(", ")}`] : [])];
  const verb = { deactivate: "Deactivate", reactivate: "Reactivate", type: "Change the user type of" }[
    change.action
  ];
  return {
    ok: true,
    title: `${verb} ${ids.length === 1 ? "1 person" : `${ids.length} people`}`,
    payload: { op: "bulk", userIds: ids, change, lines },
  };
}

/** Creating a group, or changing a group's name, reference, description or lead. */
export async function prepareGroup(
  db: Database,
  person: ClaudePerson,
  input: {
    action: "create" | "edit";
    group?: string;
    name?: string;
    ref?: string;
    description?: string;
    leadEmail?: string;
  },
): Promise<Prepared> {
  if (!has(person, "groups.manage")) return { ok: false, text: NOT_ALLOWED };
  let change: GroupChange;
  if (input.action === "create") {
    change = {
      op: "add",
      values: {
        name: input.name ?? "",
        ref: input.ref ?? "",
        description: input.description ?? "",
        leadEmail: input.leadEmail ?? "",
      },
    };
  } else {
    const g = await groupByName(db, input.group ?? "");
    if (!g)
      return {
        ok: false,
        text: `There is no group called "${input.group ?? ""}". Use list_groups to see them.`,
      };
    const [lead] = g.leadUserId
      ? await db.select({ email: user.email }).from(user).where(eq(user.id, g.leadUserId)).limit(1)
      : [];
    change = {
      op: "edit",
      id: g.id,
      values: {
        name: input.name ?? g.name,
        ref: input.ref ?? g.ref,
        description: input.description ?? g.description,
        leadEmail: input.leadEmail ?? lead?.email ?? "",
      },
    };
  }
  const preview = await previewGroupChange(db, change);
  if (!preview.ok) return { ok: false, text: Object.values(preview.errors).join(" ") };
  const title =
    input.action === "create"
      ? `Create the group ${input.name ?? ""}`
      : `Change the group ${input.group ?? ""}`;
  return { ok: true, title, payload: { change, lines: preview.lines } };
}

/** Putting people into groups and taking them out. */
export async function prepareMembership(
  db: Database,
  person: ClaudePerson,
  input: { add?: { email: string; group: string }[]; remove?: { email: string; group: string }[] },
): Promise<Prepared> {
  if (!has(person, "groups.manage")) return { ok: false, text: NOT_ALLOWED };
  const all = [...(input.add ?? []), ...(input.remove ?? [])];
  if (all.length === 0) return { ok: false, text: "Specify who to add to or remove from which group." };
  if (all.length > 500) return { ok: false, text: "Prepare at most 500 at a time." };
  const { found, unknown } = await peopleByEmail(
    db,
    all.map((x) => x.email),
  );
  if (unknown.length) return { ok: false, text: `No account for: ${unknown.join(", ")}.` };
  const groupIds = new Map<string, string>();
  for (const name of new Set(all.map((x) => x.group.trim().toLowerCase()))) {
    const g = await groupByName(db, name);
    if (!g) return { ok: false, text: `There is no group called "${name}". Use list_groups to see them.` };
    groupIds.set(name, g.id);
  }
  const pair = (x: { email: string; group: string }) => ({
    userId: found.get(x.email.trim().toLowerCase())?.id as string,
    groupId: groupIds.get(x.group.trim().toLowerCase()) as string,
  });
  const change: MembershipChange = {
    add: (input.add ?? []).map(pair),
    remove: (input.remove ?? []).map(pair),
  };
  const preview = await previewMembership(db, change);
  if (!preview.ok) return { ok: false, text: preview.message };
  return { ok: true, title: "Change who is in which group", payload: { change, lines: preview.lines } };
}

/** Applies a saved people, group or membership proposal through the pages' own functions. */
export async function applyPeopleProposal(
  db: Database,
  person: ClaudePerson,
  kind: "people" | "group" | "membership",
  payload: unknown,
): Promise<{ ok: boolean; message: string; changeId?: string | null }> {
  if (kind === "people") {
    if (!has(person, "people.manage")) return { ok: false, message: NOT_ALLOWED };
    const p = payload as PeoplePayload;
    if (p.op === "add") {
      const r = await addPerson(
        db,
        person.actor,
        { name: p.name, email: p.email, role: p.role },
        person.access,
      );
      return { ok: r.ok, message: r.message, changeId: r.ok ? (r.changeId ?? null) : null };
    }
    if (p.op === "edit") {
      const r = await editPerson(db, person.actor, person.access, p.userId, { name: p.name, email: p.email });
      return { ok: r.ok, message: r.ok ? `Saved: ${p.lines.join("; ")}.` : r.message };
    }
    const r = await applyBulkPeople(db, person.actor, person.access, p.userIds, p.change);
    return r.ok ? { ok: true, message: r.message, changeId: r.changeId } : { ok: false, message: r.message };
  }
  if (!has(person, "groups.manage")) return { ok: false, message: NOT_ALLOWED };
  if (kind === "group") {
    const r = await applyGroupChange(db, person.actor, (payload as GroupPayload).change);
    return r.ok
      ? { ok: true, message: r.message, changeId: r.changeId }
      : { ok: false, message: Object.values(r.errors).join(" ") };
  }
  const r = await applyMembership(db, person.actor, (payload as MembershipPayload).change);
  return r.ok ? { ok: true, message: r.message, changeId: r.changeId } : { ok: false, message: r.message };
}
