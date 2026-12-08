import { sql } from "drizzle-orm";
import type { Database } from "~/server/db";

/**
 * Whether a person shows help hints (docs/features/context-help.md): on unless they turned them off in Account
 * settings. It is their own choice, kept with their other per-person state, and changes nothing anyone else sees.
 */
export async function helpHintsOn(db: Database, userId: string): Promise<boolean> {
  const r = await db.execute(sql`select help_hints from learner_state where user_id = ${userId}`);
  const row = r.rows[0] as { help_hints?: boolean } | undefined;
  return row?.help_hints !== false;
}

export async function setHelpHints(db: Database, userId: string, on: boolean) {
  await db.execute(
    sql`insert into learner_state (user_id, help_hints) values (${userId}, ${on})
        on conflict (user_id) do update set help_hints = ${on}`,
  );
}
