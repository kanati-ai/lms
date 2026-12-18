import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import type { Course } from "~/config/course-model";
import { DEMO_REFUSAL_START } from "~/config/demo";
import { describeDevice } from "~/config/device";
import { isEmailAddress } from "~/config/email-address";
import type { Drawn, ExamItem, ExamResult, TopicResult } from "~/config/exam-engine";
import { timesFrom } from "~/config/integrity";
import { type LogKind, logLabels } from "~/config/notifications";
import { type CustomType, DEMO_ADMIN, userTypeOf } from "~/config/permissions";
import { showValue } from "~/config/profile-fields";
import { rightAnswer } from "~/config/questions";
import type { Actor } from "~/config/store.server";
import {
  auditEvents,
  certificates,
  courses,
  deletionRequests,
  emailSends,
  enrolments,
  evidenceFiles,
  evidenceSubmissions,
  examAttemptEvents,
  examAttempts,
  examIntegrityFlags,
  formResponses,
  groupMembers,
  groups,
  itemProgress,
  learningTime,
  liveBookings,
  personActivity,
  personNotes,
  policyAcceptances,
  questionResponses,
  questions,
  scormAttempts,
  session,
  settingChanges,
  signInEvents,
  user,
} from "~/db/schema";
import { integrationsHeldAbout } from "~/integrations/registry.server";
import { PDFDocument, rgb, StandardFonts } from "~/lib/outside/pdf";
import { printable } from "~/server/certificates.server";
import { endClaudeConnections } from "~/server/claude-connect.server";
import type { Database } from "~/server/db";
import { queueSecurityNotice } from "~/server/email-queue.server";
import { followUpRows } from "~/server/learner-plan.server";
import { enrolmentProgress, publishedCourse, versionDoc } from "~/server/learning.server";
import { type Access, refuseOutranked } from "~/server/people.server";
import { ERASED_DOMAIN, emailIs, reindexPeople, sealedPerson } from "~/server/people-store.server";
import { eraseIdentity, heldAbout, withoutAnswerKeys } from "~/server/personal-data.server";
import { valuesFor } from "~/server/profile-fields.server";
import type { AppServices } from "~/server/services";

/**
 * A person's page (docs/features/person-page.md): what an administrator sees about one person, the actions
 * on them, and their data for export or deletion. Administrative actions are audited.
 */

type Result<T = object> = ({ ok: true; message: string } & T) | { ok: false; message: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DAY = 86_400_000;

async function audit(db: Database, actor: Actor, action: string, target: string, details: object) {
  await db.insert(auditEvents).values({ actorId: actor.id, actorKind: actor.kind, action, target, details });
}

export async function getPerson(db: Database, id: string, custom: readonly CustomType[]) {
  const [u] = await db.select().from(user).where(eq(user.id, id)).limit(1);
  if (!u) return null;
  const [activity] = await db.select().from(personActivity).where(eq(personActivity.userId, id)).limit(1);
  const memberOf = await db
    .select({ id: groups.id, name: groups.name })
    .from(groupMembers)
    .innerJoin(groups, eq(groups.id, groupMembers.groupId))
    .where(eq(groupMembers.userId, id))
    .orderBy(asc(groups.name));
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role ?? "learner",
    typeLabel: userTypeOf(u.role, custom).label,
    deactivated: Boolean(u.banned),
    joined: u.createdAt.toISOString(),
    lastSignedIn: activity?.lastSignedInAt.toISOString() ?? null,
    groups: memberOf,
  };
}

/** Exam attempts that count: handed in, and after any progress reset on that course. */
async function countedAttempts(db: Database, userId: string) {
  const resets = await db
    .select({ courseId: enrolments.courseId, resetAt: enrolments.resetAt })
    .from(enrolments)
    .where(eq(enrolments.userId, userId));
  const rows = await db
    .select({ a: examAttempts, course: courses.title })
    .from(examAttempts)
    .innerJoin(courses, eq(courses.id, examAttempts.courseId))
    .where(and(eq(examAttempts.userId, userId), isNotNull(examAttempts.submittedAt)))
    .orderBy(desc(examAttempts.submittedAt), desc(examAttempts.number));
  return rows.map((r) => ({
    ...r,
    counts: !resets.some((x) => x.courseId === r.a.courseId && x.resetAt && r.a.startedAt < x.resetAt),
  }));
}

/** Exam items (title, pass mark, attempts) of a course, from its published version or draft. */
async function examsOf(db: Database, courseId: string, cache: Map<string, ExamItem[]>) {
  if (!cache.has(courseId)) {
    const [c] = await db.select().from(courses).where(eq(courses.id, courseId)).limit(1);
    const doc = c
      ? ((c.publishedVersion !== null ? await versionDoc(db, courseId, c.publishedVersion) : null) ??
        (c.draft as Course))
      : null;
    cache.set(
      courseId,
      doc ? doc.modules.flatMap((m) => m.items).filter((i): i is ExamItem => i.kind === "exam") : [],
    );
  }
  return cache.get(courseId) ?? [];
}

const latestPerExam = <T extends { a: { courseId: string; itemId: string } }>(rows: T[]) => {
  const seen = new Set<string>();
  return rows.filter((r) => {
    const k = `${r.a.courseId}:${r.a.itemId}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

export async function personOverview(db: Database, userId: string, now = new Date()) {
  const rows = await db
    .select({ e: enrolments, title: courses.title })
    .from(enrolments)
    .innerJoin(courses, eq(courses.id, enrolments.courseId))
    .where(and(eq(enrolments.userId, userId), inArray(enrolments.status, ["active", "completed", "left"])))
    .orderBy(asc(courses.title));
  const docs = new Map<string, Course | null>();
  const list = [];
  for (const r of rows) {
    const p = await enrolmentProgress(db, r.e, now, docs);
    list.push({
      enrolmentId: r.e.id,
      courseId: r.e.courseId,
      title: r.title,
      status: p.status,
      percent: p.percent,
      due: r.e.dueAt?.toISOString() ?? null,
      accessEnds: r.e.accessEndsAt?.toISOString() ?? null,
      completedAt: r.e.completedAt?.toISOString() ?? null,
      cpd: p.doc?.details.cpdHours ?? null,
      exams: p.doc
        ? p.doc.modules.flatMap((m) =>
            m.items.filter((i) => i.kind === "exam").map((i) => ({ id: i.id, title: i.title })),
          )
        : [],
    });
  }
  // Only certificates that stand; one withdrawn when finishing was taken back is in the audit log (decision 0081).
  const certs = await db
    .select()
    .from(certificates)
    .where(and(eq(certificates.userId, userId), isNull(certificates.withdrawnAt)))
    .orderBy(desc(certificates.issuedAt));
  const attempts = (await countedAttempts(db, userId)).filter((r) => r.counts);
  const latest = latestPerExam(attempts);
  const time = await db
    .select({
      courseId: learningTime.courseId,
      seconds: sql<number>`sum(${learningTime.seconds})::int`,
      lastAt: sql<Date>`max(${learningTime.lastAt})`,
    })
    .from(learningTime)
    .where(
      and(
        eq(learningTime.userId, userId),
        gte(learningTime.day, new Date(now.getTime() - 30 * DAY).toISOString().slice(0, 10)),
      ),
    )
    .groupBy(learningTime.courseId);
  const lastActive = await db
    .select({ courseId: learningTime.courseId, at: sql<Date>`max(${learningTime.lastAt})` })
    .from(learningTime)
    .where(eq(learningTime.userId, userId))
    .groupBy(learningTime.courseId);
  // Warning signs.
  const flags: string[] = [];
  for (const c of list) {
    if (c.status === "Overdue") flags.push(`"${c.title}" is overdue (it was due ${shortDate(c.due)}).`);
    if (c.status !== "Complete" && c.status !== "Left") {
      const at = lastActive.find((t) => t.courseId === c.courseId)?.at;
      const since = at ? Math.floor((now.getTime() - new Date(at).getTime()) / DAY) : null;
      if (since !== null && since >= 14) flags.push(`Inactive on "${c.title}" for ${since} days.`);
      if (
        c.accessEnds &&
        new Date(c.accessEnds).getTime() - now.getTime() < 7 * DAY &&
        new Date(c.accessEnds) > now
      )
        flags.push(`Access to "${c.title}" ends on ${shortDate(c.accessEnds)}.`);
    }
  }
  const failsByExam = new Map<string, { course: string; n: number }>();
  for (const r of attempts)
    if (r.a.passed === false)
      failsByExam.set(`${r.a.courseId}:${r.a.itemId}`, {
        course: r.course,
        n: (failsByExam.get(`${r.a.courseId}:${r.a.itemId}`)?.n ?? 0) + 1,
      });
  for (const [k, v] of failsByExam) {
    const passedSince = attempts.some((r) => `${r.a.courseId}:${r.a.itemId}` === k && r.a.passed);
    if (v.n >= 2 && !passedSince) flags.push(`${v.n} failed attempts at the exam in "${v.course}".`);
  }
  const year = String(now.getUTCFullYear());
  return {
    courses: list,
    certificates: certs.map((c) => ({
      id: c.id,
      title: c.courseTitle,
      number: c.number,
      issuedAt: c.issuedAt.toISOString(),
    })),
    flags,
    figures: {
      courses: list.filter((c) => c.status !== "Left").length,
      completed: list.filter((c) => c.status === "Complete").length,
      overdue: list.filter((c) => c.status === "Overdue").length,
      averageExam: latest.length
        ? Math.round((latest.reduce((n, r) => n + (r.a.percent ?? 0), 0) / latest.length) * 10) / 10
        : null,
      secondsLast30: time.reduce((n, t) => n + t.seconds, 0),
      cpdThisYear: list.filter((c) => c.completedAt?.startsWith(year)).reduce((n, c) => n + (c.cpd ?? 0), 0),
    },
  };
}

const shortDate = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "Europe/London",
      })
    : "";

type TopicTotals = Map<string, { score: number; max: number; pass: number }>;
function addTopics(totals: TopicTotals, results: unknown, pass: number) {
  for (const t of ((results as { topics?: TopicResult[] } | null)?.topics ?? []) as TopicResult[]) {
    const cur = totals.get(t.name) ?? { score: 0, max: 0, pass };
    cur.score += t.score;
    cur.max += t.max;
    cur.pass = Math.max(cur.pass, pass);
    totals.set(t.name, cur);
  }
}
const pctOf = (x: { score: number; max: number }) =>
  x.max ? Math.round((x.score / x.max) * 1000) / 10 : null;

export async function personPerformance(db: Database, userId: string, groupId?: string) {
  const cache = new Map<string, ExamItem[]>();
  const attempts = await countedAttempts(db, userId);
  const counted = attempts.filter((r) => r.counts);
  const passOf = async (courseId: string, itemId: string) =>
    (await examsOf(db, courseId, cache)).find((e) => e.id === itemId)?.passMark ?? 70;
  // The person's topics, from their latest attempt at each exam.
  const mine: TopicTotals = new Map();
  for (const r of latestPerExam(counted))
    addTopics(mine, r.a.results, await passOf(r.a.courseId, r.a.itemId));
  // Their group's average, from each member's latest attempt at each exam.
  const [firstGroup] = await db
    .select({ id: groups.id, name: groups.name })
    .from(groupMembers)
    .innerJoin(groups, eq(groups.id, groupMembers.groupId))
    .where(and(eq(groupMembers.userId, userId), groupId ? eq(groupMembers.groupId, groupId) : undefined))
    .orderBy(asc(groups.name))
    .limit(1);
  const group: TopicTotals = new Map();
  if (firstGroup) {
    const members = (
      await db
        .select({ id: groupMembers.userId })
        .from(groupMembers)
        .where(eq(groupMembers.groupId, firstGroup.id))
    ).map((m) => m.id);
    const theirs = await db
      .select({ a: examAttempts })
      .from(examAttempts)
      .where(and(inArray(examAttempts.userId, members), isNotNull(examAttempts.submittedAt)))
      .orderBy(desc(examAttempts.submittedAt), desc(examAttempts.number));
    const seen = new Set<string>();
    for (const r of theirs) {
      const k = `${r.a.userId}:${r.a.courseId}:${r.a.itemId}`;
      if (seen.has(k)) continue;
      seen.add(k);
      addTopics(group, r.a.results, 70);
    }
  }
  const topics = [...mine.entries()]
    .map(([name, t]) => ({
      name,
      percent: pctOf(t),
      group: group.has(name) ? pctOf(group.get(name) as { score: number; max: number }) : null,
      pass: t.pass,
    }))
    .sort((a, b) => (b.percent ?? 0) - (a.percent ?? 0));
  const gaps = topics.filter((t) => t.percent !== null && t.percent < t.pass).map((t) => t.name);
  // Published courses whose exams draw on a gap topic, that the person is not on.
  const mineCourses = new Set(
    (await db.select({ id: enrolments.courseId }).from(enrolments).where(eq(enrolments.userId, userId))).map(
      (r) => r.id,
    ),
  );
  const suggestions: { id: string; title: string; topics: string[] }[] = [];
  if (gaps.length) {
    const published = await db
      .select({ id: courses.id })
      .from(courses)
      .where(and(eq(courses.isTemplate, false), isNotNull(courses.publishedVersion)));
    for (const c of published) {
      if (mineCourses.has(c.id)) continue;
      const pub = await publishedCourse(db, c.id);
      if (!pub) continue;
      const covered = pub.doc.modules
        .flatMap((m) => m.items)
        .flatMap((i) =>
          i.kind === "exam" ? i.plan.map((p) => p.topic) : i.kind === "check" ? [i.topic] : [],
        );
      const hit = gaps.filter((g) => covered.includes(g));
      if (hit.length) suggestions.push({ id: c.id, title: pub.doc.details.title, topics: hit });
    }
  }
  // Practice answers.
  const practice = await db
    .select({ r: questionResponses, topic: questions.topic })
    .from(questionResponses)
    .leftJoin(questions, eq(questions.id, questionResponses.questionId))
    .where(and(eq(questionResponses.userId, userId), eq(questionResponses.context, "check")))
    .orderBy(asc(questionResponses.answeredAt));
  const firstTry = new Map<string, boolean>();
  for (const p of practice) if (!firstTry.has(p.r.questionId)) firstTry.set(p.r.questionId, p.r.correct);
  const byTopic = new Map<string, { right: number; total: number }>();
  for (const p of practice) {
    const t = byTopic.get(p.topic || "No topic") ?? { right: 0, total: 0 };
    t.total += 1;
    t.right += p.r.correct ? 1 : 0;
    byTopic.set(p.topic || "No topic", t);
  }
  // Every attempt.
  const list = [];
  for (const r of attempts) {
    const exam = (await examsOf(db, r.a.courseId, cache)).find((e) => e.id === r.a.itemId);
    const topicsOf = ((r.a.results as { topics?: TopicResult[] } | null)?.topics ?? []) as TopicResult[];
    const weakest = [...topicsOf].sort((a, b) => a.percent - b.percent)[0];
    list.push({
      id: r.a.id,
      course: r.course,
      exam: exam?.title ?? "Exam",
      number: r.a.number,
      of: exam?.attempts ?? null,
      handedIn: r.a.submittedAt?.toISOString() ?? null,
      percent: r.a.percent,
      passed: r.a.passed,
      minutes: r.a.submittedAt
        ? Math.round((r.a.submittedAt.getTime() - r.a.startedAt.getTime()) / 60_000)
        : null,
      timedOut: r.a.timedOut,
      weakest: weakest ? `${weakest.name} ${weakest.percent}%` : "",
      counts: r.counts,
    });
  }
  return {
    group: firstGroup?.name ?? null,
    topics,
    gaps,
    suggestions,
    practice: {
      answers: practice.length,
      checks: new Set(practice.map((p) => `${p.r.courseId}:${p.r.itemId}`)).size,
      firstTime: firstTry.size
        ? Math.round(([...firstTry.values()].filter(Boolean).length / firstTry.size) * 100)
        : null,
      topics: [...byTopic.entries()]
        .map(([name, t]) => ({ name, percent: Math.round((t.right / t.total) * 100), total: t.total }))
        .sort((a, b) => b.percent - a.percent),
    },
    attempts: list,
  };
}

/** One attempt's exact questions, the person's answers, the right answers and marks. */
export async function attemptDetail(db: Database, userId: string, attemptId: string) {
  if (!UUID.test(attemptId)) return null;
  const [row] = await db
    .select()
    .from(examAttempts)
    .where(and(eq(examAttempts.id, attemptId), eq(examAttempts.userId, userId)))
    .limit(1);
  if (!row) return null;
  const marks = ((row.results as { marks?: ExamResult["marks"] } | null)?.marks ?? {}) as ExamResult["marks"];
  const answers = row.answers as Record<string, unknown>;
  const drawn = row.questions as Drawn[];
  const events = await db
    .select()
    .from(examAttemptEvents)
    .where(eq(examAttemptEvents.attemptId, row.id))
    .orderBy(asc(examAttemptEvents.at));
  const times = timesFrom(events);
  const numberOf = (qid: string | null) => (qid ? drawn.findIndex((d) => d.questionId === qid) + 1 : 0);
  const [flag] = await db
    .select()
    .from(examIntegrityFlags)
    .where(eq(examIntegrityFlags.attemptId, row.id))
    .limit(1);
  return {
    record: {
      started: row.startedAt.toISOString(),
      handedIn: row.submittedAt?.toISOString() ?? null,
      events: events
        .filter((e) => e.kind !== "time")
        .map((e) => ({
          kind: e.kind,
          at: e.at.toISOString(),
          seconds: e.seconds,
          question: numberOf(e.questionId),
        })),
      recorded: events.length > 0,
    },
    flag: flag
      ? {
          reasons: (flag.reasons as { text: string }[]).map((r) => r.text),
          status: flag.status,
          note: flag.note,
        }
      : null,
    number: row.number,
    percent: row.percent,
    passed: row.passed,
    handedIn: row.submittedAt?.toISOString() ?? null,
    // Until the attempt is handed in, the right answers and marks are not shown to anyone: the person may still be
    // answering, and whoever is looking could pass them on (security review S3).
    open: !row.submittedAt,
    questions: (row.questions as Drawn[]).map((d, i) => ({
      n: i + 1,
      text: d.content.format === "gap" ? d.content.sentence : d.content.text,
      topic: d.topic,
      answer: describeAnswer(d, answers[d.questionId]),
      right: row.submittedAt ? rightAnswer(d.content) : null,
      correct: row.submittedAt ? Boolean(marks[d.questionId]?.correct) : null,
      score: row.submittedAt ? (marks[d.questionId]?.score ?? 0) : null,
      points: d.content.points,
      seconds: times[d.questionId] ?? null,
    })),
  };
}

function describeAnswer(d: Drawn, answer: unknown): string {
  if (!answer) return "(not answered)";
  const a = answer as Record<string, unknown>;
  const p = d.presented;
  if (p.format === "single" || p.format === "multiple") {
    const ids = p.format === "single" ? [a.optionId] : ((a.optionIds as string[]) ?? []);
    return (
      ids
        .map((id) => p.options.find((o) => o.id === id)?.text ?? "")
        .filter(Boolean)
        .join("; ") || "(not answered)"
    );
  }
  if (p.format === "truefalse") return a.answer ? "True" : "False";
  if (p.format === "gap") return ((a.answers as string[]) ?? []).join(" / ");
  if (p.format === "matching")
    return p.items
      .map(
        (it) =>
          `${it.text}: ${p.matches.find((m) => m.id === (a.matches as Record<string, string>)?.[it.id])?.text ?? "–"}`,
      )
      .join("; ");
  if (p.format === "order")
    return ((a.stepIds as string[]) ?? [])
      .map((id, i) => `${i + 1}. ${p.steps.find((s) => s.id === id)?.text ?? ""}`)
      .join(" ");
  return "";
}

export async function personActivityData(db: Database, userId: string, now = new Date()) {
  const since = new Date(now.getTime() - 26 * 7 * DAY);
  const days = await db
    .select()
    .from(learningTime)
    .where(and(eq(learningTime.userId, userId), gte(learningTime.day, since.toISOString().slice(0, 10))));
  // Weeks, oldest first, each starting on a Monday.
  const monday = (d: Date) => {
    const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7));
    return x;
  };
  const first = monday(since);
  const weeks = Array.from({ length: 27 }, (_, i) => ({
    start: new Date(first.getTime() + i * 7 * DAY).toISOString().slice(0, 10),
    seconds: 0,
  })).filter((w) => w.start <= now.toISOString().slice(0, 10));
  for (const d of days) {
    const w = monday(new Date(`${d.day}T12:00:00Z`))
      .toISOString()
      .slice(0, 10);
    const week = weeks.find((x) => x.start === w);
    if (week) week.seconds += d.seconds;
  }
  const perCourse = await db
    .select({
      courseId: learningTime.courseId,
      title: courses.title,
      seconds: sql<number>`sum(${learningTime.seconds})::int`,
      sessions: sql<number>`sum(${learningTime.sessions})::int`,
      lastAt: sql<Date>`max(${learningTime.lastAt})`,
    })
    .from(learningTime)
    .innerJoin(courses, eq(courses.id, learningTime.courseId))
    .where(eq(learningTime.userId, userId))
    .groupBy(learningTime.courseId, courses.title)
    .orderBy(desc(sql`sum(${learningTime.seconds})`));
  const signIns = await db
    .select()
    .from(signInEvents)
    .where(eq(signInEvents.userId, userId))
    .orderBy(desc(signInEvents.at))
    .limit(50);
  return {
    weeks,
    courses: perCourse.map((c) => ({
      title: c.title,
      seconds: c.seconds,
      sessions: c.sessions,
      lastAt: new Date(c.lastAt).toISOString(),
    })),
    signIns: signIns.map((s) => ({ id: s.id, at: s.at.toISOString(), kind: s.kind, device: s.device })),
  };
}

export async function personRecordTab(db: Database, userId: string) {
  const notes = await db
    .select({ n: personNotes, author: user.name })
    .from(personNotes)
    .leftJoin(user, eq(user.id, personNotes.authorId))
    .where(eq(personNotes.userId, userId))
    .orderBy(desc(personNotes.createdAt));
  const welcome = await db
    .select()
    .from(emailSends)
    .where(eq(emailSends.userId, userId))
    .orderBy(desc(emailSends.createdAt))
    .limit(50);
  const links = await db
    .select()
    .from(signInEvents)
    .where(and(eq(signInEvents.userId, userId), eq(signInEvents.kind, "link-requested")))
    .orderBy(desc(signInEvents.at))
    .limit(50);
  const emails = [
    ...welcome.map((w) => ({
      at: (w.sentAt ?? w.createdAt).toISOString(),
      what: logLabels[w.kind as LogKind] ?? w.kind,
      status: w.status,
    })),
    ...links.map((l) => ({ at: l.at.toISOString(), what: "Sign-in link", status: "sent" })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const [me] = await db.select({ email: user.email }).from(user).where(eq(user.id, userId)).limit(1);
  // Changes recorded against this person, directly or as part of a bulk change or group change.
  const linked = await db
    .select({ id: settingChanges.id })
    .from(settingChanges)
    .where(
      or(
        and(
          eq(settingChanges.key, "bulk-people"),
          sql`${settingChanges.after}->'users' @> ${JSON.stringify([{ id: userId }])}::jsonb`,
        ),
        and(
          eq(settingChanges.key, "membership"),
          or(
            sql`${settingChanges.after}->'pairs' @> ${JSON.stringify([{ userId }])}::jsonb`,
            sql`${settingChanges.before}->'pairs' @> ${JSON.stringify([{ userId }])}::jsonb`,
          ),
        ),
      ),
    );
  const changeIds = linked.map((l) => l.id);
  const changes = await db
    .select({ a: auditEvents, by: user.name })
    .from(auditEvents)
    .leftJoin(user, eq(user.id, auditEvents.actorId))
    .where(
      and(
        // Views and downloads of their record (ASVS 8.3.5) are in the audit log, not among the changes made to it.
        sql`${auditEvents.action} not like 'access.%'`,
        or(
          sql`${auditEvents.details}->>'userId' = ${userId}`,
          me
            ? and(
                eq(auditEvents.action, "course.enrol"),
                // Recorded by account since addresses are stored encrypted; earlier entries by the address.
                or(
                  sql`${auditEvents.details}->'userIds' ? ${userId}`,
                  sql`${auditEvents.details}->'emails' ? ${me.email}`,
                ),
              )
            : undefined,
          changeIds.length ? inArray(sql`${auditEvents.details}->>'changeId'`, changeIds) : undefined,
        ),
      ),
    )
    .orderBy(desc(auditEvents.occurredAt))
    .limit(100);
  return {
    notes: notes.map((n) => ({
      id: n.n.id,
      text: n.n.text,
      author: n.author ?? "Someone",
      at: n.n.createdAt.toISOString(),
    })),
    emails,
    changes: changes.map((c) => ({
      at: c.a.occurredAt.toISOString(),
      by: c.by ?? "Someone",
      what: describeChange(c.a.action, c.a.target ?? ""),
    })),
  };
}

const CHANGE_WORDS: Record<string, string> = {
  "course.enrol": "enrolled them on",
  "course.unenrol": "removed them from",
  "course.due-date": "changed their due date on",
  "exam.extra-attempt": "gave them another exam attempt on",
  "exam.adjustment": "changed their exam arrangements on",
  "exam.adjustment.remove": "removed their exam arrangements on",
  "exam.result-change": "changed an exam result",
  "person.reset": "reset their progress on",
  "person.edit": "changed their name or email",
  "person.note": "added a note",
  "person.sign-in-link": "sent them a sign-in link",
  "person.export": "downloaded all their personal data",
  "claude.connect": "connected Claude",
  "claude.disconnect": "ended their Claude connection",
  "claude.refuse": "refused a Claude connection",
  "people.bulk.type": "changed user type:",
  "people.bulk.deactivate": "deactivated them",
  "people.bulk.reactivate": "reactivated them",
  "group.members": "changed group membership:",
  "group.members.undo": "undid a group membership change:",
};
function describeChange(action: string, target: string) {
  const words = CHANGE_WORDS[action];
  if (!words) return `${action} ${target}`.trim();
  if (
    action.startsWith("person.edit") ||
    action === "person.note" ||
    action === "person.sign-in-link" ||
    action === "person.export" ||
    action === "exam.result-change" ||
    action.startsWith("claude.") ||
    action.endsWith("activate")
  )
    return words;
  return action.startsWith("course.") || action.startsWith("exam.") || action === "person.reset"
    ? `${words} "${target}"`
    : `${words} ${target}`;
}

// ---- Actions ----

export async function addNote(db: Database, actor: Actor, userId: string, text: string): Promise<Result> {
  const t = text.trim().slice(0, 4_000);
  if (!t) return { ok: false, message: "Write the note first." };
  const [u] = await db.select({ name: user.name }).from(user).where(eq(user.id, userId)).limit(1);
  if (!u) return { ok: false, message: "That person no longer exists." };
  await db.insert(personNotes).values({ userId, authorId: actor.id, text: t });
  await audit(db, actor, "person.note", u.name, { userId });
  return { ok: true, message: "Note added." };
}

export async function editPerson(
  db: Database,
  actor: Actor,
  access: Access,
  userId: string,
  input: { name: string; email: string },
): Promise<Result> {
  const outranked = await refuseOutranked(db, actor, access, userId);
  if (outranked) return { ok: false, message: outranked };
  const name = input.name.trim().slice(0, 200);
  const email = input.email.trim().toLowerCase();
  if (!name) return { ok: false, message: "Enter their name." };
  if (!isEmailAddress(email)) return { ok: false, message: "Enter a valid email address." };
  const [u] = await db.select().from(user).where(eq(user.id, userId)).limit(1);
  if (!u) return { ok: false, message: "That person no longer exists." };
  if (email !== u.email) {
    const [clash] = await db
      .select({ id: user.id })
      .from(user)
      .where(await emailIs(email))
      .limit(1);
    if (clash) return { ok: false, message: `Someone else already has the email address ${email}.` };
  }
  if (name === u.name && email === u.email) return { ok: true, message: "No changes." };
  await db.transaction(async (tx) => {
    await tx
      .update(user)
      .set({ ...(await sealedPerson({ name, email })), updatedAt: new Date() })
      .where(eq(user.id, userId));
    await reindexPeople(tx, [userId]);
  });
  if (email !== u.email) {
    // A changed email address signs them out everywhere, so old sessions cannot carry on under the old address, and
    // ends their Claude connections, which were approved under it (security review M12).
    await db.delete(session).where(eq(session.userId, userId));
    await endClaudeConnections(db, actor, { userIds: [userId] }, "email-changed");
    // The old address is told, so a takeover by changing someone's address cannot go unnoticed (security review S5).
    await queueSecurityNotice(db, actor.id, {
      notice: "emailChanged",
      userId,
      toEmail: u.email,
      details: { changedBy: await whoChanged(db, actor) },
    });
  }
  await audit(db, actor, "person.edit", name, {
    userId,
    before: { name: u.name, email: u.email },
    after: { name, email },
  });
  return { ok: true, message: "Saved." };
}

/** Who made a change, as a security notice names them. */
async function whoChanged(db: Database, actor: Actor): Promise<string> {
  const [who] = actor.id
    ? await db.select({ name: user.name }).from(user).where(eq(user.id, actor.id)).limit(1)
    : [];
  if (actor.kind === "assistant") return who ? `Claude, working for ${who.name},` : "Claude";
  if (actor.kind === "installer") return "The site's installer";
  return who?.name ?? "An administrator";
}

/** Resets a person's progress on a course: earlier work is kept but no longer counts. */
export async function resetProgress(
  db: Database,
  actor: Actor,
  userId: string,
  enrolmentId: string,
  now = new Date(),
  reason = "",
): Promise<Result> {
  if (!UUID.test(enrolmentId)) return { ok: false, message: "That course could not be found." };
  const [row] = await db
    .select({ e: enrolments, title: courses.title, name: user.name })
    .from(enrolments)
    .innerJoin(courses, eq(courses.id, enrolments.courseId))
    .innerJoin(user, eq(user.id, enrolments.userId))
    .where(and(eq(enrolments.id, enrolmentId), eq(enrolments.userId, userId)))
    .limit(1);
  if (!row) return { ok: false, message: "That course could not be found." };
  const done = await db.select().from(itemProgress).where(eq(itemProgress.enrolmentId, enrolmentId));
  await db.delete(itemProgress).where(eq(itemProgress.enrolmentId, enrolmentId));
  await db
    .update(enrolments)
    .set({
      resetAt: now,
      status: row.e.status === "completed" ? "active" : row.e.status,
      completedAt: null,
      // Starting over starts at the beginning (docs/features/course-view.md).
      placeItemId: null,
      placeAt: null,
    })
    .where(eq(enrolments.id, enrolmentId));
  await audit(db, actor, "person.reset", row.title, {
    userId,
    name: row.name,
    courseId: row.e.courseId,
    reason: reason.trim().slice(0, 300),
    before: {
      status: row.e.status,
      completedAt: row.e.completedAt,
      itemsDone: done.map((d) => ({ itemId: d.itemId, doneAt: d.doneAt })),
    },
  });
  return {
    ok: true,
    message: `${row.name}'s progress on "${row.title}" has been reset. Their earlier record is kept.`,
  };
}

/**
 * An exam attempt as the person may keep it: each question as it was shown, their own answers, and once handed in
 * the result and the results by topic. Never the full questions, the matching key or the marks per question,
 * which hold the right answers (security review S1): the download works mid-attempt and to anyone the file reaches.
 */
function attemptForExport(a: typeof examAttempts.$inferSelect) {
  const drawn = (a.questions as Drawn[] | null) ?? [];
  const results = a.submittedAt ? (a.results as Partial<ExamResult> | null) : null;
  return {
    id: a.id,
    courseId: a.courseId,
    itemId: a.itemId,
    attempt: a.number,
    startedAt: a.startedAt,
    deadlineAt: a.deadlineAt,
    submittedAt: a.submittedAt,
    timedOut: a.timedOut,
    questions: drawn.map((d) => ({ topic: d.topic, shown: d.presented })),
    answers: a.answers,
    ...(a.submittedAt
      ? {
          score: a.score,
          maxScore: a.maxScore,
          percent: a.percent,
          passed: a.passed,
          topics: results?.topics ?? [],
          outcomes: results?.outcomes ?? [],
        }
      : {}),
  };
}

/** A row without one column: the id of whoever else acted on it. */
function withoutWho<T extends object, K extends keyof T>(row: T, key: K): Omit<T, K> {
  const { [key]: _, ...rest } = row;
  return rest;
}

/**
 * Everything held about a person, for a request to see their data: every kind of record about them, without
 * secrets, answer keys or anyone else's personal data (security review M8).
 */
export async function exportEverything(db: Database, userId: string, secret?: string) {
  const [u] = await db.select().from(user).where(eq(user.id, userId)).limit(1);
  if (!u) return null;
  const q = <T>(p: Promise<T>) => p;
  const [memberOf, signIns, time, myEnrolments, attempts, scorm, responses, certs, notes, emails, activity] =
    await Promise.all([
      q(
        db
          .select({ name: groups.name, since: groupMembers.addedAt })
          .from(groupMembers)
          .innerJoin(groups, eq(groups.id, groupMembers.groupId))
          .where(eq(groupMembers.userId, userId)),
      ),
      q(db.select().from(signInEvents).where(eq(signInEvents.userId, userId))),
      q(db.select().from(learningTime).where(eq(learningTime.userId, userId))),
      q(
        db
          .select({ e: enrolments, title: courses.title })
          .from(enrolments)
          .innerJoin(courses, eq(courses.id, enrolments.courseId))
          .where(eq(enrolments.userId, userId)),
      ),
      q(db.select().from(examAttempts).where(eq(examAttempts.userId, userId))),
      q(db.select().from(scormAttempts).where(eq(scormAttempts.userId, userId))),
      q(db.select().from(questionResponses).where(eq(questionResponses.userId, userId))),
      q(db.select().from(certificates).where(eq(certificates.userId, userId))),
      q(db.select().from(personNotes).where(eq(personNotes.userId, userId))),
      q(db.select().from(emailSends).where(eq(emailSends.userId, userId))),
      q(db.select().from(personActivity).where(eq(personActivity.userId, userId))),
    ]);
  const agreed = await db.select().from(policyAcceptances).where(eq(policyAcceptances.userId, userId));
  const requests = await db.select().from(deletionRequests).where(eq(deletionRequests.userId, userId));
  const progress = myEnrolments.length
    ? await db
        .select()
        .from(itemProgress)
        .where(
          inArray(
            itemProgress.enrolmentId,
            myEnrolments.map((e) => e.e.id),
          ),
        )
    : [];
  // Answers to feedback forms (decision 0074): the person's own, so they are theirs to see.
  const formsSent = myEnrolments.length
    ? await db
        .select()
        .from(formResponses)
        .where(
          inArray(
            formResponses.enrolmentId,
            myEnrolments.map((e) => e.e.id),
          ),
        )
    : [];
  // Evidence for evidence tasks and places on live sessions (decision 0077): who marked them is someone else.
  const enrolmentIds = myEnrolments.map((e) => e.e.id);
  const evidenceSent = enrolmentIds.length
    ? await db
        .select()
        .from(evidenceSubmissions)
        .where(inArray(evidenceSubmissions.enrolmentId, enrolmentIds))
    : [];
  const evidenceFilesSent = evidenceSent.length
    ? await db
        .select()
        .from(evidenceFiles)
        .where(
          inArray(
            evidenceFiles.submissionId,
            evidenceSent.map((x) => x.id),
          ),
        )
    : [];
  const placesBooked = enrolmentIds.length
    ? await db.select().from(liveBookings).where(inArray(liveBookings.enrolmentId, enrolmentIds))
    : [];
  const followUpsTaken = await followUpRows(
    db,
    myEnrolments.map((e) => e.e.id),
  );
  return {
    about: "Everything this Kanati LMS site holds about one person, for a request under data protection law.",
    exportedAt: new Date().toISOString(),
    account: {
      id: u.id,
      name: u.name,
      email: u.email,
      userType: u.role,
      deactivated: Boolean(u.banned),
      created: u.createdAt,
      activity,
    },
    profileFields: secret ? await profileList(db, secret, userId, true) : [],
    termsAndPrivacy: agreed.map((a) => ({ document: a.doc, version: a.version, accepted: a.acceptedAt })),
    // Who closed a request, wrote a note, enrolled them or queued an email is left out: that is someone else.
    deletionRequests: requests.map((r) => withoutWho(r, "closedBy")),
    groups: memberOf,
    signIns,
    learningTime: time,
    courses: myEnrolments.map((e) => ({
      course: e.title,
      ...withoutWho(e.e, "enrolledBy"),
      itemsDone: progress.filter((p) => p.enrolmentId === e.e.id),
      followUps: followUpsTaken.filter((f) => f.enrolmentId === e.e.id),
      formAnswers: formsSent
        .filter((f) => f.enrolmentId === e.e.id)
        .map((f) => ({ itemId: f.itemId, answers: f.answers, answered: f.answeredAt })),
      evidence: evidenceSent
        .filter((x) => x.enrolmentId === e.e.id)
        .map((x) => ({
          itemId: x.itemId,
          status: x.status,
          note: x.note,
          markersComment: x.comment,
          handedIn: x.handedInAt,
          marked: x.decidedAt,
          files: evidenceFilesSent
            .filter((f) => f.submissionId === x.id)
            .map((f) => ({ name: f.name, type: f.contentType, bytes: f.size, added: f.addedAt })),
        })),
      liveSessions: placesBooked
        .filter((b) => b.enrolmentId === e.e.id)
        .map((b) => ({ itemId: b.itemId, booked: b.bookedAt, attended: b.attended, marked: b.markedAt })),
    })),
    examAttempts: attempts.map(attemptForExport),
    scormAttempts: scorm.map((s) => ({ ...s, data: withoutAnswerKeys(s.data) })),
    practiceAnswers: responses,
    certificates: certs,
    notesByAdministrators: notes.map((n) => ({ text: n.text, written: n.createdAt })),
    emails: emails.map((m) => withoutWho(m, "actorId")),
    ...(await heldAbout(
      db,
      userId,
      u.email,
      attempts.map((a) => a.id),
      secret,
    )),
    // What the Integrations package holds about them (decision 42), such as their purchases.
    ...(await integrationsHeldAbout(db, userId)),
  };
}

/**
 * Deletes a person: removes everything that identifies them (`eraseIdentity`) and keeps their learning records
 * without it, so reports still add up. Needs their email address typed to confirm.
 */
export async function deletePerson(
  db: Database,
  actor: Actor,
  access: Access,
  userId: string,
  confirmEmail: string,
  /** The site's secret, to take their name out of encrypted exam adjustment notes too. */
  secret?: string,
): Promise<Result> {
  const outranked = await refuseOutranked(db, actor, access, userId);
  if (outranked) return { ok: false, message: outranked };
  const [u] = await db.select().from(user).where(eq(user.id, userId)).limit(1);
  if (!u) return { ok: false, message: "That person no longer exists." };
  if (confirmEmail.trim().toLowerCase() !== u.email.toLowerCase())
    return { ok: false, message: "Type their email address exactly to confirm." };
  if (u.id === actor.id) return { ok: false, message: "You cannot delete your own account here." };
  const kept = await db.transaction(async (tx) => {
    // Under a lock on every administrator, so two deletions at once cannot both remove the last active one. Only
    // active administrators count: a deactivated one cannot sign in to look after the site (rule F14).
    if (u.role === "admin" && !u.banned) {
      await tx.execute(sql`select id from "user" where role = 'admin' for update`);
      const [n] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(user)
        .where(and(eq(user.role, "admin"), sql`coalesce(${user.banned}, false) = false`));
      if ((n?.n ?? 0) <= 1) return true;
    }
    // Their Claude connections end first, so each is recorded (security review M12); erasing then replaces their
    // name in those entries too.
    await endClaudeConnections(tx, actor, { userIds: [userId] }, "deleted");
    const label = await eraseIdentity(tx, u, actor.id, secret);
    await tx
      .update(user)
      .set({
        // Neither is anyone's name or address, so both are kept as they are (decision 0059).
        name: label,
        ...(await sealedPerson({ email: `deleted-${userId}@${ERASED_DOMAIN}` })),
        emailVerified: false,
        banned: true,
        banReason: null,
        banExpires: null,
        image: null,
        updatedAt: new Date(),
      })
      .where(eq(user.id, userId));
    await reindexPeople(tx, [userId]);
    await tx.insert(auditEvents).values({
      actorId: actor.id,
      actorKind: actor.kind,
      action: "person.delete",
      target: label,
      details: { userId },
    });
    return false;
  });
  if (kept) return { ok: false, message: "This is the last administrator, so the account is kept." };
  return {
    ok: true,
    message:
      "Deleted. Their learning records are kept without anything that identifies them; their certificates are removed.",
  };
}

/** The person's record for themselves, their employer or an auditor: courses, results, certificates, CPD. */
export async function personRecord(
  db: Database,
  userId: string,
  custom: readonly CustomType[],
  now = new Date(),
  secret?: string,
) {
  const person = await getPerson(db, userId, custom);
  if (!person) return null;
  const overview = await personOverview(db, userId, now);
  const perf = await personPerformance(db, userId);
  return {
    about: "A person's learning record from a Kanati LMS site. Percentages are 0 to 100; dates are ISO 8601.",
    person: { name: person.name, email: person.email, groups: person.groups.map((g) => g.name) },
    generatedAt: new Date().toISOString(),
    courses: overview.courses.map((c) => ({
      course: c.title,
      status: c.status,
      progress: c.percent,
      due: c.due,
      completed: c.completedAt,
      cpdHours: c.completedAt ? c.cpd : null,
    })),
    exams: perf.attempts
      .filter((a) => a.counts)
      .map((a) => ({
        course: a.course,
        exam: a.exam,
        attempt: a.number,
        handedIn: a.handedIn,
        score: a.percent,
        passed: a.passed,
      })),
    topics: perf.topics.map((t) => ({ topic: t.name, score: t.percent })),
    certificates: overview.certificates.map((c) => ({
      course: c.title,
      number: c.number,
      issued: c.issuedAt,
    })),
    cpdHoursThisYear: overview.figures.cpdThisYear,
    profile: secret ? await profileList(db, secret, userId, false) : [],
  };
}

/** The person's record as an A4 PDF: plain text in sections, for printing or sending on. */
export async function personRecordPdf(
  record: NonNullable<Awaited<ReturnType<typeof personRecord>>>,
  siteName: string,
  /** The site's main colour, for a band across the top (learners' own downloads). */
  colour?: string,
) {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  pdf.setTitle(`Learning record: ${record.person.name}`);
  const W = 595;
  const H = 842;
  const M = 50;
  let page = pdf.addPage([W, H]);
  let y = H - M;
  if (colour && /^#[0-9a-f]{6}$/i.test(colour)) {
    const c = (i: number) => Number.parseInt(colour.slice(i, i + 2), 16) / 255;
    page.drawRectangle({ x: 0, y: H - 18, width: W, height: 18, color: rgb(c(1), c(3), c(5)) });
    y -= 6;
  }
  const line = (text: string, size = 10, font = regular, gap = 4) => {
    if (y < M + size) {
      page = pdf.addPage([W, H]);
      y = H - M;
    }
    page.drawText(printable(text, font).slice(0, 110), {
      x: M,
      y: y - size,
      size,
      font,
      color: rgb(0.12, 0.15, 0.2),
    });
    y -= size + gap;
  };
  const d = (iso: string | null) => (iso ? shortDate(iso) : "–");
  line(siteName, 10, regular);
  line(`Learning record: ${record.person.name}`, 18, bold, 6);
  line(`${record.person.email}${record.person.groups.length ? ` · ${record.person.groups.join(", ")}` : ""}`);
  for (const p of record.profile.filter((x) => !x.retired)) line(`${p.field}: ${p.value}`);
  line(
    `Made on ${d(record.generatedAt)}. CPD hours completed this year: ${record.cpdHoursThisYear}.`,
    10,
    regular,
    14,
  );
  line("Courses", 13, bold, 6);
  if (!record.courses.length) line("No courses.");
  for (const c of record.courses)
    line(
      `${c.course}: ${c.status}, ${c.progress}% done${c.completed ? `, completed ${d(c.completed)}` : c.due ? `, due ${d(c.due)}` : ""}${c.cpdHours ? `, ${c.cpdHours} CPD hours` : ""}`,
    );
  y -= 10;
  line("Exam attempts", 13, bold, 6);
  if (!record.exams.length) line("No exam attempts.");
  for (const e of record.exams)
    line(
      `${e.course}, ${e.exam}, attempt ${e.attempt}: ${e.score ?? "–"}%, ${e.passed ? "passed" : "not passed"}, ${d(e.handedIn)}`,
    );
  y -= 10;
  line("Results by topic", 13, bold, 6);
  if (!record.topics.length) line("No results yet.");
  for (const t of record.topics) line(`${t.topic}: ${t.score ?? "–"}%`);
  y -= 10;
  line("Certificates", 13, bold, 6);
  if (!record.certificates.length) line("No certificates.");
  for (const c of record.certificates) line(`${c.course}: number ${c.number}, issued ${d(c.issued)}`);
  return pdf.save();
}

/** Emails a person a sign-in link on an administrator's or group manager's request, and records it. */
export async function sendSignInLink(
  services: AppServices,
  request: Request,
  actor: Actor,
  person: { id: string; name: string; email: string; deactivated: boolean },
): Promise<Result> {
  if (person.deactivated) return { ok: false, message: "This person is deactivated. Reactivate them first." };
  // A demo administrator sends no email to anyone (docs/features/demo-site.md), wherever they ask from.
  if (actor.id) {
    const [me] = await services.db.select({ role: user.role }).from(user).where(eq(user.id, actor.id));
    if (me?.role === DEMO_ADMIN)
      return { ok: false, message: `${DEMO_REFUSAL_START} sign-in links aren't sent.` };
  }
  try {
    await services.auth.api.signInMagicLink({
      body: { email: person.email, callbackURL: "/start", errorCallbackURL: "/?error=link" },
      headers: request.headers,
    });
  } catch {
    return { ok: false, message: "The sign-in link could not be sent. Try again in a minute." };
  }
  await services.db.insert(signInEvents).values({
    userId: person.id,
    kind: "link-requested",
    device: describeDevice(request.headers.get("user-agent")),
  });
  await audit(services.db, actor, "person.sign-in-link", person.name, { userId: person.id });
  return { ok: true, message: `A sign-in link has been sent to ${person.email}.` };
}

/** A person's profile fields as name and value, for records and exports; personal ones only when asked for. */
async function profileList(db: Database, secret: string, userId: string, personal: boolean) {
  const { defs, values } = await valuesFor(db, secret, userId, { personal });
  return defs
    .filter((f) => (personal || !f.personal) && values[f.key])
    .map((f) => ({ field: f.label, value: showValue(f, values[f.key]), retired: f.retired }));
}
