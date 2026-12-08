import { builtInIcon } from "../app/config/course-icon";
import { claudeAtWork, connectClaudeApp, prepareEnrolment, switchClaudeOn } from "./claude";
import { sql } from "./db";
import { ADMIN, LEAD, LEARNER, person } from "./seed";
import { BUILD_COURSE, seedWebsite } from "./website-data";

/**
 * The data behind the Design Review's live screens (review-snapshots.ts): the website's demo data (website-data.ts:
 * 100 made-up learners, Northfield Academy, a course being built), with what the review needs on top. All made up.
 *
 * On top: a group manager (Tom Okafor, managing Operations); a published course in the course view's new form
 * ("Safe Use of Ladders": key points, steps, a worked example, a quick question, a knowledge check, two parts and a
 * exam) that Amira is part-way through; published terms and privacy notice, with a newcomer who sees the
 * welcome (Ella) and someone asked to accept the new terms (Ben); a help request of Amira's with its answer; and
 * Claude switched on and connected, at work on the course being built, with a change waiting in Check before saving.
 */

export const NEWCOMER = { name: "Ella Thompson", email: "ella.thompson@northfield.example" };
export const RETURNING = { name: "Ben Carter", email: "ben.carter@northfield.example" };

export const LADDERS = "Safe Use of Ladders";
const TOPIC = { choose: "Choosing equipment", inspect: "Inspecting a ladder" };

const text = (id: string, t: string) => ({ id, type: "text", text: t });

function laddersDoc(bankId: string, q: string[]) {
  return {
    details: {
      title: LADDERS,
      shortDescription: "Choose the right ladder for the job and check it before every climb.",
      description:
        "For anyone who uses a ladder or stepladder at work, however briefly. Two short parts and an exam.",
      outcomes: ["Choose the right access equipment for a job", "Inspect a ladder before you use it"],
      why: "Most falls at work are from low heights, during short jobs nobody planned.",
      category: "Health and safety",
      tags: ["Mandatory"],
      code: "",
      durationMinutes: null,
      level: "introductory",
      cpdHours: 1,
      imageKey: "",
      imageAlt: "",
      icon: builtInIcon("hard-hat", "mustard"),
    },
    access: { visibility: "everyone", groupIds: [], selfEnrol: true, canLeave: false },
    rules: {
      order: "any",
      completion: "both",
      dueKind: "none",
      dueDays: null,
      dueDate: "",
      accessDays: null,
      certificate: "standard",
      newVersion: "stay",
    },
    modules: [
      {
        id: "module-ladders-one",
        title: "Choosing equipment",
        intro: "",
        opens: "straight",
        opensOn: "",
        canNow: ["Decide whether a job needs a ladder at all", "Choose between a ladder, steps and a tower"],
        items: [
          {
            id: "page-ladders-choose",
            kind: "page",
            title: "Choosing the right equipment",
            required: true,
            doneWhen: "end",
            covers: [0],
            topics: [TOPIC.choose],
            lead: "First ask whether the job can be done from the ground. If it can't, match the equipment to the job.",
            blocks: [
              text(
                "block-ladders-a1",
                "Ladders and stepladders are for short, light work: up to about 30 minutes in one place, where you can keep three points of contact.",
              ),
              {
                id: "block-ladders-a2",
                type: "steps",
                steps: [
                  { id: "step-ladders-a1", title: "Avoid", text: "Do the job from the ground if you can." },
                  {
                    id: "step-ladders-a2",
                    title: "Prevent",
                    text: "Use a platform with guard rails for longer jobs.",
                  },
                  {
                    id: "step-ladders-a3",
                    title: "Reduce",
                    text: "Where a ladder is the right choice, keep the job short and stay on it safely.",
                  },
                ],
              },
              {
                id: "block-ladders-a3",
                type: "example",
                title: "Sam changes a light in the stores",
                steps: [
                  {
                    id: "ex-ladders-a1",
                    text: "The light is 3 metres up and the job takes ten minutes.",
                    key: false,
                  },
                  {
                    id: "ex-ladders-a2",
                    text: "A stepladder suits a short job like this, with a colleague footing it.",
                    key: true,
                  },
                  { id: "ex-ladders-a3", text: "Sam checks the stepladder before climbing.", key: false },
                ],
                outcome: "The job was done in ten minutes, from the right equipment.",
              },
              {
                id: "block-ladders-a4",
                type: "question",
                text: "A job will take two hours at height. What is the better choice?",
                options: [
                  {
                    id: "opt-ladders-q1",
                    text: "A mobile tower with guard rails",
                    correct: true,
                    feedback: "It keeps you safe for the whole job.",
                  },
                  {
                    id: "opt-ladders-q2",
                    text: "A stepladder",
                    correct: false,
                    feedback: "A stepladder is for short jobs only.",
                  },
                ],
              },
              {
                id: "block-ladders-a5",
                type: "callout",
                tone: "key",
                title: "Not sure?",
                text: "Ask your team leader before you start, not halfway up.",
              },
            ],
          },
          {
            id: "check-ladders-one",
            kind: "check",
            title: "Check: which equipment?",
            required: false,
            intro: "",
            mode: "chosen",
            questionIds: q,
            bankId: "",
            topic: "",
            drawCount: 5,
          },
        ],
      },
      {
        id: "module-ladders-two",
        title: "Inspecting a ladder",
        intro: "",
        opens: "straight",
        opensOn: "",
        items: [
          {
            id: "page-ladders-inspect",
            kind: "page",
            title: "Check a ladder before every use",
            required: true,
            doneWhen: "end",
            covers: [1],
            topics: [TOPIC.inspect],
            lead: "A pre-use check takes two minutes. Start at the feet and work up.",
            blocks: [
              text(
                "block-ladders-b1",
                "Look at the feet, the stiles, the rungs or treads and the locking bars. If anything is wrong, don't use it.",
              ),
              {
                id: "block-ladders-b2",
                type: "callout",
                tone: "fault",
                title: "Find a fault? Don't use it.",
                text: "Label it, take it out of use and tell your team leader the same day.",
              },
            ],
          },
        ],
      },
      {
        id: "module-ladders-test",
        title: "Exam",
        intro: "",
        opens: "straight",
        opensOn: "",
        items: [
          {
            id: "exam-ladders",
            kind: "exam",
            title: "Exam",
            required: true,
            intro: "Two questions. You need 50% to pass.",
            plan: [{ id: "row-ladders-one", bankId, topic: "", count: 2 }],
            passMark: 50,
            passMarkNote: "",
            attempts: 3,
            waitHours: 0,
            timeLimitMinutes: null,
            navigation: "free",
            shuffleQuestions: false,
            feedback: "topics",
            answersWhen: "final",
            retakeModules: [],
            integrity: {
              restAfter: null,
              record: false,
              fullScreen: false,
              blockPaste: false,
              sharedWrong: false,
              fastSeconds: null,
              jumpPoints: null,
              leftTimes: null,
            },
          },
        ],
      },
    ],
  };
}

export async function seedReview() {
  await seedWebsite();
  // The review shows the screens themselves: no second sign-in check for its made-up administrators.
  await sql(
    `insert into settings (key, value) values ('sessions', '{"checkTypes":[]}')
     on conflict (key) do update set value = settings.value || '{"checkTypes":[]}'`,
  );

  // The group manager: Tom, who manages Operations.
  const tom = await person(LEAD.name, LEAD.email);
  await sql(
    `insert into group_members (user_id, group_id) select $1, id from groups where name = 'Operations'`,
    [tom],
  );
  const [admin] = await sql<{ id: string }>(`select id from "user" where email = $1`, [ADMIN.email]);
  await sql(
    `insert into group_managers (group_id, user_id, added_by) select id, $1, $2 from groups where name = 'Operations'`,
    [tom, admin?.id],
  );

  // The ladders course, its question bank, and Amira on it.
  const [bank] = await sql<{ id: string }>(
    `insert into question_banks (title) values ('Ladders question bank') returning id`,
  );
  const single = {
    format: "single",
    text: "You need to change a light 3 metres up. The job takes an hour. What should you use?",
    imageKey: "",
    imageAlt: "",
    topic: TOPIC.choose,
    outcome: "",
    points: 1,
    feedbackRight: "",
    feedbackWrong: "",
    shuffle: false,
    options: [
      {
        id: "opt-a",
        text: "A stepladder",
        correct: false,
        feedback: "A stepladder is for jobs of up to about 30 minutes.",
      },
      {
        id: "opt-b",
        text: "A tower with guard rails",
        correct: true,
        feedback: "It stops a fall for the whole hour.",
      },
      {
        id: "opt-c",
        text: "A leaning ladder",
        correct: false,
        feedback: "A leaning ladder has the same limit.",
      },
    ],
  };
  const tf = {
    format: "truefalse",
    text: "A split foot on a ladder is safe on a dry floor.",
    imageKey: "",
    imageAlt: "",
    topic: TOPIC.inspect,
    outcome: "",
    points: 1,
    feedbackRight: "A split foot can let the ladder slide on any floor.",
    feedbackWrong: "Think about what the feet do.",
    shuffle: false,
    answer: false,
  };
  const ids: string[] = [];
  for (const content of [single, tf]) {
    const [q] = await sql<{ id: string }>(
      `insert into questions (bank_id, format, status, topic, content) values ($1, $2, 'ready', $3, $4) returning id`,
      [bank?.id, content.format, content.topic, JSON.stringify(content)],
    );
    await sql(`insert into question_versions (question_id, version, content) values ($1, 1, $2)`, [
      q?.id,
      JSON.stringify(content),
    ]);
    ids.push(q?.id as string);
  }
  const doc = laddersDoc(bank?.id as string, ids);
  const [c] = await sql<{ id: string }>(
    `insert into courses (title, state, draft, published_version) values ($1, 'approved', $2, 1) returning id`,
    [LADDERS, JSON.stringify(doc)],
  );
  await sql(`insert into course_versions (course_id, version, content) values ($1, 1, $2)`, [
    c?.id,
    JSON.stringify(doc),
  ]);
  await sql(
    `insert into enrolments (course_id, user_id, course_version, source, status, enrolled_at, started_at, due_at)
     select $1, id, 1, 'admin', 'active', now() - interval '6 days', now() - interval '3 days', now() + interval '14 days'
     from "user" where email = $2`,
    [c?.id, LEARNER.email],
  );

  // The terms of use (a second version asking everyone again) and the privacy notice, accepted by everyone but
  // Ben (who accepted the first terms) and Ella (new, who has accepted nothing yet).
  const [{ id: adminId } = { id: "" }] = await sql<{ id: string }>(`select id from "user" where email = $1`, [
    ADMIN.email,
  ]);
  for (const [doc, version, body, changes, days] of [
    [
      "terms",
      1,
      "## Using the academy\n\nThe academy's courses are for people who work with Northfield and our partner colleges. Keep your sign-in to yourself.",
      "",
      60,
    ],
    [
      "terms",
      2,
      "## Using the academy\n\nThe academy's courses are for people who work with Northfield and our partner colleges. Keep your sign-in to yourself.\n\n## Course reviews\n\nWhen you review a course, the course's designers see your comments with your name.",
      "A new section on course reviews: designers see reviewers' comments with their names.",
      3,
    ],
    [
      "privacy",
      1,
      "## What we keep\n\nYour name, work email address, the courses you take and your results. We keep them while you have an account and for two years after.",
      "",
      60,
    ],
  ] as const)
    await sql(
      `insert into policy_versions (doc, version, body, changes, reaccept, published_by, published_at)
       values ($1, $2, $3, $4, true, $5, now() - make_interval(days => $6))`,
      [doc, version, body, changes, adminId, days],
    );
  const ben = await person(RETURNING.name, RETURNING.email);
  await person(NEWCOMER.name, NEWCOMER.email);
  await sql(`update "user" set name = '' where email = $1`, [NEWCOMER.email]);
  await sql(
    `insert into policy_acceptances (user_id, doc, version, accepted_at)
     select id, d.doc, d.version, now() - interval '2 days' from "user", (values ('terms', 2), ('privacy', 1)) d(doc, version)
     where email not in ($1, $2)`,
    [NEWCOMER.email, RETURNING.email],
  );
  await sql(
    `insert into policy_acceptances (user_id, doc, version, accepted_at) values ($1, 'terms', 1, now() - interval '40 days'), ($1, 'privacy', 1, now() - interval '40 days')`,
    [ben],
  );

  // A help request of Amira's, answered by Priya.
  const [amira] = await sql<{ id: string }>(`select id from "user" where email = $1`, [LEARNER.email]);
  const [hr] = await sql<{ id: string }>(
    `insert into help_requests (user_id, path, place_label, course_id, created_at, updated_at)
     values ($1, $2, $3, $4, now() - interval '26 hours', now() - interval '3 hours') returning id`,
    [amira?.id, `/learn/${c?.id}`, LADDERS, c?.id],
  );
  for (const [author, body, hours] of [
    [amira?.id, "Is a podium step the same as a stepladder for the course?", 26],
    [
      adminId,
      "Good question. A podium step has a guard rail all round, so it suits longer jobs. Part 1 covers when to use one.",
      3,
    ],
  ] as const)
    await sql(
      `insert into help_request_messages (request_id, author_id, body, created_at) values ($1, $2, $3, now() - make_interval(hours => $4))`,
      [hr?.id, author, body, hours],
    );

  // The course being built: a knowledge check and an exam, so its Test stage has something to show.
  const [check, test] = [
    JSON.stringify([
      {
        id: "check-wah-one",
        kind: "check",
        title: "Check: before you climb",
        required: false,
        intro: "",
        mode: "chosen",
        questionIds: ids,
        bankId: "",
        topic: "",
        drawCount: 5,
      },
    ]),
    JSON.stringify([
      {
        id: "module-wah-test",
        title: "Exam",
        intro: "",
        opens: "straight",
        opensOn: "",
        items: [
          {
            id: "exam-wah",
            kind: "exam",
            title: "Exam",
            required: true,
            intro: "",
            plan: [{ id: "row-wah-one", bankId: bank?.id, topic: "", count: 2 }],
            passMark: 70,
            passMarkNote: "",
            attempts: 3,
            waitHours: 0,
            timeLimitMinutes: 15,
            navigation: "free",
            shuffleQuestions: true,
            feedback: "topics",
            answersWhen: "final",
            retakeModules: [],
            integrity: {
              restAfter: 150,
              record: false,
              fullScreen: false,
              blockPaste: false,
              sharedWrong: true,
              fastSeconds: 5,
              jumpPoints: 40,
              leftTimes: 5,
            },
          },
        ],
      },
    ]),
  ];
  await sql(
    `update courses set draft = jsonb_set(draft, '{modules,1,items}', (draft #> '{modules,1,items}') || $2::jsonb) where title = $1`,
    [BUILD_COURSE, check],
  );
  await sql(
    `update courses set draft = jsonb_set(draft, '{modules}', (draft -> 'modules') || $2::jsonb) where title = $1`,
    [BUILD_COURSE, test],
  );

  // Claude switched on and connected for Priya, at work on the course being built, and an enrolment it prepared.
  const [building] = await sql<{ id: string }>(`select id from courses where title = $1`, [BUILD_COURSE]);
  await switchClaudeOn(adminId);
  await connectClaudeApp(adminId);
  await claudeAtWork(
    adminId,
    building?.id as string,
    [
      {
        job: { stage: "sources", action: "Check every page against the sources", where: "The whole course" },
      },
      {
        job: {
          stage: "content",
          action: "Write the whole page from the outline",
          where: "“Choosing the right equipment”",
          itemId: "page-checks",
        },
        draft: {
          kind: "page",
          itemId: "page-checks",
          note: "Written from section 2 of the work at height policy: one short paragraph for each kind of equipment, in the order the policy gives them.",
          content: {
            blocks: [
              { type: "heading", text: "Match the equipment to the job" },
              {
                type: "text",
                text: "Stepladders suit short jobs, up to 30 minutes, where you can keep three points of contact.",
              },
              {
                type: "text",
                text: "Leaning ladders are for getting up and down, and for short jobs only. Podium steps are better when you need both hands free.",
              },
              {
                type: "callout",
                text: "Not sure which to use? Ask your team leader before you start, not halfway up.",
              },
            ],
          },
        },
      },
      {
        job: {
          stage: "content",
          action: "Make it plainer",
          where: "“Why falls happen”, paragraph 2",
          itemId: "page-why",
          blockId: "block-why-2",
        },
        draft: {
          kind: "block",
          itemId: "page-why",
          blockId: "block-why-2",
          place: "replace",
          note: "Same meaning in half the words, and it leads with the point the policy makes first.",
          content: {
            type: "text",
            text: "Falls from height cause more serious injuries at work than almost anything else. Most happen from a stepladder or a few rungs up, during a quick job nobody planned.",
          },
        },
      },
    ],
    // Added since the hand-over, so there is something to hand over again.
    [
      {
        stage: "content",
        action: "Write the whole page from the outline",
        where: "“Checks before every climb”",
        itemId: "page-scenarios",
      },
    ],
  );
  await sql(
    `update course_claude_jobs set handed_over_at = date_trunc('day', now()) + interval '9 hours 40 minutes',
       collected_at = date_trunc('day', now()) + interval '9 hours 41 minutes' where course_id = $1`,
    [building?.id],
  );
  await sql(
    `update course_claude_drafts set created_at = date_trunc('day', now()) + interval '9 hours 52 minutes' where course_id = $1`,
    [building?.id],
  );
  const [firstAid] = await sql<{ id: string }>(`select id from courses where title = 'First Aid Awareness'`);
  const prepared = await prepareEnrolment(adminId, {
    courseId: firstAid?.id as string,
    groupName: "Operations",
    dueDate: "2027-01-31",
  });

  return { laddersId: c?.id as string, buildingId: building?.id as string, checkPath: prepared.path };
}
