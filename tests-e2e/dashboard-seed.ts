import { sql } from "./db";

/**
 * A small site with something in every part of the dashboard (section CU of the test plan): two published courses,
 * people overdue, deadlines coming up, courses finished, learning time and sign-ins on several days, exam attempts
 * with topics and a group. Everything is named "NG" and removed by `clearDashboard`.
 */

const doc = (title: string) => ({
  details: {
    title,
    shortDescription: "S",
    description: "",
    outcomes: ["O"],
    category: "",
    tags: [],
    code: "",
    durationMinutes: null,
    level: "",
    cpdHours: null,
    imageKey: "",
    imageAlt: "",
  },
  access: { visibility: "everyone", groupIds: [], selfEnrol: false, canLeave: false },
  rules: {
    order: "any",
    completion: "required",
    dueKind: "none",
    dueDays: null,
    dueDate: "",
    accessDays: null,
    certificate: "none",
    newVersion: "stay",
  },
  modules: [
    {
      id: "module-one",
      title: "Module 1",
      intro: "",
      opens: "straight",
      opensOn: "",
      items: [
        { id: "page-one", kind: "page", title: "Page", required: true, doneWhen: "end", blocks: [] },
        { id: "exam-one", kind: "exam", title: "Exam", required: true, plan: [], passMark: 70 },
      ],
    },
  ],
});

export const NG = {
  fire: "NG Fire safety on site",
  lifting: "NG Lifting and carrying",
  group: "NG Warehouse team",
  people: [
    ["amy.ngd@example.test", "Amy Ngd"],
    ["ben.ngd@example.test", "Ben Ngd"],
    ["cat.ngd@example.test", "Cat Ngd"],
    ["dan.ngd@example.test", "Dan Ngd"],
    ["eve.ngd@example.test", "Eve Ngd"],
    ["fay.ngd@example.test", "Fay Ngd"],
  ],
} as const;

export type DashboardIds = { fire: string; lifting: string; group: string; people: Record<string, string> };

export async function clearDashboard() {
  await sql(`delete from courses where title like 'NG %'`);
  await sql(`delete from "user" where email like '%.ngd@example.test'`);
  await sql(`delete from group_members where group_id in (select id from groups where name like 'NG %')`);
  await sql(`delete from groups where name like 'NG %'`);
}

/** What the figures are worked out from, emptied: a site nobody has learned on yet. */
export async function emptySite() {
  await clearDashboard();
  await sql(`delete from exam_attempts`);
  await sql(`delete from enrolments`);
  await sql(`delete from learning_time`);
  await sql(`delete from sign_in_events`);
  await sql(`delete from email_sends where status = 'failed'`);
  await sql(`delete from help_requests`);
}

export async function seedDashboard(): Promise<DashboardIds> {
  await clearDashboard();
  const course = async (title: string) => {
    const [c] = await sql<{ id: string }>(
      `insert into courses (title, state, draft, published_version) values ($1, 'draft', $2, 1) returning id`,
      [title, JSON.stringify(doc(title))],
    );
    await sql(`insert into course_versions (course_id, version, content) values ($1, 1, $2)`, [
      c?.id,
      JSON.stringify(doc(title)),
    ]);
    return c?.id as string;
  };
  const fire = await course(NG.fire);
  const lifting = await course(NG.lifting);
  const people: Record<string, string> = {};
  for (const [email, name] of NG.people) {
    const [u] = await sql<{ id: string }>(
      `insert into "user" (id, name, email, email_verified, role, created_at, updated_at)
       values (gen_random_uuid(), $1, $2, true, 'learner', now(), now()) returning id`,
      [name, email],
    );
    people[name.split(" ")[0]?.toLowerCase() as string] = u?.id as string;
  }
  const [g] = await sql<{ id: string }>(`insert into groups (name) values ($1) returning id`, [NG.group]);
  const group = g?.id as string;
  await sql(`insert into group_members (group_id, user_id) values ($1, $2), ($1, $3)`, [
    group,
    people.amy,
    people.ben,
  ]);

  // Fire: Amy and Ben overdue by 6 days, Cat finished 2 days ago; Dan (started), Eve and Fay (not started) are due
  // in 9 days. Lifting: Amy is due in 20 days and has not started; Ben finished it 5 days ago.
  const enrol = (
    courseId: string,
    userId: string | undefined,
    status: "active" | "completed",
    due: string,
    started: string | null,
    completed: string | null,
  ) =>
    sql(
      `insert into enrolments (course_id, user_id, course_version, source, status, enrolled_at, due_at, started_at, completed_at)
       values ($1, $2, 1, 'admin', $3, now() - interval '40 days', now() + $4::interval,
         case when $5::text is null then null else now() + $5::interval end,
         case when $6::text is null then null else now() + $6::interval end)`,
      [courseId, userId, status, due, started, completed],
    );
  await enrol(fire, people.amy, "active", "-6 days", "-20 days", null);
  await enrol(fire, people.ben, "active", "-6 days", null, null);
  await enrol(fire, people.cat, "completed", "-6 days", "-20 days", "-2 days");
  await enrol(fire, people.dan, "active", "9 days", "-3 days", null);
  await enrol(fire, people.eve, "active", "9 days", null, null);
  await enrol(fire, people.fay, "active", "9 days", null, null);
  await enrol(lifting, people.amy, "active", "20 days", null, null);
  await enrol(lifting, people.ben, "completed", "20 days", "-12 days", "-5 days");

  // Learning time and sign-ins on several of the last days, today included.
  for (const [who, ago, seconds] of [
    ["amy", 0, 1800],
    ["cat", 0, 3600],
    ["amy", 1, 2700],
    ["dan", 1, 1200],
    ["cat", 2, 5400],
    ["ben", 5, 3600],
    ["dan", 8, 900],
    ["cat", 12, 2400],
  ] as const)
    await sql(
      `insert into learning_time (user_id, course_id, day, seconds)
       values ($1, $2, to_char((now() at time zone 'Europe/London') - make_interval(days => $3), 'YYYY-MM-DD'), $4)`,
      [people[who], who === "ben" ? lifting : fire, ago, seconds],
    );
  await sql(
    `insert into sign_in_events (user_id, kind, device, at) values ($1, 'signed-in', '', now() - interval '3 days'),
       ($2, 'signed-in', '', now() - interval '9 days')`,
    [people.eve, people.fay],
  );

  // First attempts at Fire's test in the last 30 days: two passed, one did not; "Extinguishers" is the weak topic.
  const results = (right: number) => ({
    topics: [
      { name: "Extinguishers", score: right, max: 4, right, total: 4, percent: 0 },
      { name: "Escape routes", score: 4, max: 4, right: 4, total: 4, percent: 0 },
    ],
    outcomes: [],
    marks: {},
  });
  for (const [who, passed, right] of [
    ["cat", true, 3],
    ["amy", false, 1],
    ["dan", true, 2],
  ] as const)
    await sql(
      `insert into exam_attempts (course_id, course_version, item_id, user_id, number, questions, answers, submitted_at, passed, results)
       values ($1, 1, 'exam-one', $2, 1, '[]', '{}', now() - interval '2 days', $3, $4)`,
      [fire, people[who], passed, JSON.stringify(results(right))],
    );
  return { fire, lifting, group, people };
}
