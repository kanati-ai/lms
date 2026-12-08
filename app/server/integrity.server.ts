import { and, desc, eq, inArray, isNotNull, lt, ne, sql } from "drizzle-orm";
import type { Course } from "~/config/course-model";
import type { Drawn, ExamItem } from "~/config/exam-engine";
import {
  type AttemptAnswers,
  FAST_MIN,
  fastCorrect,
  type Reason,
  sharedIsFlagged,
  sharedWrong,
  timesFrom,
} from "~/config/integrity";
import type { Actor } from "~/config/store.server";
import {
  auditEvents,
  courses,
  examAdjustments,
  examAttemptEvents,
  examAttempts,
  examIntegrityFlags,
  questionExposure,
  questions,
  user,
} from "~/db/schema";
import { sealNote } from "~/server/adjustment-notes.server";
import type { Database } from "~/server/db";
import { versionDoc } from "~/server/learning.server";
import { logError, logWarning } from "~/server/log";
import { countTowardsAlert } from "~/server/security-alerts.server";

/** Exam integrity on the server (docs/features/exam-integrity.md): the checks after hand-in, flags and reviews. */

type Row = typeof examAttempts.$inferSelect;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function answersOf(r: Row): AttemptAnswers {
  const marks = ((r.results as { marks?: Record<string, { correct: boolean }> } | null)?.marks ??
    {}) as Record<string, { correct: boolean }>;
  return {
    questionIds: (r.questions as Drawn[]).map((d) => d.questionId),
    answers: (r.answers ?? {}) as Record<string, unknown>,
    correct: Object.fromEntries(Object.entries(marks).map(([q, m]) => [q, Boolean(m.correct)])),
  };
}

/** Adds reasons to an attempt's flag, keeping its review status and any reasons it already had. */
async function addReasons(db: Database, r: Row, reasons: Reason[]) {
  if (reasons.length === 0) return;
  const [existing] = await db
    .select()
    .from(examIntegrityFlags)
    .where(eq(examIntegrityFlags.attemptId, r.id))
    .limit(1);
  const had = (existing?.reasons ?? []) as Reason[];
  const merged = [...had, ...reasons.filter((x) => !had.some((h) => h.text === x.text))];
  if (existing)
    await db
      .update(examIntegrityFlags)
      .set({ reasons: merged })
      .where(eq(examIntegrityFlags.attemptId, r.id));
  else {
    await db
      .insert(examIntegrityFlags)
      .values({ attemptId: r.id, courseId: r.courseId, itemId: r.itemId, userId: r.userId, reasons: merged });
    // A newly flagged attempt counts towards the "Flagged exam attempts" security alert (docs/it/logs-and-alerts.md).
    logWarning("exam.flagged", { attempt: r.id, course: r.courseId, person: r.userId });
    await countTowardsAlert(db, "examFlags").catch((error) =>
      logError("security.alert", error, { failed: true }),
    );
  }
}

/** Runs the checks the exam has switched on, for an attempt just handed in. Never changes the result. */
export async function checkAttempt(db: Database, attemptId: string, item: ExamItem) {
  const s = item.integrity;
  const [r] = await db.select().from(examAttempts).where(eq(examAttempts.id, attemptId)).limit(1);
  if (!r?.submittedAt) return [];
  const reasons: Reason[] = [];
  const mine = answersOf(r);
  const events = s.record
    ? await db.select().from(examAttemptEvents).where(eq(examAttemptEvents.attemptId, r.id))
    : [];
  if (s.jumpPoints !== null && r.number > 1) {
    const [before] = await db
      .select()
      .from(examAttempts)
      .where(
        and(
          eq(examAttempts.courseId, r.courseId),
          eq(examAttempts.itemId, r.itemId),
          eq(examAttempts.userId, r.userId),
          lt(examAttempts.number, r.number),
          isNotNull(examAttempts.submittedAt),
        ),
      )
      .orderBy(desc(examAttempts.number))
      .limit(1);
    const jump = before ? (r.percent ?? 0) - (before.percent ?? 0) : 0;
    if (before && jump > s.jumpPoints)
      reasons.push({
        kind: "jump",
        text: `Score up ${Math.round(jump)} points since attempt ${before.number}`,
      });
  }
  if (s.fastSeconds !== null && s.record) {
    const n = fastCorrect(timesFrom(events), mine.correct, s.fastSeconds);
    if (n >= FAST_MIN)
      reasons.push({ kind: "fast", text: `${n} correct answers in under ${s.fastSeconds} s each` });
  }
  if (s.leftTimes !== null && s.record) {
    const n = events.filter((e) => e.kind === "left-page").length;
    if (n > s.leftTimes) reasons.push({ kind: "left", text: `Left the exam page ${n} times` });
  }
  if (s.sharedWrong) {
    const others = await db
      .select({ a: examAttempts, name: user.name })
      .from(examAttempts)
      .innerJoin(user, eq(user.id, examAttempts.userId))
      .where(
        and(
          eq(examAttempts.courseId, r.courseId),
          eq(examAttempts.itemId, r.itemId),
          ne(examAttempts.userId, r.userId),
          isNotNull(examAttempts.submittedAt),
        ),
      )
      .orderBy(desc(examAttempts.submittedAt))
      .limit(500);
    const [me] = await db.select({ name: user.name }).from(user).where(eq(user.id, r.userId)).limit(1);
    for (const o of others) {
      const mineVsTheirs = sharedWrong(mine, answersOf(o.a));
      if (!sharedIsFlagged(mineVsTheirs)) continue;
      reasons.push({
        kind: "shared",
        text: `${mineVsTheirs.identical} of ${mineVsTheirs.wrong} wrong answers the same as ${o.name}`,
        otherAttemptId: o.a.id,
      });
      const back = sharedWrong(answersOf(o.a), mine);
      await addReasons(db, o.a, [
        {
          kind: "shared",
          text: `${back.identical} of ${back.wrong} wrong answers the same as ${me?.name ?? "another candidate"}`,
          otherAttemptId: r.id,
        },
      ]);
    }
  }
  await addReasons(db, r, reasons);
  return reasons;
}

export type FlagStatus = "review" | "no-action" | "retake";

/** Records a review: no action, or a free retake (one more attempt, drawn afresh). Results never change. */
export async function reviewFlag(
  db: Database,
  actor: Actor,
  attemptId: string,
  outcome: "no-action" | "retake",
  note: string,
  secret: string,
) {
  if (!UUID.test(attemptId)) return { ok: false as const, message: "That attempt could not be found." };
  const [flag] = await db
    .select({ f: examIntegrityFlags, name: user.name })
    .from(examIntegrityFlags)
    .innerJoin(user, eq(user.id, examIntegrityFlags.userId))
    .where(eq(examIntegrityFlags.attemptId, attemptId))
    .limit(1);
  if (!flag) return { ok: false as const, message: "That attempt has no flag to review." };
  if (outcome === "retake" && flag.f.status === "retake")
    return { ok: false as const, message: "A free retake has already been offered for this attempt." };
  await db
    .update(examIntegrityFlags)
    .set({ status: outcome, note: note.trim().slice(0, 2_000), reviewedBy: actor.id, reviewedAt: new Date() })
    .where(eq(examIntegrityFlags.attemptId, attemptId));
  if (outcome === "retake")
    await db
      .insert(examAdjustments)
      .values({
        courseId: flag.f.courseId,
        itemId: flag.f.itemId,
        userId: flag.f.userId,
        extraAttempts: 1,
        note: await sealNote(secret, "Free retake"),
        grantedBy: actor.id,
      })
      .onConflictDoUpdate({
        target: [examAdjustments.courseId, examAdjustments.itemId, examAdjustments.userId],
        set: {
          extraAttempts: sql`${examAdjustments.extraAttempts} + 1`,
          grantedBy: actor.id,
          grantedAt: new Date(),
        },
      });
  await db.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: actor.kind,
    action: "exam.integrity-review",
    target: flag.name,
    details: { attemptId, outcome, userId: flag.f.userId },
  });
  return {
    ok: true as const,
    message:
      outcome === "retake"
        ? `${flag.name} has been offered a free retake on a different paper. Their result stands unless they take it.`
        : "Reviewed: no action.",
  };
}

/** Whether a person has a free retake waiting for this exam (offered and not yet used). */
export async function freeRetakeWaiting(db: Database, userId: string, courseId: string, itemId: string) {
  const [offer] = await db
    .select({ at: examIntegrityFlags.reviewedAt })
    .from(examIntegrityFlags)
    .where(
      and(
        eq(examIntegrityFlags.userId, userId),
        eq(examIntegrityFlags.courseId, courseId),
        eq(examIntegrityFlags.itemId, itemId),
        eq(examIntegrityFlags.status, "retake"),
      ),
    )
    .orderBy(desc(examIntegrityFlags.reviewedAt))
    .limit(1);
  if (!offer?.at) return false;
  const [since] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(examAttempts)
    .where(
      and(
        eq(examAttempts.userId, userId),
        eq(examAttempts.courseId, courseId),
        eq(examAttempts.itemId, itemId),
        sql`${examAttempts.startedAt} > ${offer.at}`,
      ),
    );
  return (since?.n ?? 0) === 0;
}

/** Flagged attempts for the Exam integrity report, newest first; for one group when given. */
export async function listFlags(db: Database, options: { groupId?: string; status?: string } = {}) {
  const rows = await db
    .select({ f: examIntegrityFlags, name: user.name, a: examAttempts, course: courses.title })
    .from(examIntegrityFlags)
    .innerJoin(user, eq(user.id, examIntegrityFlags.userId))
    .innerJoin(examAttempts, eq(examAttempts.id, examIntegrityFlags.attemptId))
    .innerJoin(courses, eq(courses.id, examIntegrityFlags.courseId))
    .where(
      and(
        options.groupId
          ? sql`exists (select 1 from group_members gm where gm.user_id = ${examIntegrityFlags.userId} and gm.group_id = ${options.groupId}::uuid)`
          : undefined,
        options.status ? eq(examIntegrityFlags.status, options.status) : undefined,
      ),
    )
    .orderBy(desc(examIntegrityFlags.createdAt))
    .limit(500);
  const titles = new Map<string, string>();
  for (const r of rows) {
    const k = `${r.f.courseId}:${r.f.itemId}`;
    if (titles.has(k)) continue;
    const exam = (await examItemsOf(db, r.f.courseId)).find((e) => e.id === r.f.itemId);
    titles.set(k, exam?.title ?? "Exam");
  }
  return rows.map((r) => ({
    attemptId: r.f.attemptId,
    userId: r.f.userId,
    name: r.name,
    attempt: r.a.number,
    handedIn: r.a.submittedAt?.toISOString() ?? null,
    exam: `${r.course}: ${titles.get(`${r.f.courseId}:${r.f.itemId}`)}`,
    score: r.a.percent,
    reasons: (r.f.reasons as Reason[]).map((x) => x.text),
    status: r.f.status as FlagStatus,
    note: r.f.note,
  }));
}

async function examItemsOf(db: Database, courseId: string) {
  const [c] = await db.select().from(courses).where(eq(courses.id, courseId)).limit(1);
  if (!c) return [];
  const doc = c.publishedVersion !== null ? await versionDoc(db, courseId, c.publishedVersion) : null;
  return ((doc ?? (c.draft as Course)).modules ?? [])
    .flatMap((m) => m.items)
    .filter((i) => i.kind === "exam");
}

/**
 * The questions shown most often in exams, with how often they were answered correctly. For a group manager
 * (`groupId`), only from the attempts of that group's people: how often each question was put to them, and how
 * often they got it right, so nothing about anyone else's attempts is shown.
 */
export async function mostShown(db: Database, limit = 10, options: { groupId?: string } = {}) {
  if (options.groupId) return mostShownToGroup(db, options.groupId, limit);
  const top = await db
    .select({
      id: questionExposure.questionId,
      shown: questionExposure.shown,
      topic: questions.topic,
      content: questions.content,
    })
    .from(questionExposure)
    .innerJoin(questions, eq(questions.id, questionExposure.questionId))
    .orderBy(desc(questionExposure.shown))
    .limit(limit);
  const out = [];
  // Marks are stored encrypted, so they are counted here from the opened results (decision 0059).
  const marked = (
    await db
      .select({ results: examAttempts.results })
      .from(examAttempts)
      .where(isNotNull(examAttempts.submittedAt))
  ).map((a) => marksOf(a.results));
  for (const q of top) {
    const r = {
      answered: marked.filter((m) => q.id in m).length,
      right: marked.filter((m) => m[q.id]?.correct === true).length,
    };
    const c = q.content as { text?: string; sentence?: string };
    out.push({
      id: q.id,
      topic: q.topic,
      text: (c.text ?? c.sentence ?? "").slice(0, 120),
      shown: q.shown,
      rightPercent: r?.answered ? Math.round(((r.right ?? 0) / r.answered) * 100) : null,
    });
  }
  return out;
}

/** The marks of an attempt's results, by question. */
function marksOf(results: unknown): Record<string, { correct?: boolean }> {
  const marks = (results as { marks?: unknown } | null)?.marks;
  return marks && typeof marks === "object" ? (marks as Record<string, { correct?: boolean }>) : {};
}

/** The questions put most often to one group's people, from their own handed-in attempts. */
async function mostShownToGroup(db: Database, groupId: string, limit: number) {
  // Marks are stored encrypted, so each attempt's are read and counted here (decision 0059).
  const attempts = (
    await db.execute(sql`
    select a.questions, a.results from exam_attempts a
    where a.submitted_at is not null
      and exists (select 1 from group_members gm where gm.user_id = a.user_id and gm.group_id = ${groupId}::uuid)`)
  ).rows as { questions: { questionId?: string }[] | null; results: unknown }[];
  const tally = new Map<string, { id: string; shown: number; answered: number; right: number }>();
  for (const a of attempts) {
    const marks = marksOf(a.results);
    for (const d of a.questions ?? []) {
      const id = String(d.questionId ?? "");
      const t = tally.get(id) ?? { id, shown: 0, answered: 0, right: 0 };
      t.shown++;
      if (id in marks) t.answered++;
      if (marks[id]?.correct === true) t.right++;
      tally.set(id, t);
    }
  }
  const top = [...tally.values()]
    .sort((x, y) => y.shown - x.shown || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0))
    .slice(0, limit);
  const ids = top.map((t) => t.id).filter((id) => /^[0-9a-f-]{36}$/.test(id));
  const found = ids.length
    ? await db
        .select({ id: questions.id, topic: questions.topic, content: questions.content })
        .from(questions)
        .where(inArray(questions.id, ids))
    : [];
  return top.flatMap((t) => {
    const q = found.find((f) => f.id === t.id);
    if (!q) return [];
    const c = q.content as { text?: string; sentence?: string };
    return [
      {
        id: q.id,
        topic: q.topic,
        text: (c.text ?? c.sentence ?? "").slice(0, 120),
        shown: t.shown,
        rightPercent: t.answered ? Math.round((t.right / t.answered) * 100) : null,
      },
    ];
  });
}
