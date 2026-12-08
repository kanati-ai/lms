import { and, asc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import {
  type Adjustment,
  type Drawn,
  drawExam,
  type ExamItem,
  type ExamResult,
  GRACE_SECONDS,
  mayStart,
  type PoolQuestion,
  type Presented,
  scoreExam,
  showsAnswers,
  timeAllowed,
} from "~/config/exam-engine";
import { questionSchema, type Response, rightAnswer } from "~/config/questions";
import type { Actor } from "~/config/store.server";
import {
  auditEvents,
  examAdjustments,
  examAttemptEvents,
  examAttempts,
  examResultChanges,
  questionExposure,
  questions,
  user,
} from "~/db/schema";
import { emitAddonEvent } from "~/server/addons/events.server";
import { readNote, sealNote } from "~/server/adjustment-notes.server";
import type { Database } from "~/server/db";
import { freeRetakeWaiting } from "~/server/integrity.server";
import { byName, emailIs } from "~/server/people-store.server";

/**
 * Exam attempts on the server (docs/features/courses.md, decision 0007). The server draws the questions,
 * keeps the clock, refuses late or out-of-order answers and does the marking, so nothing a learner's
 * browser says can change a result. Results change afterwards only with a recorded reason.
 */

type Result<T = object> = ({ ok: true } & T) | { ok: false; message: string };
export type AttemptRow = typeof examAttempts.$inferSelect;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A random number from the system's secure source, for drawing questions. */
export const secureRandom = () => {
  const a = new Uint32Array(2);
  crypto.getRandomValues(a);
  return ((a[0] as number) * 2 ** 21 + ((a[1] as number) >>> 11)) / 2 ** 53;
};

/** Ready questions for each row of an exam's plan. */
export async function examPools(
  db: Database,
  item: Pick<ExamItem, "plan"> & { integrity?: ExamItem["integrity"] },
  options: { rest?: boolean } = {},
): Promise<Record<string, PoolQuestion[]>> {
  // Questions shown more than the exam allows are rested: live attempts do not draw them.
  const restAfter = options.rest ? (item.integrity?.restAfter ?? null) : null;
  const pools: Record<string, PoolQuestion[]> = {};
  for (const row of item.plan) {
    if (!UUID.test(row.bankId)) {
      pools[row.id] = [];
      continue;
    }
    const rows = await db
      .select()
      .from(questions)
      .where(
        and(
          eq(questions.bankId, row.bankId),
          eq(questions.status, "ready"),
          row.topic ? eq(questions.topic, row.topic) : sql`true`,
        ),
      );
    const rested =
      restAfter === null || rows.length === 0
        ? new Set<string>()
        : new Set(
            (
              await db
                .select({ id: questionExposure.questionId })
                .from(questionExposure)
                .where(
                  and(
                    inArray(
                      questionExposure.questionId,
                      rows.map((r) => r.id),
                    ),
                    gte(questionExposure.shown, restAfter),
                  ),
                )
            ).map((r) => r.id),
          );
    pools[row.id] = rows
      .filter((r) => !rested.has(r.id))
      .map((r) => ({
        id: r.id,
        version: r.version,
        topic: r.topic,
        content: questionSchema.parse(r.content),
      }));
  }
  return pools;
}

export interface ExamKey {
  courseId: string;
  courseVersion: number;
  item: ExamItem;
  userId: string;
  /** A last check before a new attempt (such as modules to redo after a fail); returns a reason to refuse. */
  beforeNew?: (lastFailedAt: Date | null) => Promise<string | null>;
  /** After a progress reset: only attempts started since then count. */
  countFrom?: Date | null;
}

/** What the exam page is given: the questions as shown, the answers so far and the clock. Never the right answers. */
export interface LearnerAttempt {
  attemptId: string;
  number: number;
  questions: { id: string; presented: Presented }[];
  answers: Record<string, Response>;
  position: number;
  deadlineAt: string | null;
  navigation: "free" | "forward";
}

const toLearner = (row: AttemptRow, item: ExamItem): LearnerAttempt => ({
  attemptId: row.id,
  number: row.number,
  questions: (row.questions as Drawn[]).map((d) => ({ id: d.questionId, presented: d.presented })),
  answers: row.answers as Record<string, Response>,
  position: row.position,
  deadlineAt: row.deadlineAt?.toISOString() ?? null,
  navigation: item.navigation,
});

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

async function finish(
  tx: Tx,
  row: AttemptRow,
  item: ExamItem,
  now: Date,
  timedOut: boolean,
): Promise<AttemptRow> {
  const result = scoreExam(
    row.questions as Drawn[],
    row.answers as Record<string, Response>,
    item.passMark,
    item.outcomeMarks,
  );
  const [done] = await tx
    .update(examAttempts)
    .set({
      submittedAt: now,
      timedOut,
      score: result.score,
      maxScore: result.max,
      percent: result.percent,
      passed: result.passed,
      results: { topics: result.topics, outcomes: result.outcomes, marks: result.marks },
    })
    .where(and(eq(examAttempts.id, row.id), isNull(examAttempts.submittedAt)))
    .returning();
  return done ?? row;
}

const overdue = (row: AttemptRow, now: Date) =>
  row.deadlineAt !== null && now.getTime() > row.deadlineAt.getTime() + GRACE_SECONDS * 1000;

/**
 * Starts an attempt, or carries on with the one in progress (save and return). An attempt whose time ran out
 * while the learner was away is handed in first. Refused when no attempts are left or the waiting time applies.
 */
export async function startExam(
  db: Database,
  key: ExamKey,
  now = new Date(),
  random = secureRandom,
): Promise<Result<{ attempt: LearnerAttempt; resumed: boolean }>> {
  const pools = await examPools(db, key.item, { rest: true });
  // Attempts whose time ran out while the learner was away, handed in for them here.
  const handedIn: string[] = [];
  const started = await db.transaction(async (tx) => {
    // One start at a time per person and exam, so two opened together share one attempt.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`exam:${key.courseId}:${key.item.id}:${key.userId}`}))`,
    );
    const same = and(
      eq(examAttempts.courseId, key.courseId),
      eq(examAttempts.itemId, key.item.id),
      eq(examAttempts.userId, key.userId),
    );
    const rows = await tx
      .select()
      .from(examAttempts)
      .where(same)
      .orderBy(asc(examAttempts.number))
      .for("update");
    for (const [i, r] of rows.entries())
      if (!r.submittedAt && overdue(r, now)) {
        rows[i] = await finish(tx, r, key.item, now, true);
        handedIn.push(r.id);
      }
    const counted = key.countFrom ? rows.filter((r) => r.startedAt >= (key.countFrom as Date)) : rows;
    const open = counted.find((r) => !r.submittedAt);
    if (open && key.item.integrity.record)
      await tx.insert(examAttemptEvents).values({ attemptId: open.id, kind: "reopened", at: now });
    if (open) return { ok: true as const, attempt: toLearner(open, key.item), resumed: true };
    const [adj] = await tx
      .select()
      .from(examAdjustments)
      .where(
        and(
          eq(examAdjustments.courseId, key.courseId),
          eq(examAdjustments.itemId, key.item.id),
          eq(examAdjustments.userId, key.userId),
        ),
      )
      .limit(1);
    const adjustment: Adjustment | null = adj
      ? { extraPercent: adj.extraPercent, noLimit: adj.noLimit }
      : null;
    // Another attempt granted to this person adds to the exam's limit.
    const limit = key.item.attempts === null ? null : key.item.attempts + (adj?.extraAttempts ?? 0);
    const may = mayStart(
      { ...key.item, attempts: limit },
      counted.map((r) => ({
        submitted: Boolean(r.submittedAt),
        passed: r.passed,
        submittedAt: r.submittedAt,
      })),
      now,
      await freeRetakeWaiting(tx as unknown as Database, key.userId, key.courseId, key.item.id),
    );
    if (!may.ok)
      return {
        ok: false as const,
        message: may.from
          ? `${may.reason} Your next attempt opens ${may.from.toLocaleString("en-GB", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/London" })}.`
          : may.reason,
      };
    if (key.beforeNew) {
      const lastFail = counted.filter((r) => r.submittedAt && r.passed === false).at(-1)?.submittedAt ?? null;
      const refused = await key.beforeNew(lastFail);
      if (refused) return { ok: false as const, message: refused };
    }
    // Questions this person has already seen are drawn last, so each attempt is as fresh as the bank allows.
    const seen = new Set(rows.flatMap((r) => (r.questions as Drawn[]).map((d) => d.questionId)));
    const { drawn } = drawExam(key.item, pools, random, seen);
    if (drawn.length === 0) return { ok: false as const, message: "This exam has no ready questions yet." };
    const allowed = timeAllowed(key.item.timeLimitMinutes, adjustment);
    const [created] = await tx
      .insert(examAttempts)
      .values({
        courseId: key.courseId,
        courseVersion: key.courseVersion,
        itemId: key.item.id,
        userId: key.userId,
        number: (rows.at(-1)?.number ?? 0) + 1,
        questions: drawn,
        answers: {},
        allowedSeconds: allowed,
        adjustment,
        startedAt: now,
        deadlineAt: allowed === null ? null : new Date(now.getTime() + allowed * 1000),
      })
      .returning();
    if (!created) throw new Error("The attempt could not be started.");
    // Count each question as shown, for resting over-shown questions.
    for (const d of drawn)
      await tx
        .insert(questionExposure)
        .values({ questionId: d.questionId, shown: 1 })
        .onConflictDoUpdate({
          target: questionExposure.questionId,
          set: { shown: sql`${questionExposure.shown} + 1` },
        });
    return { ok: true as const, attempt: toLearner(created, key.item), resumed: false };
  });
  await emitAddonEvent(
    db,
    "exam.submitted",
    handedIn.map((attemptId) => ({
      userId: key.userId,
      courseId: key.courseId,
      itemId: key.item.id,
      attemptId,
    })),
  );
  return started;
}

/**
 * The person's own attempt at this exam in this course, locked for the change. The exam is checked too, so an
 * attempt at one exam cannot be answered, handed in or marked as another (security review S2).
 */
async function lockAttempt(
  tx: Tx,
  input: { attemptId: string; userId: string; courseId: string; item: ExamItem },
) {
  if (!UUID.test(input.attemptId)) return null;
  const [row] = await tx
    .select()
    .from(examAttempts)
    .where(
      and(
        eq(examAttempts.id, input.attemptId),
        eq(examAttempts.userId, input.userId),
        eq(examAttempts.courseId, input.courseId),
        eq(examAttempts.itemId, input.item.id),
      ),
    )
    .for("update");
  return row ?? null;
}

/** Saves one answer. Refused once the attempt is handed in or its time is up, and, in forward-only exams, for questions already left. */
export async function saveAnswer(
  db: Database,
  input: {
    attemptId: string;
    userId: string;
    courseId: string;
    item: ExamItem;
    questionId: string;
    response: Response | null;
    moveTo?: number;
  },
  now = new Date(),
): Promise<Result<{ position: number }>> {
  return db.transaction(async (tx) => {
    const row = await lockAttempt(tx, input);
    if (!row) return { ok: false as const, message: "This attempt could not be found." };
    if (row.submittedAt) return { ok: false as const, message: "This attempt has been handed in." };
    if (overdue(row, now)) {
      await finish(tx, row, input.item, now, true);
      return { ok: false as const, message: "Time is up. Your answers so far have been handed in." };
    }
    const drawn = row.questions as Drawn[];
    const index = drawn.findIndex((d) => d.questionId === input.questionId);
    if (index < 0) return { ok: false as const, message: "That question is not part of this attempt." };
    if (input.item.navigation === "forward" && index < row.position)
      return { ok: false as const, message: "Answers cannot be changed once you have moved on." };
    const answers = { ...(row.answers as Record<string, Response>) };
    if (input.response) {
      if (input.response.format !== drawn[index]?.content.format)
        return { ok: false as const, message: "That answer does not fit the question." };
      answers[input.questionId] = input.response;
    } else delete answers[input.questionId];
    const target = Math.max(0, Math.min(drawn.length - 1, input.moveTo ?? index));
    const position = input.item.navigation === "forward" ? Math.max(row.position, target) : target;
    await tx.update(examAttempts).set({ answers, position }).where(eq(examAttempts.id, row.id));
    return { ok: true as const, position };
  });
}

export interface LearnerResult {
  passed: boolean;
  timedOut: boolean;
  percent: number | null;
  topics: ExamResult["topics"] | null;
  /** Whether `topics` holds the results by topic or, where the exam gives them so, by outcome (decision 0074). */
  by: "topic" | "outcome";
  answers:
    | { id: string; presented: Presented; right: boolean; given: Response | undefined; rightAnswer: string }[]
    | null;
  attemptsUsed: number;
}

/** Hands an attempt in and marks it, returning what the learner may see under the exam's settings. */
export async function submitExam(
  db: Database,
  input: { attemptId: string; userId: string; courseId: string; item: ExamItem; countFrom?: Date | null },
  now = new Date(),
): Promise<Result<{ result: LearnerResult }>> {
  // True when this call is what handed the attempt in (it may have been handed in already).
  let handedIn = false;
  const outcome = await db.transaction(async (tx) => {
    const row = await lockAttempt(tx, input);
    if (!row) return { ok: false as const, message: "This attempt could not be found." };
    const done = row.submittedAt ? row : await finish(tx, row, input.item, now, overdue(row, now));
    handedIn = !row.submittedAt && Boolean(done.submittedAt);
    const [used] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(examAttempts)
      .where(
        and(
          eq(examAttempts.courseId, row.courseId),
          eq(examAttempts.itemId, row.itemId),
          eq(examAttempts.userId, row.userId),
          input.countFrom ? gte(examAttempts.startedAt, input.countFrom) : undefined,
        ),
      );
    return { ok: true as const, result: learnerResult(done, input.item, used?.n ?? 1) };
  });
  // Add-ons that act on an exam being handed in (docs/features/add-ons.md) are told once it is saved.
  if (handedIn)
    await emitAddonEvent(db, "exam.submitted", {
      userId: input.userId,
      courseId: input.courseId,
      itemId: input.item.id,
      attemptId: input.attemptId,
    });
  return outcome;
}

export function learnerResult(row: AttemptRow, item: ExamItem, attemptsUsed: number): LearnerResult {
  const results = row.results as {
    topics: ExamResult["topics"];
    outcomes?: ExamResult["outcomes"];
    marks: ExamResult["marks"];
  } | null;
  const passed = Boolean(row.passed);
  const answersShown = showsAnswers(item, { passed }, attemptsUsed);
  return {
    passed,
    timedOut: row.timedOut,
    percent: item.feedback === "result" ? null : row.percent,
    topics:
      item.feedback === "result"
        ? null
        : item.feedback === "outcomes"
          ? (results?.outcomes ?? [])
          : (results?.topics ?? []),
    by: item.feedback === "outcomes" ? "outcome" : "topic",
    answers: answersShown
      ? (row.questions as Drawn[]).map((d) => ({
          id: d.questionId,
          presented: d.presented,
          right: Boolean(results?.marks[d.questionId]?.correct),
          given: (row.answers as Record<string, Response>)[d.questionId],
          rightAnswer: rightAnswer(d.content),
        }))
      : null,
    attemptsUsed,
  };
}

// ---- Reasonable adjustments ----

/** The adjustments on a course's exams, with each note decrypted for the course's builders. */
export async function listAdjustments(db: Database, courseId: string, secret: string) {
  if (!UUID.test(courseId)) return [];
  const rows = await db
    .select({
      id: examAdjustments.id,
      itemId: examAdjustments.itemId,
      userId: examAdjustments.userId,
      name: user.name,
      email: user.email,
      extraPercent: examAdjustments.extraPercent,
      noLimit: examAdjustments.noLimit,
      note: examAdjustments.note,
      grantedAt: examAdjustments.grantedAt,
    })
    .from(examAdjustments)
    .innerJoin(user, eq(user.id, examAdjustments.userId))
    .where(eq(examAdjustments.courseId, courseId));
  byName(rows, (r) => r.name);
  return Promise.all(rows.map(async (r) => ({ ...r, note: await readNote(secret, r.note) })));
}

/**
 * Grants (or changes) extra time or no time limit for one person on one exam, recorded in the audit log. The note
 * of the reason is stored encrypted, and the audit log records that one was given, not what it says (ASVS 6.1.2).
 */
export async function grantAdjustment(
  db: Database,
  actor: Actor,
  input: {
    courseId: string;
    courseTitle: string;
    itemId: string;
    email: string;
    extraPercent: number;
    noLimit: boolean;
    note: string;
  },
  secret: string,
): Promise<Result<{ message: string }>> {
  const email = input.email.trim().toLowerCase();
  const [person] = await db
    .select({ id: user.id, name: user.name })
    .from(user)
    .where(await emailIs(email))
    .limit(1);
  if (!person) return { ok: false, message: `Nobody has the email address ${email}.` };
  const extra = Math.round(input.extraPercent);
  if (!input.noLimit && (!Number.isFinite(extra) || extra < 1 || extra > 300))
    return {
      ok: false,
      message: "Give the extra time as a percentage from 1 to 300, or choose no time limit.",
    };
  const note = input.note.trim().slice(0, 500);
  if (!note) return { ok: false, message: "Note the reason for the adjustment, for the record." };
  const values = {
    extraPercent: input.noLimit ? 0 : extra,
    noLimit: input.noLimit,
    note: await sealNote(secret, note),
    grantedBy: actor.id,
    grantedAt: new Date(),
  };
  await db
    .insert(examAdjustments)
    .values({ courseId: input.courseId, itemId: input.itemId, userId: person.id, ...values })
    .onConflictDoUpdate({
      target: [examAdjustments.courseId, examAdjustments.itemId, examAdjustments.userId],
      set: values,
    });
  await db.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: actor.kind,
    action: "exam.adjustment",
    target: input.courseTitle,
    details: {
      courseId: input.courseId,
      itemId: input.itemId,
      userId: person.id,
      name: person.name,
      extraPercent: values.extraPercent,
      noLimit: values.noLimit,
      grantedBy: values.grantedBy,
      noted: true,
    },
  });
  const what = input.noLimit ? "no time limit" : `${extra}% extra time`;
  return { ok: true, message: `${person.name} now has ${what} on this exam.` };
}

export async function removeAdjustment(
  db: Database,
  actor: Actor,
  input: { courseId: string; courseTitle: string; id: string },
): Promise<Result<{ message: string }>> {
  if (!UUID.test(input.id)) return { ok: false, message: "That adjustment could not be found." };
  const [gone] = await db
    .delete(examAdjustments)
    .where(and(eq(examAdjustments.id, input.id), eq(examAdjustments.courseId, input.courseId)))
    .returning();
  if (!gone) return { ok: false, message: "That adjustment could not be found." };
  await db.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: actor.kind,
    action: "exam.adjustment.remove",
    target: input.courseTitle,
    details: { courseId: input.courseId, itemId: gone.itemId, userId: gone.userId },
  });
  return { ok: true, message: "Adjustment removed." };
}

// ---- Changing a result ----

/** Changes a marked result. Needs a reason; the before and after are kept, and the change is audited. */
export async function amendResult(
  db: Database,
  actor: Actor,
  input: { attemptId: string; passed: boolean; percent: number; reason: string },
): Promise<Result<{ message: string }>> {
  const reason = input.reason.trim().slice(0, 1_000);
  if (!reason) return { ok: false, message: "Give the reason for changing this result." };
  if (!Number.isFinite(input.percent) || input.percent < 0 || input.percent > 100)
    return { ok: false, message: "The score must be a percentage from 0 to 100." };
  if (!UUID.test(input.attemptId)) return { ok: false, message: "That attempt could not be found." };
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(examAttempts)
      .where(eq(examAttempts.id, input.attemptId))
      .for("update");
    if (!row?.submittedAt)
      return { ok: false as const, message: "Only a marked attempt can have its result changed." };
    const before = { passed: row.passed, percent: row.percent };
    const after = { passed: input.passed, percent: input.percent };
    await tx.update(examAttempts).set(after).where(eq(examAttempts.id, row.id));
    await tx
      .insert(examResultChanges)
      .values({ attemptId: row.id, before, after, reason, changedBy: actor.id });
    await tx.insert(auditEvents).values({
      actorId: actor.id,
      actorKind: actor.kind,
      action: "exam.result-change",
      target: row.userId,
      details: {
        userId: row.userId,
        attemptId: row.id,
        courseId: row.courseId,
        itemId: row.itemId,
        before,
        after,
        reason,
      },
    });
    return { ok: true as const, message: "Result changed, with the reason recorded." };
  });
}

export async function attemptsFor(db: Database, courseId: string, itemIds: string[]) {
  if (!UUID.test(courseId) || itemIds.length === 0) return [];
  return db
    .select()
    .from(examAttempts)
    .where(and(eq(examAttempts.courseId, courseId), inArray(examAttempts.itemId, itemIds)));
}

const EVENT_KINDS = new Set([
  "started",
  "started-fullscreen",
  "left-page",
  "returned",
  "left-fullscreen",
  "entered-fullscreen",
  "paste",
  "paste-blocked",
  "time",
]);

/**
 * Stores what the exam page reports about an attempt (docs/features/exam-integrity.md): only for the person's own
 * attempt, while it is open or just handed in, and at most 2,000 events an attempt.
 */
export async function recordEvents(
  db: Database,
  input: { attemptId: string; userId: string; courseId: string; item: ExamItem; events: unknown },
  now = new Date(),
): Promise<Result<{ stored: number }>> {
  if (!input.item.integrity.record) return { ok: true, stored: 0 };
  if (!UUID.test(input.attemptId) || !Array.isArray(input.events))
    return { ok: false, message: "That could not be read." };
  const [row] = await db
    .select({ submittedAt: examAttempts.submittedAt })
    .from(examAttempts)
    .where(
      and(
        eq(examAttempts.id, input.attemptId),
        eq(examAttempts.userId, input.userId),
        eq(examAttempts.courseId, input.courseId),
        eq(examAttempts.itemId, input.item.id),
      ),
    )
    .limit(1);
  if (!row) return { ok: false, message: "This attempt could not be found." };
  if (row.submittedAt && now.getTime() - row.submittedAt.getTime() > 120_000)
    return { ok: false, message: "This attempt has been handed in." };
  const [count] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(examAttemptEvents)
    .where(eq(examAttemptEvents.attemptId, input.attemptId));
  const room = Math.max(0, 2_000 - (count?.n ?? 0));
  const clean = (input.events as Record<string, unknown>[])
    .slice(0, Math.min(200, room))
    .filter((e) => e && EVENT_KINDS.has(String(e.kind)))
    .map((e) => {
      const at = new Date(String(e.at ?? ""));
      const seconds = Number(e.seconds);
      return {
        attemptId: input.attemptId,
        kind: String(e.kind),
        // The page's clock is trusted to within a day; otherwise the server's time is used.
        at: Number.isNaN(at.getTime()) || Math.abs(at.getTime() - now.getTime()) > 86_400_000 ? now : at,
        questionId: typeof e.questionId === "string" ? e.questionId.slice(0, 100) : null,
        seconds: Number.isFinite(seconds) && seconds >= 0 && seconds < 86_400 ? seconds : null,
      };
    });
  if (clean.length) await db.insert(examAttemptEvents).values(clean);
  return { ok: true, stored: clean.length };
}
