import { and, eq, inArray, sql } from "drizzle-orm";
import type { Course, Item } from "~/config/course-model";
import { nextPage } from "~/config/course-view";
import {
  afterWords,
  checkableModules,
  drawFollowUp,
  FOLLOW_UP_FORMATS,
  type FollowUpCandidate,
  type FollowUpEntry,
  followUpSchedule,
  followUpSteps,
  type KnowLevel,
  nextName,
  type Plan,
  type PlanView,
  planFrom,
  planView,
  questionOutcomes,
  REMINDER_TIMES,
  type ReminderSlot,
  resultsByOutcome,
  type SessionPlace,
  shortDayWords,
  ukDay,
  workingDay,
} from "~/config/learner-plan";
import { hasStarted, type LiveItem, placesLeft, sessionStart } from "~/config/live";
import { markPractice, type PracticeMark, type PracticeQuestion, presentPractice } from "~/config/practice";
import { mark, type Question, questionSchema, type Response } from "~/config/questions";
import { enrolments, followUps, itemProgress, liveBookings, questionVersions } from "~/db/schema";
import type { Database } from "~/server/db";
import { examPools, secureRandom } from "~/server/exams.server";
import { inParts } from "~/server/in-parts";
import {
  type EnrolmentRow,
  type LearnerCourse,
  learnerCourse,
  mapFew,
  refreshCompletion,
  versionDoc,
} from "~/server/learning.server";
import { checkPool } from "~/server/questions.server";

/**
 * A learner's plan for a course and the follow-up quizzes after it (docs/features/learner-plan.md, decision 0073):
 * whether a course opens on its starting screens, the needs check, saving the plan, the reminders the learner asked
 * for, and the follow-up quizzes with their results by outcome. The rules themselves are in app/config/learner-plan.ts.
 */

type Rows<T> = { rows: T[] };
async function rows<T>(db: Database, query: ReturnType<typeof sql>): Promise<T[]> {
  return ((await db.execute(query)) as unknown as Rows<T>).rows;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The plan stored with a place on a course, made or still being made. */
export const storedPlan = (e: Pick<EnrolmentRow, "plan">): Plan | null => planFrom(e.plan);

/**
 * Where each live session still to attend falls on the plan (decision 0081; docs/features/learner-plan.md, "The
 * plan's dates"): on its own date and time, the session the learner has booked, or else one that has not started
 * and still has places. A session that is full, has started without them or has no date gets no day, and says why,
 * as no date can be promised for it.
 */
export async function sessionDays(
  db: Database,
  lc: LearnerCourse,
  now: Date,
): Promise<Record<string, SessionPlace>> {
  const live = lc.doc.modules
    .flatMap((m) => m.items)
    .filter((i): i is LiveItem => i.kind === "live" && !lc.done[i.id]);
  if (live.length === 0) return {};
  const ids = live.map((i) => i.id);
  const counts = await db
    .select({ itemId: liveBookings.itemId, n: sql<number>`count(*)::int` })
    .from(liveBookings)
    .innerJoin(enrolments, eq(enrolments.id, liveBookings.enrolmentId))
    .where(and(eq(enrolments.courseId, lc.enrolment.courseId), inArray(liveBookings.itemId, ids)))
    .groupBy(liveBookings.itemId);
  const mine = await db
    .select({ itemId: liveBookings.itemId, attended: liveBookings.attended })
    .from(liveBookings)
    .where(and(eq(liveBookings.enrolmentId, lc.enrolment.id), inArray(liveBookings.itemId, ids)));
  const out: Record<string, SessionPlace> = {};
  for (const item of live) {
    const start = sessionStart(item.startsAt);
    if (!start) {
      out[item.id] = { day: null, why: "no-date" };
      continue;
    }
    const at = { day: ukDay(start), time: item.startsAt.slice(11, 16) };
    const booking = mine.find((b) => b.itemId === item.id);
    // Marked as not attending: no day can be promised until they are offered another (decision 0081).
    if (booking?.attended === "no") out[item.id] = { day: null, why: "missed" };
    // Booked: on its day, and once it has started (by the time of day, not only the date) it is held.
    else if (booking) out[item.id] = { ...at, booked: true, held: hasStarted(item, now) };
    else if (hasStarted(item, now)) out[item.id] = { day: null, why: "started" };
    else if (placesLeft(item, counts.find((c) => c.itemId === item.id)?.n ?? 0) === 0)
      out[item.id] = { day: null, why: "full" };
    else out[item.id] = { ...at, booked: false };
  }
  return out;
}

/**
 * The learner's plan as it stands now: from what they have done, the modules their plan says they know (or `known`,
 * while one is being made), their place and the live sessions they can attend. Every screen and reminder that gives
 * a finish date or what is next reads it from here.
 */
export async function planNow(
  db: Database,
  lc: LearnerCourse,
  now: Date,
  known: readonly string[] = madePlan(lc.enrolment)?.known ?? [],
): Promise<PlanView> {
  return planView(lc.doc, {
    done: lc.done,
    known,
    today: ukDay(now),
    placeId: lc.enrolment.placeItemId,
    locked: lockedIn(lc),
    sessions: await sessionDays(db, lc, now),
    waiting: lc.waiting,
  });
}

/** The items of a learner's course not open to them yet, by the course's rules. */
export const lockedIn = (lc: LearnerCourse) => (itemId: string) =>
  lc.progress.items[itemId]?.state === "locked";

/**
 * What is next for the learner (`nextPage`, docs/features/course-view.md, section 14), from the same inputs as their
 * plan: Continue opens it, and Home, the plan and the reminder name it.
 */
export const nextFor = (lc: LearnerCourse, known: readonly string[] = madePlan(lc.enrolment)?.known ?? []) =>
  nextPage(lc.doc, {
    done: lc.done,
    known,
    placeId: lc.enrolment.placeItemId,
    locked: lockedIn(lc),
    waiting: lc.waiting,
  });

/** A plan the learner has finished making (one being made has no `madeAt`). */
export const madePlan = (e: Pick<EnrolmentRow, "plan">): Plan | null => {
  const p = storedPlan(e);
  return p?.madeAt ? p : null;
};

/**
 * Whether the course opens on its starting screens: the learner is on it, has not made a plan, and has not begun
 * (nothing done and no place saved). Someone already part way through, or finished, goes straight in.
 */
export function needsStart(lc: LearnerCourse): boolean {
  const e = lc.enrolment;
  return (
    e.status === "active" && !madePlan(e) && !e.placeItemId && Object.keys(lc.done).length === 0 && !e.resetAt
  );
}

// ---- The needs check ----

/** A question a needs check or a follow-up asks, as the learner's page is given it: without its answers. */
export type AskedQuestion = PracticeQuestion & { moduleId?: string };

/** The questions a module's knowledge checks can ask in a needs check or follow-up: only the quick formats. */
async function moduleQuestions(db: Database, checks: readonly Item[]) {
  const out: { id: string; version: number; topic: string; content: Question }[] = [];
  for (const it of checks)
    if (it.kind === "check")
      for (const q of await checkPool(db, it))
        if (
          (FOLLOW_UP_FORMATS as readonly string[]).includes(q.content.format) &&
          !out.some((x) => x.id === q.id)
        )
          out.push(q);
  return out;
}

/** How many questions the needs check asks about each module. */
export const NEEDS_PER_MODULE = 2;

/**
 * The needs check (docs/features/learner-plan.md, "How much you know"): up to two questions on each module that ends
 * in practice questions, drawn from them. It finds what the learner does not know yet, so their plan keeps those
 * modules and skips the ones they know.
 */
export async function needsCheckSet(
  db: Database,
  doc: Course,
  random: () => number = secureRandom,
): Promise<{ moduleId: string; title: string; questions: AskedQuestion[] }[]> {
  const out: { moduleId: string; title: string; questions: AskedQuestion[] }[] = [];
  for (const m of checkableModules(doc)) {
    const pool = await moduleQuestions(db, m.checks);
    const picked = pool
      .map((q) => ({ q, r: random() }))
      .sort((a, b) => a.r - b.r)
      .slice(0, NEEDS_PER_MODULE)
      .map(({ q }) => ({
        id: q.id,
        version: q.version,
        topic: q.topic || q.content.topic,
        presented: presentPractice(q.content, random),
        moduleId: m.id,
      }));
    if (picked.length) out.push({ moduleId: m.id, title: m.title, questions: picked });
  }
  return out;
}

/** An answer as a plain form sends it: one value for a single choice or true or false, several for multiple. */
export function responseFrom(q: Question, values: readonly string[]): Response | null {
  if (q.format === "single") return values[0] ? { format: "single", optionId: values[0] } : null;
  if (q.format === "truefalse")
    return values[0] === "true" || values[0] === "false"
      ? { format: "truefalse", answer: values[0] === "true" }
      : null;
  if (q.format === "multiple") return values.length ? { format: "multiple", optionIds: [...values] } : null;
  return null;
}

/** An answer that chose nothing, in the question's own format. */
const unanswered = (q: Question): Response =>
  q.format === "multiple"
    ? { format: "multiple", optionIds: [] }
    : q.format === "truefalse"
      ? { format: "truefalse", answer: !q.answer }
      : { format: "single", optionId: "" };

/** The version of a question as it was shown, read again to mark it. */
async function shownQuestion(db: Database, id: string, version: number): Promise<Question | null> {
  if (!UUID.test(id) || !Number.isInteger(version) || version < 1) return null;
  const [v] = await db
    .select({ content: questionVersions.content })
    .from(questionVersions)
    .where(and(eq(questionVersions.questionId, id), eq(questionVersions.version, version)))
    .limit(1);
  const parsed = v ? questionSchema.safeParse(v.content) : null;
  return parsed?.success ? parsed.data : null;
}

/**
 * Marks a needs check sent as a form: each question is named `q` (its module, id and version) and answered as
 * `a:<id>`. A module is known when every question asked about it was answered right, and at least as many were
 * answered as the check asks (or the module has). Only questions from that module's own knowledge checks count.
 */
export async function markNeedsCheck(
  db: Database,
  doc: Course,
  form: FormData,
): Promise<{ known: string[]; modules: { moduleId: string; right: number; asked: number }[] }> {
  const modules = checkableModules(doc);
  const results = new Map<string, { right: number; asked: number }>();
  const seen = new Set<string>();
  for (const raw of form.getAll("q").map(String).slice(0, 200)) {
    const [moduleId = "", id = "", v = ""] = raw.split(":");
    const m = modules.find((x) => x.id === moduleId);
    if (!m || seen.has(id)) continue;
    seen.add(id);
    const belongs = (await moduleQuestions(db, m.checks)).find((q) => q.id === id);
    const q = belongs ? await shownQuestion(db, id, Number(v)) : null;
    if (!q) continue;
    const r = responseFrom(
      q,
      form
        .getAll(`a:${id}`)
        .map(String)
        .map((s) => s.slice(0, 200)),
    );
    const got = results.get(moduleId) ?? { right: 0, asked: 0 };
    got.asked += 1;
    if (r && mark(q, r).correct) got.right += 1;
    results.set(moduleId, got);
  }
  const known: string[] = [];
  for (const m of modules) {
    const r = results.get(m.id);
    if (!r) continue;
    const enough = Math.min(NEEDS_PER_MODULE, (await moduleQuestions(db, m.checks)).length);
    if (r.asked >= enough && r.right === r.asked) known.push(m.id);
  }
  return { known, modules: [...results].map(([moduleId, r]) => ({ moduleId, ...r })) };
}

// ---- Saving the plan ----

/** Keeps a plan still being made: the answers so far, and the modules the needs check showed they know. */
export async function keepDraft(
  db: Database,
  e: EnrolmentRow,
  draft: { role: string; know: KnowLevel; known: string[] },
) {
  const plan: Plan = { ...draft, when: "none", madeAt: "" };
  await db.update(enrolments).set({ plan }).where(eq(enrolments.id, e.id));
}

/**
 * Saves the learner's plan. The modules the needs check showed they know (kept from the check, never taken from the
 * form) have their lessons counted as done, marked as done by the needs check; the course is then checked for
 * completion, as any lesson done is. Returns the lesson to open first.
 */
export async function savePlan(
  db: Database,
  userId: string,
  courseId: string,
  choices: { role: string; know: KnowLevel; when: ReminderSlot },
  opts: { siteName: string; now?: Date },
): Promise<{ ok: true; first: string | null } | { ok: false; message: string }> {
  const now = opts.now ?? new Date();
  const lc = await learnerCourse(db, userId, courseId, now);
  if (lc?.enrolment.status !== "active") return { ok: false, message: "You are not on this course." };
  const draft = storedPlan(lc.enrolment);
  const checkable = new Set(checkableModules(lc.doc).map((m) => m.id));
  const known = choices.know === "new" ? [] : (draft?.known ?? []).filter((id) => checkable.has(id));
  const view = await planNow(db, lc, now, known);
  const plan: Plan & { finish?: string } = {
    role: choices.role,
    know: choices.know,
    when: choices.when,
    known,
    madeAt: now.toISOString(),
  };
  if (view.finish) plan.finish = view.finish;
  await db.update(enrolments).set({ plan }).where(eq(enrolments.id, lc.enrolment.id));
  const credited = lc.doc.modules
    .filter((m) => known.includes(m.id))
    .flatMap((m) => m.items.filter((i) => i.kind === "page" || i.kind === "video" || i.kind === "document"))
    .filter((i) => !lc.done[i.id]);
  if (credited.length) {
    await db
      .insert(itemProgress)
      .values(
        credited.map((i) => ({
          enrolmentId: lc.enrolment.id,
          itemId: i.id,
          doneAt: now,
          via: "needs-check",
        })),
      )
      .onConflictDoNothing();
    await refreshCompletion(db, userId, courseId, { siteName: opts.siteName });
  }
  return { ok: true, first: view.next?.id ?? null };
}

/** The finish date a made plan set, when it was made. */
export const plannedFinish = (e: Pick<EnrolmentRow, "plan">): string | null => {
  const p = e.plan as { finish?: unknown } | null;
  return madePlan(e) && typeof p?.finish === "string" && /^\d{4}-\d{2}-\d{2}$/.test(p.finish)
    ? p.finish
    : null;
};

// ---- Follow-up quizzes ----

/**
 * The follow-ups a finished course gives this learner, with where each stands now. A course with no question a
 * follow-up can ask (only pages, say) gives none, so Home, the finishing screen and the emails never offer one that
 * would open empty.
 */
export async function followUpsOf(
  db: Database,
  e: Pick<EnrolmentRow, "id" | "completedAt" | "status">,
  doc: Course,
  now: Date,
): Promise<FollowUpEntry[]> {
  if (e.status !== "completed" || !e.completedAt) return [];
  if (!(await followUpAskable(db, doc))) return [];
  const answered = await db
    .select({ day: followUps.day })
    .from(followUps)
    .where(and(eq(followUps.enrolmentId, e.id), sql`${followUps.answeredAt} is not null`));
  return followUpSchedule(
    followUpSteps(doc),
    e.completedAt,
    answered.map((a) => a.day),
    now,
  );
}

/** Whether a course version has any question a follow-up can ask. */
async function followUpAskable(db: Database, doc: Course): Promise<boolean> {
  return (await followUpPool(db, doc)).some((q) =>
    (FOLLOW_UP_FORMATS as readonly string[]).includes(q.format),
  );
}

/** Every question a course can draw a follow-up from, with the outcomes each covers. */
async function followUpPool(db: Database, doc: Course): Promise<FollowUpCandidate[]> {
  const out: FollowUpCandidate[] = [];
  const add = (q: { id: string; version: number; content: Question }, covers: readonly number[]) => {
    if (out.some((x) => x.id === q.id)) return;
    out.push({
      id: q.id,
      version: q.version,
      format: q.content.format,
      outcomes: questionOutcomes(doc, q.content.outcome, covers),
    });
  };
  for (const it of doc.modules.flatMap((m) => m.items)) {
    if (it.kind === "check") for (const q of await checkPool(db, it)) add(q, it.covers ?? []);
    if (it.kind === "exam")
      for (const pool of Object.values(await examPools(db, it)))
        for (const q of pool) add(q, it.covers ?? []);
  }
  return out;
}

type StoredQuestion = { id: string; version: number; outcomes: number[] };
type StoredResults = {
  byOutcome: Record<string, { right: number; total: number }>;
  answers: { id: string; correct: boolean; values: string[] }[];
};

/** A follow-up as the learner's page shows it: its questions without answers, or once answered, the feedback. */
export type FollowUpPage = {
  entry: FollowUpEntry;
  id: string;
  questions: AskedQuestion[];
  answered: null | {
    right: number;
    total: number;
    marks: { questionId: string; text: string; correct: boolean; mark: PracticeMark }[];
  };
};

/**
 * The follow-up due now for a learner, drawn the first time it is opened: 3 to 5 questions on its outcomes, ones not
 * asked in their earlier follow-ups first (playbook F5). Null when none is due and none was just answered.
 */
export async function followUpNow(
  db: Database,
  lc: LearnerCourse,
  now: Date,
  random: () => number = secureRandom,
): Promise<FollowUpPage | null> {
  const schedule = await followUpsOf(db, lc.enrolment, lc.doc, now);
  // The one due, or else the one answered most recently today, so its feedback can be shown.
  const due = schedule.find((s) => s.state === "due");
  const existing = await db.select().from(followUps).where(eq(followUps.enrolmentId, lc.enrolment.id));
  const justDone = existing
    .filter((r) => r.answeredAt && ukDay(r.answeredAt) === ukDay(now))
    .sort((a, b) => (b.answeredAt?.getTime() ?? 0) - (a.answeredAt?.getTime() ?? 0))[0];
  const entry = due ?? schedule.find((s) => justDone && s.day === justDone.day) ?? null;
  if (!entry) return null;
  let row = existing.find((r) => r.day === entry.day);
  if (!row) {
    const asked = new Set(existing.flatMap((r) => (r.questions as StoredQuestion[]).map((q) => q.id)));
    const picked = drawFollowUp(await followUpPool(db, lc.doc), entry.outcomes, asked, random);
    if (picked.length === 0) return null;
    const stored: StoredQuestion[] = picked.map((q) => ({
      id: q.id,
      version: q.version,
      outcomes: q.outcomes,
    }));
    [row] = await db
      .insert(followUps)
      .values({ enrolmentId: lc.enrolment.id, day: entry.day, questions: stored })
      .onConflictDoNothing()
      .returning();
    row ??= (
      await db
        .select()
        .from(followUps)
        .where(and(eq(followUps.enrolmentId, lc.enrolment.id), eq(followUps.day, entry.day)))
    )[0];
    if (!row) return null;
  }
  const stored = row.questions as StoredQuestion[];
  const contents = await Promise.all(stored.map((q) => shownQuestion(db, q.id, q.version)));
  const asked: AskedQuestion[] = stored.flatMap((q, i) => {
    const c = contents[i];
    return c ? [{ id: q.id, version: q.version, topic: c.topic, presented: presentPractice(c, random) }] : [];
  });
  let answered: FollowUpPage["answered"] = null;
  const results = row.results as StoredResults | null;
  if (row.answeredAt && results) {
    const marks = stored.flatMap((q, i) => {
      const c = contents[i];
      const a = results.answers.find((x) => x.id === q.id);
      const r = c && a ? responseFrom(c, a.values) : null;
      return c && a
        ? [
            {
              questionId: q.id,
              text: c.text,
              correct: a.correct,
              // Not answered: marked as a wrong answer, so the right one and why are still shown.
              mark: markPractice(c, r ?? unanswered(c), 2),
            },
          ]
        : [];
    });
    answered = { right: marks.filter((m) => m.correct).length, total: marks.length, marks };
  }
  return {
    entry: { ...entry, state: row.answeredAt ? "done" : entry.state },
    id: row.id,
    questions: asked,
    answered,
  };
}

/**
 * Marks a follow-up sent as a form (`a:<question id>` for each answer) and keeps its results by outcome, which is
 * what the course's designer sees. A follow-up is answered once; its questions are the ones drawn for it.
 */
export async function answerFollowUp(
  db: Database,
  lc: LearnerCourse,
  followUpId: string,
  form: FormData,
  now = new Date(),
): Promise<boolean> {
  if (!UUID.test(followUpId)) return false;
  const [row] = await db
    .select()
    .from(followUps)
    .where(and(eq(followUps.id, followUpId), eq(followUps.enrolmentId, lc.enrolment.id)))
    .limit(1);
  if (!row || row.answeredAt) return false;
  const stored = row.questions as StoredQuestion[];
  const answers: StoredResults["answers"] = [];
  const scored: { outcomes: number[]; correct: boolean }[] = [];
  for (const q of stored) {
    const c = await shownQuestion(db, q.id, q.version);
    if (!c) continue;
    const values = form
      .getAll(`a:${q.id}`)
      .map(String)
      .map((s) => s.slice(0, 200))
      .slice(0, 20);
    const r = responseFrom(c, values);
    const correct = r ? mark(c, r).correct : false;
    answers.push({ id: q.id, correct, values });
    scored.push({ outcomes: q.outcomes, correct });
  }
  const results: StoredResults = { byOutcome: resultsByOutcome(scored), answers };
  const done = await db
    .update(followUps)
    .set({ results, answeredAt: now })
    .where(and(eq(followUps.id, row.id), sql`${followUps.answeredAt} is null`))
    .returning({ id: followUps.id });
  return done.length > 0;
}

/**
 * What the follow-ups show the course's designer: for each outcome and each follow-up (by days after finishing),
 * how many answers were right, and from how many people. Their own names never come into it.
 */
export async function followUpResults(
  db: Database,
  courseId: string,
): Promise<{ outcome: number; day: number; right: number; total: number; people: number }[]> {
  const found = await db
    .select({ day: followUps.day, results: followUps.results, enrolmentId: followUps.enrolmentId })
    .from(followUps)
    .innerJoin(enrolments, eq(enrolments.id, followUps.enrolmentId))
    .where(and(eq(enrolments.courseId, courseId), sql`${followUps.answeredAt} is not null`));
  const by = new Map<
    string,
    { outcome: number; day: number; right: number; total: number; people: Set<string> }
  >();
  for (const f of found) {
    const r = f.results as StoredResults | null;
    for (const [o, v] of Object.entries(r?.byOutcome ?? {})) {
      const key = `${o}:${f.day}`;
      const got = by.get(key) ?? { outcome: Number(o), day: f.day, right: 0, total: 0, people: new Set() };
      got.right += v.right;
      got.total += v.total;
      got.people.add(f.enrolmentId);
      by.set(key, got);
    }
  }
  return [...by.values()]
    .map((x) => ({ outcome: x.outcome, day: x.day, right: x.right, total: x.total, people: x.people.size }))
    .sort((a, b) => a.outcome - b.outcome || a.day - b.day);
}

// ---- Reminders ----

type Candidate = { id: string; user_id: string; email: string; course_id: string; course: string };

/**
 * The lesson reminders due now (docs/features/learner-plan.md, "Reminders"): on a working day, from the hour the
 * learner chose, once a day, for a course they are still taking and have not opened today, until they finish. Each
 * names the next lesson, the time it takes and the date their plan finishes on.
 */
export async function lessonReminders(
  db: Database,
  now: Date,
): Promise<{ userId: string; email: string; ref: string; data: Record<string, unknown> }[]> {
  const today = ukDay(now);
  if (!workingDay(today)) return [];
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "numeric", hourCycle: "h23" }).format(
      now,
    ),
  );
  const slots = Object.entries(REMINDER_TIMES)
    .filter(([, t]) => t.hour <= hour)
    .map(([k]) => k);
  if (slots.length === 0) return [];
  const found = await rows<Candidate>(
    db,
    sql`select e.id, e.user_id, u.email, e.course_id, c.title as course
        from enrolments e join "user" u on u.id = e.user_id join courses c on c.id = e.course_id
        where e.status = 'active' and e.completed_at is null and coalesce(u.banned, false) = false
          and c.is_template = false and e.plan is not null and coalesce(e.plan->>'madeAt', '') <> ''
          and e.plan->>'when' in (${sql.join(
            slots.map((s) => sql`${s}`),
            sql`, `,
          )})
          and not exists (select 1 from item_progress p where p.enrolment_id = e.id
            and (p.done_at at time zone 'Europe/London')::date = ${today}::date)
          and not exists (select 1 from learning_time t where t.user_id = e.user_id and t.course_id = e.course_id
            and t.day = ${today})
          -- Already reminded today: not worked out again on every run (one email a day each, email_sends_once).
          and not exists (select 1 from email_sends x where x.kind = 'lessonReminder' and x.user_id = e.user_id
            and x.ref = 'lesson:' || e.id::text || ':' || ${today})
        order by e.id limit 5000`,
  );
  const out = await mapFew(found, async (c) => {
    const lc = await learnerCourse(db, c.user_id, c.course_id, now, true);
    if (lc?.enrolment.status !== "active") return null;
    const plan = madePlan(lc.enrolment);
    if (!plan || plan.when === "none") return null;
    const view = await planNow(db, lc, now, plan.known);
    if (!view.next) return null;
    return {
      userId: c.user_id,
      email: c.email,
      ref: `lesson:${c.id}:${today}`,
      data: {
        enrolmentId: c.id,
        courseId: c.course_id,
        course: c.course,
        lesson: nextName(view.next, view.lessons),
        minutes: String(view.next.minutes),
        // No date is promised while a session has none or the certificate waits on staff (decision 0081).
        finishDate: view.finish && !view.awaiting ? shortDayWords(view.finish) : "",
        time: REMINDER_TIMES[plan.when].time,
      },
    };
  });
  return out.filter((x): x is NonNullable<typeof x> => x !== null);
}

/**
 * The follow-up quizzes due now: each once, on the day it falls due, for a course finished in the last seven
 * months. One that was missed is not sent once a later one is due.
 */
export async function followUpReminders(
  db: Database,
  now: Date,
): Promise<{ userId: string; email: string; ref: string; data: Record<string, unknown> }[]> {
  const since = new Date(now.getTime() - 200 * 86_400_000);
  const found = await rows<Candidate & { course_version: number; completed_at: Date; status: string }>(
    db,
    sql`select e.id, e.user_id, u.email, e.course_id, c.title as course, e.course_version, e.completed_at, e.status
        from enrolments e join "user" u on u.id = e.user_id join courses c on c.id = e.course_id
        where e.status = 'completed' and e.completed_at > ${since} and e.completed_at <= ${now}
          and coalesce(u.banned, false) = false and c.is_template = false
        order by e.id limit 5000`,
  );
  // Each course version, and whether it can ask a follow-up, is worked out once; the follow-ups already answered
  // are read for all the finished courses together. Asking for each finished course in turn took tens of thousands
  // of questions to the database every five minutes on a large site.
  const keyOf = (c: (typeof found)[number]) => `${c.course_id}:${c.course_version}`;
  const docs = new Map<string, Course | null>();
  const askable = new Map<string, boolean>();
  for (const c of found) {
    const key = keyOf(c);
    if (docs.has(key)) continue;
    const doc = await versionDoc(db, c.course_id, c.course_version);
    docs.set(key, doc);
    askable.set(key, doc ? await followUpAskable(db, doc) : false);
  }
  const open = found.filter((c) => askable.get(keyOf(c)) && c.completed_at);
  const answered = await inParts(
    open.map((c) => c.id),
    (part) =>
      db
        .select({ enrolmentId: followUps.enrolmentId, day: followUps.day })
        .from(followUps)
        .where(and(inArray(followUps.enrolmentId, part), sql`${followUps.answeredAt} is not null`)),
  );
  const daysOf = new Map<string, number[]>();
  for (const a of answered) {
    const list = daysOf.get(a.enrolmentId);
    if (list) list.push(a.day);
    else daysOf.set(a.enrolmentId, [a.day]);
  }
  const out = open.map((c) => {
    const doc = docs.get(keyOf(c)) as Course;
    const schedule = followUpSchedule(
      followUpSteps(doc),
      new Date(c.completed_at),
      daysOf.get(c.id) ?? [],
      now,
    );
    const due = schedule.find((s) => s.state === "due");
    if (!due) return null;
    return {
      userId: c.user_id,
      email: c.email,
      ref: `follow-up:${c.id}:${due.day}`,
      data: {
        enrolmentId: c.id,
        courseId: c.course_id,
        course: c.course,
        after: afterWords(due.day),
        questions: String(Math.min(5, Math.max(3, due.outcomes.length))),
      },
    };
  });
  return out.filter((x): x is NonNullable<typeof x> => x !== null);
}

// ---- Home ----

/** What a learner's home shows of their plans and follow-ups: due follow-ups and refreshers coming up. */
export async function homePlans(
  db: Database,
  userId: string,
  now: Date,
): Promise<{
  followUps: { courseId: string; title: string; after: string; dueOn: string; due: boolean }[];
}> {
  const mine = await db
    .select()
    .from(enrolments)
    .where(and(eq(enrolments.userId, userId), eq(enrolments.status, "completed")));
  const recent = mine.filter(
    (e) => e.completedAt && now.getTime() - e.completedAt.getTime() < 200 * 86_400_000,
  );
  const list: { courseId: string; title: string; after: string; dueOn: string; due: boolean }[] = [];
  for (const e of recent) {
    const doc = await versionDoc(db, e.courseId, e.courseVersion);
    if (!doc) continue;
    const next = (await followUpsOf(db, e, doc, now)).find((s) => s.state === "due" || s.state === "later");
    if (next)
      list.push({
        courseId: e.courseId,
        title: doc.details.title,
        after: afterWords(next.day),
        dueOn: next.dueOn,
        due: next.state === "due",
      });
  }
  return { followUps: list.sort((a, b) => Number(b.due) - Number(a.due) || a.dueOn.localeCompare(b.dueOn)) };
}

/** The follow-up quizzes of these places on courses, for the learner's record and the person's data. */
export async function followUpRows(db: Database, enrolmentIds: string[]) {
  return enrolmentIds.length
    ? db
        .select({
          enrolmentId: followUps.enrolmentId,
          day: followUps.day,
          results: followUps.results,
          drawnAt: followUps.drawnAt,
          answeredAt: followUps.answeredAt,
        })
        .from(followUps)
        .where(inArray(followUps.enrolmentId, enrolmentIds))
    : [];
}
