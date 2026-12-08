import { and, asc, eq, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { BIN_DAYS, daysLeft, goneOn } from "~/config/recycle-bin";
import type { Actor } from "~/config/store.server";
import { auditEvents, courseFiles, courses, questionBanks, user } from "~/db/schema";
import { holdCourseFiles } from "~/server/course-files-clear.server";
import type { Database } from "~/server/db";
import { logError } from "~/server/log";

/**
 * The recycle bin (decision 0067, docs/features/courses.md, "The recycle bin"): a course never published, a template
 * or a question bank that is deleted goes here first. While it is in the bin it is left out of every list and cannot
 * be opened, but nothing of it is removed: its enrolments, review rounds, comments, source documents and files stay
 * as they were, and come back with it. An administrator can restore it, or delete it for good; whatever is still
 * there BIN_DAYS after it was put there is deleted for good by the hourly clean-up. Every move into the bin, out of
 * it and every final deletion is recorded in the audit log. People never go in the bin: deleting a person is a real
 * deletion, as data protection asks.
 */
const DAY = 86_400_000;

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Db = Database | Tx;
export type BinKind = "course" | "template" | "bank";
export type Result = { ok: true; message: string } | { ok: false; message: string };

/** The audit log's actions, written out in full so each can be found and named (app/config/audit-actions.ts). */
const ACTIONS: Record<BinKind, { bin: string; restore: string; gone: string }> = {
  course: { bin: "course.bin", restore: "course.bin.restore", gone: "course.bin.delete" },
  template: {
    bin: "course.template.bin",
    restore: "course.template.bin.restore",
    gone: "course.template.bin.delete",
  },
  bank: { bin: "bank.bin", restore: "bank.bin.restore", gone: "bank.bin.delete" },
};
const NOUN: Record<BinKind, string> = { course: "course", template: "template", bank: "question bank" };

const UUID = /^[0-9a-f-]{36}$/;

async function audit(db: Db, actor: Actor, action: string, target: string, details: object) {
  await db.insert(auditEvents).values({ actorId: actor.id, actorKind: actor.kind, action, target, details });
}

/**
 * Puts a course or template in the bin. A course that has been published is never deleted, so its learners'
 * records are kept: it is archived instead.
 */
export async function binCourse(db: Database, actor: Actor, id: string): Promise<Result> {
  if (!UUID.test(id)) return { ok: false, message: "That course could not be found." };
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(courses).where(eq(courses.id, id)).for("update");
    if (!row || row.binnedAt) return { ok: false as const, message: "That course could not be found." };
    if (!row.isTemplate && row.publishedVersion !== null)
      return {
        ok: false as const,
        message: "A course that has been published is archived, never deleted, so its records are kept.",
      };
    const kind: BinKind = row.isTemplate ? "template" : "course";
    await tx.update(courses).set({ binnedAt: new Date(), binnedBy: actor.id }).where(eq(courses.id, id));
    await audit(tx, actor, ACTIONS[kind].bin, row.title, { courseId: id });
    return {
      ok: true as const,
      message: `"${row.title}" moved to the recycle bin. Restore it from there within ${BIN_DAYS} days.`,
    };
  });
}

/**
 * Whether a question bank is used: a course or template (binned ones too, as they may come back), a published
 * version or a review round's copy names the bank or one of its questions, or a learner has answered one of them.
 * A bank in use stays, so no exam or answer loses its questions.
 */
async function bankInUse(db: Db, id: string): Promise<boolean> {
  const names = (column: ReturnType<typeof sql>) => sql`(position(${id} in ${column}::text) > 0
    or exists (select 1 from questions q where q.bank_id = ${id}::uuid and position(q.id::text in ${column}::text) > 0))`;
  const r = (await db.execute(sql`select (
    exists (select 1 from courses c where ${names(sql`c.draft`)})
    or exists (select 1 from course_versions v where ${names(sql`v.content`)})
    or exists (select 1 from review_rounds rr where ${names(sql`rr.content`)})
    or exists (select 1 from question_responses a join questions q on q.id = a.question_id where q.bank_id = ${id}::uuid)
  ) as used`)) as unknown as { rows: { used: boolean }[] };
  return Boolean(r.rows[0]?.used);
}

/** Puts a question bank in the bin, unless a course still uses its questions. */
export async function binBank(db: Database, actor: Actor, id: string): Promise<Result> {
  if (!UUID.test(id)) return { ok: false, message: "This question bank no longer exists." };
  return db.transaction(async (tx) => {
    const [bank] = await tx.select().from(questionBanks).where(eq(questionBanks.id, id)).for("update");
    if (!bank || bank.binnedAt)
      return { ok: false as const, message: "This question bank no longer exists." };
    if (await bankInUse(tx, id))
      return {
        ok: false as const,
        message:
          "Courses use this bank's questions, or learners have answered them, so it is kept. Take its questions out of those courses first.",
      };
    await tx
      .update(questionBanks)
      .set({ binnedAt: new Date(), binnedBy: actor.id })
      .where(eq(questionBanks.id, id));
    await audit(tx, actor, ACTIONS.bank.bin, bank.title, { bankId: id });
    return {
      ok: true as const,
      message: `"${bank.title}" moved to the recycle bin. Restore it from there within ${BIN_DAYS} days.`,
    };
  });
}

export type BinRow = {
  id: string;
  kind: BinKind;
  title: string;
  binnedAt: string;
  binnedBy: string;
  goneOn: string;
  daysLeft: number;
  /** A course's own icon, or null for the automatic one; null for a bank. */
  icon: { from: string; to: string; art: string } | null;
};

/** Everything in the bin, the most recently binned first, with who put it there and when it goes for good. */
export async function listBin(db: Database, now = new Date()): Promise<BinRow[]> {
  const [c, b] = await Promise.all([
    db
      .select({
        id: courses.id,
        title: courses.title,
        isTemplate: courses.isTemplate,
        icon: sql<BinRow["icon"]>`${courses.draft}->'details'->'icon'`,
        binnedAt: courses.binnedAt,
        by: user.name,
      })
      .from(courses)
      .leftJoin(user, eq(user.id, courses.binnedBy))
      .where(isNotNull(courses.binnedAt)),
    db
      .select({
        id: questionBanks.id,
        title: questionBanks.title,
        binnedAt: questionBanks.binnedAt,
        by: user.name,
      })
      .from(questionBanks)
      .leftJoin(user, eq(user.id, questionBanks.binnedBy))
      .where(isNotNull(questionBanks.binnedAt)),
  ]);
  const rows = [
    ...c.map((r) => ({ ...r, kind: (r.isTemplate ? "template" : "course") as BinKind })),
    ...b.map((r) => ({ ...r, kind: "bank" as BinKind, icon: null })),
  ];
  return rows
    .map((r) => {
      const at = r.binnedAt as Date;
      return {
        id: r.id,
        kind: r.kind,
        title: r.title,
        binnedAt: at.toISOString(),
        binnedBy: r.by ?? "",
        goneOn: goneOn(at).toISOString(),
        daysLeft: daysLeft(at, now),
        icon: r.icon ?? null,
      };
    })
    .sort((x, y) => y.binnedAt.localeCompare(x.binnedAt));
}

/** How many things are in the bin, for the Courses area's switch. */
export async function binCount(db: Database): Promise<number> {
  const r = (await db.execute(sql`select
    (select count(*) from courses where binned_at is not null)
    + (select count(*) from question_banks where binned_at is not null) as n`)) as unknown as {
    rows: { n: string | number }[];
  };
  return Number(r.rows[0]?.n ?? 0);
}

/** Takes a course, template or bank out of the bin, as it was: everything kept with it comes back with it. */
export async function restoreFromBin(db: Database, actor: Actor, kind: BinKind, id: string): Promise<Result> {
  const missing = { ok: false as const, message: "That is no longer in the recycle bin." };
  if (!UUID.test(id)) return missing;
  return db.transaction(async (tx) => {
    if (kind === "bank") {
      const [bank] = await tx.select().from(questionBanks).where(eq(questionBanks.id, id)).for("update");
      if (!bank?.binnedAt) return missing;
      await tx.update(questionBanks).set({ binnedAt: null, binnedBy: null }).where(eq(questionBanks.id, id));
      await audit(tx, actor, ACTIONS.bank.restore, bank.title, { bankId: id });
      return { ok: true as const, message: `"${bank.title}" restored to Question banks.` };
    }
    const [row] = await tx.select().from(courses).where(eq(courses.id, id)).for("update");
    if (!row?.binnedAt) return missing;
    const k: BinKind = row.isTemplate ? "template" : "course";
    await tx.update(courses).set({ binnedAt: null, binnedBy: null }).where(eq(courses.id, id));
    await audit(tx, actor, ACTIONS[k].restore, row.title, { courseId: id });
    return {
      ok: true as const,
      message: `"${row.title}" restored to ${row.isTemplate ? "Templates" : "Courses"}.`,
    };
  });
}

/**
 * Deletes for good something in the bin. A course's enrolments, review rounds, comments and source documents go
 * with it; its stored files are listed for the hourly clean-up, which removes those no other course uses at its next
 * run (decision 0063: the clean-up starts only now, at the final deletion). A bank goes with its questions. There is
 * no undo.
 */
export async function deleteForGood(
  db: Database,
  actor: Actor,
  kind: BinKind,
  id: string,
  { automatic = false } = {},
): Promise<Result> {
  const missing = { ok: false as const, message: "That is no longer in the recycle bin." };
  if (!UUID.test(id)) return missing;
  const details = automatic ? { afterDays: BIN_DAYS } : {};
  return db.transaction(async (tx) => {
    if (kind === "bank") {
      const [bank] = await tx.select().from(questionBanks).where(eq(questionBanks.id, id)).for("update");
      if (!bank?.binnedAt) return missing;
      if (await bankInUse(tx, id))
        return {
          ok: false as const,
          message: "A course uses this bank's questions now, so it cannot be deleted. Restore it instead.",
        };
      await tx.delete(questionBanks).where(eq(questionBanks.id, id));
      await audit(tx, actor, ACTIONS.bank.gone, bank.title, { bankId: id, ...details });
      return { ok: true as const, message: `"${bank.title}" deleted for good.` };
    }
    const [row] = await tx.select().from(courses).where(eq(courses.id, id)).for("update");
    if (!row?.binnedAt) return missing;
    const k: BinKind = row.isTemplate ? "template" : "course";
    await holdCourseFiles(tx, id, { dueNow: true });
    await tx.update(courseFiles).set({ courseId: null }).where(eq(courseFiles.courseId, id));
    await tx.delete(courses).where(eq(courses.id, id));
    await audit(tx, actor, ACTIONS[k].gone, row.title, { courseId: id, ...details });
    return { ok: true as const, message: `"${row.title}" deleted for good.` };
  });
}

/**
 * The hourly clean-up's part for the bin: deletes for good whatever has been there BIN_DAYS or more, as the site
 * itself. Runs before the deleted courses' files are cleared, so a course's files go in the same run.
 */
export async function emptyOldBin(db: Database, now = new Date()): Promise<number> {
  const before = new Date(now.getTime() - BIN_DAYS * DAY);
  const system: Actor = { id: null, kind: "system" };
  const [c, b] = await Promise.all([
    db
      .select({ id: courses.id, isTemplate: courses.isTemplate })
      .from(courses)
      .where(and(isNotNull(courses.binnedAt), lt(courses.binnedAt, before)))
      .orderBy(asc(courses.binnedAt))
      .limit(200),
    db
      .select({ id: questionBanks.id })
      .from(questionBanks)
      .where(and(isNotNull(questionBanks.binnedAt), lt(questionBanks.binnedAt, before)))
      .orderBy(asc(questionBanks.binnedAt))
      .limit(200),
  ]);
  let n = 0;
  const due: [BinKind, string][] = [
    ...c.map((r): [BinKind, string] => [r.isTemplate ? "template" : "course", r.id]),
    ...b.map((r): [BinKind, string] => ["bank", r.id]),
  ];
  for (const [kind, id] of due) {
    try {
      if ((await deleteForGood(db, system, kind, id, { automatic: true })).ok) n++;
    } catch (error) {
      logError("recycle-bin.empty", error, { what: NOUN[kind] });
    }
  }
  return n;
}

/** Courses not in the bin: every list of courses and every way to open one uses it. */
export const courseNotBinned = isNull(courses.binnedAt);
/** Question banks not in the bin. */
export const bankNotBinned = isNull(questionBanks.binnedAt);
