import { count, desc, eq, inArray, sql } from "drizzle-orm";
import { auditEvents, groupMembers, personFields, settingChanges, settings, user } from "~/db/schema";
import { integrationSettingApplied, integrationSettingProblem } from "~/integrations/settings.server";
import type { Database } from "~/server/db";
import { forget, remember, scopeOf } from "~/server/request-cache";
import { sectionHash } from "./claude-settings";
import {
  defaultSettings,
  diffSection,
  type FieldChange,
  isSettingKey,
  type SettingKey,
  type Settings,
  settingKeys,
  settingsSchema,
  upgradeStored,
} from "./model";
import { DEMO_ADMIN } from "./permissions";

/**
 * Who is making a change: a person in the admin screens, the AI assistant, the installer, an add-on using the
 * access it was given (which never includes the settings), or the site itself (making its install number).
 */
export type Actor = { id: string | null; kind: "person" | "assistant" | "installer" | "addon" | "system" };

export type ValidationErrors = Record<string, string>;

/**
 * Current settings: stored values where valid, defaults otherwise. Read once per request (a page asks for them many
 * times); each caller gets its own copy, so changing one copy changes nothing else.
 */
export async function loadSettings(db: Database, siteName?: string): Promise<Settings> {
  return structuredClone(
    await remember(`settings:${scopeOf(db)}:${siteName ?? ""}`, () => readSettings(db, siteName)),
  );
}

async function readSettings(db: Database, siteName?: string): Promise<Settings> {
  const result = defaultSettings(siteName);
  const rows = await db.select().from(settings);
  for (const row of rows) {
    if (!isSettingKey(row.key)) continue;
    // Merge over the defaults so settings saved before a field existed still load.
    const merged = upgradeStored(row.key, mergeStored(result[row.key], row.value));
    const parsed = settingsSchema[row.key].safeParse(merged);
    if (parsed.success) (result as Record<SettingKey, unknown>)[row.key] = parsed.data;
  }
  return result;
}

const isPlain = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** A stored section over its defaults, one level deep too (each email in notifications). */
function mergeStored(defaults: unknown, stored: unknown): Record<string, unknown> {
  const base = (defaults ?? {}) as Record<string, unknown>;
  const saved = isPlain(stored) ? stored : {};
  const merged: Record<string, unknown> = { ...base, ...saved };
  for (const [k, v] of Object.entries(saved))
    if (isPlain(v) && isPlain(base[k])) merged[k] = { ...base[k], ...v };
  return merged;
}

function errorsFrom(issues: { path: PropertyKey[]; message: string }[]): ValidationErrors {
  const errors: ValidationErrors = {};
  for (const issue of issues) {
    const field = String(issue.path[0] ?? "_");
    errors[field] ??= issue.message;
  }
  return errors;
}

export type Preview =
  | { ok: true; key: SettingKey; before: unknown; after: unknown; changes: FieldChange[] }
  | { ok: false; key: SettingKey; errors: ValidationErrors };

/** Validates a proposed change and shows what would differ, without saving anything. */
export async function previewChange(
  db: Database,
  key: SettingKey,
  input: unknown,
  siteName?: string,
): Promise<Preview> {
  const parsed = settingsSchema[key].safeParse(input);
  if (!parsed.success) return { ok: false, key, errors: errorsFrom(parsed.error.issues) };
  const current = (await loadSettings(db, siteName))[key];
  return {
    ok: true,
    key,
    before: current,
    after: parsed.data,
    changes: diffSection(key, current, parsed.data),
  };
}

export type ApplyResult =
  | { ok: true; changeId: string | null; changes: FieldChange[] }
  | { ok: false; errors: ValidationErrors; stale?: true };

/**
 * The single route by which settings change. Validates, saves, records the change for undo
 * and writes the audit log, all in one transaction. With `unchangedSince` (a section's fingerprint, from
 * `sectionHash`), the change is refused, marked `stale`, when the section no longer matches it: someone saved
 * another change in between, which this one must not silently overwrite.
 */
export async function applyChange(
  db: Database,
  actor: Actor,
  key: SettingKey,
  input: unknown,
  options: { siteName?: string; undoOf?: string; unchangedSince?: string } = {},
): Promise<ApplyResult> {
  const parsed = settingsSchema[key].safeParse(input);
  if (!parsed.success) return { ok: false, errors: errorsFrom(parsed.error.issues) };
  const after = parsed.data;
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(settings).where(eq(settings.key, key)).for("update");
    const defaults = defaultSettings(options.siteName)[key] as object;
    const stored = row ? settingsSchema[key].safeParse(mergeStored(defaults, row.value)) : null;
    const before = stored?.success ? stored.data : defaultSettings(options.siteName)[key];
    // Checked after the row is locked, so nobody can save in between the check and this change.
    if (options.unchangedSince !== undefined && (await sectionHash(before)) !== options.unchangedSince)
      return {
        ok: false as const,
        stale: true as const,
        errors: <ValidationErrors>{ _: "These settings have changed since this change was prepared." },
      };
    const changes = diffSection(key, before, after);
    if (changes.length === 0) return { ok: true as const, changeId: null, changes };
    // The Integrations package's own checks on its sections (decision 42), such as selling only once Stripe is
    // connected; inside the transaction, so undo is checked the same way.
    const problem = await integrationSettingProblem(tx, key, before, after);
    if (problem) return { ok: false as const, errors: problem };
    if (key === "groupRules" && (after as Settings["groupRules"]).membership === "single") {
      // One group only is refused while anyone is in more than one group.
      const rows = await tx
        .select({ userId: groupMembers.userId })
        .from(groupMembers)
        .groupBy(groupMembers.userId)
        .having(sql`count(*) > 1`);
      if (rows.length > 0) {
        return {
          ok: false as const,
          errors: <ValidationErrors>{
            membership: `${rows.length === 1 ? "1 person is" : `${rows.length} people are`} in more than one group. Take them out of the extra groups first.`,
          },
        };
      }
    }
    if (key === "userTypes") {
      // A user type cannot be deleted (or its creation undone) while anyone holds it.
      const kept = new Set((after as Settings["userTypes"]).custom.map((t) => t.key));
      const removed = (before as Settings["userTypes"]).custom.filter((t) => !kept.has(t.key));
      if (removed.length > 0) {
        const [held] = await tx
          .select({ n: count() })
          .from(user)
          .where(
            inArray(
              user.role,
              removed.map((t) => t.key),
            ),
          );
        if ((held?.n ?? 0) > 0) {
          const names = removed.map((t) => t.label).join(", ");
          return {
            ok: false as const,
            errors: <ValidationErrors>{
              custom: `${held?.n === 1 ? "1 person has" : `${held?.n} people have`} the user type ${names}. Give them another user type first.`,
            },
          };
        }
      }
    }
    if (key === "demo" && !(after as Settings["demo"]).on) {
      // A site stops being a demonstration site only once nobody is a Demo administrator.
      const [held] = await tx.select({ n: count() }).from(user).where(eq(user.role, DEMO_ADMIN));
      if ((held?.n ?? 0) > 0)
        return {
          ok: false as const,
          errors: <ValidationErrors>{
            on: `${held?.n === 1 ? "1 person is" : `${held?.n} people are`} a Demo administrator. Give them another user type first.`,
          },
        };
    }
    if (key === "profileFields") {
      // Fields with values cannot be removed, change type or change between personal and not; retire them instead.
      const was = (before as Settings["profileFields"]).fields;
      const now = (after as Settings["profileFields"]).fields;
      const used = new Set(
        (await tx.selectDistinct({ key: personFields.fieldKey }).from(personFields)).map((r) => r.key),
      );
      for (const f of was) {
        if (!used.has(f.key)) continue;
        const n = now.find((x) => x.key === f.key);
        const problem = !n
          ? `"${f.label}" has values, so it cannot be removed. Retire it instead.`
          : n.type !== f.type
            ? `"${f.label}" has values, so its type cannot change. Retire it and add a new field.`
            : n.personal !== f.personal
              ? `"${f.label}" has values, so it cannot change between personal and not. Retire it and add a new field.`
              : "";
        if (problem) return { ok: false as const, errors: <ValidationErrors>{ fields: problem } };
      }
      for (const n of now) {
        if (!n.unique || was.find((x) => x.key === n.key)?.unique) continue;
        const [dupe] = await tx
          .select({ value: sql<string>`min(${personFields.value})` })
          .from(personFields)
          .where(eq(personFields.fieldKey, n.key))
          .groupBy(sql`lower(${personFields.value})`)
          .having(sql`count(*) > 1`)
          .limit(1);
        if (dupe)
          return {
            ok: false as const,
            errors: <ValidationErrors>{
              fields: `"${n.label}" cannot be made unique: more than one person has ${dupe.value}.`,
            },
          };
      }
    }
    await tx
      .insert(settings)
      .values({ key, value: after })
      .onConflictDoUpdate({ target: settings.key, set: { value: after, updatedAt: new Date() } });
    forget("settings:");
    const [change] = await tx
      .insert(settingChanges)
      .values({
        actorId: actor.id,
        actorKind: actor.kind,
        key,
        before,
        after,
        undoOf: options.undoOf ?? null,
      })
      .returning({ id: settingChanges.id });
    await tx.insert(auditEvents).values({
      actorId: actor.id,
      actorKind: actor.kind,
      action: options.undoOf ? "settings.undo" : "settings.change",
      target: key,
      details: { changeId: change?.id, fields: changes.map((c) => c.field), undoOf: options.undoOf ?? null },
    });
    await integrationSettingApplied(tx, actor, key, before, after);
    return { ok: true as const, changeId: change?.id ?? null, changes };
  });
}

export type UndoResult = { ok: true } | { ok: false; reason: string };

/** Puts a setting back to how it was before a change, as a new recorded change. */
export async function undoChange(
  db: Database,
  actor: Actor,
  changeId: string,
  siteName?: string,
): Promise<UndoResult> {
  const [change] = await db.select().from(settingChanges).where(eq(settingChanges.id, changeId)).limit(1);
  if (!change || !isSettingKey(change.key)) return { ok: false, reason: "That change could not be found." };
  const current = (await loadSettings(db, siteName))[change.key];
  // Stored values come back from the database with their keys reordered, so read them through the model first.
  const after = settingsSchema[change.key].safeParse(change.after);
  if (diffSection(change.key, current, (after.success ? after.data : change.after) as object).length > 0) {
    return { ok: false, reason: "This setting has changed again since. Undo the later change first." };
  }
  const result = await applyChange(db, actor, change.key, change.before, { siteName, undoOf: change.id });
  return result.ok
    ? { ok: true }
    : { ok: false, reason: "The earlier value is no longer valid, so it cannot be restored." };
}

export async function listChanges(db: Database, limit = 50) {
  return db.select().from(settingChanges).orderBy(desc(settingChanges.changedAt)).limit(limit);
}

export { settingKeys };
