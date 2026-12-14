import { and, inArray, sql } from "drizzle-orm";
import { allUserTypes, type CustomType } from "~/config/permissions";
import { user } from "~/db/auth-schema";
import type { Database } from "~/server/db";

/**
 * The people, not deactivated, whose user type passes `ok` (given the type's key): those who may manage people, say,
 * or mark evidence. Only people of those types are read, not everyone on the site, which on a large site is
 * a hundred thousand learners. A person whose type is unknown counts as a learner, so learners are read only when
 * the learner type itself passes.
 */
export async function peopleOfTypes(
  db: Database,
  custom: readonly CustomType[],
  ok: (key: string) => boolean,
) {
  const keys = allUserTypes(custom)
    .map((t) => t.key)
    .filter(ok);
  if (keys.length === 0) return [];
  const active = sql`coalesce(${user.banned}, false) = false`;
  return db
    .select({ id: user.id, email: user.email, role: user.role, banned: user.banned })
    .from(user)
    .where(keys.includes("learner") ? active : and(inArray(user.role, keys), active));
}
