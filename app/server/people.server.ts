import { and, desc, eq, sql } from "drizzle-orm";
import { isEmailAddress } from "~/config/email-address";
import { settingsSchema } from "~/config/model";
import {
  type CustomType,
  DEMO_ADMIN,
  isUserType,
  type Permission,
  permissionChange,
  permissionLabels,
  shownPermissions,
  userTypeOf,
  within,
} from "~/config/permissions";
import type { Actor } from "~/config/store.server";
import { auditEvents, settingChanges, settings, user } from "~/db/schema";
import { emitAddonEvent } from "~/server/addons/events.server";
import { endClaudeConnections } from "~/server/claude-connect.server";
import type { Database } from "~/server/db";
import { emailIs, reindexPeople, sealedPerson } from "~/server/people-store.server";

/**
 * What the person acting may do, and the organisation's own user types, as read at the start of the request.
 * `grants` limits what they may give others, and whom they may change, when it is narrower than their own rights:
 * a demo administrator holds every permission but may give and change only learners (app/config/demo.ts).
 */
export type Access = {
  permissions: Permission[];
  custom: CustomType[];
  grants?: Permission[];
  /** True on a demonstration site, the only place the Demo administrator type can be given. */
  demoSite?: boolean;
  /** True where the hosting switches the Integrations package on; otherwise its permissions are never named. */
  integrations?: boolean;
  /** True where the hosting switches add-ons and skins on (decision 64); otherwise Claude cannot read or choose a skin. */
  addons?: boolean;
};

/** Refuses the Demo administrator type outside a demonstration site: the message, or null when it may be given. */
export const notOffered = (access: Pick<Access, "demoSite">, key: string): string | null =>
  key === DEMO_ADMIN && !access.demoSite
    ? "The Demo administrator type can only be given on a demonstration site."
    : null;

/** The permissions that may be named to this person: the Integrations package's only where it is on. */
export const named = (list: readonly Permission[], access: Pick<Access, "integrations">): Permission[] => {
  const shown = shownPermissions(Boolean(access.integrations));
  return list.filter((p) => shown.includes(p));
};

/** The rights a person may give to others or hold over those they change. */
export const grantable = (access: Access): Permission[] => access.grants ?? access.permissions;

/**
 * Refuses a change to someone whose user type holds rights the person making it lacks (security review S5): with
 * "manage people" alone, nobody may edit, delete or sign out an administrator, which would let them take the
 * account over by changing its email address. "self" is a person acting on their own account. Gives the message
 * to show, or null when the change may go ahead.
 */
export async function refuseOutranked(
  db: Database,
  actor: Actor,
  access: Access | "self",
  userId: string,
): Promise<string | null> {
  if (access === "self") return userId === actor.id ? null : "You can only change your own account here.";
  const [target] = await db
    .select({ name: user.name, role: user.role })
    .from(user)
    .where(eq(user.id, userId));
  if (!target) return null;
  const type = userTypeOf(target.role ?? "learner", access.custom);
  return within(grantable(access), type.permissions)
    ? null
    : `You can't change ${target.name}, because their user type has rights you don't have.`;
}

const BEYOND_YOU =
  "You can only give or change user types whose permissions you have yourself. Ask an administrator.";

export async function listPeople(db: Database) {
  return db
    .select({ id: user.id, name: user.name, email: user.email, role: user.role, createdAt: user.createdAt })
    .from(user)
    .orderBy(desc(user.createdAt))
    .limit(500);
}

export type PeopleResult =
  | { ok: true; message: string; changeId?: string | null }
  | { ok: false; message: string };

/** Adds a person with a user type. They sign in with an emailed link; no password is ever set. */
export async function addPerson(
  db: Database,
  actor: Actor,
  input: { name: string; email: string; role: string },
  access: Access,
): Promise<PeopleResult> {
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim();
  if (!isEmailAddress(email)) return { ok: false, message: "Enter a valid email address." };
  if (!name) return { ok: false, message: "Enter the person's name." };
  if (!isUserType(input.role, access.custom)) return { ok: false, message: "Choose a user type." };
  const refused = notOffered(access, input.role);
  if (refused) return { ok: false, message: refused };
  if (!within(grantable(access), userTypeOf(input.role, access.custom).permissions))
    return { ok: false, message: BEYOND_YOU };
  const id = crypto.randomUUID();
  const added = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: user.id })
      .from(user)
      .where(await emailIs(email))
      .limit(1);
    if (existing) return { ok: false as const, message: `${email} already has an account.` };
    await tx.insert(user).values({
      id,
      ...(await sealedPerson({ name, email })),
      emailVerified: true,
      role: input.role,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as typeof user.$inferInsert);
    await reindexPeople(tx, [id]);
    await tx.insert(auditEvents).values({
      actorId: actor.id,
      actorKind: actor.kind,
      action: "people.add",
      target: email,
      details: { role: input.role },
    });
    return { ok: true as const, message: `${name} added. They can now sign in with ${email}.` };
  });
  if (added.ok) await emitAddonEvent(db, "person.added", { userId: id });
  return added;
}

export type TypePreview =
  | {
      ok: true;
      userId: string;
      name: string;
      from: string;
      to: string;
      toKey: string;
      gains: string[];
      loses: string[];
    }
  | { ok: false; message: string };

/** Shows what giving a person another user type would change, without saving anything. */
export async function previewPersonType(
  db: Database,
  access: Access,
  userId: string,
  newType: string,
): Promise<TypePreview> {
  if (!isUserType(newType, access.custom)) return { ok: false, message: "Choose a user type." };
  const refused = notOffered(access, newType);
  if (refused) return { ok: false, message: refused };
  const [target] = await db.select().from(user).where(eq(user.id, userId)).limit(1);
  if (!target) return { ok: false, message: "That person could not be found." };
  const from = userTypeOf(target.role, access.custom);
  const to = userTypeOf(newType, access.custom);
  if (from.key === to.key) return { ok: false, message: `${target.name} is already ${to.label}.` };
  if (!within(grantable(access), [...from.permissions, ...to.permissions]))
    return { ok: false, message: BEYOND_YOU };
  const { gains, loses } = permissionChange(from.permissions, to.permissions);
  return {
    ok: true,
    userId,
    name: target.name,
    from: from.label,
    to: to.label,
    toKey: to.key,
    gains: named(gains, access).map((p) => permissionLabels[p]),
    loses: named(loses, access).map((p) => permissionLabels[p]),
  };
}

/**
 * Gives a person another user type. Recorded in the change history (so it can be undone) and the audit
 * log. Refuses to remove the last administrator, so nobody can be locked out.
 */
export async function changeRole(
  db: Database,
  actor: Actor,
  userId: string,
  newRole: string,
  access: Access,
  options: { undoOf?: string } = {},
): Promise<PeopleResult> {
  return db.transaction(async (tx) => {
    // Read the user types under a shared lock, so a type cannot be deleted while it is being given out.
    const [row] = await tx.select().from(settings).where(eq(settings.key, "userTypes")).for("share");
    const parsed = row ? settingsSchema.userTypes.safeParse(row.value) : null;
    const custom = parsed?.success ? parsed.data.custom : [];
    if (!isUserType(newRole, custom)) return { ok: false as const, message: "Choose a user type." };
    const refused = notOffered(access, newRole);
    if (refused) return { ok: false as const, message: refused };
    // Lock all administrator rows so two simultaneous changes cannot both remove the last one.
    await tx.execute(sql`select id from "user" where role = 'admin' for update`);
    const [target] = await tx.select().from(user).where(eq(user.id, userId)).limit(1);
    if (!target) return { ok: false as const, message: "That person could not be found." };
    const from = userTypeOf(target.role, custom);
    const to = userTypeOf(newRole, custom);
    if ((target.role ?? "learner") === newRole) return { ok: true as const, message: "Nothing changed." };
    if (!within(grantable(access), [...from.permissions, ...to.permissions]))
      return { ok: false as const, message: BEYOND_YOU };
    // Only active administrators count: a deactivated one cannot sign in to look after the site (rule F14).
    if (target.role === "admin" && !target.banned) {
      const [{ count }] = (
        await tx.execute<{ count: number }>(
          sql`select count(*)::int as count from "user" where role = 'admin' and coalesce(banned, false) = false`,
        )
      ).rows as [{ count: number }];
      if (count <= 1) {
        return {
          ok: false as const,
          message: "There must always be at least one administrator. Add another first.",
        };
      }
    }
    await tx
      .update(user)
      .set({ role: newRole, updatedAt: new Date() })
      .where(and(eq(user.id, userId)));
    // Their Claude connections were approved for what they could do before, so they end (security review M12).
    await endClaudeConnections(tx, actor, { userIds: [userId] }, "type-changed");
    const [change] = await tx
      .insert(settingChanges)
      .values({
        actorId: actor.id,
        actorKind: actor.kind,
        key: `person:${userId}`,
        before: { role: target.role ?? "learner" },
        after: { role: newRole },
        undoOf: options.undoOf ?? null,
      })
      .returning({ id: settingChanges.id });
    await tx.insert(auditEvents).values({
      actorId: actor.id,
      actorKind: actor.kind,
      action: options.undoOf ? "people.role.undo" : "people.role",
      target: target.email,
      details: {
        from: target.role ?? "learner",
        to: newRole,
        changeId: change?.id,
        undoOf: options.undoOf ?? null,
      },
    });
    return { ok: true as const, message: `${target.name} is now ${to.label}.`, changeId: change?.id ?? null };
  });
}

export async function listAudit(db: Database, limit = 100) {
  return db
    .select({
      id: auditEvents.id,
      occurredAt: auditEvents.occurredAt,
      actorKind: auditEvents.actorKind,
      actorEmail: user.email,
      action: auditEvents.action,
      target: auditEvents.target,
      details: auditEvents.details,
    })
    .from(auditEvents)
    .leftJoin(user, eq(user.id, auditEvents.actorId))
    .orderBy(desc(auditEvents.occurredAt))
    .limit(limit);
}
