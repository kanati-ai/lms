import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { activeFields, checkValue, type FieldDef } from "~/config/profile-fields";
import { type Actor, loadSettings } from "~/config/store.server";
import { auditEvents, personFields, user } from "~/db/schema";
import { decryptText, encryptText } from "~/server/crypto.server";
import type { Database } from "~/server/db";
import { inParts } from "~/server/in-parts";

/** Reading and saving people's profile field values (docs/features/profile-fields.md). */

export async function fieldDefs(db: Database): Promise<FieldDef[]> {
  return (await loadSettings(db)).profileFields.fields;
}

/**
 * The fields some rule tests, by key: a group's membership rule, or the rule deciding who can see a course, in its
 * published version or its draft (so a value cannot be set ahead of a rule going live). Course rules count only
 * while that version is set to "People who meet a rule"; templates are left out, as nobody joins or sees one.
 */
export async function ruleFieldKeys(db: Database): Promise<Set<string>> {
  const r = (await db.execute(sql`
    select rule -> 'conditions' as conditions from groups where rule is not null
    union all
    select draft -> 'access' -> 'rule' -> 'conditions' from courses
      where not is_template and draft -> 'access' ->> 'visibility' = 'rule'
    union all
    select v.content -> 'access' -> 'rule' -> 'conditions' from course_versions v
      join courses c on c.id = v.course_id and v.version = c.published_version
      where not c.is_template and v.content -> 'access' ->> 'visibility' = 'rule'`)) as unknown as {
    rows: { conditions: unknown }[];
  };
  const keys = new Set<string>();
  for (const row of r.rows)
    for (const c of Array.isArray(row.conditions) ? row.conditions : [])
      if (c && typeof c === "object" && c.kind === "field" && typeof c.field === "string") keys.add(c.field);
  return keys;
}

/** Each person's values by field key. Personal values are decrypted only when asked for. */
export async function valuesOf(
  db: Database,
  secret: string,
  userIds: string[],
  defs: readonly FieldDef[],
  options: { personal: boolean },
): Promise<Map<string, Record<string, string>>> {
  const out = new Map<string, Record<string, string>>();
  if (userIds.length === 0) return out;
  const wanted = defs.filter((f) => options.personal || !f.personal).map((f) => f.key);
  if (wanted.length === 0) return out;
  // Looked up in parts: a report can name tens of thousands of people.
  const rows = await inParts(userIds, (part) =>
    db
      .select()
      .from(personFields)
      .where(and(inArray(personFields.userId, part), inArray(personFields.fieldKey, wanted))),
  );
  for (const r of rows) {
    const v = r.encrypted ? await decryptText(secret, r.value, "profile-field") : r.value;
    if (v === null) continue;
    const have = out.get(r.userId);
    if (have) have[r.fieldKey] = v;
    else out.set(r.userId, { [r.fieldKey]: v });
  }
  return out;
}

export async function valuesFor(
  db: Database,
  secret: string,
  userId: string,
  options: { personal: boolean },
) {
  const defs = await fieldDefs(db);
  return { defs, values: (await valuesOf(db, secret, [userId], defs, options)).get(userId) ?? {} };
}

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type SaveResult =
  | { ok: true; message: string; changed: string[] }
  | { ok: false; message: string; errors: Record<string, string> };

/**
 * Checks and saves some of a person's values. Only fields `allowed` says may be changed are touched; fields not in
 * `input` are left as they are. Unique fields are checked against everyone else under a lock.
 */
export async function saveFieldValues(
  db: Database | Tx,
  secret: string,
  actor: Actor,
  userId: string,
  input: Record<string, unknown>,
  allowed: (f: FieldDef) => boolean,
  options: { defs?: FieldDef[]; audit?: boolean } = {},
): Promise<SaveResult> {
  const defs = options.defs ?? (await fieldDefs(db as Database));
  const fields = activeFields(defs).filter((f) => allowed(f) && Object.hasOwn(input, f.key));
  const errors: Record<string, string> = {};
  const next: { f: FieldDef; value: string | null }[] = [];
  for (const f of fields) {
    const r = checkValue(f, input[f.key]);
    if (r.ok) next.push({ f, value: r.value });
    else errors[f.key] = r.message;
  }
  if (Object.keys(errors).length) return { ok: false, message: Object.values(errors).join(" "), errors };
  const run = async (tx: Tx) => {
    const current =
      (await valuesOf(tx as unknown as Database, secret, [userId], defs, { personal: true })).get(userId) ??
      {};
    const changes = next.filter((n) => (current[n.f.key] ?? null) !== n.value);
    for (const n of changes) {
      if (!n.f.unique || n.value === null) continue;
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`field:${n.f.key}`}))`);
      const [clash] = await tx
        .select({ name: user.name })
        .from(personFields)
        .innerJoin(user, eq(user.id, personFields.userId))
        .where(
          and(
            eq(personFields.fieldKey, n.f.key),
            sql`lower(${personFields.value}) = lower(${n.value})`,
            ne(personFields.userId, userId),
          ),
        )
        .limit(1);
      if (clash) errors[n.f.key] = `${n.f.label} ${n.value} already belongs to ${clash.name}.`;
    }
    if (Object.keys(errors).length)
      return { ok: false as const, message: Object.values(errors).join(" "), errors };
    for (const n of changes) {
      if (n.value === null) {
        await tx
          .delete(personFields)
          .where(and(eq(personFields.userId, userId), eq(personFields.fieldKey, n.f.key)));
        continue;
      }
      const stored = n.f.personal ? await encryptText(secret, n.value, "profile-field") : n.value;
      await tx
        .insert(personFields)
        .values({ userId, fieldKey: n.f.key, value: stored, encrypted: n.f.personal, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: [personFields.userId, personFields.fieldKey],
          set: { value: stored, encrypted: n.f.personal, updatedAt: new Date() },
        });
    }
    if (changes.length && options.audit !== false) {
      const [u] = await tx.select({ name: user.name }).from(user).where(eq(user.id, userId)).limit(1);
      await tx.insert(auditEvents).values({
        actorId: actor.id,
        actorKind: actor.kind,
        action: "person.fields",
        target: u?.name ?? "",
        details: { userId, fields: changes.map((c) => c.f.label) },
      });
    }
    return {
      ok: true as const,
      changed: changes.map((c) => c.f.label),
      message: changes.length ? `Saved: ${changes.map((c) => c.f.label).join(", ")}.` : "No changes.",
    };
  };
  return "transaction" in db ? (db as Database).transaction(run) : run(db as Tx);
}

/** The required fields a person fills in themselves and has left empty. */
export async function missingRequired(db: Database, secret: string, userId: string) {
  const defs = activeFields(await fieldDefs(db)).filter((f) => f.required && f.fill === "person");
  if (defs.length === 0) return [];
  const values = (await valuesOf(db, secret, [userId], defs, { personal: true })).get(userId) ?? {};
  return defs.filter((f) => !values[f.key]);
}
