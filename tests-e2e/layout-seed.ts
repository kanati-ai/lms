import { sql } from "./db";
import { rowsWhere } from "./people";

/**
 * Data for the layout sweep (docs/testing/layout-review.md): long names, titles and addresses, so pages are
 * seen with the longest text they are likely to hold. Everything is named "Layout" and removed by `clearLayout`.
 */

export const LONG = {
  learner: "layout.learner.with.a.long.address@example.test",
  lead: "layout.lead@example.test",
  learnerName: "Maximilian Bartholomew Featherstonehaugh-Worthington",
  leadName: "Georgina Lead-Layout",
  group: "Layout Northern Regional Building Envelope and Facade Specialists Ltd",
  course: "Layout Working Safely at Height: Ladders, Scaffolds, Platforms and Edge Protection",
  review: "Layout Course Sent for Review with a Long Title About Fire Safety for Hot Works",
  bank: "Layout Question Bank for Working at Height and Ladder Safety Inspections",
  topic: "Ladder angles, footing and three points of contact",
};

/** A published course's content, as the product keeps it: two parts, pages and an exam. */
export const doc = (title: string) => ({
  details: {
    title,
    shortDescription:
      "A practical course on planning work at height, choosing the right access equipment and protecting edges.",
    description: "",
    outcomes: ["Plan work at height safely", "Choose and inspect access equipment"],
    category: "",
    tags: [],
    code: "WAH-001",
    durationMinutes: 90,
    level: "",
    cpdHours: 1.5,
    imageKey: "",
    imageAlt: "",
  },
  access: { visibility: "everyone", groupIds: [], selfEnrol: true, canLeave: false },
  rules: {
    order: "any",
    completion: "required",
    dueKind: "none",
    dueDays: null,
    dueDate: "",
    accessDays: null,
    certificate: "standard",
    newVersion: "stay",
  },
  modules: [
    {
      id: "module-one",
      title: "Planning work at height and assessing the risks on site before work starts",
      intro: "",
      opens: "straight",
      opensOn: "",
      items: [
        {
          id: "page-one",
          kind: "page",
          title: "Why falls from height happen, and the hierarchy of controls",
          required: true,
          doneWhen: "end",
          blocks: [],
        },
        { id: "exam-one", kind: "exam", title: "Final exam", required: false, plan: [], passMark: 70 },
      ],
    },
  ],
});

export type LayoutIds = {
  learnerId: string;
  leadId: string;
  groupId: string;
  courseId: string;
  reviewCourseId: string;
  bankId: string;
  questionId: string;
  attemptId: string;
  emailId: string;
};

export async function clearLayout() {
  await sql(`delete from email_sends where id = any($1)`, [
    (
      await rowsWhere<{ id: string }>(
        sql,
        "email_sends",
        (r) => r.to_email === LONG.learner || r.to_email === LONG.lead,
      )
    ).map((r) => r.id),
  ]);
  await sql(`delete from group_members where group_id in (select id from groups where name like 'Layout %')`);
  await sql(`delete from groups where name like 'Layout %'`);
  await sql(`delete from courses where title like 'Layout %'`);
  await sql(`delete from question_banks where title like 'Layout %'`);
  await sql(`delete from certificates where course_title like 'Layout %'`);
  await sql(`delete from "user" where email in ($1, $2)`, [LONG.learner, LONG.lead]);
}

export async function seedLayout(): Promise<LayoutIds> {
  await clearLayout();
  const person = async (name: string, email: string) =>
    (
      await sql<{ id: string }>(
        `insert into "user" (id, name, email, email_verified, role, created_at, updated_at)
         values (gen_random_uuid(), $1, $2, true, 'learner', now(), now()) returning id`,
        [name, email],
      )
    )[0]?.id as string;
  const learnerId = await person(LONG.learnerName, LONG.learner);
  const leadId = await person(LONG.leadName, LONG.lead);
  const [g] = await sql<{ id: string }>(
    `insert into groups (name, ref, description, lead_user_id) values ($1, 'LAYOUT-REF-000123', 'A client company with a long name', $2) returning id`,
    [LONG.group, leadId],
  );
  const groupId = g?.id as string;
  await sql(`insert into group_members (user_id, group_id) values ($1, $2)`, [learnerId, groupId]);

  const course = async (title: string, state: string) => {
    const [c] = await sql<{ id: string }>(
      `insert into courses (title, state, draft, published_version) values ($1, $2, $3, 1) returning id`,
      [title, state, JSON.stringify(doc(title))],
    );
    await sql(`insert into course_versions (course_id, version, content) values ($1, 1, $2)`, [
      c?.id,
      JSON.stringify(doc(title)),
    ]);
    return c?.id as string;
  };
  const courseId = await course(LONG.course, "draft");
  const reviewCourseId = await course(LONG.review, "in_review");
  const [round] = await sql<{ id: string }>(
    `insert into review_rounds (course_id, number, content, sources, note, due_at)
     values ($1, 1, $2, '[]', 'Please check the new module on hot works permits and the fire watch.', now() + interval '7 days') returning id`,
    [reviewCourseId, JSON.stringify(doc(LONG.review))],
  );
  await sql(
    `insert into review_reviewers (round_id, user_id) select $1, id from "user" where email = 'admin@example.test'`,
    [round?.id],
  );

  const [e] = await sql<{ id: string }>(
    `insert into enrolments (course_id, user_id, course_version, source, status, enrolled_at, started_at, due_at)
     values ($1, $2, 1, 'admin', 'active', now() - interval '40 days', now() - interval '30 days', now() - interval '6 days') returning id`,
    [courseId, learnerId],
  );
  await sql(
    `insert into certificates (number, enrolment_id, user_id, course_id, course_version, learner_name, course_title, organisation, cpd_hours, completed_at, expires_at)
     values ('LAYOUT-0001', $1, $2, $3, 1, $4, $5, $6, 1.5, now() - interval '300 days', now() + interval '20 days')`,
    [e?.id, learnerId, reviewCourseId, LONG.learnerName, LONG.review, LONG.group],
  );

  const [bank] = await sql<{ id: string }>(`insert into question_banks (title) values ($1) returning id`, [
    LONG.bank,
  ]);
  const question = {
    format: "truefalse",
    text: "A ladder should be set at an angle of about 75 degrees, one unit out for every four units up, on firm level ground.",
    imageKey: "",
    imageAlt: "",
    topic: LONG.topic,
    outcome: "",
    points: 1,
    feedbackRight: "",
    feedbackWrong: "",
    shuffle: false,
    answer: true,
  };
  const [q] = await sql<{ id: string }>(
    `insert into questions (bank_id, format, status, topic, content) values ($1, 'truefalse', 'ready', $2, $3) returning id`,
    [bank?.id, LONG.topic, JSON.stringify(question)],
  );
  await sql(`insert into question_versions (question_id, version, content) values ($1, 1, $2)`, [
    q?.id,
    JSON.stringify(question),
  ]);
  const drawn = {
    questionId: q?.id,
    version: 1,
    topic: LONG.topic,
    format: "truefalse",
    content: question,
    presented: { format: "truefalse", text: question.text, imageKey: "", imageAlt: "" },
    matchKey: {},
  };
  const [a] = await sql<{ id: string }>(
    `insert into exam_attempts (course_id, course_version, item_id, user_id, number, questions, answers, started_at, submitted_at, score, max_score, percent, passed, results)
     values ($1, 1, 'exam-one', $2, 1, $3, $4, now() - interval '20 minutes', now() - interval '5 minutes', 0, 1, 0, false, $5) returning id`,
    [
      courseId,
      learnerId,
      JSON.stringify([drawn]),
      JSON.stringify({ [q?.id as string]: { format: "truefalse", answer: false } }),
      JSON.stringify({
        topics: [{ name: LONG.topic, score: 0, max: 1, right: 0, total: 1, percent: 0 }],
        outcomes: [],
        marks: { [q?.id as string]: { correct: false, score: 0 } },
      }),
    ],
  );
  await sql(
    `insert into person_notes (user_id, author_id, text) select $1, id, $2 from "user" where email = 'admin@example.test'`,
    [
      learnerId,
      "Spoke to their manager about the overdue course; they are booked onto the next site visit to finish it.",
    ],
  );
  const [m] = await sql<{ id: string }>(
    `insert into email_sends (batch_id, kind, user_id, to_email, status, attempts, last_error, tries, data, subject, body)
     values (gen_random_uuid(), 'overdue', $1, $2, 'failed', 3, 'The recipient address does not exist.',
       '[{"at":"2026-11-08T08:00:00Z","error":"The recipient address does not exist."}]', $3, $4, 'Hello,\n\nYour course is overdue.')
     returning id`,
    [learnerId, LONG.learner, JSON.stringify({ course: LONG.course, courseId }), `${LONG.course} is overdue`],
  );
  return {
    learnerId,
    leadId,
    groupId,
    courseId,
    reviewCourseId,
    bankId: bank?.id as string,
    questionId: q?.id as string,
    attemptId: a?.id as string,
    emailId: m?.id as string,
  };
}
