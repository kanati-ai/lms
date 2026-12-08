import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import * as z from "zod";
import { CONDITION_OPS, type FieldDef, meetsRule } from "~/config/profile-fields";
import { type Actor, loadSettings } from "~/config/store.server";
import { auditEvents, groupMembers, groups, settingChanges, user } from "~/db/schema";
import type { Database } from "~/server/db";
import { valuesOf } from "~/server/profile-fields.server";

/**
 * Groups filled by rules (docs/features/admin-completion.md, section 2). A group's rule is conditions on
 * profile fields or the email address, all of which must hold. Only people the rule added are ever taken
 * out by it; people added by hand, by import or by the group lead stay. Rule changes are recorded under
 * "group-rule:<id>" in Change history, with undo.
 */

export const ruleConditionSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("field"),
    field: z.string().regex(/^f-[0-9a-f]{8}$/, "Choose a field."),
    op: z.enum(CONDITION_OPS),
    value: z.string().trim().max(500),
  }),
  z.object({
    kind: z.literal("email"),
    value: z
      .string()
      .trim()
      .toLowerCase()
      .min(2, "Give the end of the email address, such as @example.org.")
      .max(100, "Keep the email ending under 100 characters."),
  }),
]);
export type RuleCondition = z.infer<typeof ruleConditionSchema>;

export const groupRuleSchema = z.object({
  conditions: z
    .array(ruleConditionSchema)
    .min(1, "Add at least one condition.")
    .max(10, "At most 10 conditions."),
  onStop: z.enum(["remove", "keep"]),
});
export type GroupRule = z.infer<typeof groupRuleSchema>;

const ONE_GROUP = async (db: Database) => (await loadSettings(db)).groupRules.membership === "single";

/** Checks the rule's fields: each must exist, be in use and not be personal. */
export function checkRule(rule: GroupRule, fields: readonly FieldDef[]): string | null {
  for (const c of rule.conditions) {
    if (c.kind !== "field") continue;
    const f = fields.find((x) => x.key === c.field);
    if (!f || f.retired) return "One of the fields in the rule is no longer in use. Choose another.";
    if (f.personal) return `"${f.label}" is personal, so it cannot be used in a rule.`;
    if (!["filled", "empty"].includes(c.op) && !c.value) return `Give a value for "${f.label}".`;
  }
  return null;
}

function matches(
  rule: GroupRule,
  person: { email: string; values: Record<string, string> },
  fields: FieldDef[],
  now: Date,
) {
  return rule.conditions.every((c) =>
    c.kind === "email"
      ? person.email.toLowerCase().endsWith(c.value)
      : meetsRule([c], { values: person.values, groupIds: [] }, fields, now),
  );
}

export type RulePlan = {
  matching: { id: string; name: string }[];
  already: number;
  add: { id: string; name: string }[];
  remove: { id: string; name: string }[];
  /** People who match but are in another group, where people can be in one group only. */
  elsewhere: { id: string; name: string }[];
};

/** What a rule would do to a group now, without changing anything. */
export async function planRule(
  db: Database,
  groupId: string,
  rule: GroupRule | null,
  now = new Date(),
): Promise<RulePlan> {
  const members = await db
    .select({ userId: groupMembers.userId, source: groupMembers.source })
    .from(groupMembers)
    .where(eq(groupMembers.groupId, groupId));
  const inGroup = new Map(members.map((m) => [m.userId, m.source]));
  if (!rule) return { matching: [], already: 0, add: [], remove: [], elsewhere: [] };
  const fields = (await loadSettings(db)).profileFields.fields.filter((f) => !f.personal);
  const people = await db
    .select({ id: user.id, name: user.name, email: user.email })
    .from(user)
    .where(sql`coalesce(${user.banned}, false) = false`);
  const keys = rule.conditions.flatMap((c) => (c.kind === "field" ? [c.field] : []));
  const values = keys.length
    ? await valuesOf(
        db,
        "",
        people.map((p) => p.id),
        fields.filter((f) => keys.includes(f.key)),
        { personal: false },
      )
    : new Map<string, Record<string, string>>();
  const matching = people.filter((p) =>
    matches(rule, { email: p.email, values: values.get(p.id) ?? {} }, fields, now),
  );
  const matchIds = new Set(matching.map((p) => p.id));
  const single = await ONE_GROUP(db);
  const otherGroup = single
    ? new Set(
        (
          await db
            .select({ userId: groupMembers.userId })
            .from(groupMembers)
            .where(sql`${groupMembers.groupId} <> ${groupId}`)
        ).map((r) => r.userId),
      )
    : new Set<string>();
  const newcomers = matching.filter((p) => !inGroup.has(p.id));
  const named = (p: { id: string; name: string }) => ({ id: p.id, name: p.name });
  return {
    matching: matching.map(named),
    already: matching.length - newcomers.length,
    add: newcomers.filter((p) => !otherGroup.has(p.id)).map(named),
    elsewhere: newcomers.filter((p) => otherGroup.has(p.id)).map(named),
    remove:
      rule.onStop === "remove"
        ? people.filter((p) => inGroup.get(p.id) === "rule" && !matchIds.has(p.id)).map(named)
        : [],
  };
}

/** Brings one group's members in line with its rule. Returns how many joined and left. */
export async function syncGroup(db: Database, groupId: string, now = new Date()) {
  const [g] = await db
    .select({ name: groups.name, rule: groups.rule })
    .from(groups)
    .where(eq(groups.id, groupId))
    .limit(1);
  const parsed = g?.rule ? groupRuleSchema.safeParse(g.rule) : null;
  if (!g || !parsed?.success) return { added: 0, removed: 0 };
  const plan = await planRule(db, groupId, parsed.data, now);
  if (plan.add.length)
    await db
      .insert(groupMembers)
      .values(plan.add.map((p) => ({ userId: p.id, groupId, source: "rule" })))
      .onConflictDoNothing();
  if (plan.remove.length)
    await db.delete(groupMembers).where(
      and(
        eq(groupMembers.groupId, groupId),
        eq(groupMembers.source, "rule"),
        inArray(
          groupMembers.userId,
          plan.remove.map((p) => p.id),
        ),
      ),
    );
  if (plan.add.length || plan.remove.length)
    await db.insert(auditEvents).values({
      actorKind: "system",
      action: "group.rule.sync",
      target: g.name,
      details: { groupId, added: plan.add.map((p) => p.name), removed: plan.remove.map((p) => p.name) },
    });
  return { added: plan.add.length, removed: plan.remove.length };
}

/**
 * Keeps every group with a rule in step with profile, email and import changes. Run by the site's timer: every
 * minute on Node.js (server/app.ts), every 15 minutes on Cloudflare (workers/app.ts, the installer's cron).
 */
export async function syncGroupRules(db: Database, now = new Date()) {
  const ruled = await db.select({ id: groups.id }).from(groups).where(isNotNull(groups.rule));
  for (const g of ruled) await syncGroup(db, g.id, now);
}

/** Saves a group's rule (or null for manually only), records it for undo, and applies it straight away. */
export async function saveGroupRule(
  db: Database,
  actor: Actor,
  groupId: string,
  input: unknown,
  options: { undoOf?: string } = {},
): Promise<{ ok: true; changeId: string | null; message: string } | { ok: false; message: string }> {
  const [g] = await db
    .select({ name: groups.name, rule: groups.rule })
    .from(groups)
    .where(eq(groups.id, groupId))
    .limit(1);
  if (!g) return { ok: false, message: "That group could not be found." };
  let rule: GroupRule | null = null;
  if (input !== null) {
    const parsed = groupRuleSchema.safeParse(input);
    if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Check the rule." };
    const problem = checkRule(parsed.data, (await loadSettings(db)).profileFields.fields);
    if (problem) return { ok: false, message: problem };
    rule = parsed.data;
  }
  if (JSON.stringify(g.rule ?? null) === JSON.stringify(rule))
    return { ok: true, changeId: null, message: "No changes." };
  await db.update(groups).set({ rule, updatedAt: new Date() }).where(eq(groups.id, groupId));
  const [change] = await db
    .insert(settingChanges)
    .values({
      actorId: actor.id,
      actorKind: actor.kind,
      key: `group-rule:${groupId}`,
      before: { name: g.name, rule: g.rule ?? null },
      after: { name: g.name, rule },
      undoOf: options.undoOf ?? null,
    })
    .returning({ id: settingChanges.id });
  await db.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: actor.kind,
    action: options.undoOf ? "group.rule.undo" : "group.rule",
    target: g.name,
    details: { groupId, rule },
  });
  const done = await syncGroup(db, groupId);
  const moved = done.added || done.removed ? ` ${done.added} joined and ${done.removed} left.` : "";
  return {
    ok: true,
    changeId: change?.id ?? null,
    message: rule ? `The rule is saved and applied.${moved}` : "People now join this group manually only.",
  };
}

/** A rule change in words, for Change history. */
export function describeRuleChange(
  before: { name: string; rule: GroupRule | null },
  after: { name: string; rule: GroupRule | null },
  fieldLabel: (key: string) => string,
): string[] {
  const words = (r: GroupRule | null) =>
    r
      ? r.conditions
          .map((c) =>
            c.kind === "email"
              ? `email ends with ${c.value}`
              : `${fieldLabel(c.field)} ${c.op} ${c.value}`.trim(),
          )
          .join(" and ") +
        (r.onStop === "remove" ? "; people who stop matching leave" : "; people who stop matching stay")
      : "manually only";
  return [`${after.name}, how people join: ${words(before.rule)} → ${words(after.rule)}`];
}
