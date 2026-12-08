import { emailKeys } from "../app/config/notifications";
import { FIRST, LAST, random } from "../app/server/demo/names";
import { sql } from "./db";
import { addCourse, course, person, QUESTIONS } from "./seed";

/**
 * Demonstration data for a demo site (the live Kanati site at first): 100 made-up learners in five teams,
 * at every stage of their learning, with two months of activity behind them. No real people. Automatic emails
 * are switched off, because the learners' addresses are made up; sign-in emails still work.
 */

const DAY = 86_400_000;
const TEAMS = ["Sales", "Operations", "Customer service", "Finance", "Partners"];

export async function seedDemo(count = 100) {
  const rnd = random(20261108);
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)] as T;
  await sql(`truncate table session, account, verification, rate_limit, request_limits, settings, setting_changes,
    audit_events, groups, courses, course_files, scorm_packages, scorm_package_files, scorm_attempts, question_banks,
    questions, question_versions, question_responses, exam_attempts, enrolments, item_progress, certificates,
    review_rounds, review_reviewers, review_comments, sign_in_events, learning_time, person_notes, group_managers,
    person_fields, policy_versions, policy_acceptances, email_sends, help_requests, "user" restart identity cascade`);
  // Automatic emails off: the learners' addresses are made up. Sign-in emails are always sent.
  const off = Object.fromEntries(emailKeys.filter((k) => k !== "signIn").map((k) => [k, { on: false }]));
  await sql(`insert into settings (key, value) values ('notifications', $1)`, [JSON.stringify(off)]);
  await sql(`insert into settings (key, value) values ('help', $1)`, [
    JSON.stringify({ requestsOn: true, emailOn: true, contactEmail: "hello@kanati.ai" }),
  ]);

  // People: 100 learners, a lead for each team and a subject expert who reviews courses.
  const now = Date.now();
  const used = new Set<string>();
  const learners: { id: string; name: string; team: number }[] = [];
  while (learners.length < count) {
    const name = `${pick(FIRST)} ${pick(LAST)}`;
    if (used.has(name)) continue;
    used.add(name);
    const email = `${name.toLowerCase().replace(/[^a-z]+/g, ".")}@example.com`;
    learners.push({ id: await person(name, email), name, team: learners.length % TEAMS.length });
  }
  await sql(`update "user" set created_at = now() - make_interval(days => 10 + (random() * 80)::int)`);
  const reviewerId = await person("Dr Helen Marsh", "helen.marsh@example.com", "reviewer");
  const groupIds: string[] = [];
  for (const [i, team] of TEAMS.entries()) {
    const lead = learners[i] as { id: string };
    const [g] = await sql<{ id: string }>(
      `insert into groups (name, ref, description, lead_user_id) values ($1, $2, '', $3) returning id`,
      [team, `T${String(i + 1).padStart(2, "0")}`, lead.id],
    );
    groupIds.push(g?.id as string);
  }
  for (const l of learners)
    await sql(`insert into group_members (user_id, group_id) values ($1, $2)`, [l.id, groupIds[l.team]]);

  // Courses, and a question bank for the exams.
  const [bank] = await sql<{ id: string }>(
    `insert into question_banks (title) values ('Fire safety question bank') returning id`,
  );
  const bankId = bank?.id as string;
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
  }
  const C = {
    fire: await addCourse(
      "Fire Safety Essentials",
      course(
        "Fire Safety Essentials",
        "How fires start, how to prevent them and what to do if the alarm sounds.",
        1.5,
        { examBank: bankId },
      ),
    ),
    data: await addCourse(
      "Data Protection Basics",
      course(
        "Data Protection Basics",
        "Look after personal information the way the law and your customers expect.",
        1,
      ),
    ),
    handling: await addCourse(
      "Manual Handling at Work",
      course("Manual Handling at Work", "Lift, carry and move loads without hurting yourself or others.", 1),
    ),
    firstAid: await addCourse(
      "First Aid Awareness",
      course("First Aid Awareness", "What to do in the first few minutes, until help arrives.", 2, {
        examBank: bankId,
      }),
    ),
    security: await addCourse(
      "Information Security Essentials",
      course(
        "Information Security Essentials",
        "Spot phishing, protect passwords and report incidents quickly.",
        1,
      ),
    ),
  };
  const leading = await addCourse(
    "Leading Safe Teams",
    course(
      "Leading Safe Teams",
      "For team leaders: setting the tone, spotting risks early and acting on concerns.",
      3,
      { cert: false },
    ),
    "in_review",
  );

  const all = ["page-why", "page-checks", "page-scenarios"];
  const withExam = new Set([C.fire, C.firstAid]);
  const topics = ["The fire triangle", "Extinguishers", "Evacuation"];
  let certNo = 1;
  for (const l of learners) {
    const assigned = [C.fire, C.data];
    if (l.team === 1 || l.team === 2) assigned.push(C.handling);
    if (l.team === 0 || l.team === 3 || l.team === 4) assigned.push(C.security);
    if (rnd() < 0.4) assigned.push(C.firstAid);
    for (const courseId of assigned) {
      const r = rnd();
      const stage = r < 0.45 ? "done" : r < 0.7 ? "going" : r < 0.88 ? "new" : "overdue";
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
            ? enrolled + 60 * DAY
            : now + (5 + Math.floor(rnd() * 40)) * DAY;
      const [e] = await sql<{ id: string }>(
        `insert into enrolments (course_id, user_id, course_version, source, status, enrolled_at, started_at, completed_at, due_at)
         values ($1, $2, 1, 'group', $3, $4, $5, $6, $7) returning id`,
        [
          courseId,
          l.id,
          stage === "done" ? "completed" : "active",
          new Date(enrolled),
          started && new Date(started),
          completed && new Date(completed),
          new Date(due),
        ],
      );
      const done =
        stage === "done"
          ? all
          : stage === "going" || stage === "overdue"
            ? all.slice(0, 1 + Math.floor(rnd() * 2))
            : [];
      for (const item of done)
        await sql(`insert into item_progress (enrolment_id, item_id) values ($1, $2)`, [e?.id, item]);
      if (withExam.has(courseId) && (stage === "done" || (stage === "going" && rnd() < 0.3))) {
        // A first attempt, sometimes failed and then passed.
        const tries = stage === "done" && rnd() < 0.2 ? 2 : 1;
        for (let n = 1; n <= tries; n++) {
          const pass = stage === "done" && n === tries;
          const res = topics.map((name, i) => {
            const total = i === 1 ? 4 : 3;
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
          const at = (completed ?? now - 2 * DAY) - (tries - n) * 2 * DAY;
          await sql(
            `insert into exam_attempts (course_id, course_version, item_id, user_id, number, questions, answers, started_at, submitted_at, score, max_score, percent, passed, results)
             values ($1, 1, 'final-exam', $2, $3, '[]', '{}', $4, $5, $6, 10, $7, $8, $9)`,
            [
              courseId,
              l.id,
              n,
              new Date(at - 18 * 60_000),
              new Date(at),
              score,
              score * 10,
              score >= 7,
              JSON.stringify({ topics: res, outcomes: [], marks: {} }),
            ],
          );
        }
      }
      if (stage === "done") {
        const title = Object.entries({
          "Fire Safety Essentials": C.fire,
          "Data Protection Basics": C.data,
          "Manual Handling at Work": C.handling,
          "First Aid Awareness": C.firstAid,
          "Information Security Essentials": C.security,
        }).find(([, id]) => id === courseId)?.[0] as string;
        // Most certificates last a year; a few were earned long ago and expire soon.
        const earned = rnd() < 0.08 ? now - 340 * DAY : (completed as number);
        await sql(
          `insert into certificates (number, enrolment_id, user_id, course_id, course_version, learner_name, course_title, organisation, cpd_hours, completed_at, expires_at)
           values ($1, $2, $3, $4, 1, $5, $6, 'Kanati LMS demo', 1, $7, $8)`,
          [
            `DEMO-0000-${String(certNo++).padStart(4, "0")}`,
            e?.id,
            l.id,
            courseId,
            l.name,
            title,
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
        [l.id, pick(assigned), day, 300 + Math.floor(rnd() * 2400)],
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
  }

  // A course out for expert review, and a few help requests.
  const [round] = await sql<{ id: string }>(
    `insert into review_rounds (course_id, number, content, sources, note, due_at)
     values ($1, 1, (select content from course_versions where course_id = $1), '[]', 'Please check the scenarios in module 2.', now() + interval '5 days') returning id`,
    [leading],
  );
  await sql(`insert into review_reviewers (round_id, user_id) values ($1, $2)`, [round?.id, reviewerId]);
  await sql(
    `insert into review_comments (course_id, round_id, author_id, anchor, text) values ($1, $2, $3, $4, 'Worth adding a recent figure here; it makes the point land.')`,
    [
      leading,
      round?.id,
      reviewerId,
      JSON.stringify({
        kind: "item",
        itemId: "page-why",
        blockId: "block-why-2",
        quote: "Every year, people are hurt at work",
      }),
    ],
  );
  for (const [i, text] of [
    "The video on page 2 will not play on my work laptop.",
    "Can I get a copy of my certificate for my manager?",
    "The exam timer seemed to run out early.",
  ].entries()) {
    const l = learners[10 + i * 7] as { id: string };
    const [hr] = await sql<{ id: string }>(
      `insert into help_requests (user_id, path, place_label, course_id, created_at, updated_at) values ($1, $2, $3, $4, now() - make_interval(hours => $5), now() - make_interval(hours => $5)) returning id`,
      [l.id, `/learn/${C.fire}`, "Fire Safety Essentials", C.fire, 2 + i * 5],
    );
    await sql(
      `insert into help_request_messages (request_id, author_id, body, created_at) values ($1, $2, $3, now() - make_interval(hours => $4))`,
      [hr?.id, l.id, text, 2 + i * 5],
    );
  }
  return { learners: learners.length, courses: Object.keys(C).length + 1 };
}
