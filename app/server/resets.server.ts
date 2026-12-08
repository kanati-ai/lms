import { sql } from "drizzle-orm";
import type { Database } from "~/server/db";
import { toCsv } from "~/server/people-admin.server";
import { peopleMatching } from "~/server/people-store.server";

/**
 * The Progress resets list (docs/features/admin-completion.md, section 5): every progress reset and extra
 * exam attempt, read from the audit log where each one is recorded with its reason and the earlier record.
 */

import { RESET_KINDS, RESET_PERIODS, type ResetKind } from "~/config/resets";

export { RESET_KINDS, RESET_PERIODS, type ResetKind };

const ACTIONS: Record<ResetKind, string> = { reset: "person.reset", attempt: "exam.extra-attempt" };
const DAY = 86_400_000;

export type ResetFilters = { q: string; kind: ResetKind | ""; days: number };

export function resetFiltersFrom(params: URLSearchParams): ResetFilters {
  const kind = params.get("kind") ?? "";
  const days = Number(params.get("days") ?? 90);
  return {
    q: (params.get("q") ?? "").trim().slice(0, 100),
    kind: kind in RESET_KINDS ? (kind as ResetKind) : "",
    days: (RESET_PERIODS as readonly number[]).includes(days) ? days : 90,
  };
}

export type ResetRow = {
  id: string;
  at: string;
  kind: ResetKind;
  userId: string;
  person: string;
  course: string;
  courseId: string;
  by: string;
  reason: string;
};

type Raw = {
  id: string;
  occurred_at: Date | string;
  action: string;
  target: string | null;
  details: Record<string, unknown> | null;
  by_name: string | null;
  by_email: string | null;
};

async function rows<T>(db: Database, query: ReturnType<typeof sql>): Promise<T[]> {
  return ((await db.execute(query)) as unknown as { rows: T[] }).rows;
}

async function where(f: ResetFilters, now: Date) {
  const actions = f.kind ? [ACTIONS[f.kind]] : Object.values(ACTIONS);
  const parts = [
    sql`a.action in (${sql.join(
      actions.map((a) => sql`${a}`),
      sql`, `,
    )})`,
  ];
  if (f.days > 0) parts.push(sql`a.occurred_at >= ${new Date(now.getTime() - f.days * DAY)}`);
  if (f.q) {
    const people = await peopleMatching(f.q, sql`(a.details->>'userId')`);
    const like = `%${f.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    // The course is matched by any part of its title; the person, whose name is stored encrypted, by whole words
    // of their name or their whole address (decision 0059).
    parts.push(
      sql`((a.details->>'courseId') in (select c.id::text from courses c where c.title ilike ${like}) or ${people})`,
    );
  }
  return sql.join(parts, sql` and `);
}

const toRow = (r: Raw): ResetRow => {
  const d = r.details ?? {};
  return {
    id: r.id,
    at: new Date(r.occurred_at).toISOString(),
    kind: r.action === "person.reset" ? "reset" : "attempt",
    userId: String(d.userId ?? ""),
    person: String(d.name ?? ""),
    course: r.target ?? "",
    courseId: String(d.courseId ?? ""),
    by: r.by_name ?? r.by_email ?? "Unknown",
    reason: String(d.reason ?? ""),
  };
};

const SELECT = sql`select a.id, a.occurred_at, a.action, a.target, a.details, u.name as by_name, u.email as by_email
  from audit_events a left join "user" u on u.id = a.actor_id`;

/** The filtered list, newest first, up to 500 rows. */
export async function listResets(db: Database, f: ResetFilters, now = new Date()): Promise<ResetRow[]> {
  return (
    await rows<Raw>(db, sql`${SELECT} where ${await where(f, now)} order by a.occurred_at desc limit 500`)
  ).map(toRow);
}

/** The filtered list as a spreadsheet (CSV). */
export async function resetsCsv(db: Database, f: ResetFilters, now = new Date()): Promise<string> {
  const list = (
    await rows<Raw>(db, sql`${SELECT} where ${await where(f, now)} order by a.occurred_at desc limit 10000`)
  ).map(toRow);
  return toCsv([
    ["When", "Person", "Course", "What", "By", "Reason"],
    ...list.map((r) => [r.at, r.person, r.course, RESET_KINDS[r.kind], r.by, r.reason]),
  ]);
}
