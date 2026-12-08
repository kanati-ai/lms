import { courseFamily } from "../app/config/accent";
import { builtInIcon } from "../app/config/course-icon";
import { sql } from "./db";
import { seedDemo } from "./demo";
import { ADMIN, course, LEARNER, person } from "./seed";

/**
 * The data behind the website's pictures (03-website.spec.ts): the demo data the live demo site runs on (100
 * made-up learners at every stage, demo.ts), with what the pictures need on top. Everything is made up.
 *
 * On top of the demo: the academy's name and contact address; certificates in its name; an icon that fits each
 * course; an administrator (Priya Shah); a learner (Amira Hassan) with courses finished, under way and to start;
 * more reviewers' comments on the course out for review; and a new course being built, "Customer Service Basics".
 */

export const BUILD_COURSE = "Customer Service Basics";

const ICONS: [title: string, picture: string, background: string][] = [
  ["Fire Safety Essentials", "flame", "red"],
  ["Data Protection Basics", "padlock", "blue"],
  ["Manual Handling at Work", "box", "orange"],
  ["First Aid Awareness", "cross", "green"],
  ["Information Security Essentials", "screen-lock", "slate"],
  ["Leading Safe Teams", "person", "purple"],
  [BUILD_COURSE, "headset", "teal"],
];

const DAY = 86_400_000;
const daysAgo = (n: number) => new Date(Date.now() - n * DAY);
const idOf = async (title: string) =>
  (await sql<{ id: string }>(`select id from courses where title = $1`, [title]))[0]?.id as string;

/** The new course part-way through the builder: its brief and outline are done, and pages are being written. */
function customerService() {
  const doc = course(
    BUILD_COURSE,
    "Answer customers well, choose the right way to reply and check before you send.",
    1,
  );
  doc.details.description =
    "For anyone who answers customers by phone, email, chat or in person. Most complaints start with a quick first reply nobody checked. This course shows you how to answer the question asked, how to choose the right way to reply, and the checks to make before every reply.";
  doc.details.outcomes = [
    "Answer the question the customer asked",
    "Choose the right way to reply",
    "Check a reply before sending it",
  ];
  doc.details.durationMinutes = 40;
  doc.rules.completion = "required";
  doc.modules = [
    {
      id: "module-one",
      title: "Before you answer",
      intro: "",
      opens: "straight",
      opensOn: "",
      items: [
        {
          id: "page-why",
          kind: "page",
          title: "Why first replies matter",
          required: true,
          doneWhen: "marked",
          blocks: [
            { id: "block-why-1", type: "heading", text: "Most complaints start with the first reply" },
            {
              id: "block-why-2",
              type: "text",
              text: "A slow or careless first reply remains one of the most frequent causes of complaints from customers, and a significant proportion of them follow a quick answer that did not address the question the customer actually asked.",
            },
            {
              id: "block-why-3",
              type: "callout",
              text: "If you can answer the question now, answer it now.",
            },
            {
              id: "block-why-4",
              type: "text",
              text: "This part covers how to answer the question asked, how to choose the right way to reply, and the checks to make before you send.",
            },
          ],
        },
        {
          id: "page-checks",
          kind: "page",
          title: "Choosing the right channel",
          required: true,
          doneWhen: "marked",
          blocks: [
            {
              id: "block-checks-1",
              type: "text",
              text: "Phone, email, chat and letters each suit different questions.",
            },
          ],
        },
      ],
    },
    {
      id: "module-two",
      title: "Handling a complaint",
      intro: "",
      opens: "straight",
      opensOn: "",
      items: [
        {
          id: "page-scenarios",
          kind: "page",
          title: "Checks before every reply",
          required: true,
          doneWhen: "marked",
          blocks: [
            {
              id: "block-scen-1",
              type: "text",
              text: "Name, account, the question asked and any promise made: what to check, and what to do if something does not match.",
            },
          ],
        },
        {
          id: "page-falls",
          kind: "page",
          title: "If a customer is upset",
          required: true,
          doneWhen: "marked",
          blocks: [
            {
              id: "block-falls-1",
              type: "text",
              text: "Listen first, do not argue, and log it the same day.",
            },
          ],
        },
      ],
    },
  ];
  return doc;
}

/**
 * Each course's icon: a picture that fits it, in a colour of its own (as the website's pictures show it), or, given
 * an academy's main colour, in that colour and its two neighbours, the shades the site gives courses without a
 * colour of their own (the branded Homes).
 */
export async function courseIcons(brand?: string) {
  const family = brand ? courseFamily(brand) : null;
  for (const [i, [title, picture, background]] of ICONS.entries()) {
    const own = builtInIcon(picture, background);
    const shade = family?.[[1, 0, 0, 1, 2, 2, 0][i] ?? 0];
    const icon = JSON.stringify(own && shade ? { ...own, from: shade.from, to: shade.to } : own);
    await sql(`update courses set draft = jsonb_set(draft, '{details,icon}', $2::jsonb) where title = $1`, [
      title,
      icon,
    ]);
    await sql(
      `update course_versions v set content = jsonb_set(content, '{details,icon}', $2::jsonb)
       from courses c where c.id = v.course_id and c.title = $1`,
      [title, icon],
    );
  }
}

export async function seedWebsite() {
  await seedDemo(100);
  // A published privacy notice, which a site needs before learners can use it (ASVS 8.3.3); nobody is asked about it.
  await sql(
    `insert into policy_versions (doc, version, body, changes, reaccept) values ('privacy', 1, 'Northfield Academy keeps your learning records to run your training.', '', false)
     on conflict do nothing`,
  );

  // The academy: its name, contact address and certificates in its name.
  await sql(`insert into settings (key, value) values ('site', $1)`, [
    JSON.stringify({ name: "Northfield Academy", supportEmail: "help@northfield.example" }),
  ]);
  await sql(
    `update settings set value = jsonb_set(value, '{contactEmail}', '"help@northfield.example"') where key = 'help'`,
  );
  await sql(
    `update certificates set organisation = 'Northfield Academy', number = 'NFAC-2026-' || right(number, 4)`,
  );

  // No first-visit tour over the pictures.
  await sql(`update settings set value = value || '{"tourOn": false}'::jsonb where key = 'help'`);

  // A site in steady use this month: the demo's finished courses all date from before yesterday, so some
  // learners part-way through finish over the last ten days, each with the certificate the site would issue;
  // and half of those overdue have since had their due dates moved on, as administrators do.
  const finished = await sql<{ id: string; user_id: string; course_id: string; completed_at: Date }>(
    `with picked as (
       select e.id, row_number() over (order by md5(e.id::text)) as n from enrolments e
       join courses c on c.id = e.course_id
       where e.status = 'active' and e.started_at is not null and c.state = 'approved')
     update enrolments e set status = 'completed', completed_at = now() - make_interval(mins => (case picked.n when 1 then 25 when 2 then 70 when 3 then 160 else picked.n * 270 end)::int)
     from picked where e.id = picked.id and picked.n <= 50
     returning e.id, e.user_id, e.course_id, e.completed_at`,
  );
  const [{ last } = { last: 0 }] = await sql<{ last: number }>(
    `select coalesce(max(substr(number, 11)::int), 0) as last from certificates`,
  );
  for (const [i, e] of finished.entries()) {
    await sql(
      `insert into item_progress (enrolment_id, item_id)
       select $1, x from unnest(array['page-why', 'page-checks', 'page-scenarios', 'final-exam']) x
       where not exists (select 1 from item_progress p where p.enrolment_id = $1 and p.item_id = x)`,
      [e.id],
    );
    await sql(
      `insert into certificates (number, enrolment_id, user_id, course_id, course_version, learner_name, course_title, organisation, cpd_hours, completed_at, expires_at)
       select $1, $2, u.id, c.id, 1, u.name, c.title, 'Northfield Academy', 1, $3, $3::timestamptz + interval '365 days'
       from "user" u, courses c where u.id = $4 and c.id = $5`,
      [`NFAC-2026-${String(last + i + 1).padStart(4, "0")}`, e.id, e.completed_at, e.user_id, e.course_id],
    );
  }
  await sql(
    `update enrolments set due_at = now() + make_interval(days => 10 + (abs(hashtext(id::text)) % 20))
     where status = 'active' and due_at < now() and abs(hashtext(id::text)) % 2 = 0`,
  );

  // A new course being built: drafted, never published, no learners yet.
  const admin = await person(ADMIN.name, ADMIN.email, "admin");
  await sql(`update "user" set name = 'Priya Sharma' where name = $1 and email <> $2`, [
    ADMIN.name,
    ADMIN.email,
  ]);
  await sql(`insert into courses (title, state, draft, created_by) values ($1, 'draft', $2, $3)`, [
    BUILD_COURSE,
    JSON.stringify(customerService()),
    admin,
  ]);

  // An icon that fits each course, in place of the automatic one.
  await courseIcons();

  // Amira, a learner in the Operations team: two courses finished with certificates, two under way, one to start.
  const amira = await person(LEARNER.name, LEARNER.email);
  await sql(`update "user" set created_at = now() - interval '70 days' where id = $1`, [amira]);
  await sql(
    `insert into group_members (user_id, group_id) select $1, id from groups where name = 'Operations'`,
    [amira],
  );
  const all = ["page-why", "page-checks", "page-scenarios"];
  const enrol = async (
    title: string,
    status: "completed" | "active",
    started: number | null,
    completed: number | null,
    due: number,
    done: string[],
  ) => {
    const [e] = await sql<{ id: string }>(
      `insert into enrolments (course_id, user_id, course_version, source, status, enrolled_at, started_at, completed_at, due_at)
       values ($1, $2, 1, 'group', $3, $4, $5, $6, $7) returning id`,
      [
        await idOf(title),
        amira,
        status,
        daysAgo(45),
        started === null ? null : daysAgo(started),
        completed === null ? null : daysAgo(completed),
        new Date(Date.now() + due * DAY),
      ],
    );
    for (const item of done)
      await sql(`insert into item_progress (enrolment_id, item_id) values ($1, $2)`, [e?.id, item]);
    return e?.id as string;
  };
  const [{ n } = { n: 0 }] = await sql<{ n: number }>(
    `select coalesce(max(substr(number, 11)::int), 0) as n from certificates`,
  );
  const certificate = async (enrolment: string, title: string, completed: number, cpd: number, no: number) =>
    sql(
      `insert into certificates (number, enrolment_id, user_id, course_id, course_version, learner_name, course_title, organisation, cpd_hours, completed_at, expires_at)
       values ($1, $2, $3, $4, 1, $5, $6, 'Northfield Academy', $7, $8, $9)`,
      [
        `NFAC-2026-${String(no).padStart(4, "0")}`,
        enrolment,
        amira,
        await idOf(title),
        LEARNER.name,
        title,
        cpd,
        daysAgo(completed),
        new Date(daysAgo(completed).getTime() + 365 * DAY),
      ],
    );
  const security = await enrol("Information Security Essentials", "completed", 38, 31, 15, all);
  await certificate(security, "Information Security Essentials", 31, 1, n + 1);
  const fire = await enrol("Fire Safety Essentials", "completed", 20, 9, 15, [...all, "final-exam"]);
  await certificate(fire, "Fire Safety Essentials", 9, 1.5, n + 2);
  await enrol("Manual Handling at Work", "active", 3, null, 9, ["page-why"]);
  await enrol("Data Protection Basics", "active", 6, null, 20, ["page-why", "page-checks"]);
  await enrol("First Aid Awareness", "active", null, null, 25, []);
  const topics = [
    { name: "The fire triangle", right: 3, total: 3 },
    { name: "Extinguishers", right: 3, total: 4 },
    { name: "Evacuation", right: 2, total: 3 },
  ].map((t) => ({ ...t, score: t.right, max: t.total, percent: Math.round((t.right / t.total) * 100) }));
  await sql(
    `insert into exam_attempts (course_id, course_version, item_id, user_id, number, questions, answers, started_at, submitted_at, score, max_score, percent, passed, results)
     values ($1, 1, 'final-exam', $2, 1, '[]', '{}', $3, $4, 8, 10, 80, true, $5)`,
    [
      await idOf("Fire Safety Essentials"),
      amira,
      new Date(daysAgo(9).getTime() - 18 * 60_000),
      daysAgo(9),
      JSON.stringify({ topics, outcomes: [], marks: {} }),
    ],
  );
  for (let d = 0; d < 40; d += 2 + (d % 3))
    await sql(
      `insert into learning_time (user_id, course_id, day, seconds, sessions) values ($1, $2, $3, $4, 1) on conflict do nothing`,
      [
        amira,
        await idOf(d < 8 ? "Manual Handling at Work" : "Fire Safety Essentials"),
        daysAgo(d).toISOString().slice(0, 10),
        900 + ((d * 337) % 1500),
      ],
    );

  // The course out for review: sent by Priya, with comments from both reviewers.
  const leading = await idOf("Leading Safe Teams");
  const [round] = await sql<{ id: string }>(`select id from review_rounds where course_id = $1`, [leading]);
  await sql(`update review_rounds set sent_by = $2, sent_at = now() - interval '2 days' where id = $1`, [
    round?.id,
    admin,
  ]);
  await sql(`insert into review_reviewers (round_id, user_id) values ($1, $2)`, [round?.id, admin]);
  const [helen] = await sql<{ id: string }>(`select id from "user" where name = 'Dr Helen Marsh'`);
  await sql(`update review_comments set created_at = now() - interval '26 hours' where round_id = $1`, [
    round?.id,
  ]);
  for (const [author, anchor, text, hours] of [
    [
      helen?.id,
      {
        kind: "item",
        itemId: "page-why",
        blockId: "block-why-3",
        quote: "If you are ever unsure, stop and ask.",
      },
      "Good. Could we name who to ask, for example the duty manager?",
      22,
    ],
    [
      helen?.id,
      { kind: "item", itemId: "page-scenarios", blockId: "block-scen-1", quote: "" },
      "Scenario 2 should end with what the team leader does next, not just what went wrong.",
      20,
    ],
    [
      admin,
      { kind: "item", itemId: "page-checks", blockId: "block-checks-1", quote: "Five checks" },
      "Can we add a photo of each check from the warehouse floor?",
      3,
    ],
  ] as const)
    await sql(
      `insert into review_comments (course_id, round_id, author_id, anchor, text, created_at) values ($1, $2, $3, $4, $5, now() - make_interval(hours => $6))`,
      [leading, round?.id, author, JSON.stringify(anchor), text, hours],
    );
}
