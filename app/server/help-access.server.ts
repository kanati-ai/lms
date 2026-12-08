import { sql } from "drizzle-orm";
import { type CustomType, userTypeOf } from "~/config/permissions";
import { loadSettings } from "~/config/store.server";
import type { Database } from "~/server/db";

/** Whether someone answers any help requests: administrators, and group leads when the site says so. */
export async function canAnswerAny(
  db: Database,
  who: { id: string; role: string | null },
  siteName?: string,
) {
  const s = await loadSettings(db, siteName);
  if (userTypeOf(who.role, s.userTypes.custom as CustomType[]).permissions.includes("people.manage"))
    return true;
  if (s.help.answeredBy !== "groupLeads") return false;
  const r = (await db.execute(
    sql`select (select count(*) from groups where lead_user_id = ${who.id})
          + (select count(*) from group_managers where user_id = ${who.id}) as n`,
  )) as unknown as { rows: { n: number }[] };
  return Number(r.rows[0]?.n ?? 0) > 0;
}
