import { sql } from "./db";

/**
 * One learner with something in every part of the learner's pages (section CY of the test plan): a course under way
 * with parts, pages and an exam, one overdue, two not started (one with a date), two finished (one this month,
 * one whose certificate is about to run out), learning time this month and an exam with topics. A second
 * learner has nothing yet. Every course is named "NL" and everything is removed by `clearLearner`.
 */

export const NL = {
  /** The learner with courses. */
  lena: "lena.ngl@example.test",
  /** A new learner, with nothing yet. */
  noa: "noa.ngl@example.test",
  fire: "NL Fire safety essentials",
  handling: "NL Manual handling at work",
  aid: "NL First aid awareness",
  height: "NL Working at height",
  data: "NL Data protection basics",
  induction: "NL Site induction",
  /** One nobody is on, open to enrol on, for the Catalogue. */
  ladders: "NL Ladders and stepladders",
} as const;

export type LearnerIds = Record<
  "lena" | "noa" | "fire" | "handling" | "aid" | "height" | "data" | "induction" | "ladders",
  string
>;

const page = (id: string, title: string) => ({
  id,
  kind: "page",
  title,
  required: true,
  doneWhen: "marked",
  blocks: [],
});

/** A course of `parts` parts with `pages` pages each and, with `test`, an exam. */
function doc(
  title: string,
  o: {
    parts?: number;
    pages?: number;
    test?: boolean;
    category?: string;
    selfEnrol?: boolean;
    certificate?: boolean;
    cpd?: number | null;
    summary?: string;
  } = {},
) {
  const parts = o.parts ?? 1;
  const pages = o.pages ?? 3;
  const modules = Array.from({ length: parts }, (_, m) => ({
    id: `part-${m + 1}`,
    title: ["What it is for", "What to do", "Keeping it up"][m] ?? `Part ${m + 1}`,
    intro: "",
    opens: "straight",
    opensOn: "",
    items: Array.from({ length: pages }, (_, i) => page(`page-${m + 1}-${i + 1}`, `Page ${m + 1}.${i + 1}`)),
  }));
  if (o.test)
    modules.push({
      id: "part-test",
      title: "Exam",
      intro: "",
      opens: "straight",
      opensOn: "",
      items: [
        {
          id: "exam-one",
          kind: "exam",
          title: "Exam",
          required: true,
          plan: [],
          passMark: 70,
        } as never,
      ],
    });
  return {
    details: {
      title,
      shortDescription: o.summary ?? "What to do, and what it is for.",
      description: "",
      outcomes: ["Say what to do", "Do it safely"],
      category: o.category ?? "",
      tags: [],
      code: "",
      durationMinutes: 30,
      level: "",
      cpdHours: o.cpd ?? null,
      imageKey: "",
      imageAlt: "",
    },
    access: { visibility: "everyone", groupIds: [], selfEnrol: o.selfEnrol ?? false, canLeave: false },
    rules: {
      order: "any",
      completion: "required",
      dueKind: "none",
      dueDays: null,
      dueDate: "",
      accessDays: null,
      certificate: o.certificate ? "standard" : "none",
      newVersion: "stay",
    },
    modules,
  };
}

export async function clearLearner() {
  await sql(`delete from certificates where number like 'NL81-%'`);
  await sql(`delete from courses where title like 'NL %'`);
  await sql(`delete from "user" where email like '%.ngl@example.test'`);
}

export async function seedLearner(): Promise<LearnerIds> {
  await clearLearner();
  const ids = {} as LearnerIds;
  for (const [key, email, name] of [
    ["lena", NL.lena, "Lena Ngl"],
    ["noa", NL.noa, "Noa Ngl"],
  ] as const) {
    const [u] = await sql<{ id: string }>(
      `insert into "user" (id, name, email, email_verified, role, created_at, updated_at)
       values (gen_random_uuid(), $1, $2, true, 'learner', now(), now()) returning id`,
      [name, email],
    );
    ids[key] = u?.id as string;
  }
  const course = async (key: keyof LearnerIds, title: string, o: Parameters<typeof doc>[1] = {}) => {
    const content = JSON.stringify(doc(title, o));
    const [c] = await sql<{ id: string }>(
      `insert into courses (title, state, draft, published_version) values ($1, 'published', $2, 1) returning id`,
      [title, content],
    );
    await sql(`insert into course_versions (course_id, version, content) values ($1, 1, $2)`, [
      c?.id,
      content,
    ]);
    ids[key] = c?.id as string;
  };
  await course("fire", NL.fire, { parts: 2, pages: 4, test: true, category: "Safety", certificate: true });
  await course("handling", NL.handling, { parts: 1, pages: 5 });
  await course("aid", NL.aid, { parts: 1, pages: 3 });
  await course("height", NL.height, { parts: 3, pages: 2 });
  await course("data", NL.data, { parts: 1, pages: 2, certificate: true, cpd: 1.5 });
  await course("induction", NL.induction, { parts: 1, pages: 2 });
  await course("ladders", NL.ladders, {
    parts: 2,
    pages: 3,
    selfEnrol: true,
    category: "Safety",
    certificate: true,
    cpd: 1,
    summary: "Choose, check and use a ladder safely.",
  });

  /** Puts Lena on a course: when it was assigned, when it is due, the pages done and when it was finished. */
  const enrol = async (
    key: keyof LearnerIds,
    o: { assigned: number; due?: number; done?: string[]; place?: string; completed?: number },
  ) => {
    const [e] = await sql<{ id: string }>(
      `insert into enrolments (course_id, user_id, course_version, source, status, enrolled_at, started_at, due_at,
         completed_at, place_item_id, place_at)
       values ($1, $2, 1, 'admin', $3, now() + make_interval(days => $4),
         case when $5 then now() + make_interval(days => $4 + 1) else null end,
         case when $6::int is null then null else now() + make_interval(days => $6) end,
         case when $7::int is null then null else now() + make_interval(days => $7) end,
         $8, case when $8::text is null then null else now() - interval '1 day' end)
       returning id`,
      [
        ids[key],
        ids.lena,
        o.completed === undefined ? "active" : "completed",
        o.assigned,
        Boolean(o.done?.length) || o.completed !== undefined,
        o.due ?? null,
        o.completed ?? null,
        o.place ?? null,
      ],
    );
    for (const item of o.done ?? [])
      await sql(`insert into item_progress (enrolment_id, item_id, done_at) values ($1, $2, now())`, [
        e?.id,
        item,
      ]);
    return e?.id as string;
  };
  // Under way: part 1 done and the first page of part 2, with the place on its second page. Due in 8 days.
  await enrol("fire", {
    assigned: -30,
    due: 8,
    done: ["page-1-1", "page-1-2", "page-1-3", "page-1-4", "page-2-1"],
    place: "page-2-2",
  });
  // Overdue by 3 days, two pages of five done.
  await enrol("handling", { assigned: -40, due: -3, done: ["page-1-1", "page-1-2"] });
  // Not started: one due in 22 days, one with no date.
  await enrol("aid", { assigned: -20, due: 22 });
  await enrol("height", { assigned: -10 });
  // Finished 40 days ago, with a certificate that runs out in 20 days.
  const data = await enrol("data", { assigned: -90, completed: -40 });
  await sql(
    `insert into certificates (number, enrolment_id, user_id, course_id, course_version, learner_name, course_title,
       cpd_hours, completed_at, issued_at, expires_at)
     values ('NL81-DATA', $1, $2, $3, 1, 'Lena Ngl', $4, 1.5, now() - interval '40 days', now() - interval '40 days',
       now() + interval '20 days')`,
    [data, ids.lena, ids.data, NL.data],
  );
  // Finished today, so it counts in this month whatever the day.
  await enrol("induction", { assigned: -15, completed: 0 });

  // Learning time this month: an hour and a half today.
  await sql(
    `insert into learning_time (user_id, course_id, day, seconds)
     values ($1, $2, to_char(now() at time zone 'Europe/London', 'YYYY-MM-DD'), 5400)`,
    [ids.lena, ids.fire],
  );
  // An exam taken, with two topics.
  await sql(
    `insert into exam_attempts (course_id, course_version, item_id, user_id, number, questions, answers, started_at,
       submitted_at, percent, passed, results)
     values ($1, 1, 'exam-one', $2, 1, '[]', '{}', now() - interval '2 hours', now() - interval '1 hour', 75, true, $3)`,
    [
      ids.data,
      ids.lena,
      JSON.stringify({
        topics: [
          { name: "Personal data", score: 2, max: 4, right: 2, total: 4, percent: 50 },
          { name: "Keeping records", score: 4, max: 4, right: 4, total: 4, percent: 100 },
        ],
        outcomes: [],
        marks: {},
      }),
    ],
  );
  return ids;
}
