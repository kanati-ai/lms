import { sql } from "drizzle-orm";
import { certificateExpired } from "~/config/certificate-expiry";
import { streakDays } from "~/config/streak";
import type { Database } from "~/server/db";
import { myCertificates, myCourses } from "~/server/learning.server";

/** What a learner's home shows (docs/features/learner-design.md, section 9). */

const DAY = 86_400_000;

async function rows<T>(db: Database, query: ReturnType<typeof sql>): Promise<T[]> {
  return ((await db.execute(query)) as unknown as { rows: T[] }).rows;
}

/** The first day of this month in the UK, as YYYY-MM-DD. */
function monthStart(now: Date) {
  const [y, m] = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
  })
    .format(now)
    .split("-");
  return `${y}-${m}-01`;
}

export async function learnerHome(db: Database, userId: string, now = new Date(), readOnly = false) {
  // The page's parts are looked up at the same time, not one after another (each waits on the database).
  const [courses, [time], [month], mine, topicRows] = await Promise.all([
    myCourses(db, userId, now, readOnly),
    rows<{ s: number }>(
      db,
      sql`select coalesce(sum(seconds), 0)::bigint as s from learning_time
          where user_id = ${userId} and day >= ${monthStart(now)}`,
    ),
    // Courses finished since the first of this month, in UK time.
    rows<{ n: number }>(
      db,
      sql`select count(*)::int as n from enrolments
          where user_id = ${userId} and status = 'completed'
            and (completed_at at time zone 'Europe/London')::date >= ${monthStart(now)}::date`,
    ),
    myCertificates(db, userId),
    // Results by topic across the person's latest attempt at each exam.
    rows<{ topic: string; right: number; total: number; courses: string }>(
      db,
      sql`with latest as (
            select distinct on (course_id, item_id) course_id, results from exam_attempts
            where user_id = ${userId} and submitted_at is not null and results is not null
            order by course_id, item_id, number desc
          )
          select t->>'name' as topic, sum((t->>'right')::int)::int as right, sum((t->>'total')::int)::int as total,
            string_agg(distinct c.title, ', ' order by c.title) as courses
          from latest join courses c on c.id = latest.course_id,
            jsonb_array_elements(coalesce(latest.results->'topics', '[]'::jsonb)) t
          group by t->>'name' having sum((t->>'total')::int) > 0`,
    ),
  ]);
  const open = courses.filter((c) => c.status !== "Complete");
  const resume = open.find((c) => c.percent > 0) ?? open[0] ?? null;
  const soon = new Date(now.getTime() + 14 * DAY);
  const dueSoon = open.filter((c) => c.due && new Date(c.due) <= soon).length;
  const finished = courses.length - open.length;

  const hours = Math.round((Number(time?.s ?? 0) / 3600) * 10) / 10;
  const finishedThisMonth = Number(month?.n ?? 0);

  const certificates = mine.map((c) => {
    const issued = new Date(c.issuedAt);
    const expires = c.expiresAt ? new Date(c.expiresAt) : null;
    const left = expires
      ? Math.max(
          0,
          Math.min(100, ((expires.getTime() - now.getTime()) / (expires.getTime() - issued.getTime())) * 100),
        )
      : 100;
    return {
      id: c.id,
      courseId: c.courseId,
      title: c.courseTitle,
      expires: expires?.toISOString() ?? null,
      expired: certificateExpired(expires, now),
      renewSoon: expires !== null && expires > now && expires.getTime() - now.getTime() < 31 * DAY,
      left: Math.round(left),
    };
  });

  const topics = topicRows
    .map((t) => ({
      topic: t.topic,
      courses: t.courses ?? "",
      percent: Math.round((Number(t.right) / Number(t.total)) * 100),
    }))
    .sort((a, b) => a.percent - b.percent || a.topic.localeCompare(b.topic))
    .slice(0, 6);

  return {
    courses: courses.slice(0, 50),
    resume,
    dueSoon,
    progress: {
      finished,
      total: courses.length,
      percent: courses.length ? Math.round((finished / courses.length) * 100) : 0,
      hours,
      /** This month: courses finished, out of those and the ones still to do. */
      finishedThisMonth,
      monthTotal: finishedThisMonth + open.length,
      certificates: certificates.filter((c) => !c.expired).length,
      next:
        open.filter((c) => c.due).sort((a, b) => String(a.due).localeCompare(String(b.due)))[0]?.title ??
        null,
    },
    certificates: certificates.slice(0, 4),
    topics,
  };
}

/**
 * A learner's streak (the agreed learner design): days in a row, up to today, on which they finished something in a
 * course themselves (not marked known by a needs check). UK days.
 */
export async function learningStreak(db: Database, userId: string, now = new Date()): Promise<number> {
  const rows = (await db.execute(sql`
    select distinct to_char(p.done_at at time zone 'Europe/London', 'YYYY-MM-DD') as day
    from item_progress p join enrolments e on e.id = p.enrolment_id
    where e.user_id = ${userId} and p.via is null and p.done_at > ${new Date(now.getTime() - 400 * 86_400_000)}
    order by day desc
  `)) as unknown as { rows?: { day: string }[] } | { day: string }[];
  const list = Array.isArray(rows) ? rows : (rows.rows ?? []);
  const today = now.toLocaleDateString("en-CA", { timeZone: "Europe/London" });
  return streakDays(
    list.map((r) => r.day),
    today,
  );
}
