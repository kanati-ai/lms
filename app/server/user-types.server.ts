import { eq } from "drizzle-orm";
import { diffSection, isSiteSettingKey } from "~/config/model";
import { type CustomType, typesChangeAllowed } from "~/config/permissions";
import { type Actor, applyChange, loadSettings, undoChange } from "~/config/store.server";
import { settingChanges, user } from "~/db/schema";
import { undoEnrolChange } from "~/server/claude-tools.server";
import { undoCourseChange } from "~/server/courses.server";
import type { Database } from "~/server/db";
import { saveGroupRule } from "~/server/group-rules.server";
import { undoGroupChange } from "~/server/groups.server";
import { undoDeleteGroups } from "~/server/groups-admin.server";
import { undoImport } from "~/server/imports.server";
import { undoMembership } from "~/server/members.server";
import { type Access, changeRole, grantable } from "~/server/people.server";
import { undoBulkPeople } from "~/server/people-admin.server";
import { undoBankChange } from "~/server/questions.server";

const BEYOND_YOU =
  "You can only change user types whose permissions you have yourself. Ask an administrator.";

/** A new key for a user type an administrator adds. Keys are never typed, so they never clash with names. */
export function newTypeKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return `type-${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export type SaveResult = { ok: true; changeId: string | null } | { ok: false; message: string };

/** Saves the organisation's user types through the configuration model, after the least-privilege check. */
export async function saveUserTypes(
  db: Database,
  actor: Actor,
  access: Access,
  next: CustomType[],
  siteName?: string,
): Promise<SaveResult> {
  if (!access.permissions.includes("people.manage")) return { ok: false, message: BEYOND_YOU };
  const current = (await loadSettings(db, siteName)).userTypes.custom;
  if (!typesChangeAllowed(grantable(access), current, next)) return { ok: false, message: BEYOND_YOU };
  const result = await applyChange(db, actor, "userTypes", { custom: next }, { siteName });
  if (!result.ok)
    return { ok: false, message: Object.values(result.errors)[0] ?? "That change is not valid." };
  return { ok: true, changeId: result.changeId };
}

export type UndoAnyResult = { ok: true; message: string } | { ok: false; message: string };

/**
 * Undoes any recorded change: a setting, the user types, or a person's user type. Each kind needs the
 * permission that changing it directly would need, and user type changes keep the least-privilege check.
 */
export async function undoAnyChange(
  db: Database,
  actor: Actor,
  access: Access,
  changeId: string,
  siteName?: string,
): Promise<UndoAnyResult> {
  const [change] = await db.select().from(settingChanges).where(eq(settingChanges.id, changeId)).limit(1);
  if (!change) return { ok: false, message: "That change could not be found." };

  if (change.key.startsWith("course:")) {
    if (!access.permissions.includes("courses.manage"))
      return { ok: false, message: "Only people who can build courses can undo this." };
    return undoCourseChange(db, actor, change);
  }

  if (change.key.startsWith("enrol:")) {
    if (!access.permissions.includes("courses.manage") || !access.permissions.includes("people.manage"))
      return { ok: false, message: BEYOND_YOU };
    const [later] = await db
      .select({ id: settingChanges.id })
      .from(settingChanges)
      .where(eq(settingChanges.undoOf, change.id))
      .limit(1);
    if (later) return { ok: false, message: "This enrolment has already been undone." };
    return undoEnrolChange(db, actor, change);
  }

  if (change.key.startsWith("bank:")) {
    if (!access.permissions.includes("courses.manage"))
      return { ok: false, message: "Only people who can build courses can undo this." };
    return undoBankChange(db, actor, change);
  }

  if (change.key.startsWith("person:")) {
    if (!access.permissions.includes("people.manage")) return { ok: false, message: BEYOND_YOU };
    const userId = change.key.slice("person:".length);
    const [person] = await db.select({ role: user.role }).from(user).where(eq(user.id, userId)).limit(1);
    if (!person) return { ok: false, message: "That person no longer has an account." };
    if ((person.role ?? "learner") !== (change.after as { role: string }).role)
      return {
        ok: false,
        message: "This person's user type has changed again since. Undo the later change first.",
      };
    const result = await changeRole(db, actor, userId, (change.before as { role: string }).role, access, {
      undoOf: change.id,
    });
    return result.ok ? { ok: true, message: `Undone. ${result.message}` } : result;
  }

  if (change.key === "userTypes") {
    if (!access.permissions.includes("people.manage")) return { ok: false, message: BEYOND_YOU };
    const current = (await loadSettings(db, siteName)).userTypes;
    if (diffSection("userTypes", current, change.after as object).length > 0)
      return { ok: false, message: "The user types have changed again since. Undo the later change first." };
    const before = (change.before as { custom: CustomType[] }).custom;
    if (!typesChangeAllowed(grantable(access), current.custom, before))
      return { ok: false, message: BEYOND_YOU };
    const result = await applyChange(
      db,
      actor,
      "userTypes",
      { custom: before },
      { siteName, undoOf: change.id },
    );
    return result.ok
      ? { ok: true, message: "Undone. The user types are back to how they were before that change." }
      : { ok: false, message: Object.values(result.errors)[0] ?? "That change cannot be undone." };
  }

  if (change.key === "import") {
    const kind = (change.after as { kind?: string }).kind;
    const needed =
      kind === "groups"
        ? ["groups.manage"]
        : kind === "people"
          ? ["people.manage"]
          : ["people.manage", "groups.manage"];
    if (!needed.every((p) => access.permissions.includes(p as never)))
      return { ok: false, message: "You don't have the rights to undo this import." };
    return undoImport(db, actor, change);
  }

  if (change.key === "bulk-people") {
    if (!access.permissions.includes("people.manage")) return { ok: false, message: BEYOND_YOU };
    return undoBulkPeople(db, actor, access, change);
  }

  if (change.key === "bulk-groups") {
    if (!access.permissions.includes("groups.manage"))
      return { ok: false, message: "Only people who can manage groups can undo this." };
    return undoDeleteGroups(db, actor, change);
  }

  if (change.key === "welcomeEmail" || change.key === "leadWelcomeEmail") {
    const need = change.key === "welcomeEmail" ? "people.manage" : "groups.manage";
    if (!access.permissions.includes(need))
      return { ok: false, message: "You don't have the rights to undo this." };
    const r = await undoChange(db, actor, change.id, siteName);
    return r.ok
      ? { ok: true, message: "Undone. The email is back to how it was." }
      : { ok: false, message: r.reason };
  }

  if (change.key === "membership") {
    if (!access.permissions.includes("groups.manage"))
      return { ok: false, message: "Only people who can manage groups can undo this." };
    return undoMembership(db, actor, change);
  }

  if (change.key === "profileFields") {
    if (!access.permissions.includes("people.manage")) return { ok: false, message: BEYOND_YOU };
    const r = await undoChange(db, actor, change.id, siteName);
    return r.ok
      ? { ok: true, message: "Undone. The profile fields are back to how they were." }
      : { ok: false, message: r.reason };
  }

  if (change.key === "notifications") {
    if (!access.permissions.includes("settings.manage"))
      return { ok: false, message: "Only people who can change settings can undo this." };
    const r = await undoChange(db, actor, change.id, siteName);
    return r.ok
      ? { ok: true, message: "Undone. The emails are back to how they were." }
      : { ok: false, message: r.reason };
  }

  // Saved colour schemes (decision 0089), by those who can build courses.
  if (change.key === "courseLooks") {
    if (!access.permissions.includes("courses.manage"))
      return { ok: false, message: "Only people who can manage courses can undo this." };
    const r = await undoChange(db, actor, change.id, siteName);
    return r.ok
      ? { ok: true, message: "Undone. The saved colour schemes are back to how they were." }
      : { ok: false, message: r.reason };
  }

  if (change.key === "catalogue") {
    if (!access.permissions.includes("courses.manage"))
      return { ok: false, message: "Only people who can manage courses can undo this." };
    const r = await undoChange(db, actor, change.id, siteName);
    return r.ok
      ? { ok: true, message: "Undone. The categories and tags are back to how they were." }
      : { ok: false, message: r.reason };
  }

  if (change.key === "help") {
    if (!access.permissions.includes("settings.manage"))
      return { ok: false, message: "Only people who can change settings can undo this." };
    const r = await undoChange(db, actor, change.id, siteName);
    return r.ok
      ? { ok: true, message: "Undone. The help is back to how it was." }
      : { ok: false, message: r.reason };
  }

  // Course purchases (decision 42): the Payments settings by those who change settings, prices by course builders.
  if (change.key === "payments" || change.key === "coursePrices") {
    const need = change.key === "payments" ? "settings.manage" : "courses.manage";
    if (!access.permissions.includes(need))
      return { ok: false, message: "You don't have the rights to undo this." };
    const r = await undoChange(db, actor, change.id, siteName);
    return r.ok
      ? {
          ok: true,
          message:
            change.key === "payments"
              ? "Undone. Payments are back to how they were."
              : "Undone. The price is back to how it was.",
        }
      : { ok: false, message: r.reason };
  }

  // Single sign-on (decision 44), by those who change settings.
  if (change.key === "singleSignOn") {
    if (!access.permissions.includes("settings.manage"))
      return { ok: false, message: "Only people who can change settings can undo this." };
    const r = await undoChange(db, actor, change.id, siteName);
    return r.ok
      ? { ok: true, message: "Undone. The sign-in connections are back to how they were." }
      : { ok: false, message: r.reason };
  }

  // Webhooks (decision 45), by those who change settings.
  if (change.key === "webhooks") {
    if (!access.permissions.includes("settings.manage"))
      return { ok: false, message: "Only people who can change settings can undo this." };
    const r = await undoChange(db, actor, change.id, siteName);
    return r.ok
      ? { ok: true, message: "Undone. The webhooks are back to how they were." }
      : { ok: false, message: r.reason };
  }

  if (change.key === "labels" || change.key === "retention" || change.key === "ai") {
    if (!access.permissions.includes("settings.manage"))
      return { ok: false, message: "Only people who can change settings can undo this." };
    const r = await undoChange(db, actor, change.id, siteName);
    // Records already deleted at a clear-out cannot come back, so undoing retention says it puts back the periods.
    const said = {
      labels: "The labels are back to how they were.",
      retention: "The retention periods are back to how they were. Records already deleted do not come back.",
      ai: "The AI settings are back to how they were.",
    }[change.key];
    return r.ok ? { ok: true, message: `Undone. ${said}` } : { ok: false, message: r.reason };
  }

  if (change.key === "skin") {
    if (!access.permissions.includes("settings.manage"))
      return { ok: false, message: "Only people who can change settings can undo this." };
    const r = await undoChange(db, actor, change.id, siteName);
    return r.ok
      ? { ok: true, message: "Undone. The skins are back to how they were." }
      : { ok: false, message: r.reason };
  }

  if (change.key === "addons") {
    if (!access.permissions.includes("settings.manage"))
      return { ok: false, message: "Only people who can change settings can undo this." };
    const r = await undoChange(db, actor, change.id, siteName);
    return r.ok
      ? { ok: true, message: "Undone. The add-ons are back to how they were." }
      : { ok: false, message: r.reason };
  }

  if (change.key === "courseKit") {
    // Holding back packages that fail their checks (docs/features/package-checks.md).
    if (!access.permissions.includes("settings.manage"))
      return { ok: false, message: "Only people who can change settings can undo this." };
    const r = await undoChange(db, actor, change.id, siteName);
    return r.ok
      ? { ok: true, message: "Undone. Holding back packages that fail their checks is back to how it was." }
      : { ok: false, message: r.reason };
  }

  if (change.key === "courseReview") {
    // What a course needs before it is published (decision 0075).
    if (!access.permissions.includes("settings.manage"))
      return { ok: false, message: "Only people who can change settings can undo this." };
    const r = await undoChange(db, actor, change.id, siteName);
    return r.ok
      ? { ok: true, message: "Undone. What a course needs before it is published is back to how it was." }
      : { ok: false, message: r.reason };
  }

  if (change.key === "sessions") {
    if (!access.permissions.includes("settings.manage"))
      return { ok: false, message: "Only people who can change settings can undo this." };
    const r = await undoChange(db, actor, change.id, siteName);
    return r.ok
      ? { ok: true, message: "Undone. Sign-in and sessions are back to how they were." }
      : { ok: false, message: r.reason };
  }

  // The site-wide switch for Claude connections (decision 0015), a settings form with Undo since the next-gen look.
  if (change.key === "claude") {
    if (!access.permissions.includes("settings.manage"))
      return { ok: false, message: "Only people who can change settings can undo this." };
    const r = await undoChange(db, actor, change.id, siteName);
    return r.ok
      ? { ok: true, message: "Undone. Claude connections are back to how they were." }
      : { ok: false, message: r.reason };
  }

  if (change.key === "groupRules" || change.key === "groupManagers") {
    if (!access.permissions.includes("groups.manage"))
      return { ok: false, message: "Only people who can manage groups can undo this." };
    const r = await undoChange(db, actor, change.id, siteName);
    return r.ok
      ? { ok: true, message: "Undone. The group settings are back to how they were." }
      : { ok: false, message: r.reason };
  }

  if (change.key.startsWith("group-rule:")) {
    if (!access.permissions.includes("groups.manage"))
      return { ok: false, message: "Only people who can manage groups can undo this." };
    const before = (change.before as { rule: unknown }).rule ?? null;
    const r = await saveGroupRule(db, actor, change.key.slice(11), before, { undoOf: change.id });
    return r.ok ? { ok: true, message: "Undone. The group's rule is back to how it was." } : r;
  }

  if (change.key.startsWith("group:")) {
    if (!access.permissions.includes("groups.manage"))
      return { ok: false, message: "Only people who can manage groups can undo this." };
    return undoGroupChange(db, actor, change);
  }

  if (!isSiteSettingKey(change.key)) return { ok: false, message: "That change could not be found." };
  if (!access.permissions.includes("settings.manage"))
    return { ok: false, message: "Only people who can change settings can undo this." };
  const result = await undoChange(db, actor, change.id, siteName);
  return result.ok
    ? { ok: true, message: "Undone. The setting is back to how it was before that change." }
    : { ok: false, message: result.reason };
}
