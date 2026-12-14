import { and, asc, eq, gte, inArray, isNotNull, isNull, lte, ne, type SQL } from "drizzle-orm";
import type { Course } from "~/config/course-model";
import type { ExamItem, TopicResult } from "~/config/exam-engine";
import { activeFields, type FieldDef, meetsRule, showValue } from "~/config/profile-fields";
import {
  type AddonReportKey,
  type Column,
  REPORTS,
  type ReportFilters,
  type ReportKey,
} from "~/config/reports";
import { loadSettings } from "~/config/store.server";
import {
  certificates,
  courses,
  enrolments,
  examAttempts,
  groupMembers,
  groups,
  personFields,
  user,
} from "~/db/schema";
import type { Database } from "~/server/db";
import { inParts } from "~/server/in-parts";
import { enrolmentsProgress, versionDoc } from "~/server/learning.server";
import { compareNames } from "~/server/people-store.server";
import { valuesOf } from "~/server/profile-fields.server";

/**
 * The reports (docs/features/reports.md). Each returns the same shape: title, purpose, filters, columns
 * (with what each means), totals and rows, so the page, the spreadsheet and the structured file for AI agree.
 */

export type Cell = string | number | null;
export interface Report {
  key: ReportKey | AddonReportKey;
  title: string;
  purpose: string;
  generatedAt: string;
  filters: Record<string, string>;
  columns: Column[];
  totals: Record<string, Cell>;
  rows: Record<string, Cell>[];
  notes: string[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const pct = (n: number, of: number) => (of ? Math.round((n / of) * 1000) / 10 : null);
const mean = (xs: number[]) =>
  xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null;

async function groupNames(db: Database, userIds: string[]) {
  if (userIds.length === 0) return new Map<string, { id: string; name: string }[]>();
  const rows = (
    await inParts(userIds, (part) =>
      db
        .select({ userId: groupMembers.userId, id: groups.id, name: groups.name })
        .from(groupMembers)
        .innerJoin(groups, eq(groups.id, groupMembers.groupId))
        .where(inArray(groupMembers.userId, part)),
    )
  ).sort((a, b) => a.name.localeCompare(b.name));
  const map = new Map<string, { id: string; name: string }[]>();
  for (const r of rows) {
    const list = map.get(r.userId);
    if (list) list.push({ id: r.id, name: r.name });
    else map.set(r.userId, [{ id: r.id, name: r.name }]);
  }
  return map;
}

async function membersOf(db: Database, groupId: string) {
  if (!UUID.test(groupId)) return null;
  return new Set(
    (
      await db.select({ id: groupMembers.userId }).from(groupMembers).where(eq(groupMembers.groupId, groupId))
    ).map((r) => r.id),
  );
}

/** The profile fields reports may show: in use and not personal. */
async function reportFields(db: Database): Promise<FieldDef[]> {
  return activeFields((await loadSettings(db)).profileFields.fields).filter((f) => !f.personal);
}

/** Who the group and profile field filters let through, or null when neither is set. */
async function peopleFilter(db: Database, f: ReportFilters): Promise<((userId: string) => boolean) | null> {
  const members = await membersOf(db, f.groupId);
  const field = f.field ? (await reportFields(db)).find((x) => x.key === f.field) : undefined;
  if (!members && !field) return null;
  let byField: ((id: string) => boolean) | null = null;
  if (field) {
    const held = new Map(
      (await db.select().from(personFields).where(eq(personFields.fieldKey, field.key))).map((r) => [
        r.userId,
        r.value,
      ]),
    );
    const condition = { kind: "field" as const, field: field.key, op: f.fop, value: f.fval };
    byField = (id) =>
      meetsRule(
        [condition],
        { values: held.has(id) ? { [field.key]: held.get(id) as string } : {}, groupIds: [] },
        [field],
      );
  }
  return (id) => (!members || members.has(id)) && (!byField || byField(id));
}

/** Adds a column for each profile field, with its help text as the column's meaning. */
async function withFieldColumns(db: Database, report: Report, userIds: string[]): Promise<Report> {
  const fields = await reportFields(db);
  if (fields.length === 0) return report;
  const values = await valuesOf(db, "", [...new Set(userIds)], fields, { personal: false });
  return {
    ...report,
    columns: [
      ...report.columns,
      ...fields.map((f) => ({
        key: `field:${f.key}`,
        label: f.label,
        description: f.help || `The person's ${f.label}, a profile field.`,
      })),
    ],
    rows: report.rows.map((r, i) => ({
      ...r,
      ...Object.fromEntries(
        fields.map((f) => [
          `field:${f.key}`,
          showValue(f, values.get(userIds[i] as string)?.[f.key]) || null,
        ]),
      ),
    })),
  };
}

/** Enrolments within the filters, with progress, latest exam and certificate. */
async function learnerRows(db: Database, f: ReportFilters, now: Date) {
  const where: SQL[] = [ne(enrolments.status, "removed"), eq(courses.isTemplate, false)];
  if (UUID.test(f.courseId)) where.push(eq(enrolments.courseId, f.courseId));
  const field = f.dates === "completed" ? enrolments.completedAt : enrolments.enrolledAt;
  if (f.from) where.push(gte(field, new Date(`${f.from}T00:00:00Z`)));
  if (f.to) where.push(lte(field, new Date(`${f.to}T23:59:59Z`)));
  const rows = await db
    .select({ e: enrolments, name: user.name, email: user.email, course: courses.title })
    .from(enrolments)
    .innerJoin(user, eq(user.id, enrolments.userId))
    .innerJoin(courses, eq(courses.id, enrolments.courseId))
    .where(and(...where))
    .orderBy(asc(courses.title));
  // Names are stored encrypted, so each course's learners are put in name order here (decision 0059).
  rows.sort((a, b) => compareNames(a.course, b.course) || compareNames(a.name, b.name));
  const allowed = await peopleFilter(db, f);
  const q = f.q.trim().toLowerCase();
  const kept = rows.filter(
    (r) => (!allowed || allowed(r.e.userId)) && (!q || `${r.name} ${r.email}`.toLowerCase().includes(q)),
  );
  // Groups, exam attempts, certificates and progress for the whole list, each in a few questions to the database
  // (a large site has hundreds of thousands of enrolments), looked up at the same time.
  const [names, attempts, certs, progress] = await Promise.all([
    groupNames(
      db,
      kept.map((r) => r.e.userId),
    ),
    inParts(
      kept.map((r) => r.e.userId),
      (part) =>
        db
          .select({
            courseId: examAttempts.courseId,
            userId: examAttempts.userId,
            percent: examAttempts.percent,
            passed: examAttempts.passed,
            submittedAt: examAttempts.submittedAt,
            number: examAttempts.number,
          })
          .from(examAttempts)
          .where(and(isNotNull(examAttempts.submittedAt), inArray(examAttempts.userId, part))),
    ),
    inParts(
      kept.map((r) => r.e.id),
      (part) =>
        db
          .select({ enrolmentId: certificates.enrolmentId, number: certificates.number })
          .from(certificates)
          .where(and(inArray(certificates.enrolmentId, part), isNull(certificates.withdrawnAt))),
    ),
    enrolmentsProgress(
      db,
      kept.map((r) => r.e),
      now,
    ),
  ]);
  // Latest first, as each person's attempts at a course are listed.
  attempts.sort(
    (a, b) =>
      (b.submittedAt?.getTime() ?? 0) - (a.submittedAt?.getTime() ?? 0) || (b.number ?? 0) - (a.number ?? 0),
  );
  const attemptsOf = new Map<string, typeof attempts>();
  for (const a of attempts) {
    const k = `${a.courseId}:${a.userId}`;
    const list = attemptsOf.get(k);
    if (list) list.push(a);
    else attemptsOf.set(k, [a]);
  }
  const certOf = new Map(certs.map((c) => [c.enrolmentId, c.number]));
  const out = [];
  for (const [i, r] of kept.entries()) {
    const p = progress[i] as (typeof progress)[number];
    const mine = attemptsOf.get(`${r.e.courseId}:${r.e.userId}`) ?? [];
    out.push({
      enrolment: r.e,
      name: r.name,
      email: r.email,
      course: r.course,
      courseId: r.e.courseId,
      groups: names.get(r.e.userId) ?? [],
      status: p.status,
      percent: p.percent,
      latest: mine[0] ?? null,
      attempts: mine.length,
      anyPassed: mine.some((a) => a.passed),
      certificate: certOf.get(r.e.id) ?? null,
      cpd: r.e.status === "completed" ? (p.doc?.details.cpdHours ?? null) : null,
    });
  }
  return f.status ? out.filter((r) => r.status === f.status) : out;
}

const describeFilters = (f: ReportFilters, extra: Record<string, string> = {}) => {
  const out: Record<string, string> = {};
  if (f.courseId) out.course = f.courseId;
  if (f.groupId) out.group = f.groupId;
  if (f.from || f.to)
    out[f.dates === "completed" ? "completed between" : "enrolled between"] =
      `${f.from || "the start"} and ${f.to || "today"}`;
  if (f.status) out.status = f.status;
  if (f.q) out.search = f.q;
  if (f.field) out["profile field"] = `${f.field} ${f.fop}${f.fop === "equals" ? ` ${f.fval}` : ""}`;
  return { ...out, ...extra };
};

export async function overviewReport(db: Database, f: ReportFilters, now = new Date()): Promise<Report> {
  const rows = await learnerRows(db, f, now);
  const byCourse = new Map<string, typeof rows>();
  for (const r of rows) {
    const list = byCourse.get(r.course);
    if (list) list.push(r);
    else byCourse.set(r.course, [r]);
  }
  const summarise = (list: typeof rows) => {
    const withExam = list.filter((r) => r.latest);
    return {
      enrolled: list.length,
      notStarted: list.filter((r) => r.status === "Not started").length,
      inProgress: list.filter((r) => r.status === "In progress" || r.status === "Due soon").length,
      completed: list.filter((r) => r.status === "Complete").length,
      overdue: list.filter((r) => r.status === "Overdue").length,
      completionRate: pct(list.filter((r) => r.status === "Complete").length, list.length),
      averageScore: mean(withExam.map((r) => r.latest?.percent ?? 0)),
      passRate: pct(withExam.filter((r) => r.anyPassed).length, withExam.length),
    };
  };
  return {
    key: "overview",
    ...REPORTS.overview,
    generatedAt: now.toISOString(),
    filters: describeFilters(f),
    totals: { course: "All courses", ...summarise(rows) },
    rows: [...byCourse.entries()].map(([course, list]) => ({ course, ...summarise(list) })),
    notes: [],
  };
}

export async function learnersReport(db: Database, f: ReportFilters, now = new Date()): Promise<Report> {
  const rows = await learnerRows(db, f, now);
  return withFieldColumns(
    db,
    {
      key: "learners",
      ...REPORTS.learners,
      generatedAt: now.toISOString(),
      filters: describeFilters(f),
      totals: { people: new Set(rows.map((r) => r.enrolment.userId)).size, rows: rows.length },
      rows: rows.map((r) => ({
        name: r.name,
        email: r.email,
        group: r.groups.map((g) => g.name).join(", "),
        course: r.course,
        status: r.status,
        progress: r.percent,
        enrolled: day(r.enrolment.enrolledAt),
        due: day(r.enrolment.dueAt),
        completed: day(r.enrolment.completedAt),
        latestExam: r.latest?.percent ?? null,
        latestPassed: r.latest ? (r.latest.passed ? "yes" : "no") : null,
        attempts: r.attempts,
        certificate: r.certificate,
        cpdHours: r.cpd,
        version: r.enrolment.courseVersion,
      })),
      notes: [],
    },
    rows.map((r) => r.enrolment.userId),
  );
}

/** The exam items of a course's published version (or its draft), with titles and pass marks. */
async function examItems(db: Database, courseId: string) {
  const [c] = await db.select().from(courses).where(eq(courses.id, courseId)).limit(1);
  if (!c) return [];
  const doc = c.publishedVersion !== null ? await versionDoc(db, courseId, c.publishedVersion) : null;
  // A course saved without its outline yet (only a title) has no exams, rather than stopping the dashboard.
  const items = ((doc ?? (c.draft as Course | null))?.modules ?? [])
    .flatMap((m) => m.items ?? [])
    .filter((i): i is ExamItem => i.kind === "exam");
  return items.map((i) => ({ id: i.id, title: i.title, passMark: i.passMark, course: c.title }));
}

/** Every exam in every course, for choosing one in the results-by-topic report. */
export async function examChoices(db: Database) {
  const list = await db
    .select({ id: courses.id })
    .from(courses)
    .where(and(eq(courses.isTemplate, false), isNull(courses.binnedAt)))
    .orderBy(asc(courses.title));
  const out: { value: string; label: string }[] = [];
  for (const c of list)
    for (const e of await examItems(db, c.id))
      out.push({ value: `${c.id}:${e.id}`, label: `${e.course}: ${e.title}` });
  return out;
}

async function attemptRows(db: Database, f: ReportFilters, only?: { courseId: string; itemId: string }) {
  const where: SQL[] = [isNotNull(examAttempts.submittedAt)];
  if (only) where.push(eq(examAttempts.courseId, only.courseId), eq(examAttempts.itemId, only.itemId));
  else if (UUID.test(f.courseId)) where.push(eq(examAttempts.courseId, f.courseId));
  if (f.from) where.push(gte(examAttempts.submittedAt, new Date(`${f.from}T00:00:00Z`)));
  if (f.to) where.push(lte(examAttempts.submittedAt, new Date(`${f.to}T23:59:59Z`)));
  const rows = await db
    .select({ a: examAttempts, name: user.name, email: user.email, course: courses.title })
    .from(examAttempts)
    .innerJoin(user, eq(user.id, examAttempts.userId))
    .innerJoin(courses, eq(courses.id, examAttempts.courseId))
    .where(and(...where))
    .orderBy(asc(courses.title), asc(examAttempts.number));
  rows.sort(
    (a, b) => compareNames(a.course, b.course) || compareNames(a.name, b.name) || a.a.number - b.a.number,
  );
  const allowed = await peopleFilter(db, f);
  const q = f.q.trim().toLowerCase();
  return rows.filter(
    (r) => (!allowed || allowed(r.a.userId)) && (!q || `${r.name} ${r.email}`.toLowerCase().includes(q)),
  );
}

export async function examsReport(db: Database, f: ReportFilters, now = new Date()): Promise<Report> {
  const rows = await attemptRows(db, f);
  const names = await groupNames(
    db,
    rows.map((r) => r.a.userId),
  );
  const titles = new Map<string, string>();
  for (const courseId of new Set(rows.map((r) => r.a.courseId)))
    for (const e of await examItems(db, courseId)) titles.set(`${courseId}:${e.id}`, e.title);
  return withFieldColumns(
    db,
    {
      key: "exams",
      ...REPORTS.exams,
      generatedAt: now.toISOString(),
      filters: describeFilters(
        f,
        f.from || f.to ? { "handed in between": `${f.from || "the start"} and ${f.to || "today"}` } : {},
      ),
      totals: {
        attempts: rows.length,
        passed: rows.filter((r) => r.a.passed).length,
        averageScore: mean(rows.map((r) => r.a.percent ?? 0)),
      },
      rows: rows.map((r) => ({
        name: r.name,
        email: r.email,
        group: (names.get(r.a.userId) ?? []).map((g) => g.name).join(", "),
        course: r.course,
        exam: titles.get(`${r.a.courseId}:${r.a.itemId}`) ?? "Exam",
        attempt: r.a.number,
        handedIn: r.a.submittedAt?.toISOString() ?? null,
        score: r.a.percent,
        passed: r.a.passed ? "yes" : "no",
        timedOut: r.a.timedOut ? "yes" : "no",
        minutes: r.a.submittedAt
          ? Math.round(((r.a.submittedAt.getTime() - r.a.startedAt.getTime()) / 60_000) * 10) / 10
          : null,
      })),
      notes: [],
    },
    rows.map((r) => r.a.userId),
  );
}

/** Results by topic (or learning outcome) for one exam: each group's or person's average in each topic. */
export async function topicsReport(db: Database, f: ReportFilters, now = new Date()): Promise<Report> {
  const [courseId, itemId] = f.exam.split(":");
  const base = { key: "topics" as const, ...REPORTS.topics, generatedAt: now.toISOString() };
  if (!courseId || !itemId || !UUID.test(courseId))
    return {
      ...base,
      filters: {},
      totals: {},
      rows: [],
      notes: ["Choose an exam to see its results by topic."],
    };
  const exam = (await examItems(db, courseId)).find((e) => e.id === itemId);
  const all = await attemptRows(db, { ...f, courseId: "" }, { courseId, itemId });
  // Which attempts count for each person.
  const byPerson = new Map<string, typeof all>();
  for (const r of all) byPerson.set(r.a.userId, [...(byPerson.get(r.a.userId) ?? []), r]);
  const counted =
    f.attempts === "all"
      ? all
      : [...byPerson.values()].map((list) =>
          f.attempts === "best"
            ? list.reduce((b, r) => ((r.a.percent ?? 0) > (b.a.percent ?? 0) ? r : b))
            : list.reduce((b, r) => (r.a.number > b.a.number ? r : b)),
        );
  const parts = (r: (typeof all)[number]) =>
    ((r.a.results as { topics: TopicResult[]; outcomes: TopicResult[] } | null)?.[
      f.by === "outcome" ? "outcomes" : "topics"
    ] ?? []) as TopicResult[];
  const topicNames = [...new Set(counted.flatMap((r) => parts(r).map((t) => t.name)))].sort();
  const names = await groupNames(
    db,
    counted.map((r) => r.a.userId),
  );
  const passMark = exam?.passMark ?? 70;
  const summarise = (label: string, list: typeof counted): Record<string, Cell> => {
    const row: Record<string, Cell> = { row: label, people: new Set(list.map((r) => r.a.userId)).size };
    let score = 0;
    let max = 0;
    for (const t of topicNames) {
      const ts = list.flatMap((r) => parts(r).filter((x) => x.name === t));
      const s = ts.reduce((n, x) => n + x.score, 0);
      const m = ts.reduce((n, x) => n + x.max, 0);
      row[t] = m ? Math.round((s / m) * 1000) / 10 : null;
    }
    for (const r of list) {
      score += r.a.score ?? 0;
      max += r.a.maxScore ?? 0;
    }
    row.overall = max ? Math.round((score / max) * 1000) / 10 : null;
    return row;
  };
  const compareField = /^f-/.test(f.compare)
    ? (await reportFields(db)).find(
        (x) => x.key === f.compare && (x.type === "choice" || x.type === "choices"),
      )
    : undefined;
  const rows: Record<string, Cell>[] = [
    summarise(f.compare === "learner" || compareField ? "Everyone" : "All groups", counted),
  ];
  if (compareField) {
    // One row per answer to the field, then the people with no answer.
    const values = await valuesOf(db, "", [...new Set(counted.map((r) => r.a.userId))], [compareField], {
      personal: false,
    });
    const answers = (id: string) => {
      const v = values.get(id)?.[compareField.key] ?? "";
      if (!v) return [];
      return compareField.type === "choices" ? (JSON.parse(v) as string[]) : [v];
    };
    for (const option of compareField.options) {
      const list = counted.filter((r) => answers(r.a.userId).includes(option));
      if (list.length) rows.push(summarise(`${compareField.label}: ${option}`, list));
    }
    const none = counted.filter((r) => answers(r.a.userId).length === 0);
    if (none.length) rows.push(summarise(`${compareField.label}: not given`, none));
  } else if (f.compare === "learner") {
    const people = [...new Map(counted.map((r) => [r.a.userId, r.name])).entries()].sort((a, b) =>
      a[1].localeCompare(b[1]),
    );
    for (const [id, name] of people)
      rows.push(
        summarise(
          name,
          counted.filter((r) => r.a.userId === id),
        ),
      );
  } else {
    const groupList = [
      ...new Map(
        counted.flatMap((r) => (names.get(r.a.userId) ?? []).map((g) => [g.id, g.name] as const)),
      ).entries(),
    ].sort((a, b) => a[1].localeCompare(b[1]));
    for (const [id, name] of groupList)
      rows.push(
        summarise(
          name,
          counted.filter((r) => (names.get(r.a.userId) ?? []).some((g) => g.id === id)),
        ),
      );
  }
  // The weakest topic overall, and how many people scored under the pass mark in it.
  const overall = rows[0] as Record<string, Cell>;
  const weakest = topicNames
    .filter((t) => typeof overall[t] === "number")
    .sort((a, b) => (overall[a] as number) - (overall[b] as number))[0];
  const notes: string[] = [];
  if (weakest) {
    const people = [...byPerson.keys()].filter((id) => counted.some((r) => r.a.userId === id));
    const under = people.filter((id) => {
      const ts = counted
        .filter((r) => r.a.userId === id)
        .flatMap((r) => parts(r).filter((x) => x.name === weakest));
      const s = ts.reduce((n, x) => n + x.score, 0);
      const m = ts.reduce((n, x) => n + x.max, 0);
      return m > 0 && (s / m) * 100 < passMark;
    }).length;
    notes.push(
      `Weakest ${f.by}: ${weakest}, ${overall[weakest]}% on average; ${pct(under, people.length)}% of people scored under the ${passMark}% pass mark in it.`,
    );
  }
  if (counted.length === 0) notes.push("No handed-in attempts match these filters.");
  const columns: Column[] = [
    REPORTS.topics.columns[0] as Column,
    REPORTS.topics.columns[1] as Column,
    ...topicNames.map((t) => ({
      key: t,
      label: t,
      description: `Points scored in the ${f.by} "${t}" as a share of points available.`,
      unit: "percent",
    })),
    REPORTS.topics.columns[2] as Column,
  ];
  return {
    ...base,
    filters: describeFilters(f, {
      exam: exam ? `${exam.course}: ${exam.title}` : f.exam,
      "pass mark": `${passMark}%`,
      "attempts counted": f.attempts === "all" ? "every attempt" : `each person's ${f.attempts}`,
      "compared by": f.compare,
      "shown by": f.by === "outcome" ? "learning outcome" : "topic",
    }),
    columns,
    totals: { people: overall.people as number, overall: overall.overall },
    rows,
    notes,
  };
}

export async function runReport(db: Database, key: ReportKey, f: ReportFilters, now = new Date()) {
  if (key === "learners") return learnersReport(db, f, now);
  if (key === "exams") return examsReport(db, f, now);
  if (key === "topics") return topicsReport(db, f, now);
  return overviewReport(db, f, now);
}

/** Courses and groups to choose from in the filters. */
export async function filterChoices(db: Database) {
  const [c, g] = await Promise.all([
    db
      .select({ id: courses.id, title: courses.title })
      .from(courses)
      .where(and(eq(courses.isTemplate, false), isNull(courses.binnedAt)))
      .orderBy(asc(courses.title)),
    db.select({ id: groups.id, name: groups.name }).from(groups).orderBy(asc(groups.name)),
  ]);
  const fields = (await reportFields(db)).map((f) => ({
    key: f.key,
    label: f.label,
    choice: f.type === "choice" || f.type === "choices",
  }));
  return { courses: c, groups: g, exams: await examChoices(db), fields };
}
