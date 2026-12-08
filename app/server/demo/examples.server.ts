import type { Course } from "../../config/course-model";
import { VISITOR_ACCOUNTS } from "../../config/demo-visitors";
import { searchHash, siteSecretIfSet } from "../crypto.server";
import { DEMO_COURSES } from "./courses";
import { FIRST, LAST, random } from "./names";

/**
 * The example content of a demonstration site (docs/features/demo-site.md): the six example courses and made-up
 * learners. Written as plain SQL through `Run`, so the same code runs in the site's nightly reset (on the site's
 * own database connection) and from `npm run demo:courses` on this computer.
 */

/** Runs one SQL statement on a single connection and gives its rows. */
export type Run = (query: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;
type Keep = "people" | "staff";
type Options = { count?: number; keep: Keep; visitors?: boolean };

async function person(sql: Run, name: string, email: string) {
  const [u] = await sql(
    `insert into "user" (id, name, email, email_verified, role, created_at, updated_at)
     values (gen_random_uuid(), $1, $2, true, 'learner', now() - interval '60 days', now()) returning id`,
    [name, email],
  );
  return u?.id as string;
}

async function addCourse(sql: Run, title: string, doc: object) {
  const [c] = await sql(
    `insert into courses (title, state, draft, published_version) values ($1, 'approved', $2, 1) returning id`,
    [title, JSON.stringify(doc)],
  );
  await sql(`insert into course_versions (course_id, version, content) values ($1, 1, $2)`, [
    c?.id,
    JSON.stringify(doc),
  ]);
  return c?.id as string;
}

const TEAMS = [
  "Sales",
  "Operations",
  "Customer service",
  "Finance",
  "Partners",
  "Kitchen",
  "IT",
  "Head office",
];
const DAY = 86_400_000;

/**
 * The ids of the accounts with these addresses. Names and addresses are stored encrypted once the site's hourly
 * jobs have reached them (decision 0059), so an account is found by its address's keyed hash as well as as written.
 */
async function idsByEmail(sql: Run, emails: readonly string[]): Promise<string[]> {
  const secret = siteSecretIfSet();
  const lower = emails.map((e) => e.trim().toLowerCase());
  const hashes = secret ? await Promise.all(lower.map((e) => searchHash(secret, `e:${e}`))) : [];
  const rows = await sql(`select id from "user" where lower(email) = any($1) or email_hash = any($2)`, [
    lower,
    hashes,
  ]);
  return rows.map((r) => r.id as string);
}

/** The keyed hashes that find accounts at a domain once they are encrypted. */
async function atDomain(domain: string): Promise<string[]> {
  const secret = siteSecretIfSet();
  return secret ? [await searchHash(secret, `d:${domain}`)] : [];
}

async function clear(sql: Run, keep: Keep) {
  await sql(`delete from certificates`);
  await sql(`delete from help_requests where course_id is not null`);
  await sql(`delete from scorm_package_files where package_id in (select id from scorm_packages)`);
  await sql(`delete from scorm_packages`);
  await sql(`delete from course_files`);
  // Everything else that belongs to a course (versions, enrolments and their progress, attempts, reviews,
  // learning time, Claude's drafts and jobs) is removed with it.
  await sql(`delete from courses`);
  await sql(`delete from question_banks`);
  if (keep === "staff") {
    // A demonstration site: every group and every learner, whoever added them. Staff accounts stay.
    await sql(`delete from group_members`);
    await sql(`delete from groups`);
    await sql(`delete from "user" where coalesce(role, 'learner') = 'learner'`);
    return;
  }
  // Learners made by an earlier run, and their groups.
  await sql(`delete from group_members where group_id in (select id from groups where ref like 'DEMO-%')`);
  await sql(`delete from groups where ref like 'DEMO-%'`);
  await sql(
    `delete from "user" where role = 'learner' and (email like '%@example.com' or id in (select user_id from person_search where hash = any($1)))`,
    [await atDomain("example.com")],
  );
}

/**
 * Replaces a site's courses with the six example courses and adds made-up learners in eight teams, enrolled across
 * the courses at every stage, all in one transaction. `keep` says what stays:
 * - "people" (for `npm run demo:courses`): the site's own people, settings, branding and groups; only learners an
 *   earlier run made (addresses @example.com) and their groups are replaced.
 * - "staff" (a demonstration site's nightly reset): staff accounts and settings; every learner and group goes.
 * Learners are added straight to the database, so no emails are sent to their made-up addresses.
 * `visitors` (the visitor demo, decision 0030) also makes the three made-up people visitors look round as; without
 * it they are removed, so they never exist on any other site.
 */
export async function loadExamples(sql: Run, options: Options) {
  await sql("begin");
  try {
    const result = await load(sql, options.count ?? 100, options.keep, Boolean(options.visitors));
    await sql("commit");
    return result;
  } catch (error) {
    await sql("rollback");
    throw error;
  }
}

const VISITOR_EMAILS = Object.values(VISITOR_ACCOUNTS).map((a) => a.email);

async function load(sql: Run, count: number, keep: Keep, visitors: boolean) {
  const rnd = random(20261111);
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)] as T;
  await clear(sql, keep);
  // The visitor demo's made-up people exist only there.
  if (!visitors) await sql(`delete from "user" where id = any($1)`, [await idsByEmail(sql, VISITOR_EMAILS)]);

  // Question banks, then the courses.
  const courses: { id: string; title: string; required: string[]; examTopics?: string[] }[] = [];
  for (const c of DEMO_COURSES) {
    let bankId = "";
    if (c.bank) {
      const [bank] = await sql(`insert into question_banks (title) values ($1) returning id`, [c.bank.title]);
      bankId = bank?.id as string;
      for (const q of c.bank.questions) {
        const content = {
          format: q.format,
          text: q.text,
          imageKey: "",
          imageAlt: "",
          topic: q.topic,
          outcome: "",
          points: 1,
          feedbackRight: "",
          feedbackWrong: "",
          shuffle: q.format === "single",
          ...(q.format === "truefalse"
            ? { answer: q.answer }
            : {
                options: q.options.map(([text, correct], i) => ({
                  id: `opt-${i + 1}`,
                  text,
                  correct,
                  feedback: "",
                })),
              }),
        };
        const [row] = await sql(
          `insert into questions (bank_id, format, status, topic, content) values ($1, $2, 'ready', $3, $4) returning id`,
          [bankId, q.format, q.topic, JSON.stringify(content)],
        );
        await sql(`insert into question_versions (question_id, version, content) values ($1, 1, $2)`, [
          row?.id,
          JSON.stringify(content),
        ]);
      }
    }
    const doc = c.doc({ bankId });
    const id = await addCourse(sql, doc.details.title, doc);
    const required = doc.modules.flatMap((m) => m.items.filter((i) => i.required).map((i) => i.id));
    courses.push({ id, title: doc.details.title, required, examTopics: c.examTopics });
  }

  // People: made-up learners in teams, each team led by one of its own.
  const now = Date.now();
  const used = new Set<string>(Object.values(VISITOR_ACCOUNTS).map((a) => a.name));
  const learners: { id: string; name: string; team: number }[] = [];
  while (learners.length < count) {
    const name = `${pick(FIRST)} ${pick(LAST)}`;
    if (used.has(name)) continue;
    used.add(name);
    const email = `${name.toLowerCase().replace(/[^a-z]+/g, ".")}@example.com`;
    learners.push({ id: await person(sql, name, email), name, team: learners.length % TEAMS.length });
  }
  await sql(
    `update "user" set created_at = now() - make_interval(days => 10 + (random() * 80)::int) where email like '%@example.com' and role = 'learner'`,
  );
  const groupIds: string[] = [];
  for (const [i, team] of TEAMS.entries()) {
    const lead = learners[i] as { id: string };
    const [g] = await sql(
      `insert into groups (name, ref, description, lead_user_id) values ($1, $2, '', $3) returning id`,
      [team, `DEMO-${String(i + 1).padStart(2, "0")}`, lead.id],
    );
    groupIds.push(g?.id as string);
  }
  for (const l of learners)
    await sql(`insert into group_members (user_id, group_id) values ($1, $2)`, [l.id, groupIds[l.team]]);

  // Enrolments at every stage: everyone has cyber security and communication; the rest by team or at random.
  const byKey = (key: string) => {
    const found = courses[DEMO_COURSES.findIndex((c) => c.key === key)];
    if (!found) throw new Error(`No demonstration course "${key}".`);
    return found;
  };
  let certNo = 1;
  for (const l of learners) {
    const assigned = [byKey("cyber"), byKey("communication")];
    if (l.team === 0 || l.team === 2 || l.team === 4) assigned.push(byKey("service"));
    if (l.team === 5) assigned.push(byKey("food"));
    if (rnd() < 0.5) assigned.push(byKey("wellbeing"));
    if (rnd() < 0.35) assigned.push(byKey("environment"));
    // Whether they have started any course: someone who has not has never signed in either.
    let begun = false;
    for (const course of assigned) {
      const r = rnd();
      const stage = r < 0.45 ? "done" : r < 0.7 ? "going" : r < 0.88 ? "new" : "overdue";
      if (stage !== "new") begun = true;
      const enrolled = now - (20 + Math.floor(rnd() * 70)) * DAY;
      const started = stage === "new" ? null : enrolled + Math.floor(rnd() * 10) * DAY;
      const completed =
        stage === "done"
          ? Math.min(now - DAY, (started ?? enrolled) + (2 + Math.floor(rnd() * 20)) * DAY)
          : null;
      const due =
        stage === "overdue"
          ? now - (1 + Math.floor(rnd() * 20)) * DAY
          : stage === "done"
            ? enrolled + 30 * DAY
            : now + (5 + Math.floor(rnd() * 25)) * DAY;
      const [e] = await sql(
        `insert into enrolments (course_id, user_id, course_version, source, status, enrolled_at, started_at, completed_at, due_at)
         values ($1, $2, 1, 'group', $3, $4, $5, $6, $7) returning id`,
        [
          course.id,
          l.id,
          stage === "done" ? "completed" : "active",
          new Date(enrolled),
          started && new Date(started),
          completed && new Date(completed),
          new Date(due),
        ],
      );
      const pages = course.required.filter((id) => id !== "final-exam");
      const done =
        stage === "done"
          ? course.required
          : stage === "going" || stage === "overdue"
            ? pages.slice(0, 1 + Math.floor(rnd() * (pages.length - 1)))
            : [];
      for (const item of done)
        await sql(`insert into item_progress (enrolment_id, item_id) values ($1, $2)`, [e?.id, item]);
      if (course.examTopics && (stage === "done" || (stage === "going" && rnd() < 0.3))) {
        // A first attempt, sometimes failed and then passed.
        const tries = stage === "done" && rnd() < 0.2 ? 2 : 1;
        for (let n = 1; n <= tries; n++) {
          const pass = stage === "done" && n === tries;
          const res = course.examTopics.map((name) => {
            const total = 3;
            const right = pass ? Math.max(total - Math.floor(rnd() * 2), 2) : Math.floor(rnd() * total);
            return {
              name,
              score: right,
              max: total,
              right,
              total,
              percent: Math.round((right / total) * 100),
            };
          });
          const score = res.reduce((s, t) => s + t.right, 0);
          const max = res.length * 3;
          const at = (completed ?? now - 2 * DAY) - (tries - n) * 2 * DAY;
          await sql(
            `insert into exam_attempts (course_id, course_version, item_id, user_id, number, questions, answers, started_at, submitted_at, score, max_score, percent, passed, results)
             values ($1, 1, 'final-exam', $2, $3, '[]', '{}', $4, $5, $6, $7, $8, $9, $10)`,
            [
              course.id,
              l.id,
              n,
              new Date(at - 18 * 60_000),
              new Date(at),
              score,
              max,
              Math.round((score / max) * 100),
              pass,
              JSON.stringify({ topics: res, outcomes: [], marks: {} }),
            ],
          );
        }
      }
      if (stage === "done") {
        const earned = rnd() < 0.08 ? now - 340 * DAY : (completed as number);
        await sql(
          `insert into certificates (number, enrolment_id, user_id, course_id, course_version, learner_name, course_title, organisation, cpd_hours, completed_at, expires_at)
           values ($1, $2, $3, $4, 1, $5, $6, 'Kanati LMS demo', 1, $7, $8)`,
          [
            `DEMO-0000-${String(certNo++).padStart(4, "0")}`,
            e?.id,
            l.id,
            course.id,
            l.name,
            course.title,
            new Date(earned),
            new Date(earned + 365 * DAY),
          ],
        );
      }
    }
    // Two months of learning time and sign-ins.
    for (let d = 0; d < 60; d += 1 + Math.floor(rnd() * 6)) {
      const day = new Date(now - d * DAY).toISOString().slice(0, 10);
      await sql(
        `insert into learning_time (user_id, course_id, day, seconds, sessions) values ($1, $2, $3, $4, 1) on conflict do nothing`,
        [l.id, pick(assigned).id, day, 300 + Math.floor(rnd() * 2400)],
      );
      if (rnd() < 0.5)
        await sql(`insert into sign_in_events (user_id, kind, device, at) values ($1, 'link', $2, $3)`, [
          l.id,
          pick([
            "Chrome on Windows",
            "Safari on iPhone",
            "Edge on Windows",
            "Chrome on Android",
            "Safari on Mac",
          ]),
          new Date(now - d * DAY - Math.floor(rnd() * 8) * 3_600_000),
        ]);
    }
    // Someone who has started nothing has no learning time and has never signed in. The rows are made and then
    // removed, so the made-up figures for everyone after them stay the same.
    if (!begun) {
      await sql(`delete from learning_time where user_id = $1`, [l.id]);
      await sql(`delete from sign_in_events where user_id = $1`, [l.id]);
    }
    // First and last sign-in from those sign-ins, as a real site keeps them: without these everyone read "Never
    // signed in" beside courses part done.
    await sql(
      `insert into person_activity (user_id, first_signed_in_at, last_signed_in_at)
       select user_id, min(at), max(at) from sign_in_events where user_id = $1 group by user_id
       on conflict (user_id) do update set first_signed_in_at = excluded.first_signed_in_at, last_signed_in_at = excluded.last_signed_in_at`,
      [l.id],
    );
  }
  if (visitors) await addVisitors(sql, groupIds[0] as string, byKey);
  return { learners: learners.length, courses: courses.length, groups: TEAMS.length };
}

type ExampleCourse = { id: string; title: string; required: string[]; examTopics?: string[] };

/**
 * The visitor demo's four made-up people (app/config/demo-visitors.ts): an administrator, the manager of the first
 * team, a course creator (a content manager), and a learner in that team on all six courses, part way through. The
 * administrator, manager and course creator are staff, so the nightly reset keeps them; the learner is made afresh with the other learners. Every sign-in skips the welcome
 * and terms pages on the visitor demo, so nothing needs to be accepted for them.
 */
async function addVisitors(sql: Run, teamId: string, byKey: (key: string) => ExampleCourse) {
  const staff = [VISITOR_ACCOUNTS.admin, VISITOR_ACCOUNTS.manager, VISITOR_ACCOUNTS.creator];
  for (const a of staff) {
    const [id] = await idsByEmail(sql, [a.email]);
    // An account kept from the last reset is put back as it was; the hourly jobs encrypt its name again.
    if (id)
      await sql(`update "user" set name = $1, role = $2, banned = false where id = $3`, [a.name, a.role, id]);
    else
      await sql(
        `insert into "user" (id, name, email, email_verified, role, created_at, updated_at)
         values (gen_random_uuid(), $1, $2, true, $3, now() - interval '90 days', now())`,
        [a.name, a.email, a.role],
      );
  }
  const [managerId] = await idsByEmail(sql, [VISITOR_ACCOUNTS.manager.email]);
  const manager = managerId ? { id: managerId } : undefined;
  await sql(`insert into group_managers (group_id, user_id) values ($1, $2) on conflict do nothing`, [
    teamId,
    manager?.id,
  ]);
  const me = VISITOR_ACCOUNTS.learner;
  const learnerId = await person(sql, me.name, me.email);
  await sql(`insert into group_members (user_id, group_id) values ($1, $2)`, [learnerId, teamId]);
  // All four have signed in before, as the made-up learners have. The visitor demo records no real visit
  // (decision 0030), so these dates are part of the example and never change.
  await sql(
    `insert into person_activity (user_id, first_signed_in_at, last_signed_in_at)
     select id, now() - interval '30 days', now() - interval '1 day' from "user" where id = any($1)
     on conflict (user_id) do update set first_signed_in_at = excluded.first_signed_in_at, last_signed_in_at = excluded.last_signed_in_at`,
    [await idsByEmail(sql, VISITOR_EMAILS)],
  );
  const now = Date.now();
  // One course finished with its certificate, two part done, the rest not started: something to try on each.
  const stages: [string, "done" | "going" | "new"][] = [
    ["cyber", "done"],
    ["communication", "going"],
    ["service", "going"],
    ["wellbeing", "new"],
    ["food", "new"],
    ["environment", "new"],
  ];
  for (const [key, stage] of stages) {
    const course = byKey(key);
    const enrolled = now - 30 * DAY;
    const completed = stage === "done" ? now - 5 * DAY : null;
    const [e] = await sql(
      `insert into enrolments (course_id, user_id, course_version, source, status, enrolled_at, started_at, completed_at, due_at)
       values ($1, $2, 1, 'group', $3, $4, $5, $6, $7) returning id`,
      [
        course.id,
        learnerId,
        stage === "done" ? "completed" : "active",
        new Date(enrolled),
        stage === "new" ? null : new Date(enrolled + 2 * DAY),
        completed && new Date(completed),
        new Date(stage === "done" ? enrolled + 30 * DAY : now + 21 * DAY),
      ],
    );
    const pages = course.required.filter((id) => id !== "final-exam");
    const done = stage === "done" ? course.required : stage === "going" ? pages.slice(0, 2) : [];
    for (const item of done)
      await sql(`insert into item_progress (enrolment_id, item_id) values ($1, $2)`, [e?.id, item]);
    if (stage === "done") {
      if (course.examTopics) {
        const res = course.examTopics.map((name) => ({
          name,
          score: 3,
          max: 3,
          right: 3,
          total: 3,
          percent: 100,
        }));
        const max = res.length * 3;
        await sql(
          `insert into exam_attempts (course_id, course_version, item_id, user_id, number, questions, answers, started_at, submitted_at, score, max_score, percent, passed, results)
           values ($1, 1, 'final-exam', $2, 1, '[]', '{}', $3, $4, $5, $5, 100, true, $6)`,
          [
            course.id,
            learnerId,
            new Date((completed as number) - 15 * 60_000),
            new Date(completed as number),
            max,
            JSON.stringify({ topics: res, outcomes: [], marks: {} }),
          ],
        );
      }
      await sql(
        `insert into certificates (number, enrolment_id, user_id, course_id, course_version, learner_name, course_title, organisation, cpd_hours, completed_at, expires_at)
         values ($1, $2, $3, $4, 1, $5, $6, 'Kanati LMS demo', 1, $7, $8)`,
        [
          "DEMO-0000-9001",
          e?.id,
          learnerId,
          course.id,
          me.name,
          course.title,
          new Date(completed as number),
          new Date((completed as number) + 365 * DAY),
        ],
      );
    }
  }
  await addReview(sql, byKey(IN_REVIEW).id);
}

/**
 * The course the visitor demo shows in review, by its key in app/server/demo/courses.ts. Not the first by title, which
 * the course-building tour opens and publishes (app/server/demo/visitors.server.ts, tourPlaces).
 */
export const IN_REVIEW = "environment";

/** The words of a page block a comment can quote. */
const wordsOf = (b: Record<string, unknown>): string[] => [
  ...(["text", "title"] as const).map((k) => b[k]).filter((w): w is string => typeof w === "string"),
  ...((b.steps as { title?: string; text?: string }[] | undefined) ?? []).flatMap((s) => [
    s.title ?? "",
    s.text ?? "",
  ]),
];

/**
 * One course in review on the visitor demo, so the reviewer's tools can be seen at work: round 1 open, sent by the
 * course creator two days ago, due a week from today, with the administrator and the course creator as reviewers
 * (neither has decided) and five of the administrator's comments pinned to real places in it: a quoted phrase of a
 * page, a suggested rewording, a line of the brief (with the author's reply), an outcome and the course details
 * (resolved). The course keeps its published version, so learners still take it as before. Nothing here is random,
 * so the made-up figures for everyone else stay the same.
 */
async function addReview(sql: Run, courseId: string) {
  const [adminId] = await idsByEmail(sql, [VISITOR_ACCOUNTS.admin.email]);
  const [creatorId] = await idsByEmail(sql, [VISITOR_ACCOUNTS.creator.email]);
  const admin = adminId ? { id: adminId } : undefined;
  const creator = creatorId ? { id: creatorId } : undefined;
  const [row] = await sql(`select draft from courses where id = $1`, [courseId]);
  const doc = row?.draft as Course;
  const reviewer = admin?.id as string;
  const author = creator?.id as string;
  const now = Date.now();
  const sent = new Date(now - 2 * DAY);
  // A date to review by, as the send-for-review form gives it: the end of that day.
  const due = new Date(`${new Date(now + 7 * DAY).toISOString().slice(0, 10)}T23:59:59Z`);
  /** Where a quoted phrase is: its page and block. The course's words are checked, so a quote always matches. */
  const at = (pageId: string, quote: string) => {
    const page = doc.modules.flatMap((m) => m.items).find((i) => i.id === pageId);
    const block =
      page?.kind === "page"
        ? page.blocks.find((b) => wordsOf(b as Record<string, unknown>).some((w) => w.includes(quote)))
        : undefined;
    if (!block) throw new Error(`No "${quote}" on the page ${pageId} of the course in review.`);
    return { kind: "item", itemId: pageId, blockId: block.id, quote };
  };
  await sql(
    `update courses set state = 'in_review', created_by = $2, last_comment_number = 5, updated_at = $3 where id = $1`,
    [courseId, author, sent],
  );
  const [round] = await sql(
    `insert into review_rounds (course_id, number, content, sources, note, due_at, sent_by, sent_at)
     values ($1, 1, $2, '[]', $3, $4, $5, $6) returning id`,
    [
      courseId,
      JSON.stringify(doc),
      "This year's check before it goes out to new starters again. Please look hardest at the facts on the bins and energy pages.",
      due,
      author,
      sent,
    ],
  );
  const roundId = round?.id as string;
  await sql(`insert into review_reviewers (round_id, user_id) values ($1, $2), ($1, $3)`, [
    roundId,
    reviewer,
    author,
  ]);
  const hours = (h: number) => new Date(now - h * 3_600_000);
  const comments: {
    anchor: object;
    text: string;
    severity: "must" | "suggestion";
    label?: string;
    suggestion?: string;
    resolved?: boolean;
    reply?: string;
  }[] = [
    {
      anchor: at("en-page-bins", "are the usual four"),
      text: "Our sites collect glass on its own as well now, so people will see five bins, not four. Can this match what we have?",
      severity: "must",
      label: "Out of date",
    },
    {
      anchor: at("en-page-energy", "tell facilities"),
      text: "Not everyone knows who facilities are, and the smaller offices have nobody on site.",
      severity: "suggestion",
      label: "Unclear",
      suggestion: "tell the facilities team, or the help desk if your site has none",
    },
    {
      anchor: { kind: "brief", field: "audience" },
      text: "Everyone is right, but say when: new starters in their first month, then a refresher each year.",
      severity: "suggestion",
      reply: "Agreed. I'll add that to the brief before round 2.",
    },
    {
      anchor: { kind: "outcome", index: 2 },
      text: "The Our commitments page only says to ask your manager, so nobody can meet this outcome from the course itself. Add our targets to that page, or change the outcome to finding out what they are.",
      severity: "must",
      label: "Missing",
    },
    {
      anchor: { kind: "details" },
      text: "It says 25 minutes. It took me about 15, reading everything. Worth checking before it goes back in the catalogue.",
      severity: "suggestion",
      resolved: true,
    },
  ];
  for (const [i, c] of comments.entries()) {
    const made = hours(30 - i * 2);
    const [added] = await sql(
      `insert into review_comments (course_id, round_id, author_id, anchor, text, label, severity, suggestion, number, created_at, resolved_at, resolved_by)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) returning id`,
      [
        courseId,
        roundId,
        reviewer,
        JSON.stringify(c.anchor),
        c.text,
        c.label ?? "",
        c.severity,
        c.suggestion ?? null,
        i + 1,
        made,
        c.resolved ? hours(3) : null,
        c.resolved ? author : null,
      ],
    );
    if (c.reply)
      await sql(
        `insert into review_comments (course_id, round_id, parent_id, author_id, anchor, text, created_at)
         values ($1, $2, $3, $4, $5, $6, $7)`,
        [courseId, roundId, added?.id, author, JSON.stringify(c.anchor), c.reply, hours(5)],
      );
  }
}
