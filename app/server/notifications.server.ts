import { eq, inArray, sql } from "drizzle-orm";
import {
  alwaysSent,
  clock,
  type EmailKey,
  emailInfo,
  emailKeys,
  type Notifications,
} from "~/config/notifications";
import { type CustomType, userTypeOf } from "~/config/permissions";
import { type Actor, loadSettings } from "~/config/store.server";
import { auditEvents, emailPreferences, groupMembers, user } from "~/db/schema";
import { Seal } from "~/db/sealed";
import { type Attention, attentionFor } from "~/server/dashboard.server";
import type { Database } from "~/server/db";
import { queuedNote } from "~/server/email-pace.server";
import { longDate, type QueueItem, queueEmails, sentToday } from "~/server/email-queue.server";
import { followUpReminders, lessonReminders } from "~/server/learner-plan.server";
import { sessionReminders } from "~/server/live-sessions.server";
import { peopleOfTypes } from "~/server/people-of-types.server";
import { compareNames } from "~/server/people-store.server";
import { leftOutWords, remindedRecently } from "~/server/reminders.server";

/**
 * Finds the automatic emails that are due and queues each once (decision 0009,
 * docs/features/notifications-and-email-log.md). Run every five minutes; safe to run more often or twice
 * at once, because each email has a reference that can only be queued once.
 */

const DAY = 86_400_000;

type Rows<T> = { rows: T[] };
async function rows<T>(db: Database, query: ReturnType<typeof sql>): Promise<T[]> {
  return ((await db.execute(query)) as unknown as Rows<T>).rows;
}

/** A list of values for "in (...)"; never empty (callers check first). */
const inList = (values: readonly string[]) =>
  sql`(${sql.join(
    values.map((v) => sql`${v}`),
    sql`, `,
  )})`;

/** The weekday, hour and date in the UK, where the weekly summaries are timed. */
export function ukTime(now: Date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/London",
      weekday: "short",
      hour: "numeric",
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return {
    weekday: String(parts.weekday),
    hour: Number(parts.hour),
    date: `${parts.year}-${parts.month}-${parts.day}`,
  };
}

/**
 * The SQL that queues one kind of email from a list of candidates: people who turned the email off are
 * logged as not sent, and nothing already queued for the same reference is queued again.
 */
function queueFrom(kind: EmailKey, optOut: boolean, candidates: ReturnType<typeof sql>) {
  const batch = crypto.randomUUID();
  // The address is the person's own, copied encrypted with the hash it is found by (decision 0059).
  return sql`insert into email_sends (batch_id, kind, user_id, to_email, to_hash, ref, data, status, last_error)
    select ${batch}::uuid, ${kind}, c.user_id, c.email, hu.email_hash, c.ref, c.data,
      case when ${optOut} and coalesce(p.off, '{}') @> array[${kind}]::text[] then 'skipped' else 'queued' end,
      case when ${optOut} and coalesce(p.off, '{}') @> array[${kind}]::text[] then 'Turned off by them.' end
    from (${candidates}) c
    left join email_preferences p on p.user_id = c.user_id
    left join "user" hu on hu.id = c.user_id
    on conflict (kind, user_id, ref) do nothing`;
}

async function run(db: Database, query: ReturnType<typeof sql>): Promise<number> {
  const r = (await db.execute(query)) as unknown as { rowCount?: number | null };
  return r.rowCount ?? 0;
}

/** Queues every automatic email that is due now. Returns how many were queued (or logged as turned off). */
export async function scheduleNotifications(
  db: Database,
  options: { now?: Date; siteName?: string } = {},
): Promise<Record<string, number>> {
  const now = options.now ?? new Date();
  const s = (await loadSettings(db, options.siteName)).notifications;
  const out: Record<string, number> = {};
  const dayAgo = new Date(now.getTime() - DAY);
  const active = sql`coalesce(u.banned, false) = false`;

  // Not for people who enrolled themselves, nor for a buyer: "Course bought" already told them (decision 42).
  if (s.enrolled.on)
    out.enrolled = await run(
      db,
      queueFrom(
        "enrolled",
        s.enrolled.optOut,
        sql`select e.user_id, u.email, e.id::text as ref,
              jsonb_build_object('enrolmentId', e.id, 'courseId', e.course_id, 'course', c.title, 'dueAt', e.due_at) as data
            from enrolments e join "user" u on u.id = e.user_id join courses c on c.id = e.course_id
            where e.status = 'active' and e.source not in ('self', 'purchase') and e.completed_at is null
              and e.enrolled_at > ${dayAgo} and e.enrolled_at <= ${now} and ${active}`,
      ),
    );

  if (s.dueSoon.on)
    out.dueSoon = await run(
      db,
      queueFrom(
        "dueSoon",
        s.dueSoon.optOut,
        sql`select e.user_id, u.email, e.id::text || ':' || floor(extract(epoch from e.due_at))::bigint as ref,
              jsonb_build_object('enrolmentId', e.id, 'courseId', e.course_id, 'course', c.title, 'dueAt', e.due_at) as data
            from enrolments e join "user" u on u.id = e.user_id join courses c on c.id = e.course_id
            where e.status = 'active' and e.completed_at is null and e.due_at > ${now}
              and e.due_at <= ${new Date(now.getTime() + s.dueSoon.days * DAY)}
              and e.enrolled_at < ${dayAgo} and ${active}`,
      ),
    );

  if (s.overdue.on) {
    const every = new Date(now.getTime() - s.overdue.every * DAY);
    out.overdue = await run(
      db,
      queueFrom(
        "overdue",
        s.overdue.optOut,
        sql`select e.user_id, u.email, e.id::text || ':' || floor(extract(epoch from e.due_at))::bigint || ':' || (prior.n + 1) as ref,
              jsonb_build_object('enrolmentId', e.id, 'courseId', e.course_id, 'course', c.title, 'dueAt', e.due_at,
                'cc', case when ${s.overdue.copyLead} and prior.n + 1 = ${s.overdue.times} then (
                  select coalesce(jsonb_agg(distinct lu.email), '[]'::jsonb)
                  from group_members gm join groups g on g.id = gm.group_id join "user" lu on lu.id = g.lead_user_id
                  where gm.user_id = e.user_id and lu.id <> e.user_id and coalesce(lu.banned, false) = false
                ) else '[]'::jsonb end) as data
            from enrolments e join "user" u on u.id = e.user_id join courses c on c.id = e.course_id
            cross join lateral (
              select count(*)::int as n, max(x.created_at) as last from email_sends x
              where x.kind = 'overdue' and x.user_id = e.user_id
                and x.ref like e.id::text || ':' || floor(extract(epoch from e.due_at))::bigint || ':%'
            ) prior
            where e.status = 'active' and e.completed_at is null and e.due_at < ${now} and ${active}
              and prior.n < ${s.overdue.times} and (prior.n = 0 or prior.last <= ${every})`,
      ),
    );
  }

  if (s.stalled.on) {
    // A learner has stalled when nothing has happened in a started course for the set number of days:
    // no item finished, no time in the course and no exam attempt. Each stall is nudged up to the set
    // number of times, the set gap apart; any progress starts a new stall (a new reference).
    const quiet = new Date(now.getTime() - s.stalled.days * DAY);
    const every = new Date(now.getTime() - s.stalled.every * DAY);
    out.stalled = await run(
      db,
      queueFrom(
        "stalled",
        s.stalled.optOut,
        sql`select e.user_id, u.email, e.id::text || ':' || floor(extract(epoch from act.last))::bigint || ':' || (prior.n + 1) as ref,
              jsonb_build_object('enrolmentId', e.id, 'courseId', e.course_id, 'course', c.title, 'dueAt', e.due_at) as data
            from enrolments e join "user" u on u.id = e.user_id join courses c on c.id = e.course_id
            cross join lateral (
              select greatest(
                e.started_at, e.reset_at,
                (select max(p.done_at) from item_progress p where p.enrolment_id = e.id),
                (select max(t.last_at) from learning_time t where t.user_id = e.user_id and t.course_id = e.course_id),
                (select max(coalesce(a.submitted_at, a.started_at)) from exam_attempts a
                  where a.user_id = e.user_id and a.course_id = e.course_id)
              ) as last
            ) act
            cross join lateral (
              select count(*)::int as n, max(x.created_at) as last from email_sends x
              where x.kind = 'stalled' and x.user_id = e.user_id
                and x.ref like e.id::text || ':' || floor(extract(epoch from act.last))::bigint || ':%'
            ) prior
            where e.status = 'active' and e.completed_at is null and e.started_at is not null
              and (e.due_at is null or e.due_at > ${now}) and act.last <= ${quiet} and ${active}
              and prior.n < ${s.stalled.times} and (prior.n = 0 or prior.last <= ${every})`,
      ),
    );
  }

  // A learner's plan (decision 0073): the reminders they asked for, and the follow-up quizzes after a course.
  if (s.lessonReminder.on)
    out.lessonReminder = await queueEach(
      db,
      "lessonReminder",
      s.lessonReminder.optOut,
      await lessonReminders(db, now),
    );
  if (s.followUp.on)
    out.followUp = await queueEach(db, "followUp", s.followUp.optOut, await followUpReminders(db, now));
  // Live sessions (decision 0077): a reminder before each session a learner booked a place on.
  if (s.sessionReminder.on)
    out.sessionReminder = await queueEach(
      db,
      "sessionReminder",
      s.sessionReminder.optOut,
      await sessionReminders(db, now, s.sessionReminder.days),
    );

  if (s.examResult.on)
    out.examResult = await run(
      db,
      queueFrom(
        "examResult",
        s.examResult.optOut,
        sql`select a.user_id, u.email, a.id::text as ref,
              jsonb_build_object('attemptId', a.id, 'courseId', a.course_id, 'course', c.title) as data
            from exam_attempts a join "user" u on u.id = a.user_id join courses c on c.id = a.course_id
            where a.submitted_at > ${dayAgo} and a.submitted_at <= ${now} and a.passed is not null and ${active}`,
      ),
    );

  if (s.certificate.on)
    out.certificate = await run(
      db,
      queueFrom(
        "certificate",
        s.certificate.optOut,
        sql`select c.user_id, u.email, c.id::text as ref,
              jsonb_build_object('certificateId', c.id, 'courseId', c.course_id, 'course', c.course_title,
                'certificateNumber', c.number) as data
            from certificates c join "user" u on u.id = c.user_id
            where c.issued_at > ${dayAgo} and c.issued_at <= ${now} and c.withdrawn_at is null and ${active}`,
      ),
    );

  if (s.certificateExpiring.on)
    out.certificateExpiring = await run(
      db,
      queueFrom(
        "certificateExpiring",
        s.certificateExpiring.optOut,
        sql`select c.user_id, u.email, c.id::text as ref,
              jsonb_build_object('certificateId', c.id, 'courseId', c.course_id, 'course', c.course_title,
                'expiresAt', c.expires_at) as data
            from certificates c join "user" u on u.id = c.user_id
            where c.expires_at > ${now} and c.expires_at <= ${new Date(now.getTime() + s.certificateExpiring.days * DAY)}
              and c.withdrawn_at is null and ${active}
              and not exists (select 1 from certificates n where n.user_id = c.user_id
                and n.course_id is not distinct from c.course_id and n.issued_at > c.issued_at)`,
      ),
    );

  const uk = ukTime(now);
  if (s.groupSummary.on && uk.weekday === "Mon" && uk.hour >= s.groupSummary.hour) {
    const items = await groupSummaries(db, now);
    out.groupSummary = await queueSummaries(db, "groupSummary", s.groupSummary.optOut, uk.date, items);
  }
  if (s.adminSummary.on && uk.weekday === "Mon" && uk.hour >= s.adminSummary.hour) {
    const items = await adminSummaries(db, now, options.siteName);
    out.adminSummary = await queueSummaries(db, "adminSummary", s.adminSummary.optOut, uk.date, items);
  }
  return out;
}

async function queueSummaries(
  db: Database,
  kind: EmailKey,
  optOut: boolean,
  week: string,
  items: { userId: string; email: string; data: Record<string, unknown> }[],
) {
  if (items.length === 0) return 0;
  const values = sql.join(
    // Written as the email log's columns are: the address and the details' text encrypted (decision 0059).
    items.map(
      (i) =>
        sql`(${i.userId}, ${new Seal(i.email, false)}, ${`week:${week}`}, ${new Seal(i.data, true, true)}::jsonb)`,
    ),
    sql`, `,
  );
  return run(
    db,
    queueFrom(kind, optOut, sql`select * from (values ${values}) as v(user_id, email, ref, data)`),
  );
}

/** Queues emails worked out here, each with its own reference, so each goes once whatever runs twice. */
async function queueEach(
  db: Database,
  kind: EmailKey,
  optOut: boolean,
  items: { userId: string; email: string; ref: string; data: Record<string, unknown> }[],
) {
  if (items.length === 0) return 0;
  const values = sql.join(
    items.map(
      (i) =>
        sql`(${i.userId}, ${new Seal(i.email, false)}, ${i.ref}, ${new Seal(i.data, true, true)}::jsonb)`,
    ),
    sql`, `,
  );
  return run(
    db,
    queueFrom(kind, optOut, sql`select * from (values ${values}) as v(user_id, email, ref, data)`),
  );
}

type Line = { name: string; group: string; course: string; due: Date };

const listOf = (lines: string[], none: string, most = 40) =>
  lines.length === 0
    ? [none]
    : lines.length > most
      ? [...lines.slice(0, most), `and ${lines.length - most} more`]
      : lines;

/**
 * Each group lead's and group manager's summary: who in their groups is overdue or due within 14 days.
 * Only people with someone to report get one. `onlyFor` limits it to the leads of these people.
 */
export async function groupSummaries(
  db: Database,
  now: Date,
  onlyFor?: { userIds: string[] },
): Promise<{ userId: string; email: string; data: Record<string, unknown> }[]> {
  const soon = new Date(now.getTime() + 14 * DAY);
  const people = onlyFor ? sql`and gm.user_id in ${inList(onlyFor.userIds)}` : sql``;
  const found = await rows<{
    recipient: string;
    email: string;
    group_name: string;
    name: string;
    course: string;
    due_at: Date;
  }>(
    db,
    sql`with heads as (
          select g.id as group_id, g.lead_user_id as user_id from groups g where g.lead_user_id is not null
          union select m.group_id, m.user_id from group_managers m
        )
        select h.user_id as recipient, r.email, g.name as group_name, u.name, c.title as course, e.due_at
        from heads h
        join "user" r on r.id = h.user_id and coalesce(r.banned, false) = false
        join groups g on g.id = h.group_id
        join group_members gm on gm.group_id = h.group_id ${people}
        join "user" u on u.id = gm.user_id and coalesce(u.banned, false) = false and u.id <> h.user_id
        join enrolments e on e.user_id = gm.user_id and e.status = 'active' and e.completed_at is null
          and e.due_at is not null and e.due_at <= ${soon}
        join courses c on c.id = e.course_id
        order by e.due_at asc`,
  );
  // Soonest first, then in name order; names are stored encrypted, so that part is done here (decision 0059).
  found.sort(
    (a, b) => new Date(a.due_at).getTime() - new Date(b.due_at).getTime() || compareNames(a.name, b.name),
  );
  const by = new Map<string, { email: string; groups: Set<string>; overdue: Line[]; soon: Line[] }>();
  for (const f of found) {
    const r = by.get(f.recipient) ?? { email: f.email, groups: new Set(), overdue: [], soon: [] };
    r.groups.add(f.group_name);
    const line = { name: f.name, group: f.group_name, course: f.course, due: new Date(f.due_at) };
    const list = line.due < now ? r.overdue : r.soon;
    if (!list.some((l) => l.name === line.name && l.course === line.course && l.group === line.group))
      list.push(line);
    by.set(f.recipient, r);
  }
  const days = (d: Date) => Math.max(1, Math.floor((now.getTime() - d.getTime()) / DAY));
  return [...by].map(([userId, r]) => {
    const groupNames = [...r.groups].sort();
    const several = groupNames.length > 1;
    const who = (l: Line) => (several ? `${l.name} (${l.group})` : l.name);
    return {
      userId,
      email: r.email,
      data: {
        groups: groupNames.length > 3 ? `your ${groupNames.length} groups` : groupNames.join(", "),
        overdueList: listOf(
          r.overdue.map(
            (l) => `${who(l)}: ${l.course}, ${days(l.due)} ${days(l.due) === 1 ? "day" : "days"} overdue`,
          ),
          "Nobody.",
        ),
        dueSoonList: listOf(
          r.soon.map((l) => `${who(l)}: ${l.course}, due ${longDate(l.due)}`),
          "Nobody.",
        ),
      },
    };
  });
}

const ATTENTION_WORDS: Record<string, (n: number) => string> = {
  overdue: (n) => `${n} ${n === 1 ? "person is" : "people are"} overdue on courses`,
  flagged: (n) => `${n} exam ${n === 1 ? "attempt is" : "attempts are"} flagged for a check`,
  deletion: (n) => `${n} ${n === 1 ? "person has" : "people have"} asked to delete their account`,
  certificates: (n) => `${n} ${n === 1 ? "certificate expires" : "certificates expire"} in the next 30 days`,
  reviews: (n) => `${n} ${n === 1 ? "course is" : "courses are"} waiting for your review`,
  changes: (n) => `${n} ${n === 1 ? "course was" : "courses were"} sent back to you with changes asked for`,
  approved: (n) =>
    `${n} ${n === 1 ? "course you sent for review was" : "courses you sent for review were"} approved and can be published`,
  emails: (n) => `${n} ${n === 1 ? "email" : "emails"} failed to send`,
  withdrawn: (n) =>
    `${n} ${n === 1 ? "add-on or skin on this site has" : "add-ons or skins on this site have"} been withdrawn by Kanati`,
};

/** "Needs your attention" for each member of staff who can manage people, in words. */
async function adminSummaries(db: Database, now: Date, siteName?: string) {
  const custom = (await loadSettings(db, siteName)).userTypes.custom as CustomType[];
  const staff = await peopleOfTypes(db, custom, (key) =>
    userTypeOf(key, custom).permissions.includes("people.manage"),
  );
  const out: { userId: string; email: string; data: Record<string, unknown> }[] = [];
  for (const p of staff) {
    if (p.banned) continue;
    const permissions = userTypeOf(p.role, custom).permissions;
    if (!permissions.includes("people.manage")) continue;
    const items: Attention[] = await attentionFor(db, p.id, (x) => permissions.includes(x), now);
    if (items.length === 0) continue;
    out.push({
      userId: p.id,
      email: p.email,
      data: {
        attentionList: items.map((i) =>
          i.key === "integration"
            ? `${i.count} ${i.count === 1 ? i.one : i.many}`
            : (ATTENTION_WORDS[i.key]?.(i.count) ?? `${i.count} ${i.key}`),
        ),
      },
    });
  }
  return out;
}

// ---- What an administrator sends by hand ----

/** "Remind them" on the dashboard: the overdue email now, to the people on these enrolments. */
export async function remindOverdue(db: Database, actor: Actor, enrolmentIds: string[], now = new Date()) {
  const ids = enrolmentIds.filter((id) => /^[0-9a-f-]{36}$/.test(id));
  if (ids.length === 0) return { ok: false as const, message: "Tick at least one person." };
  const found = await rows<{
    id: string;
    user_id: string;
    email: string;
    name: string;
    course_id: string;
    course: string;
    due_at: Date | null;
  }>(
    db,
    sql`select e.id, e.user_id, u.email, u.name, e.course_id, c.title as course, e.due_at
        from enrolments e join "user" u on u.id = e.user_id join courses c on c.id = e.course_id
        where e.id in ${inList(ids)} and e.status = 'active' and e.completed_at is null
          and coalesce(u.banned, false) = false`,
  );
  if (found.length === 0) return { ok: false as const, message: "None of those people can be reminded now." };
  // The same rule as a deadline's reminder: anyone reminded about the course in the last day is left out.
  const recent = await remindedRecently(
    db,
    found.map((f) => f.id),
    now,
  );
  const names = found.filter((f) => recent.has(f.id)).map((f) => f.name);
  const note = leftOutWords(names);
  const send = found.filter((f) => !recent.has(f.id));
  if (send.length === 0) return { ok: false as const, message: `Nobody was reminded. ${note}` };
  const items: QueueItem[] = send.map((f) => ({
    kind: "overdue",
    userId: f.user_id,
    toEmail: f.email,
    data: { enrolmentId: f.id, courseId: f.course_id, course: f.course, dueAt: f.due_at, by: "hand" },
  }));
  const batchId = await queueEmails(db, actor.id, items);
  await db.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: actor.kind,
    action: "email.remind",
    target: `${send.length} ${send.length === 1 ? "person" : "people"}`,
    details: {
      batchId,
      enrolments: send.map((f) => f.id),
      leftOut: { recent: names.length },
      at: now.toISOString(),
    },
  });
  // Behind many others, or past the day's limit, the reminder says how many are waiting and roughly when they will
  // have gone (decision 0063).
  const waiting = await queuedNote(
    db,
    { perDay: (await loadSettings(db)).emailLimit.perDay, sentToday: await sentToday(db) },
    send.length,
    now,
  );
  return {
    ok: true as const,
    batchId,
    message: `Reminder ${waiting ? "queued for" : "sent to"} ${send.length} ${send.length === 1 ? "person" : "people"}.${note ? ` ${note}` : ""}${waiting ? ` ${waiting}` : ""} It shows in the email log under your name.`,
  };
}

/** Names in a sentence: "Amy", "Amy and Ben", "Amy, Ben and Cat". */
const listWords = (names: readonly string[]) =>
  names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** "Email their group leads": each lead of these people's groups gets their group summary now. */
export async function emailLeads(db: Database, actor: Actor, userIds: string[], now = new Date()) {
  const ids = userIds.filter(Boolean);
  if (ids.length === 0) return { ok: false as const, message: "Tick at least one person." };
  const items = await groupSummaries(db, now, { userIds: ids });
  if (items.length === 0) {
    // Say plainly why nobody can be emailed, and what can be done: people in no group have no lead at all.
    const people = await db
      .select({
        id: user.id,
        name: user.name,
        grouped: sql<boolean>`exists (select 1 from ${groupMembers} m where m.user_id = ${user.id})`,
      })
      .from(user)
      .where(inArray(user.id, ids));
    const loose = people.filter((p) => !p.grouped).map((p) => p.name);
    if (loose.length === people.length)
      return {
        ok: false as const,
        // Nothing failed: there is nobody to email. Shown as information, not as an error.
        info: true as const,
        message: `${
          loose.length === 1
            ? `${loose[0]} is`
            : loose.length <= 3
              ? `${listWords(loose)} are`
              : "These people are"
        } not in a group, so there is no group lead to email. Remind them emails them directly; groups and their leads are set on People, under Groups.`,
      };
    return {
      ok: false as const,
      info: true as const,
      message:
        "None of their groups has a group lead or manager to email. Choose one on the group's page, or use Remind them to email the people directly.",
    };
  }
  const batchId = await queueEmails(
    db,
    actor.id,
    items.map((i) => ({ kind: "groupSummary", userId: i.userId, toEmail: i.email, data: i.data })),
  );
  await db.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: actor.kind,
    action: "email.leads",
    target: `${items.length} group ${items.length === 1 ? "lead" : "leads"}`,
    details: { batchId, about: ids.length },
  });
  return {
    ok: true as const,
    batchId,
    message: `Emailed ${items.length} group ${items.length === 1 ? "lead" : "leads"} their group's summary.`,
  };
}

// ---- Test emails ----

/** Sample details for previews and test emails. */
export function sampleValues(_key: EmailKey, site: string, baseURL: string): Record<string, string> {
  const base = baseURL.replace(/\/$/, "");
  return {
    name: "Sam Sample",
    firstName: "Sam",
    site,
    signInLink: `${base}/`,
    contact: `the people who run ${site}`,
    course: "Sample course",
    dueDate: "3 December 2026",
    progress: "40%",
    progressLine: "You have done 40% of it so far.",
    goLine: "Carry on where you left off:",
    courseLink: `${base}/learning`,
    exam: "Final exam",
    result: "passed, with 82%",
    topics: "Topic one: 4 of 5 right\nTopic two: 5 of 5 right",
    certificateNumber: "C-000123",
    certificateLink: `${base}/record`,
    expiryDate: "3 December 2026",
    groups: "Sample Group Ltd",
    overdueList: "Alex Example: Sample course, 5 days overdue",
    dueSoonList: "Jo Example: Sample course, due 12 December 2026",
    manageLink: `${base}/manage`,
    round: "1",
    reviewBy: "3 December 2026",
    note: "Please check the new module.",
    sender: "Ada Admin",
    reviewLink: `${base}/admin/reviews`,
    attentionList: "3 people are overdue on courses\n1 email failed to send",
    dashboardLink: `${base}/admin`,
    comment: "Agreed, @Sam Sample: the angle should be 75 degrees.",
    commentLink: `${base}/admin/reviews`,
    place: "Sample course, lesson 2",
    message: "The video in this lesson will not play.",
    requestLink: `${base}/help`,
    link: `${base}/`,
    minutes: "15",
    amount: "£45",
    lesson: "Lesson 2 of 7: Choosing the right equipment",
    finishDate: "22 December",
    time: "7am",
    after: "a week",
    questions: "3",
    followUpLink: `${base}/learning`,
    task: "Photo of your workstation set-up",
    evidenceLink: `${base}/admin/evidence`,
    taskLink: `${base}/learning`,
    session: "Fire warden practical",
    when: "Monday 1 February 2027 at 09:30 (UK time), for 60 minutes",
    where: "Training room 2",
  };
}

/** Queues a test of each email given, filled with sample details, to the administrator. */
export async function sendTests(
  db: Database,
  actor: Actor & { id: string },
  keys: readonly EmailKey[],
  site: { name: string; baseURL: string },
) {
  const [me] = await db.select({ email: user.email }).from(user).where(eq(user.id, actor.id)).limit(1);
  if (!me) return { ok: false as const, message: "Your account could not be found." };
  const list = keys.filter((k) => k !== "signIn");
  const items: QueueItem[] = list.map((k) => {
    const sample = sampleValues(k, site.name, site.baseURL);
    const allowed = emailInfo[k].placeholders.filter((p) => !["name", "firstName", "site"].includes(p));
    return {
      kind: k,
      userId: actor.id,
      toEmail: me.email,
      ref: `test:${crypto.randomUUID()}`,
      data: { test: true, ...Object.fromEntries(allowed.map((p) => [p, sample[p] ?? ""])) },
    };
  });
  const batchId = await queueEmails(db, actor.id, items);
  return {
    ok: true as const,
    batchId,
    message:
      list.length === 1
        ? `A test has been sent to ${me.email}.`
        : `${list.length} test emails have been sent to ${me.email}.`,
  };
}

// ---- Each person's choices ----

/** How each email reads in "You always get ..." when people cannot turn it off. */
const ALWAYS: Record<EmailKey, string> = {
  enrolled: "an email when you are enrolled on a course",
  dueSoon: "a reminder before a course is due",
  overdue: "reminders when a course is overdue",
  stalled: "a nudge when you have not made progress on a course for a while",
  lessonReminder: "the lesson reminders you asked for when you planned a course",
  followUp: "follow-up questions after you finish a course",
  evidenceHandedIn: "an email when a learner hands in evidence for you to mark",
  evidenceMarked: "an email when your evidence for a course has been marked",
  sessionReminder: "a reminder before a live session you booked",
  attendanceMarked: "an email when your attendance at a live session has been marked",
  examResult: "your exam results",
  certificate: "your certificates",
  certificateExpiring: "a reminder before a certificate expires",
  groupSummary: "a weekly summary of your groups",
  reviewRequest: "requests to review a course",
  reviewChanges: "an email when changes are asked for to a course you sent for review",
  reviewApproved: "an email when a course you sent for review is approved",
  reviewReminder: "reminders about a course waiting for your review",
  reviewWithdrawn: "an email when your review of a course is no longer needed",
  reviewQuestions: "questions from the designer about your review comments",
  reviewVerdict: "an email when a reviewer finishes with a course you sent for review",
  reviewSignoff: "an email when a course is ready for your final sign-off",
  mention: "an email when someone mentions you in a review",
  helpRequest: "an email when someone asks for help",
  helpReply: "replies to your help requests",
  adminSummary: "a weekly summary of what needs your attention",
  signIn: "sign-in links",
  courseBought: "a confirmation when you buy a course",
  accessEnded: "an email when a refund ends your access to a course",
  accessEndedDispute:
    "an email when a payment reversed by your bank or card provider ends your access to a course",
  paymentFailed: "an email when a payment for a course doesn't go through",
};

/** The emails a person may turn off, as the site is set now, and which they have turned off. */
export async function preferencesFor(
  db: Database,
  person: { id: string; role: string | null },
  siteName?: string,
) {
  const settings = await loadSettings(db, siteName);
  const s = settings.notifications;
  const permissions = userTypeOf(person.role, settings.userTypes.custom as CustomType[]).permissions;
  const leads =
    (
      await rows<{ n: number }>(
        db,
        sql`select (select count(*) from groups where lead_user_id = ${person.id})
              + (select count(*) from group_managers where user_id = ${person.id}) as n`,
      )
    )[0]?.n ?? 0;
  const applies = (k: EmailKey) =>
    k === "groupSummary"
      ? Number(leads) > 0
      : k === "adminSummary"
        ? permissions.includes("people.manage")
        : k.startsWith("review") || k === "mention" || k === "evidenceHandedIn"
          ? permissions.includes("courses.review") || permissions.includes("courses.manage")
          : k === "helpRequest"
            ? settings.help.requestsOn && (permissions.includes("people.manage") || Number(leads) > 0)
            : k === "helpReply"
              ? settings.help.requestsOn
              : k !== "signIn" && !alwaysSent(k);
  const [row] = await db
    .select({ off: emailPreferences.off })
    .from(emailPreferences)
    .where(eq(emailPreferences.userId, person.id))
    .limit(1);
  const off = new Set(row?.off ?? []);
  const choices = emailKeys
    .filter((k) => k !== "signIn" && applies(k) && s[k].on && s[k].optOut)
    .map((k) => ({ key: k, label: emailInfo[k].label, about: whenText(k, s), on: !off.has(k) }));
  const always = [
    "sign-in links",
    "welcome emails",
    ...emailKeys.filter((k) => k !== "signIn" && applies(k) && s[k].on && !s[k].optOut).map((k) => ALWAYS[k]),
  ];
  return { choices, always };
}

export async function savePreferences(
  db: Database,
  person: { id: string; role: string | null },
  wanted: Set<string>,
  siteName?: string,
) {
  const { choices } = await preferencesFor(db, person, siteName);
  const [row] = await db
    .select({ off: emailPreferences.off })
    .from(emailPreferences)
    .where(eq(emailPreferences.userId, person.id))
    .limit(1);
  // Keep choices about emails not offered now (switched off for everyone, say), so they come back as they were.
  const offered = new Set(choices.map((c) => c.key));
  const off = [
    ...(row?.off ?? []).filter((k) => !offered.has(k as EmailKey)),
    ...choices.filter((c) => !wanted.has(c.key)).map((c) => c.key),
  ];
  await db
    .insert(emailPreferences)
    .values({ userId: person.id, off, updatedAt: new Date() })
    .onConflictDoUpdate({ target: emailPreferences.userId, set: { off, updatedAt: new Date() } });
  return { ok: true as const, message: "Your email choices are saved." };
}

/** When an email is sent, in words, with the site's own timings. */
export function whenText(k: EmailKey, n: Notifications): string {
  const plural = (x: number, one: string) => `${x} ${x === 1 ? one : `${one}s`}`;
  switch (k) {
    case "enrolled":
      return "When someone enrols you on a course";
    case "dueSoon":
      return `${plural(n.dueSoon.days, "day")} before a course is due`;
    case "overdue":
      return n.overdue.times === 1
        ? "Once a due date has passed"
        : `Once a due date has passed, then every ${plural(n.overdue.every, "day")}, up to ${n.overdue.times} times`;
    case "stalled":
      return `After ${plural(n.stalled.days, "day")} with no progress on a course, up to ${plural(n.stalled.times, "time")}`;
    case "lessonReminder":
      return "On working days at the time you chose when you planned a course, until you finish";
    case "followUp":
      return "About a week and a month after you finish a course, and later for what is easily forgotten";
    case "evidenceHandedIn":
      return "When a learner hands in evidence for an evidence task";
    case "evidenceMarked":
      return "When your evidence is accepted, or more is asked for";
    case "sessionReminder":
      return `${plural(n.sessionReminder.days, "day")} before a live session you booked`;
    case "attendanceMarked":
      return "When the organiser marks whether you attended a live session";
    case "examResult":
      return "When an exam is marked";
    case "certificate":
      return "When a course is completed";
    case "certificateExpiring":
      return `${plural(n.certificateExpiring.days, "day")} before it expires`;
    case "groupSummary":
      return `Mondays at ${clock(n.groupSummary.hour)}, only if someone is due`;
    case "reviewRequest":
      return "When a course is sent for review";
    case "reviewChanges":
      return "When every reviewer has decided and changes were asked for";
    case "reviewApproved":
      return "When every reviewer has approved a course";
    case "reviewReminder":
      return "When the designer presses Remind";
    case "reviewWithdrawn":
      return "When the designer withdraws or replaces a reviewer";
    case "reviewQuestions":
      return "When the designer sends their questions about your comments";
    case "reviewVerdict":
      return "When each reviewer, or the final approver, finishes";
    case "reviewSignoff":
      return "When every reviewer has approved a course you are the final approver for";
    case "mention":
      return "When someone mentions you in a review comment";
    case "helpRequest":
      return "When someone asks for help and you answer help requests";
    case "helpReply":
      return "When someone replies to your help request";
    case "adminSummary":
      return `Mondays at ${clock(n.adminSummary.hour)}, only if something needs attention`;
    case "courseBought":
      return "When Stripe confirms a payment for a course";
    case "accessEnded":
      return "When a full refund ends access";
    case "accessEndedDispute":
      return "When a dispute the organisation lost ends access";
    case "paymentFailed":
      return "When a payment that takes time to clear fails";
    default:
      return "When someone asks to sign in";
  }
}

export { longDate };
