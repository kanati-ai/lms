import { and, eq, gte, inArray, isNotNull, lt, type SQL, sql } from "drizzle-orm";
import type { CourseIconData } from "~/config/course-icon";
import { channelsOf } from "~/config/help";
import { updateNowFor } from "~/config/kanati-update";
import { isSettingKey, sectionLabels } from "~/config/model";
import { type LogKind, logLabels } from "~/config/notifications";
import type { Permission } from "~/config/permissions";
import { listChanges, loadSettings } from "~/config/store.server";
import { user } from "~/db/auth-schema";
import { examAttempts } from "~/db/schema";
import {
  type IntegrationAttention,
  integrationsAttention,
  integrationsPanels,
} from "~/integrations/registry.server";
import { RANGE_WORDS, type Range, rangeBefore, rangeStart } from "~/lib/dashboard-time";
import { builtAddons } from "~/server/addons/built.server";
import { publishedCheck, withdrawnOnSite } from "~/server/addons/published.server";
import type { Database } from "~/server/db";
import { signedInNow } from "~/server/devices.server";
import { canAnswerAny } from "~/server/help-access.server";
import { requestsToAnswer } from "~/server/help-requests.server";
import { inParts } from "~/server/in-parts";
import { compareNames } from "~/server/people-store.server";
import { currentVersion, openRequests, privacyPublished } from "~/server/policies.server";
import { REMIND_GAP_HOURS } from "~/server/reminders.server";
import { examChoices } from "~/server/reports.server";
import { secretDue } from "~/server/secret-age.server";
import { baseVersion, lastCheck, newerThan } from "~/server/updates.server";

/** The figures behind the administration dashboard (docs/features/dashboard.md). */

const DAY = 86_400_000;
const LONDON = "Europe/London";

async function rows<T>(db: Database, query: SQL): Promise<T[]> {
  return (await db.execute(query)).rows as T[];
}
const num = (v: unknown) => Number(v ?? 0);
const share = (n: number, of: number) => (of ? Math.round((n / of) * 100) : null);
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

export type Tone = "red" | "amber" | "blue";
export type Overdue = {
  enrolmentId: string;
  courseId: string;
  userId: string;
  name: string;
  course: string;
  groups: string;
  days: number;
  /** Overdue emails sent about this enrolment, and whether the latest failed. */
  reminded: number;
  emailFailed: boolean;
};
export type Attention =
  | ({ key: "integration" } & IntegrationAttention)
  | {
      key: "overdue";
      tone: Tone;
      /** People overdue; `places` is their overdue course places, in `courses` different courses. */
      count: number;
      places: number;
      courses: number;
      items: Overdue[];
      canMove: boolean;
    }
  | {
      key: "flagged";
      tone: Tone;
      count: number;
      items: { attemptId: string; userId: string; name: string; course: string; at: string }[];
    }
  | { key: "deletion"; tone: Tone; count: number; items: { userId: string; name: string; at: string }[] }
  | {
      key: "certificates";
      tone: Tone;
      count: number;
      items: { userId: string; name: string; course: string; at: string }[];
    }
  | {
      key: "reviews";
      tone: Tone;
      count: number;
      /** `icon` is the course's own icon, if it has one: its colour marks the row. */
      items: { courseId: string; course: string; round: number; at: string; icon: CourseIconData | null }[];
    }
  | {
      key: "changes";
      tone: Tone;
      count: number;
      /** Courses sent back with changes asked for: the round, when it closed and the comments still open. */
      items: { courseId: string; course: string; round: number; at: string; open: number }[];
    }
  | {
      key: "approved";
      tone: Tone;
      count: number;
      /** Courses every reviewer approved, waiting to be published: the round and when it closed. */
      items: { courseId: string; course: string; round: number; at: string }[];
    }
  | {
      key: "emails";
      tone: Tone;
      count: number;
      items: { id: string; to: string; kind: string; error: string }[];
    }
  | {
      key: "update";
      tone: Tone;
      /** How many released versions are newer than the one the site runs. */
      count: number;
      urgent: boolean;
      running: string;
      /** Installed with Kanati's hosted installer, which also updates it; otherwise from a copy on a computer. */
      hosted: boolean;
      /** Update now: Kanati's update page for this site (rule L13); none on a site installed by hand. */
      link?: string;
      items: { version: string; date: string; urgent: boolean; notes: string[] }[];
    }
  | {
      key: "withdrawn";
      tone: Tone;
      /** Add-ons and skins on this site that Kanati has withdrawn from its published list. */
      count: number;
      items: {
        id: string;
        name: string;
        kind: "add-on" | "skin";
        date: string;
        reason: string;
        /** Switched on, for an add-on; the skin the site uses, for a skin. */
        inUse: boolean;
      }[];
    };

/** People overdue on a course with a due date: enrolments still under way whose due date has passed. */
export async function overdueEnrolments(db: Database, now: Date, groupId?: string, limit = 500) {
  const r = await rows<{
    enrolment_id: string;
    course_id: string;
    user_id: string;
    name: string;
    course: string;
    groups: string | null;
    due_at: Date;
    reminded: number;
    last_status: string | null;
  }>(
    db,
    sql`select e.id as enrolment_id, e.course_id, e.user_id, u.name, c.title as course, e.due_at,
          (select string_agg(g.name, ', ' order by g.name) from group_members m join groups g on g.id = m.group_id
            where m.user_id = e.user_id) as groups,
          r.reminded, r.last_status
        from enrolments e join "user" u on u.id = e.user_id join courses c on c.id = e.course_id
        cross join lateral (
          select count(*) filter (where x.status = 'sent')::int as reminded,
            (array_agg(x.status order by x.created_at desc))[1] as last_status
          from email_sends x where x.user_id = e.user_id and x.kind = 'overdue'
            and x.data->>'enrolmentId' = e.id::text
        ) r
        where e.status = 'active' and e.due_at < ${now} and c.is_template = false
          and coalesce(u.banned, false) = false
          ${groupId ? sql`and exists (select 1 from group_members m where m.user_id = e.user_id and m.group_id = ${groupId}::uuid)` : sql``}
        order by e.due_at asc, e.id limit ${Math.max(limit, 5000)}`,
  );
  // Soonest first, then in name order: names are stored encrypted, so that part is done here (decision 0059).
  r.sort(
    (a, b) => new Date(a.due_at).getTime() - new Date(b.due_at).getTime() || compareNames(a.name, b.name),
  );
  r.splice(limit);
  return r.map(
    (x): Overdue => ({
      enrolmentId: x.enrolment_id,
      courseId: x.course_id,
      userId: x.user_id,
      name: x.name,
      course: x.course,
      groups: x.groups ?? "",
      days: Math.max(1, Math.floor((now.getTime() - new Date(x.due_at).getTime()) / DAY)),
      reminded: num(x.reminded),
      emailFailed: x.last_status === "failed",
    }),
  );
}

/** What needs a person's attention, given what they may do. Also used for the weekly admin summary. */
export async function attentionFor(
  db: Database,
  me: string,
  can: (p: Permission) => boolean,
  now: Date,
  options: {
    appVersion?: string;
    hosted?: boolean;
    /** The site's own address, for Update now's link (rule L13). */
    baseURL?: string;
    integrations?: boolean;
    /** False where the hosting has add-ons and skins off (decision 64): nothing about them is shown. */
    addons?: boolean;
  } = {},
) {
  const out: Attention[] = [];
  // Rows from the Integrations package (decision 42), first: a payment that needs the organisation is urgent.
  for (const row of await integrationsAttention(Boolean(options.integrations), db, can, now))
    out.push({ key: "integration", ...row });
  // No privacy notice: learners cannot use the site until one is published (ASVS 8.3.3), so it comes first.
  if (can("settings.manage") && !(await privacyPublished(db)))
    out.push({
      key: "integration",
      id: "privacy.missing",
      tone: "red",
      count: 1,
      one: "privacy notice to publish before learners can use the site",
      many: "privacy notices to publish before learners can use the site",
      detail:
        "Learners see a page saying the site is not open yet until a privacy notice is published. Use the standard notice in one step, or write your own.",
      go: "Publish a privacy notice",
      href: "/admin/terms?edit=privacy",
    });
  // The site's secret is a year old: the people who look after the site are reminded to change it (key policy).
  if (can("settings.manage")) {
    const since = await secretDue(db, now);
    if (since)
      out.push({
        key: "integration",
        id: "secret.due",
        tone: "blue",
        count: 1,
        one: "site secret a year old, due to be changed",
        many: "site secrets a year old, due to be changed",
        detail: `The secret everything the site keeps encrypted depends on has been in use since ${since.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" })}. Whoever looks after the hosting changes it once a year.`,
        go: "How to change it",
        href: "/guides/ADM-SEC-EX-02",
      });
  }
  // A newer version of Kanati LMS, for people who look after the site's settings (decision 27).
  if (can("settings.manage") && options.appVersion) {
    const found = await lastCheck(db);
    const { versions, urgent } = newerThan(options.appVersion, found?.releases ?? []);
    if (versions.length)
      out.push({
        key: "update",
        tone: urgent ? "red" : "blue",
        count: versions.length,
        urgent,
        running: baseVersion(options.appVersion) ?? options.appVersion,
        hosted: Boolean(options.hosted),
        link: updateNowFor({
          looksAfterSettings: true,
          hosted: Boolean(options.hosted),
          baseURL: options.baseURL,
        }),
        items: versions
          .slice(0, 5)
          .map((r) => ({ version: r.version, date: r.date, urgent: r.urgent, notes: r.notes.slice(0, 4) })),
      });
  }
  // An add-on or skin on this site that has been withdrawn from the published list (decision 28), while the hosting
  // has add-ons and skins on (decision 64).
  if (can("settings.manage") && options.addons !== false) {
    const found = await publishedCheck(db);
    if (found?.list?.withdrawn.length) {
      const settings = await loadSettings(db);
      const items = withdrawnOnSite(found.list, {
        addons: builtAddons().map((a) => ({
          id: a.description.id,
          on: settings.addons.on.includes(a.description.id),
        })),
        skins: settings.skin.custom.map((c) => ({ id: c.id, chosen: settings.skin.chosen === c.id })),
      });
      if (items.length)
        out.push({
          key: "withdrawn",
          tone: items.some((i) => i.inUse) ? "red" : "amber",
          count: items.length,
          items: items.map(({ id, name, kind, date, reason, inUse }) => ({
            id,
            name,
            kind,
            date,
            reason,
            inUse,
          })),
        });
    }
  }
  if (can("people.manage") || can("reports.view")) {
    const items = await overdueEnrolments(db, now);
    const people = new Set(items.map((i) => i.userId)).size;
    if (people)
      out.push({
        key: "overdue",
        tone: "red",
        count: people,
        places: items.length,
        courses: new Set(items.map((i) => i.courseId)).size,
        items: items.slice(0, 12),
        canMove: can("people.manage"),
      });
  }
  if (can("reports.view")) {
    const items = await rows<{ attempt_id: string; user_id: string; name: string; course: string; at: Date }>(
      db,
      sql`select f.attempt_id, f.user_id, u.name, c.title as course, f.created_at as at
          from exam_integrity_flags f join "user" u on u.id = f.user_id join courses c on c.id = f.course_id
          where f.status = 'review' order by f.created_at desc limit 50`,
    );
    if (items.length)
      out.push({
        key: "flagged",
        tone: "red",
        count: items.length,
        items: items.slice(0, 8).map((x) => ({
          attemptId: x.attempt_id,
          userId: x.user_id,
          name: x.name,
          course: x.course,
          at: new Date(x.at).toISOString(),
        })),
      });
  }
  if (can("people.manage")) {
    const items = await openRequests(db);
    if (items.length)
      out.push({
        key: "deletion",
        tone: "amber",
        count: items.length,
        items: items.slice(0, 8).map((x) => ({ userId: x.userId, name: x.name, at: x.requestedAt })),
      });
  }
  if (can("people.manage") || can("reports.view")) {
    const items = await rows<{ user_id: string; name: string; course: string; at: Date }>(
      db,
      sql`select c.user_id, c.learner_name as name, c.course_title as course, c.expires_at as at
          from certificates c join "user" u on u.id = c.user_id
          where c.expires_at > ${now} and c.expires_at < ${new Date(now.getTime() + 30 * DAY)}
            and coalesce(u.banned, false) = false and c.withdrawn_at is null
            and not exists (select 1 from certificates n where n.user_id = c.user_id
              and n.course_id is not distinct from c.course_id and n.issued_at > c.issued_at)
          order by c.expires_at asc limit 200`,
    );
    if (items.length)
      out.push({
        key: "certificates",
        tone: "amber",
        count: items.length,
        items: items.slice(0, 8).map((x) => ({
          userId: x.user_id,
          name: x.name,
          course: x.course,
          at: new Date(x.at).toISOString(),
        })),
      });
  }
  if (can("courses.review")) {
    const items = await rows<{
      course_id: string;
      course: string;
      round: number;
      at: Date;
      icon: CourseIconData | null;
    }>(
      db,
      sql`select r.course_id, c.title as course, r.number as round, r.due_at as at,
            c.draft->'details'->'icon' as icon
          from review_rounds r join review_reviewers v on v.round_id = r.id join courses c on c.id = r.course_id
          where r.closed_at is null and v.user_id = ${me} and v.decision is null
          order by r.due_at asc limit 50`,
    );
    if (items.length)
      out.push({
        key: "reviews",
        tone: "blue",
        count: items.length,
        items: items.slice(0, 8).map((x) => ({
          courseId: x.course_id,
          course: x.course,
          round: num(x.round),
          at: new Date(x.at).toISOString(),
          icon: x.icon && typeof x.icon === "object" && "art" in x.icon ? x.icon : null,
        })),
      });
  }
  // Courses this person sent for review that came back with changes asked for, while they are still a draft and
  // not yet sent again (docs/features/course-reviews.md, "Reviewing").
  if (can("courses.manage")) {
    const items = await rows<{ course_id: string; course: string; round: number; at: Date; open: number }>(
      db,
      sql`select r.course_id, c.title as course, r.number as round, r.closed_at as at,
            (select count(*) from review_comments m where m.course_id = r.course_id and m.parent_id is null
               and m.resolved_at is null)::int as open
          from review_rounds r join courses c on c.id = r.course_id
          where r.outcome = 'changes' and r.sent_by = ${me} and c.state = 'draft'
            and r.number = (select max(x.number) from review_rounds x where x.course_id = r.course_id)
          order by r.closed_at desc limit 50`,
    );
    if (items.length)
      out.push({
        key: "changes",
        tone: "amber",
        count: items.length,
        items: items.slice(0, 8).map((x) => ({
          courseId: x.course_id,
          course: x.course,
          round: num(x.round),
          at: new Date(x.at).toISOString(),
          open: num(x.open),
        })),
      });
    // And those every reviewer approved, while they wait to be published.
    const approved = await rows<{ course_id: string; course: string; round: number; at: Date }>(
      db,
      sql`select r.course_id, c.title as course, r.number as round, r.closed_at as at
          from review_rounds r join courses c on c.id = r.course_id
          where r.outcome = 'approved' and r.sent_by = ${me} and c.state = 'approved'
            and r.number = (select max(x.number) from review_rounds x where x.course_id = r.course_id)
          order by r.closed_at desc limit 50`,
    );
    if (approved.length)
      out.push({
        key: "approved",
        tone: "blue",
        count: approved.length,
        items: approved.slice(0, 8).map((x) => ({
          courseId: x.course_id,
          course: x.course,
          round: num(x.round),
          at: new Date(x.at).toISOString(),
        })),
      });
  }
  if (can("people.manage")) {
    const items = await rows<{ id: string; to_email: string; kind: string; last_error: string | null }>(
      db,
      sql`select id, to_email, kind, last_error from email_sends where status = 'failed'
          order by created_at desc limit 200`,
    );
    if (items.length)
      out.push({
        key: "emails",
        tone: "blue",
        count: items.length,
        items: items.slice(0, 8).map((x) => ({
          id: x.id,
          to: x.to_email,
          kind: logLabels[x.kind as LogKind] ?? x.kind,
          error: x.last_error ?? "",
        })),
      });
  }
  return out;
}

/** People active (signed in or learning) between two times. */
async function activeBetween(db: Database, from: Date, to: Date) {
  const [r] = await rows<{ n: number }>(
    db,
    // Those who learnt, and those who only signed in: counted apart, as putting the two lists together sorted
    // every person's every day on a large site.
    sql`select (
          (select count(distinct user_id) from learning_time
            where day >= ${isoDay(from)} and day < ${isoDay(to)}
              and user_id not in (select id from "user" where banned))
          + (select count(distinct s.user_id) from sign_in_events s
            where s.kind = 'signed-in' and s.at >= ${from} and s.at < ${to}
              and s.user_id not in (select id from "user" where banned)
              and not exists (select 1 from learning_time t where t.user_id = s.user_id
                and t.day >= ${isoDay(from)} and t.day < ${isoDay(to)}))
        )::int as n`,
  );
  return num(r?.n);
}

/** People with a due date on any course, and how many are overdue, as things stood at a moment. */
async function onTrackAt(db: Database, at: Date) {
  const [r] = await rows<{ people: number; overdue: number; soon: number }>(
    db,
    sql`select count(distinct e.user_id)::int as people,
          count(distinct e.user_id) filter (where e.due_at < ${at} and (e.completed_at is null or e.completed_at > ${at}))::int as overdue,
          count(distinct e.user_id) filter (where e.due_at >= ${at} and e.due_at < ${new Date(at.getTime() + 7 * DAY)}
            and (e.completed_at is null or e.completed_at > ${at}))::int as soon
        from enrolments e join "user" u on u.id = e.user_id join courses c on c.id = e.course_id
        where e.due_at is not null and e.status in ('active', 'completed') and e.enrolled_at <= ${at}
          and c.is_template = false and coalesce(u.banned, false) = false`,
  );
  return { people: num(r?.people), overdue: num(r?.overdue), soon: num(r?.soon) };
}

async function glance(db: Database, now: Date) {
  const d30 = new Date(now.getTime() - 30 * DAY);
  const d60 = new Date(now.getTime() - 60 * DAY);
  const d7 = new Date(now.getTime() - 7 * DAY);
  const tomorrow = new Date(now.getTime() + DAY);
  const first = async (from: Date, to: Date) => {
    // Passes are stored encrypted, so they are counted here (decision 0059).
    const found = await db
      .select({ passed: examAttempts.passed })
      .from(examAttempts)
      .where(
        and(
          eq(examAttempts.number, 1),
          gte(examAttempts.submittedAt, from),
          lt(examAttempts.submittedAt, to),
        ),
      );
    return { n: found.length, passed: found.filter((a) => a.passed).length };
  };
  const hours = async (from: Date, to: Date) => {
    const [r] = await rows<{ s: number }>(
      db,
      sql`select coalesce(sum(seconds), 0)::bigint as s from learning_time where day >= ${isoDay(from)} and day < ${isoDay(to)}`,
    );
    return num(r?.s) / 3600;
  };
  // Each figure is looked up at the same time: each is a count over the whole site, and one after another they took
  // seconds on a large site.
  const [
    [people],
    active,
    activeBefore,
    activeWeek,
    track,
    trackBefore,
    exams,
    examsBefore,
    choices,
    firstTries,
    completions,
    h,
    hBefore,
    byCourseHours,
  ] = await Promise.all([
    rows<{ n: number }>(db, sql`select count(*)::int as n from "user" where coalesce(banned, false) = false`),
    activeBetween(db, d30, tomorrow),
    activeBetween(db, d60, d30),
    activeBetween(db, d7, tomorrow),
    onTrackAt(db, now),
    onTrackAt(db, d30),
    first(d30, now),
    first(d60, d30),
    examChoices(db),
    db
      .select({ course_id: examAttempts.courseId, item_id: examAttempts.itemId, passed: examAttempts.passed })
      .from(examAttempts)
      .where(
        and(
          eq(examAttempts.number, 1),
          gte(examAttempts.submittedAt, d30),
          lt(examAttempts.submittedAt, now),
        ),
      ),
    rows<{ at: Date; course: string }>(
      db,
      sql`select e.completed_at as at, c.title as course from enrolments e join courses c on c.id = e.course_id
          where e.completed_at >= ${d60} and e.completed_at < ${now}`,
    ),
    hours(d30, tomorrow),
    hours(d60, d30),
    rows<{ course: string; s: number }>(
      db,
      sql`select c.title as course, sum(t.seconds)::bigint as s from learning_time t join courses c on c.id = t.course_id
          where t.day >= ${isoDay(d30)} group by c.title order by sum(t.seconds) desc limit 5`,
    ),
  ]);
  const labels = new Map(choices.map((c) => [c.value, c.label]));
  const perExam = new Map<string, { course_id: string; item_id: string; n: number; passed: number }>();
  for (const a of firstTries) {
    const k = `${a.course_id}:${a.item_id}`;
    const x = perExam.get(k) ?? { course_id: a.course_id, item_id: a.item_id, n: 0, passed: 0 };
    x.n++;
    if (a.passed) x.passed++;
    perExam.set(k, x);
  }
  const byExam = [...perExam.values()]
    .sort((a, b) => b.n - a.n)
    .slice(0, 5)
    .map((x) => ({
      label: labels.get(`${x.course_id}:${x.item_id}`) ?? "Exam",
      percent: share(num(x.passed), num(x.n)) ?? 0,
      people: num(x.n),
    }));
  const inWindow = completions.filter((c) => new Date(c.at) >= d30);
  const spark = Array.from(
    { length: 10 },
    (_, i) =>
      inWindow.filter((c) => {
        const t = new Date(c.at).getTime();
        return t >= d30.getTime() + i * 3 * DAY && t < d30.getTime() + (i + 1) * 3 * DAY;
      }).length,
  );
  const perCourse = new Map<string, number>();
  for (const c of inWindow) perCourse.set(c.course, (perCourse.get(c.course) ?? 0) + 1);
  const hoursByCourse = byCourseHours.map((x) => ({
    course: x.course,
    hours: Math.round((num(x.s) / 3600) * 10) / 10,
  }));

  return {
    active: { n: active, of: num(people?.n), before: activeBefore, week: activeWeek },
    onTrack: {
      percent: track.people ? 100 - (share(track.overdue, track.people) ?? 0) : null,
      before: trackBefore.people ? 100 - (share(trackBefore.overdue, trackBefore.people) ?? 0) : null,
      people: track.people,
      overdue: track.overdue,
      soon: track.soon,
    },
    exams: {
      percent: share(exams.passed, exams.n),
      before: share(examsBefore.passed, examsBefore.n),
      n: exams.n,
      byExam,
    },
    completed: {
      n: inWindow.length,
      before: completions.length - inWindow.length,
      spark,
      byCourse: [...perCourse.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([course, n]) => ({ course, n })),
    },
    hours: {
      n: Math.round(h),
      before: Math.round(hBefore),
      perLearner: active ? Math.round((h / active) * 10) / 10 : 0,
      byCourse: hoursByCourse,
    },
  };
}

/** The four groups lowest on track, with their overdue people. */
async function groupsBehind(db: Database, now: Date) {
  const list = await rows<{ id: string; name: string; people: number; overdue: number }>(
    db,
    sql`select g.id, g.name, count(distinct e.user_id)::int as people,
          count(distinct e.user_id) filter (where e.status = 'active' and e.due_at < ${now})::int as overdue
        from groups g join group_members m on m.group_id = g.id
          join enrolments e on e.user_id = m.user_id and e.due_at is not null and e.status in ('active', 'completed')
          join courses c on c.id = e.course_id and c.is_template = false
          join "user" u on u.id = e.user_id and coalesce(u.banned, false) = false
        group by g.id, g.name`,
  );
  const ranked = list
    .map((g) => ({
      id: g.id,
      name: g.name,
      people: num(g.people),
      overdue: num(g.overdue),
      percent: 100 - (share(num(g.overdue), num(g.people)) ?? 0),
    }))
    .sort((a, b) => a.percent - b.percent || a.name.localeCompare(b.name))
    .slice(0, 4);
  return Promise.all(
    ranked.map(async (g) => ({ ...g, items: (await overdueEnrolments(db, now, g.id, 8)).slice(0, 8) })),
  );
}

/** A day in UK time, as "2026-11-20". */
const ukDay = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
/** The day a number of days after a day ("2026-11-30" and 1 give "2026-12-01"). */
const dayAfter = (day: string, days: number) => isoDay(new Date(Date.parse(`${day}T12:00:00Z`) + days * DAY));
/** The first moment of a UK day, for comparing with a time. */
const ukMidnight = (day: string) => sql`(${`${day} 00:00:00`}::timestamp at time zone 'Europe/London')`;

/**
 * People active (signed in or learning) on each day from `from` up to, not including, `to`: how many, and the
 * first twenty by name. Sign-ins are counted on their UK day; learning time on the day it was recorded under.
 */
async function activeByDay(db: Database, from: string, to: string, namesFrom = from) {
  // Learning time and sign-ins are each asked about on their own and joined here: putting them together in the
  // database sorted every person's every day, which took many seconds on a large site.
  const signIns = (a: string, b: string) =>
    sql`select distinct to_char(at at time zone 'Europe/London', 'YYYY-MM-DD') as day, user_id from sign_in_events
        where kind = 'signed-in' and at >= ${ukMidnight(a)} and at < ${ukMidnight(b)}`;
  const banned = sql`(select id from "user" where banned)`;
  // Names (the first 20 each day, in name order) only from `namesFrom`: a year's figures need counts, not every name.
  // When the names cover the whole range, the day's counts come from the same lists.
  const covered = namesFrom <= from;
  const nameStart = covered ? from : namesFrom;
  const [counted, learnt, signed] = await Promise.all([
    covered
      ? []
      : rows<{ day: string; n: number }>(
          db,
          sql`with lt as (select day, count(distinct user_id)::int as n from learning_time
                where day >= ${from} and day < ${to} and user_id not in ${banned} group by day),
              si as (select s.day, count(*)::int as n from (${signIns(from, to)}) s
                where s.user_id not in ${banned}
                  and not exists (select 1 from learning_time t where t.user_id = s.user_id and t.day = s.day)
                group by s.day)
              select coalesce(lt.day, si.day) as day, (coalesce(lt.n, 0) + coalesce(si.n, 0))::int as n
              from lt full join si on si.day = lt.day`,
        ),
    nameStart < to
      ? rows<{ user_id: string; days: string[] }>(
          db,
          sql`select user_id, array_agg(distinct day) as days from learning_time
              where day >= ${nameStart} and day < ${to} group by user_id`,
        )
      : [],
    nameStart < to
      ? rows<{ user_id: string; days: string[] }>(
          db,
          sql`select user_id, array_agg(day) as days from (${signIns(nameStart, to)}) s group by user_id`,
        )
      : [],
  ]);
  const daysOf = new Map<string, Set<string>>();
  for (const r of [...learnt, ...signed]) {
    let set = daysOf.get(r.user_id);
    if (!set) {
      set = new Set();
      daysOf.set(r.user_id, set);
    }
    for (const d of r.days) set.add(d);
  }
  // Names are stored encrypted (decision 0059), so each person active is read once and put in name order here.
  const people = await inParts([...daysOf.keys()], (part) =>
    db
      .select({ id: user.id, name: user.name })
      .from(user)
      .where(and(inArray(user.id, part), sql`coalesce(${user.banned}, false) = false`)),
  );
  people.sort((a, b) => compareNames(a.name, b.name) || a.id.localeCompare(b.id));
  const names: { day: string; user_id: string; name: string }[] = [];
  const taken = new Map<string, number>();
  for (const p of people)
    for (const day of daysOf.get(p.id) ?? []) {
      const k = (taken.get(day) ?? 0) + 1;
      taken.set(day, k);
      if (k <= 20) names.push({ day, user_id: p.id, name: p.name });
    }
  const counts = covered ? [...taken].map(([day, n]) => ({ day, n })) : counted;
  const n = new Map(counts.map((c) => [c.day, num(c.n)]));
  return (day: string) => ({
    n: n.get(day) ?? 0,
    people: names.filter((x) => x.day === day).map((x) => ({ userId: x.user_id, name: x.name })),
  });
}

/** How many days ahead of today the dashboard's time line runs, for the deadlines coming up. */
const AHEAD_DAYS = 28;
/** The calendar weeks (Monday to Sunday) in the picture of who is learning, ending this week. */
const LEARNING_WEEKS = 5;

/**
 * The site in time (docs/features/dashboard.md): a figure for each day of the range chosen up to today (this week,
 * month, quarter or year: people active, courses finished so far in it, and hours spent learning), the same figures
 * for the range before up to the same point, the deadlines coming up in the next four weeks and the day the first of
 * the people now overdue became so, all on one time line; and who was active each day for five calendar weeks. Days
 * are UK days.
 */
async function siteInTime(db: Database, now: Date, range: Range = "month") {
  const today = ukDay(now);
  const first = `${today.slice(0, 8)}01`;
  const start = rangeStart(today, range);
  const before = rangeBefore(today, range);
  const last = dayAfter(today, AHEAD_DAYS);
  const dayOfWeek = new Date(`${today}T12:00:00Z`).getUTCDay();
  const monday = dayAfter(today, -(((dayOfWeek + 6) % 7) + (LEARNING_WEEKS - 1) * 7));
  // The line of hours in the "Time spent learning" tile covers the last 30 days; this month's hours are always
  // counted, for the figure the tiles use.
  const from = [start, first, monday, dayAfter(today, -29)].sort()[0] as string;
  // The figures are looked up at the same time. Names are needed for the five weeks of who was active only.
  const [activeOn, activeThen, secondsRows, finishedRows, [was]] = await Promise.all([
    activeByDay(db, from, dayAfter(today, 1), monday),
    activeByDay(db, before.same, dayAfter(before.same, 1), today),
    rows<{ day: string; s: number }>(
      db,
      sql`select day, sum(seconds)::bigint as s from learning_time
          where day >= ${from} and day <= ${today} group by day`,
    ),
    rows<{ day: string; n: number }>(
      db,
      sql`select to_char(e.completed_at at time zone ${LONDON}, 'YYYY-MM-DD') as day, count(*)::int as n
          from enrolments e
          where e.completed_at >= ${ukMidnight(start)} and e.completed_at < ${now}
          group by 1`,
    ),
    // The range before, up to the same point: courses finished from its first moment for as long as this range has
    // run (never past its end), and the hours on its days up to the same day.
    rows<{ finished: number; seconds: number }>(
      db,
      sql`select
            (select count(*)::int from enrolments e
              where e.completed_at >= ${ukMidnight(before.from)}
                and e.completed_at < least(${ukMidnight(before.from)} + (${now}::timestamptz - ${ukMidnight(start)}),
                  ${ukMidnight(start)})) as finished,
            (select coalesce(sum(seconds), 0)::bigint from learning_time
              where day >= ${before.from} and day <= ${before.same}) as seconds`,
    ),
  ]);
  const activeBefore = activeThen(before.same).n;
  const seconds = new Map(secondsRows.map((x) => [x.day, num(x.s)]));
  const hoursOn = (day: string) => Math.round(((seconds.get(day) ?? 0) / 3600) * 10) / 10;
  const finishedOn = new Map(finishedRows.map((x) => [x.day, num(x.n)]));
  let soFar = 0;
  const days: { day: string; active: number; finished: number; hours: number }[] = [];
  for (let day = start; day <= today; day = dayAfter(day, 1)) {
    soFar += finishedOn.get(day) ?? 0;
    days.push({ day, active: activeOn(day).n, finished: soFar, hours: hoursOn(day) });
  }
  const sumHours = (from: string, to: string) =>
    Math.round(
      ([...seconds].filter(([day]) => day >= from && day <= to).reduce((sum, [, s]) => sum + s, 0) / 3600) *
        10,
    ) / 10;

  // Deadlines coming up: the people still to finish each course by each day, soonest first, each saying whether
  // they were reminded about the course recently (by hand or automatically), as "Remind" leaves those people out.
  const since = new Date(now.getTime() - REMIND_GAP_HOURS * 3_600_000);
  const due = sql`(
      select e.id as enrolment_id, e.course_id, e.user_id, u.name, e.started_at is not null as started,
        to_char(e.due_at at time zone ${LONDON}, 'YYYY-MM-DD') as day,
        exists (select 1 from email_sends x where x.user_id = e.user_id and x.kind in ('dueSoon', 'overdue')
          and x.data->>'enrolmentId' = e.id::text and x.status in ('queued', 'sent')
          and x.created_at > ${since}) as reminded
      from enrolments e join "user" u on u.id = e.user_id join courses c on c.id = e.course_id
      where e.status = 'active' and e.completed_at is null and e.due_at >= ${now}
        and e.due_at < ${ukMidnight(dayAfter(last, 1))}
        and c.is_template = false and coalesce(u.banned, false) = false
    ) d`;
  const groups = await rows<{
    course_id: string;
    title: string;
    icon: CourseIconData | null;
    day: string;
    people: number;
    started: number;
    fresh: number;
    fresh_waiting: number;
  }>(
    db,
    sql`select d.course_id, c.title, d.day, count(*)::int as people,
          count(*) filter (where d.started)::int as started,
          count(*) filter (where not d.reminded)::int as fresh,
          count(*) filter (where not d.reminded and not d.started)::int as fresh_waiting,
          (select v.content->'details'->'icon' from course_versions v
            where v.course_id = c.id and v.version = c.published_version) as icon
        from ${due} join courses c on c.id = d.course_id
        group by d.course_id, c.id, c.title, d.day order by d.day, c.title limit 12`,
  );
  // The first few who have not started and the first few part-way through.
  const waiting = groups.length
    ? await rows<{
        course_id: string;
        day: string;
        user_id: string;
        name: string;
        started: boolean;
        reminded: boolean;
      }>(
        db,
        sql`select course_id, day, user_id, name, started, reminded from ${due}
            where (d.course_id::text || '/' || d.day) in (${sql.join(
              groups.map((g) => sql`${`${g.course_id}/${g.day}`}`),
              sql`, `,
            )})`,
      )
    : [];
  // The first eight of each in name order, chosen here as names are stored encrypted (decision 0059).
  waiting.sort((a, b) => compareNames(a.name, b.name) || a.user_id.localeCompare(b.user_id));
  const counted = new Map<string, number>();
  waiting.splice(
    0,
    waiting.length,
    ...waiting.filter((w) => {
      const k = `${w.course_id}/${w.day}/${w.started}`;
      const n = (counted.get(k) ?? 0) + 1;
      counted.set(k, n);
      return n <= 8;
    }),
  );
  const person = (w: (typeof waiting)[number]) => ({ userId: w.user_id, name: w.name });
  const of = (g: (typeof groups)[number], started: boolean) =>
    waiting.filter((w) => w.course_id === g.course_id && w.day === g.day && w.started === started);
  const [late] = await rows<{ people: number; courses: number; since: string | null; course: string | null }>(
    db,
    sql`select count(distinct e.user_id)::int as people, count(distinct e.course_id)::int as courses,
          -- The day they became overdue: a due date runs to the end of its day, so the day after it.
          to_char((min(e.due_at) + interval '1 second') at time zone ${LONDON}, 'YYYY-MM-DD') as since,
          min(c.title) as course
        from enrolments e join "user" u on u.id = e.user_id join courses c on c.id = e.course_id
        where e.status = 'active' and e.due_at < ${now} and c.is_template = false
          and coalesce(u.banned, false) = false`,
  );

  const learning = Array.from({ length: LEARNING_WEEKS * 7 }, (_, i) => {
    const day = dayAfter(monday, i);
    const future = day > today;
    return { day, future, today: day === today, ...(future ? { n: 0, people: [] } : activeOn(day)) };
  });
  return {
    time: {
      /** The range the line covers: this week, month, quarter or year, up to today. */
      range,
      today,
      from: start,
      /** The end of the line: a week ahead of today for a week, four weeks ahead otherwise, for the deadlines. */
      to: dayAfter(today, RANGE_WORDS[range].ahead),
      days,
      /** Hours spent learning this month, from the seconds recorded (not from the days' rounded figures). */
      monthHours: sumHours(first, today),
      /** Hours spent learning in the range so far, the same way. */
      rangeHours: sumHours(start, today),
      /** The range before, up to the same point: people active on the same day of it, courses finished and hours. */
      before: {
        from: before.from,
        day: before.same,
        active: activeBefore,
        finished: num(was?.finished),
        hours: Math.round((num(was?.seconds) / 3600) * 10) / 10,
      },
      /** Hours spent learning on each of the last 30 days, today last. */
      hours30: Array.from({ length: 30 }, (_, i) => hoursOn(dayAfter(today, i - 29))),
      deadlines: groups.map((g) => ({
        courseId: g.course_id,
        title: g.title,
        icon: g.icon && typeof g.icon === "object" && "art" in g.icon ? g.icon : null,
        day: g.day,
        people: num(g.people),
        started: num(g.started),
        /** The first few who have not started, by name. */
        waiting: of(g, false).map(person),
        /** The first few who have started and not finished, by name. */
        partWay: of(g, true).map(person),
        /** Of those listed, the people reminded about this course in the last day. */
        reminded: [...of(g, false), ...of(g, true)].filter((w) => w.reminded).map((w) => w.user_id),
        /** Who a reminder would reach now: everyone still to finish, and those not started, less anyone reminded in
         * the last day. */
        toRemind: { all: num(g.fresh), waiting: num(g.fresh_waiting) },
      })),
      /** People overdue now, and the day the first of them became so; null when nobody is. */
      overdue:
        num(late?.people) > 0 && late?.since
          ? {
              people: num(late.people),
              courses: num(late.courses),
              since: late.since,
              course: num(late.courses) === 1 ? late.course : null,
            }
          : null,
    },
    activity: { days: learning, signedInNow: (await signedInNow(db, now)).people },
  };
}

export async function readiness(db: Database, siteName?: string, statisticsOff = false) {
  const s = await loadSettings(db, siteName);
  const [course] = await rows<{ n: number }>(
    db,
    sql`select count(*)::int as n from courses where published_version is not null and is_template = false`,
  );
  const [people] = await rows<{ n: number }>(db, sql`select count(*)::int as n from "user"`);
  const checks = [
    // First, so the choice is seen before any report is sent (decision 32); nothing is sent until it is done.
    {
      label: "Choose what the site shares with Kanati",
      done: s.statistics.confirmed || statisticsOff,
      to: "/admin/statistics",
    },
    { label: "Set a support email", done: s.site.supportEmail !== "", to: "/admin/settings" },
    { label: "Add your logo", done: s.branding.logoKey !== "", to: "/admin/settings" },
    {
      label: "Publish your terms of use",
      done: Boolean(await currentVersion(db, "terms")),
      to: "/admin/terms",
    },
    {
      label: "Publish your privacy notice",
      done: Boolean(await currentVersion(db, "privacy")),
      to: "/admin/terms",
    },
    { label: "Publish a course", done: num(course?.n) > 0, to: "/admin/courses" },
    { label: "Add people", done: num(people?.n) > 1, to: "/admin/people" },
    // Without any way set up, learners' questions fall back to the administrators (config/help.ts).
    {
      label: "Give learners a way to reach you",
      done: !channelsOf(s.help, s.site.supportEmail).fallback,
      to: "/admin/help",
    },
  ];
  return checks.every((c) => c.done) ? null : checks;
}

/** The published courses with the most learners: done, under way and overdue. */
async function courseBars(db: Database, now: Date) {
  const list = await rows<{
    id: string;
    title: string;
    done: number;
    overdue: number;
    total: number;
    names: string[] | null;
    next_due: Date | null;
    exam_avg: number | null;
    required: boolean;
    icon: CourseIconData | null;
  }>(
    db,
    sql`select c.id, c.title,
          (select v.content->'details'->'icon' from course_versions v
            where v.course_id = c.id and v.version = c.published_version) as icon,
          count(*) filter (where e.status = 'completed')::int as done,
          count(*) filter (where e.status = 'active' and e.due_at < ${now})::int as overdue,
          count(*) filter (where e.status in ('active', 'completed'))::int as total,
          (array_agg(u.name order by e.enrolled_at desc))[1:3] as names,
          min(e.due_at) filter (where e.status = 'active' and e.due_at >= ${now}) as next_due,
          bool_or(e.due_at is not null) as required
        from courses c join enrolments e on e.course_id = c.id join "user" u on u.id = e.user_id
        where c.is_template = false and c.published_version is not null
          and e.status in ('active', 'completed') and coalesce(u.banned, false) = false
        group by c.id, c.title order by count(*) desc, c.title
        limit 5`,
  );
  // Scores are stored encrypted, so each course's average is worked out here (decision 0059).
  const scores = list.length
    ? await db
        .select({ courseId: examAttempts.courseId, percent: examAttempts.percent })
        .from(examAttempts)
        .where(
          and(
            inArray(
              examAttempts.courseId,
              list.map((c) => c.id),
            ),
            isNotNull(examAttempts.submittedAt),
            isNotNull(examAttempts.percent),
          ),
        )
    : [];
  const average = (courseId: string) => {
    const mine = scores.filter((s) => s.courseId === courseId).map((s) => Number(s.percent ?? 0));
    return mine.length ? Math.round(mine.reduce((a, b) => a + b, 0) / mine.length) : null;
  };
  for (const c of list) c.exam_avg = average(c.id);
  return list
    .filter((c) => num(c.total) > 0)
    .map((c) => ({
      id: c.id,
      title: c.title,
      total: num(c.total),
      done: num(c.done),
      overdue: num(c.overdue),
      underWay: num(c.total) - num(c.done) - num(c.overdue),
      percent: Math.round((num(c.done) / num(c.total)) * 100),
      names: c.names ?? [],
      nextDue: c.next_due ? new Date(c.next_due).toISOString() : null,
      examAverage: c.exam_avg === null ? null : num(c.exam_avg),
      required: Boolean(c.required),
      icon: c.icon && typeof c.icon === "object" && "art" in c.icon ? c.icon : null,
    }));
}

/**
 * People with due dates, each counted once by where they stand now: overdue on any course, else due within
 * 7 days, else still to finish on time, else finished everything due.
 */
async function trackParts(db: Database, now: Date) {
  const [r] = await rows<{ overdue: number; soon: number; on_track: number; finished: number }>(
    db,
    sql`with p as (
          select e.user_id,
            bool_or(e.status = 'active' and e.due_at < ${now}) as overdue,
            bool_or(e.status = 'active' and e.due_at >= ${now} and e.due_at < ${new Date(now.getTime() + 7 * DAY)}) as soon,
            bool_or(e.status = 'active' and e.due_at >= ${now}) as open
          from enrolments e join "user" u on u.id = e.user_id join courses c on c.id = e.course_id
          where e.due_at is not null and e.status in ('active', 'completed') and c.is_template = false
            and coalesce(u.banned, false) = false
          group by e.user_id
        )
        select count(*) filter (where overdue)::int as overdue,
          count(*) filter (where not overdue and soon)::int as soon,
          count(*) filter (where not overdue and not soon and open)::int as on_track,
          count(*) filter (where not overdue and not open)::int as finished
        from p`,
  );
  return {
    onTrack: num(r?.on_track),
    finished: num(r?.finished),
    soon: num(r?.soon),
    overdue: num(r?.overdue),
  };
}

/** The four exam topics with the lowest share of answers correct in the last 30 days (at least 5 answers). */
async function weakTopics(db: Database, now: Date) {
  const list = await rows<{
    course_id: string;
    item_id: string;
    topic: string;
    right: number;
    total: number;
  }>(
    db,
    sql`select a.course_id, a.item_id, t->>'name' as topic,
          sum((t->>'right')::int)::int as right, sum((t->>'total')::int)::int as total
        from exam_attempts a, jsonb_array_elements(coalesce(a.results->'topics', '[]'::jsonb)) t
        where a.submitted_at >= ${new Date(now.getTime() - 30 * DAY)}
        group by a.course_id, a.item_id, t->>'name'
        having sum((t->>'total')::int) >= 5`,
  );
  const labels = new Map((await examChoices(db)).map((c) => [c.value, c.label]));
  return list
    .map((t) => ({
      topic: t.topic,
      exam: labels.get(`${t.course_id}:${t.item_id}`) ?? "Exam",
      examKey: `${t.course_id}:${t.item_id}`,
      percent: share(num(t.right), num(t.total)) ?? 0,
      answers: num(t.total),
    }))
    .filter((t) => t.percent < 100)
    .sort((a, b) => a.percent - b.percent || a.topic.localeCompare(b.topic))
    .slice(0, 4);
}

const changeArea = (key: string): Permission => {
  if (key.startsWith("course:") || key.startsWith("bank:")) return "courses.manage";
  if (
    key.startsWith("person:") ||
    ["import", "bulk-people", "userTypes", "welcomeEmail", "profileFields"].includes(key)
  )
    return "people.manage";
  if (
    key.startsWith("group:") ||
    ["membership", "bulk-groups", "groupRules", "groupManagers", "leadWelcomeEmail"].includes(key)
  )
    return "groups.manage";
  return "settings.manage";
};

function changeLabel(key: string, after: unknown): string {
  const title =
    (after as { title?: string; name?: string } | null)?.title ?? (after as { name?: string })?.name;
  if (key.startsWith("course:")) return title ? `Course: ${title}` : "A course";
  if (key.startsWith("bank:")) return title ? `Question bank: ${title}` : "A question bank";
  if (key.startsWith("group:")) return title ? `Group: ${title}` : "A group";
  if (key.startsWith("person:")) return "A person's user type";
  if (key === "import") return "An import";
  if (key === "membership") return "Who is in a group";
  if (key === "bulk-people") return "Several people";
  if (key === "bulk-groups") return "Several groups";
  return isSettingKey(key) ? sectionLabels[key] : key;
}

async function recentChanges(db: Database, can: (p: Permission) => boolean) {
  const list = (await listChanges(db, 40)).filter((c) => can(changeArea(c.key))).slice(0, 3);
  const ids = [...new Set(list.map((c) => c.actorId).filter(Boolean))] as string[];
  const names = new Map(
    ids.length
      ? (
          await rows<{ id: string; name: string }>(
            db,
            sql`select id, name from "user" where id in (${sql.join(
              ids.map((i) => sql`${i}`),
              sql`, `,
            )})`,
          )
        ).map((u) => [u.id, u.name])
      : [],
  );
  return list.map((c) => ({
    id: c.id,
    what: changeLabel(c.key, c.after),
    by: c.actorId
      ? (names.get(c.actorId) ?? "Someone")
      : c.actorKind === "installer"
        ? "Installer"
        : "Someone",
    at: c.changedAt.toISOString(),
    undo: Boolean(c.undoOf),
  }));
}

/**
 * The figures and the chart at the top of the dashboard (docs/features/kanati-style.md, "The dashboard"):
 * enrolments under way, people overdue, and courses finished in each of the last eight weeks, the last eight
 * months and the quarters of this year. Weeks, months and quarters are counted in UK time.
 */
async function overview(db: Database, now: Date) {
  const [n] = await rows<{
    under_way: number;
    under_way_courses: number;
    overdue: number;
    overdue_courses: number;
    courses: number;
  }>(
    db,
    sql`select
          count(*) filter (where c.published_version is not null)::int as under_way,
          count(distinct e.course_id) filter (where c.published_version is not null)::int as under_way_courses,
          count(*) filter (where e.due_at < ${now})::int as overdue,
          count(distinct e.course_id) filter (where e.due_at < ${now})::int as overdue_courses,
          (select count(*)::int from courses where is_template = false) as courses
        from enrolments e join "user" u on u.id = e.user_id join courses c on c.id = e.course_id
        where e.status = 'active' and c.is_template = false and coalesce(u.banned, false) = false`,
  );
  const series = async (unit: "week" | "month" | "quarter") => {
    const here = sql`(${now}::timestamptz at time zone ${LONDON})`;
    const first =
      unit === "week"
        ? sql`date_trunc('week', ${here}) - interval '7 weeks'`
        : unit === "month"
          ? sql`date_trunc('month', ${here}) - interval '7 months'`
          : sql`date_trunc('year', ${here})`;
    const last =
      unit === "quarter"
        ? sql`date_trunc('year', ${here}) + interval '9 months'`
        : sql`date_trunc(${unit}, ${here})`;
    const step =
      unit === "week"
        ? sql`interval '1 week'`
        : unit === "month"
          ? sql`interval '1 month'`
          : sql`interval '3 months'`;
    return (
      await rows<{ d: string; n: number }>(
        db,
        sql`select to_char(b.s, 'YYYY-MM-DD') as d,
              (select count(*)::int from enrolments e
                where (e.completed_at at time zone ${LONDON}) >= b.s
                  and (e.completed_at at time zone ${LONDON}) < b.s + ${step}
                  and e.completed_at < ${now}) as n
            from generate_series(${first}, ${last}, ${step}) as b(s) order by b.s`,
      )
    ).map((x) => ({ from: x.d, n: num(x.n) }));
  };
  // "Finished this month" is compared like with like: last month from its first day up to the same point (the
  // same days and time of day, in UK time), never past its end, rather than the whole of last month.
  const here = sql`(${now}::timestamptz at time zone ${LONDON})`;
  const [same] = await rows<{ d: string; n: number }>(
    db,
    sql`with m as (select date_trunc('month', ${here}) as m0, date_trunc('month', ${here}) - interval '1 month' as p0)
        select to_char(m.p0, 'YYYY-MM-DD') as d,
          (select count(*)::int from enrolments e
            where (e.completed_at at time zone ${LONDON}) >= m.p0
              and (e.completed_at at time zone ${LONDON}) < least(m.p0 + (${here} - m.m0), m.m0)
              and e.completed_at < ${now}) as n
        from m`,
  );
  return {
    underWay: { n: num(n?.under_way), courses: num(n?.under_way_courses) },
    overdue: { n: num(n?.overdue), courses: num(n?.overdue_courses) },
    courses: num(n?.courses),
    finished: {
      weeks: await series("week"),
      months: await series("month"),
      quarters: await series("quarter"),
      /** Last month up to the same point as this month has reached: what "Finished this month" is compared with. */
      sameDaysLastMonth: { from: same?.d ?? "", n: num(same?.n) },
    },
  };
}

/** The latest things learners did: courses started and courses finished, newest first. */
async function latest(db: Database, now: Date) {
  return (
    await rows<{ at: Date; kind: "finished" | "started"; user_id: string; name: string; course: string }>(
      db,
      sql`select x.at, x.kind, x.user_id, u.name, c.title as course from (
            select completed_at as at, 'finished' as kind, user_id, course_id from enrolments
              where completed_at is not null and completed_at <= ${now}
            union all
            select started_at, 'started', user_id, course_id from enrolments
              where started_at is not null and started_at <= ${now}
          ) x join "user" u on u.id = x.user_id join courses c on c.id = x.course_id
          where c.is_template = false and coalesce(u.banned, false) = false
          order by x.at desc, x.kind, x.user_id limit 5`,
    )
  ).map((x) => ({
    at: new Date(x.at).toISOString(),
    kind: x.kind,
    userId: x.user_id,
    name: x.name,
    course: x.course,
  }));
}

/**
 * The help requests waiting for an answer that this person may give, oldest asked first in `oldest`; null when
 * they answer none (the same rule as the Help requests page).
 */
async function helpWaiting(db: Database, who: { id: string; role: string | null }, siteName?: string) {
  if (!(await canAnswerAny(db, who, siteName))) return null;
  const list = await requestsToAnswer(db, who, "new", siteName);
  const shown = list.slice(0, 5);
  // For replying from the panel: the person's latest message in full (a follow-up is what is waiting), and how
  // many messages there are in all.
  const messages = shown.length
    ? await rows<{ request_id: string; body: string; mine: boolean }>(
        db,
        sql`select m.request_id, m.body, m.author_id = r.user_id as mine
            from help_request_messages m join help_requests r on r.id = m.request_id
            where m.request_id in (${sql.join(
              shown.map((r) => sql`${r.id}::uuid`),
              sql`, `,
            )})
            order by m.created_at, m.id`,
      )
    : [];
  return {
    count: list.length,
    oldest: list.reduce<string | null>((o, r) => (o === null || r.updatedAt < o ? r.updatedAt : o), null),
    items: shown.map((r) => {
      const thread = messages.filter((m) => m.request_id === r.id);
      return {
        id: r.id,
        name: r.name,
        place: r.place,
        question: (r.question.split("\n").find((l) => l.trim()) ?? "").trim(),
        latest: (thread.filter((m) => m.mine).at(-1)?.body ?? r.asked).trim(),
        messages: thread.length,
        at: r.updatedAt,
      };
    }),
  };
}

/** Everything the dashboard shows this person, by what their user type covers. */
export async function dashboard(
  db: Database,
  me: { id: string; permissions: readonly Permission[]; role?: string | null },
  options: {
    siteName?: string;
    now?: Date;
    appVersion?: string;
    statisticsOff?: boolean;
    hosted?: boolean;
    /** The site's own address, for Update now's link (rule L13). */
    baseURL?: string;
    integrations?: boolean;
    addons?: boolean;
    /** The range the site-in-time line covers (`RANGES`): this month unless another is asked for. */
    range?: Range;
  } = {},
) {
  const now = options.now ?? new Date();
  const can = (p: Permission) => me.permissions.includes(p);
  const reports = can("reports.view");
  const content = reports || can("courses.manage");
  const history =
    can("settings.manage") || can("people.manage") || can("groups.manage") || can("courses.manage");
  // Every panel is worked out at the same time: each waits on the database, and one after another a large site's
  // dashboard took twenty seconds.
  const [
    inTime,
    attention,
    help,
    overviewP,
    latestP,
    glanceP,
    track,
    groupsP,
    ready,
    coursesP,
    topics,
    changes,
    panels,
  ] = await Promise.all([
    reports ? siteInTime(db, now, options.range) : null,
    attentionFor(db, me.id, can, now, {
      appVersion: options.appVersion,
      baseURL: options.baseURL,
      hosted: options.hosted,
      integrations: options.integrations,
      addons: options.addons,
    }),
    // Help requests need the person's user type to know whether they answer any.
    me.role === undefined ? null : helpWaiting(db, { id: me.id, role: me.role }, options.siteName),
    reports ? overview(db, now) : null,
    reports ? latest(db, now) : null,
    reports ? glance(db, now) : null,
    reports ? trackParts(db, now) : null,
    reports ? groupsBehind(db, now) : null,
    can("settings.manage") ? readiness(db, options.siteName, options.statisticsOff) : null,
    content ? courseBars(db, now) : null,
    content ? weakTopics(db, now) : null,
    history ? recentChanges(db, can) : null,
    // Panels the Integrations package's parts add (decision 62), for people who see the dashboard's figures.
    reports ? integrationsPanels(Boolean(options.integrations), db, can, now) : [],
  ]);
  return {
    attention,
    help,
    overview: overviewP,
    latest: latestP,
    glance: glanceP,
    track,
    groups: groupsP,
    activity: inTime?.activity ?? null,
    time: inTime?.time ?? null,
    ready,
    courses: coursesP,
    topics,
    changes,
    integrationPanels: panels,
    shortcuts: {
      people: can("people.manage"),
      courses: can("courses.manage"),
      reports,
    },
  };
}

export type Dashboard = Awaited<ReturnType<typeof dashboard>>;
