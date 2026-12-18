import { builtInIcon } from "../app/config/course-icon";
import { sql } from "./db";

/**
 * Made-up sample data for screenshots and demonstrations: "Northfield Academy", a training academy with
 * staff, regional teams and partner organisations. No real people or organisations.
 */

export const ADMIN = { name: "Priya Shah", email: "priya.shah@northfield.example" };
export const LEAD = { name: "Tom Okafor", email: "tom.okafor@northfield.example" };
export const LEARNER = { name: "Amira Hassan", email: "amira.hassan@northfield.example" };
export const REVIEWER = { name: "Dr Helen Marsh", email: "helen.marsh@northfield.example" };

const LEARNERS = [
  LEARNER,
  { name: "Ben Carter", email: "ben.carter@northfield.example" },
  { name: "Chloe Evans", email: "chloe.evans@northfield.example" },
  { name: "Daniel Wright", email: "daniel.wright@northfield.example" },
  { name: "Ella Thompson", email: "ella.thompson@northfield.example" },
  { name: "Farid Rahman", email: "farid.rahman@northfield.example" },
  { name: "Grace Lewis", email: "grace.lewis@northfield.example" },
  { name: "Harry Walker", email: "harry.walker@northfield.example" },
  { name: "Isla Robinson", email: "isla.robinson@northfield.example" },
  { name: "Jack Hughes", email: "jack.hughes@northfield.example" },
  { name: "Kemi Adeyemi", email: "kemi.adeyemi@northfield.example" },
  { name: "Liam Murphy", email: "liam.murphy@northfield.example" },
  { name: "Maya Patel", email: "maya.patel@northfield.example" },
  { name: "Noah Clarke", email: "noah.clarke@northfield.example" },
  { name: "Olivia Green", email: "olivia.green@northfield.example" },
  { name: "Sam Kowalski", email: "sam.kowalski@northfield.example" },
  { name: "Zara Ahmed", email: "zara.ahmed@northfield.example" },
  { name: "Ryan Fletcher", email: "ryan.fletcher@northfield.example" },
];

const TEXT = (id: string, text: string) => ({ id, type: "text", text });

export function course(
  title: string,
  short: string,
  cpd: number,
  opts: { cert?: boolean; examBank?: string; icon?: [picture: string, background: string] } = {},
) {
  const exam = opts.examBank
    ? [
        {
          id: "final-exam",
          kind: "exam",
          title: "Final exam",
          required: true,
          intro: "Ten questions drawn from three topics. You need 70% to pass.",
          plan: [
            { id: "plan-a", bankId: opts.examBank, topic: "The fire triangle", count: 3 },
            { id: "plan-b", bankId: opts.examBank, topic: "Extinguishers", count: 4 },
            { id: "plan-c", bankId: opts.examBank, topic: "Evacuation", count: 3 },
          ],
          passMark: 70,
          attempts: 3,
          timeLimitMinutes: 20,
          navigation: "free",
          shuffleQuestions: true,
          feedback: "topics",
          answersWhen: "final",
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
          passMarkNote: "",
          waitHours: 0,
          retakeModules: [],
        },
      ]
    : [];
  return {
    details: {
      title,
      shortDescription: short,
      description: short,
      outcomes: ["Explain the main risks", "Know what to do and who to tell"],
      category: "Health and safety",
      tags: ["Mandatory"],
      code: "",
      durationMinutes: 45,
      level: "introductory",
      cpdHours: cpd,
      imageKey: "",
      imageAlt: "",
      // A picture that fits the subject, from the built-in set, in place of the automatic one.
      icon: opts.icon ? builtInIcon(...opts.icon) : null,
    },
    access: { visibility: "everyone", groupIds: [], selfEnrol: true, canLeave: false },
    rules: {
      order: "any",
      completion: "required",
      dueKind: "none",
      dueDays: null,
      dueDate: "",
      accessDays: null,
      certificate: opts.cert === false ? "none" : "standard",
      newVersion: "stay",
    },
    modules: [
      {
        id: "module-one",
        title: "Understanding the risks",
        intro: "",
        opens: "straight",
        opensOn: "",
        items: [
          {
            id: "page-why",
            kind: "page",
            title: "Most incidents are preventable",
            required: true,
            doneWhen: "marked",
            blocks: [
              { id: "block-why-1", type: "heading", text: "Spot problems early" },
              TEXT(
                "block-why-2",
                "Every year, people are hurt at work by things that could have been spotted and dealt with early. This module shows you what to look for and what to do about it.",
              ),
              {
                id: "block-why-3",
                type: "callout",
                text: "If you are ever unsure, stop and ask. Nobody at Northfield will mind you checking.",
              },
              TEXT(
                "block-why-4",
                "We start with the causes, then the simple checks that prevent most problems, and finish with what to do if something goes wrong.",
              ),
            ],
          },
          {
            id: "page-checks",
            kind: "page",
            title: "Everyday checks",
            required: true,
            doneWhen: "marked",
            blocks: [TEXT("block-checks-1", "Five checks to make at the start of every shift.")],
          },
        ],
      },
      {
        id: "module-two",
        title: "Putting it into practice",
        intro: "",
        opens: "straight",
        opensOn: "",
        items: [
          {
            id: "page-scenarios",
            kind: "page",
            title: "Three short scenarios",
            required: true,
            doneWhen: "marked",
            blocks: [TEXT("block-scen-1", "Read each scenario and decide what you would do.")],
          },
          ...exam,
        ],
      },
    ],
  };
}

export async function person(name: string, email: string, role = "learner") {
  const [u] = await sql<{ id: string }>(
    `insert into "user" (id, name, email, email_verified, role, created_at, updated_at)
     values (gen_random_uuid(), $1, $2, true, $3, now() - interval '60 days', now()) returning id`,
    [name, email, role],
  );
  return u?.id as string;
}

export async function addCourse(title: string, doc: object, state = "approved") {
  const [c] = await sql<{ id: string }>(
    `insert into courses (title, state, draft, published_version) values ($1, $2, $3, 1) returning id`,
    [title, state, JSON.stringify(doc)],
  );
  await sql(`insert into course_versions (course_id, version, content) values ($1, 1, $2)`, [
    c?.id,
    JSON.stringify(doc),
  ]);
  return c?.id as string;
}

export const QUESTIONS: [string, string, boolean][] = [
  ["The fire triangle", "A fire needs heat, fuel and oxygen to keep burning.", true],
  ["The fire triangle", "Removing any one side of the fire triangle puts the fire out.", true],
  ["The fire triangle", "Smoke is one of the three sides of the fire triangle.", false],
  ["The fire triangle", "Keeping waste paper away from heaters removes a source of fuel.", true],
  ["Extinguishers", "A water extinguisher is safe to use on an electrical fire.", false],
  ["Extinguishers", "Carbon dioxide extinguishers are suitable for electrical fires.", true],
  ["Extinguishers", "You should only tackle a fire if it is small and you have a clear way out.", true],
  ["Extinguishers", "A foam extinguisher has a cream label.", true],
  ["Extinguishers", "You should test an extinguisher by firing it briefly before an emergency.", false],
  ["Evacuation", "You should collect your belongings before leaving the building.", false],
  ["Evacuation", "Lifts must not be used during a fire evacuation.", true],
  ["Evacuation", "Fire doors may be propped open on hot days.", false],
  ["Evacuation", "Everyone should go to the assembly point and wait to be accounted for.", true],
];

export async function seedNorthfield() {
  await sql(`truncate table session, account, verification, rate_limit, request_limits, settings, setting_changes,
    audit_events, groups, courses, course_files, scorm_packages, scorm_package_files, scorm_attempts, question_banks,
    questions, question_versions, question_responses, exam_attempts, enrolments, item_progress, certificates,
    review_rounds, review_reviewers, review_comments, sign_in_events, learning_time, person_notes, group_managers,
    person_fields, policy_versions, policy_acceptances, email_sends, help_requests,
    integration_connections, integration_calls, integration_enrolments, integration_idempotency, integration_people,
    sso_connection_state, sso_domains, sso_people, webhook_attempts, webhook_messages, webhook_state, purchases,
    purchase_messages, hosting_days, "user" restart identity cascade`);
  // A published privacy notice, which a site needs before learners can use it (ASVS 8.3.3); nobody is asked about it.
  await sql(
    `insert into policy_versions (doc, version, body, changes, reaccept) values ('privacy', 1, 'Northfield Academy keeps your learning records to run your training.', '', false)`,
  );
  await sql(
    `insert into settings (key, value) values ('help', '{"tourOn": false, "planOn": false, "requestsOn": true, "answeredBy": "groupLeads", "phoneOn": true, "phone": "0161 496 0142", "phoneHours": "Monday to Friday, 9am to 5pm"}')`,
  );
  await sql(`insert into settings (key, value) values ('site', $1)`, [
    JSON.stringify({ name: "Northfield Academy", supportEmail: "help@northfield.example" }),
  ]);

  const adminId = await person(ADMIN.name, ADMIN.email, "admin");
  const leadId = await person(LEAD.name, LEAD.email);
  const reviewerId = await person(REVIEWER.name, REVIEWER.email, "reviewer");
  const ids: string[] = [];
  for (const p of LEARNERS) ids.push(await person(p.name, p.email));

  const groups = [
    ["North West team", "NW-01", leadId],
    ["Yorkshire team", "YK-02", null],
    ["Partner colleges", "PC-03", null],
  ] as const;
  const groupIds: string[] = [];
  for (const [name, ref, lead] of groups) {
    const [g] = await sql<{ id: string }>(
      `insert into groups (name, ref, description, lead_user_id) values ($1, $2, '', $3) returning id`,
      [name, ref, lead],
    );
    groupIds.push(g?.id as string);
  }
  for (const [i, id] of ids.entries())
    await sql(`insert into group_members (user_id, group_id) values ($1, $2)`, [id, groupIds[i % 3]]);
  await sql(`insert into group_members (user_id, group_id) values ($1, $2)`, [leadId, groupIds[0]]);

  const [bank] = await sql<{ id: string }>(
    `insert into question_banks (title) values ('Fire safety question bank') returning id`,
  );
  const bankId = bank?.id as string;
  const questionIds: { id: string; topic: string; content: object }[] = [];
  for (const [topic, text, answer] of QUESTIONS) {
    const content = {
      format: "truefalse",
      text,
      imageKey: "",
      imageAlt: "",
      topic,
      outcome: "",
      points: 1,
      feedbackRight: "",
      feedbackWrong: "",
      shuffle: false,
      answer,
    };
    const [q] = await sql<{ id: string }>(
      `insert into questions (bank_id, format, status, topic, content) values ($1, 'truefalse', 'ready', $2, $3) returning id`,
      [bankId, topic, JSON.stringify(content)],
    );
    await sql(`insert into question_versions (question_id, version, content) values ($1, 1, $2)`, [
      q?.id,
      JSON.stringify(content),
    ]);
    questionIds.push({ id: q?.id as string, topic, content });
  }

  const fire = await addCourse(
    "Fire Safety Essentials",
    course(
      "Fire Safety Essentials",
      "How fires start, how to prevent them and what to do if the alarm sounds.",
      1.5,
      { examBank: bankId, icon: ["flame", "red"] },
    ),
    "draft",
  );
  const handling = await addCourse(
    "Manual Handling at Work",
    course("Manual Handling at Work", "Lift, carry and move loads without hurting yourself or others.", 1, {
      icon: ["box", "orange"],
    }),
  );
  const data = await addCourse(
    "Data Protection Basics",
    course(
      "Data Protection Basics",
      "Look after personal information the way the law and our learners expect.",
      1,
      { icon: ["padlock", "blue"] },
    ),
  );
  const firstAid = await addCourse(
    "First Aid Awareness",
    course("First Aid Awareness", "What to do in the first few minutes, until help arrives.", 2, {
      examBank: bankId,
      icon: ["cross", "green"],
    }),
  );
  const leading = await addCourse(
    "Leading Safe Teams",
    course(
      "Leading Safe Teams",
      "For team leaders: setting the tone, spotting risks early and acting on concerns.",
      3,
      { cert: false, icon: ["person", "purple"] },
    ),
    "in_review",
  );

  // Enrolments with a realistic spread: finished, in progress, not started and overdue.
  const day = 86_400_000;
  const now = Date.now();
  const enrol = async (
    courseId: string,
    userId: string,
    status: string,
    startedDaysAgo: number | null,
    dueInDays: number | null,
    done: string[] = [],
  ) => {
    const [e] = await sql<{ id: string }>(
      `insert into enrolments (course_id, user_id, course_version, source, status, enrolled_at, started_at, completed_at, due_at)
       values ($1, $2, 1, 'admin', $3, $4, $5, $6, $7) returning id`,
      [
        courseId,
        userId,
        status,
        new Date(now - 45 * day),
        startedDaysAgo === null ? null : new Date(now - startedDaysAgo * day),
        status === "completed" ? new Date(now - Math.max(1, (startedDaysAgo ?? 10) - 3) * day) : null,
        dueInDays === null ? null : new Date(now + dueInDays * day),
      ],
    );
    for (const item of done)
      await sql(`insert into item_progress (enrolment_id, item_id) values ($1, $2)`, [e?.id, item]);
    return e?.id as string;
  };
  const all = ["page-why", "page-checks", "page-scenarios"];
  for (const [i, id] of ids.entries()) {
    const r = i % 6;
    await enrol(
      fire,
      id,
      r < 3 ? "completed" : "active",
      r < 5 ? 20 - i : null,
      r === 4 ? -4 : 14,
      r < 3 ? [...all, "final-exam"] : r < 5 ? ["page-why"] : [],
    );
    await enrol(
      handling,
      id,
      r % 2 === 0 ? "completed" : "active",
      15,
      r === 3 ? -2 : 21,
      r % 2 === 0 ? all : ["page-why", "page-checks"],
    );
    if (i % 3 === 0) await enrol(data, id, "active", null, 30);
  }
  // Amira, the sample learner: one finished, one in progress, one to start.
  const amira = ids[0] as string;
  await sql(`delete from enrolments where user_id = $1`, [amira]);
  const amiraFire = await enrol(fire, amira, "completed", 12, null, [...all, "final-exam"]);
  await enrol(handling, amira, "active", 3, 9, ["page-why"]);
  await enrol(firstAid, amira, "active", null, 25);
  await sql(
    `insert into certificates (number, enrolment_id, user_id, course_id, course_version, learner_name, course_title, organisation, cpd_hours, completed_at, expires_at)
     values ('NFAC-2026-0147', $1, $2, $3, 1, $4, 'Fire Safety Essentials', 'Northfield Academy', 1.5, now() - interval '9 days', now() + interval '356 days')`,
    [amiraFire, amira, fire, LEARNER.name],
  );

  // Exam attempts with results by topic.
  const attempt = async (userId: string, right: Record<string, [number, number]>, minutesAgo: number) => {
    // The paper follows the plan (3, 4 and 3 by topic); the first "right" answers in each topic are correct.
    const paper = [
      ...questionIds.filter((q) => q.topic === "The fire triangle").slice(0, 3),
      ...questionIds.filter((q) => q.topic === "Extinguishers").slice(0, 4),
      ...questionIds.filter((q) => q.topic === "Evacuation").slice(0, 3),
    ];
    const answers: Record<string, object> = {};
    const marks: Record<string, object> = {};
    const seen: Record<string, number> = {};
    for (const q of paper) {
      seen[q.topic] = (seen[q.topic] ?? 0) + 1;
      const correct = (seen[q.topic] ?? 0) <= (right[q.topic]?.[0] ?? 0);
      const truth = (q.content as { answer: boolean }).answer;
      answers[q.id] = { format: "truefalse", answer: correct ? truth : !truth };
      marks[q.id] = { correct, score: correct ? 1 : 0 };
    }
    const drawn = paper.map((q) => ({
      questionId: q.id,
      version: 1,
      topic: q.topic,
      format: "truefalse",
      content: q.content,
      presented: {
        format: "truefalse",
        text: (q.content as { text: string }).text,
        imageKey: "",
        imageAlt: "",
      },
      matchKey: {},
    }));
    const topics = Object.entries(right).map(([name, [r, t]]) => ({
      name,
      score: r,
      max: t,
      right: r,
      total: t,
      percent: Math.round((r / t) * 100),
    }));
    const score = topics.reduce((s, t) => s + t.right, 0);
    const max = topics.reduce((s, t) => s + t.total, 0);
    await sql(
      `insert into exam_attempts (course_id, course_version, item_id, user_id, number, questions, answers, started_at, submitted_at, score, max_score, percent, passed, results)
       values ($1, 1, 'final-exam', $2, 1, $3, $10, now() - make_interval(mins => $4 + 18), now() - make_interval(mins => $4), $5, $6, $7, $8, $9)`,
      [
        fire,
        userId,
        JSON.stringify(drawn),
        minutesAgo,
        score,
        max,
        Math.round((score / max) * 100),
        score / max >= 0.7,
        JSON.stringify({ topics, outcomes: [], marks }),
        JSON.stringify(answers),
      ],
    );
  };
  await attempt(amira, { "The fire triangle": [3, 3], Extinguishers: [3, 4], Evacuation: [2, 3] }, 9 * 1440);
  for (const [i, id] of ids.slice(1, 8).entries())
    await attempt(
      id,
      { "The fire triangle": [3, 3], Extinguishers: [(i % 4) + 1, 4], Evacuation: [i % 2 ? 3 : 2, 3] },
      (i + 2) * 1440,
    );

  // Learning time over the last month, for the dashboard and reports.
  for (const [i, id] of ids.entries())
    for (let d = 0; d < 28; d += 1 + (i % 4)) {
      const dayKey = new Date(now - d * day).toISOString().slice(0, 10);
      await sql(
        `insert into learning_time (user_id, course_id, day, seconds, sessions) values ($1, $2, $3, $4, 1) on conflict do nothing`,
        [id, d % 2 ? handling : fire, dayKey, 600 + ((i * 37 + d * 53) % 1800)],
      );
    }
  for (const [i, id] of ids.entries())
    await sql(
      `insert into sign_in_events (user_id, kind, device, at) values ($1, 'link', 'Chrome on Windows', now() - make_interval(hours => $2))`,
      [id, (i * 7) % 200],
    );

  // A course out for expert review, with comments pinned to its content.
  const [round] = await sql<{ id: string }>(
    `insert into review_rounds (course_id, number, content, sources, note, due_at, sent_by)
     values ($1, 1, (select content from course_versions where course_id = $1), '[]', 'Please check the scenarios in module 2 against current guidance.', now() + interval '5 days', $2) returning id`,
    [leading, adminId],
  );
  await sql(`insert into review_reviewers (round_id, user_id) values ($1, $2), ($1, $3)`, [
    round?.id,
    reviewerId,
    adminId,
  ]);
  const comment = async (author: string, anchor: object, text: string, minutesAgo: number) =>
    sql(
      `insert into review_comments (course_id, round_id, author_id, anchor, text, created_at) values ($1, $2, $3, $4, $5, now() - make_interval(mins => $6))`,
      [leading, round?.id, author, JSON.stringify(anchor), text, minutesAgo],
    );
  await comment(
    reviewerId,
    {
      kind: "item",
      itemId: "page-why",
      blockId: "block-why-2",
      quote: "Every year, people are hurt at work",
    },
    "Worth adding the latest figure here; it makes the point land.",
    180,
  );
  await comment(
    reviewerId,
    {
      kind: "item",
      itemId: "page-why",
      blockId: "block-why-3",
      quote: "If you are ever unsure, stop and ask.",
    },
    "Good. Could we name who to ask, for example the duty manager?",
    150,
  );
  await comment(
    adminId,
    { kind: "item", itemId: "page-scenarios", blockId: "block-scen-1", quote: "" },
    "Scenario 2 needs a clearer outcome.",
    90,
  );

  // A help request waiting for a reply.
  const [hr] = await sql<{ id: string }>(
    `insert into help_requests (user_id, path, place_label, course_id, item_id, created_at, updated_at) values ($1, $2, 'Manual Handling at Work: Everyday checks', $3, 'page-checks', now() - interval '2 hours', now() - interval '2 hours') returning id`,
    [ids[4], `/learn/${handling}`, handling],
  );
  await sql(
    `insert into help_request_messages (request_id, author_id, body, created_at) values ($1, $2, $3, now() - interval '2 hours')`,
    [
      hr?.id,
      ids[4],
      "The video on page 2 will not play on my work laptop. Is there another way to watch it?",
    ],
  );

  return { adminId, leadId, amira, fire, handling, data, firstAid, leading, bankId, groupIds };
}
