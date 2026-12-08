import { and, asc, count, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  FORMATS,
  type Format,
  MAX_IMPORT_ROWS,
  mark,
  type Question,
  type QuestionStatus,
  questionIsBlank,
  questionProblems,
  questionSchema,
  questionSummary,
  type Response,
  rowToQuestion,
} from "~/config/questions";
import type { Actor } from "~/config/store.server";
import {
  auditEvents,
  questionBanks,
  questionResponses,
  questions,
  questionVersions,
  settingChanges,
} from "~/db/schema";
import type { Database } from "~/server/db";

/**
 * Question banks and questions (docs/features/courses.md, decision 0007). The single route by which they
 * change: every change is checked, recorded in the change history for undo, and audited. A question that
 * has been answered keeps that version unchanged; editing it makes a new version.
 */

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Db = Database | Tx;
type Result<T = object> = ({ ok: true; message: string } & T) | { ok: false; message: string };
export type QuestionRow = typeof questions.$inferSelect;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const isFormat = (f: string): f is Format => FORMATS.some((x) => x.format === f);

/** A question as kept in the change history. */
type Snap = { format: Format; status: QuestionStatus; topic: string; content: Question };
type Recorded = {
  label: string;
  bank: { title: string; description: string } | null;
  questions: Record<string, Snap | null>;
};

const snap = (row: QuestionRow): Snap => ({
  format: row.format as Format,
  status: row.status as QuestionStatus,
  topic: row.topic,
  // Read through the model so key order is the same every time.
  content: questionSchema.parse(row.content),
});

async function record(
  tx: Db,
  actor: Actor,
  bankId: string,
  before: Recorded,
  after: Recorded,
  action: string,
  undoOf?: string,
): Promise<string> {
  const [change] = await tx
    .insert(settingChanges)
    .values({
      actorId: actor.id,
      actorKind: actor.kind,
      key: `bank:${bankId}`,
      before,
      after,
      undoOf: undoOf ?? null,
    })
    .returning({ id: settingChanges.id });
  if (!change) throw new Error("The change could not be recorded.");
  await tx.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: actor.kind,
    action,
    target: after.bank?.title ?? before.bank?.title ?? "Question bank",
    details: {
      bankId,
      changeId: change.id,
      label: after.label,
      questions: Object.keys(after.questions).length,
    },
  });
  return change.id;
}

// ---- Banks ----

export async function listBanks(db: Database) {
  // A bank in the recycle bin is left out until it is restored (decision 0067).
  const banks = await db
    .select()
    .from(questionBanks)
    .where(isNull(questionBanks.binnedAt))
    .orderBy(asc(questionBanks.title));
  const counts = await db
    .select({ bankId: questions.bankId, status: questions.status, n: count() })
    .from(questions)
    .groupBy(questions.bankId, questions.status);
  return banks.map((b) => ({
    ...b,
    ready: counts.find((c) => c.bankId === b.id && c.status === "ready")?.n ?? 0,
    draft: counts.find((c) => c.bankId === b.id && c.status === "draft")?.n ?? 0,
  }));
}

export async function getBank(db: Db, id: string) {
  if (!UUID.test(id)) return null;
  const [row] = await db
    .select()
    .from(questionBanks)
    .where(and(eq(questionBanks.id, id), isNull(questionBanks.binnedAt)))
    .limit(1);
  return row ?? null;
}

const bankFields = (b: { title: string; description: string }) => ({
  title: b.title,
  description: b.description,
});

export async function createBank(db: Database, actor: Actor, title: string): Promise<Result<{ id: string }>> {
  const t = title.trim().slice(0, 200);
  if (!t) return { ok: false, message: "Give the bank a name." };
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(questionBanks).values({ title: t, createdBy: actor.id }).returning();
    if (!row) throw new Error("The bank could not be created.");
    await record(
      tx,
      actor,
      row.id,
      { label: `Created the question bank "${t}"`, bank: null, questions: {} },
      { label: `Created the question bank "${t}"`, bank: bankFields(row), questions: {} },
      "bank.add",
    );
    return { ok: true as const, id: row.id, message: `Question bank "${t}" created.` };
  });
}

export async function updateBank(
  db: Database,
  actor: Actor,
  id: string,
  input: { title: string; description: string },
): Promise<Result> {
  const title = input.title.trim().slice(0, 200);
  const description = input.description.trim().slice(0, 2_000);
  if (!title) return { ok: false, message: "Give the bank a name." };
  return db.transaction(async (tx) => {
    const bank = await getBank(tx, id);
    if (!bank) return { ok: false as const, message: "This question bank no longer exists." };
    if (bank.title === title && bank.description === description)
      return { ok: true as const, message: "No changes." };
    await tx
      .update(questionBanks)
      .set({ title, description, updatedAt: new Date() })
      .where(eq(questionBanks.id, id));
    const label =
      bank.title === title ? `Edited the description of "${title}"` : `Renamed "${bank.title}" to "${title}"`;
    await record(
      tx,
      actor,
      id,
      { label, bank: bankFields(bank), questions: {} },
      { label, bank: { title, description }, questions: {} },
      "bank.edit",
    );
    return { ok: true as const, message: "Saved." };
  });
}

export async function deleteBank(db: Database, actor: Actor, id: string): Promise<Result> {
  return db.transaction(async (tx) => {
    const bank = await getBank(tx, id);
    if (!bank) return { ok: false as const, message: "This question bank no longer exists." };
    const [n] = await tx.select({ n: count() }).from(questions).where(eq(questions.bankId, id));
    if ((n?.n ?? 0) > 0)
      return {
        ok: false as const,
        message: "Remove its questions first: only an empty bank can be deleted.",
      };
    await tx.delete(questionBanks).where(eq(questionBanks.id, id));
    const label = `Deleted the question bank "${bank.title}"`;
    await record(
      tx,
      actor,
      id,
      { label, bank: bankFields(bank), questions: {} },
      { label, bank: null, questions: {} },
      "bank.delete",
    );
    return { ok: true as const, message: `"${bank.title}" deleted. Undo it from the change history.` };
  });
}

// ---- Questions ----

export async function listQuestions(db: Database, bankId: string) {
  if (!UUID.test(bankId)) return [];
  const rows = await db
    .select()
    .from(questions)
    .where(eq(questions.bankId, bankId))
    .orderBy(asc(questions.topic), asc(questions.createdAt));
  return rows.map((r) => ({ ...r, content: questionSchema.parse(r.content) }));
}

export async function getQuestion(db: Db, id: string) {
  if (!UUID.test(id)) return null;
  const [row] = await db.select().from(questions).where(eq(questions.id, id)).limit(1);
  return row ? { ...row, content: questionSchema.parse(row.content) } : null;
}

/** True when anyone has answered this version of the question. */
async function answered(tx: Db, questionId: string, version: number): Promise<boolean> {
  const [row] = await tx
    .select({ id: questionResponses.id })
    .from(questionResponses)
    .where(and(eq(questionResponses.questionId, questionId), eq(questionResponses.version, version)))
    .limit(1);
  return Boolean(row);
}

/** Writes a question, making a new version if the content changed and the current version has been answered. */
async function writeQuestion(
  tx: Db,
  actor: Actor,
  bankId: string,
  id: string,
  s: Snap,
  existing: QuestionRow | null,
) {
  if (!existing) {
    await tx.insert(questions).values({
      id,
      bankId,
      format: s.format,
      status: s.status,
      topic: s.topic,
      content: s.content,
      version: 1,
      createdBy: actor.id,
    });
    await tx
      .insert(questionVersions)
      .values({ questionId: id, version: 1, content: s.content, createdBy: actor.id });
    return { version: 1, newVersion: false };
  }
  const contentChanged = JSON.stringify(snap(existing).content) !== JSON.stringify(s.content);
  let version = existing.version;
  let newVersion = false;
  if (contentChanged) {
    if (await answered(tx, id, existing.version)) {
      version += 1;
      newVersion = true;
      await tx
        .insert(questionVersions)
        .values({ questionId: id, version, content: s.content, createdBy: actor.id });
    } else {
      await tx
        .update(questionVersions)
        .set({ content: s.content })
        .where(and(eq(questionVersions.questionId, id), eq(questionVersions.version, version)));
    }
  }
  await tx
    .update(questions)
    .set({ status: s.status, topic: s.topic, content: s.content, version, updatedAt: new Date() })
    .where(eq(questions.id, id));
  return { version, newVersion };
}

export async function saveQuestion(
  db: Database,
  actor: Actor,
  bankId: string,
  questionId: string | null,
  input: { content: unknown; status: string },
): Promise<Result<{ id: string; version: number; newVersion: boolean; problems?: string[] }>> {
  const parsed = questionSchema.safeParse(input.content);
  if (!parsed.success)
    return { ok: false, message: "Some of this question could not be saved. Check each field." };
  const content = parsed.data;
  const status: QuestionStatus = input.status === "ready" ? "ready" : "draft";
  const problems = questionProblems(content);
  if (status === "ready" && problems.length)
    return { ok: false, message: `This question cannot be ready yet: ${problems.join(" ")}` };
  return db.transaction(async (tx) => {
    const bank = await getBank(tx, bankId);
    if (!bank) return { ok: false as const, message: "This question bank no longer exists." };
    const existing = questionId
      ? await tx
          .select()
          .from(questions)
          .where(eq(questions.id, questionId))
          .for("update")
          .then((r) => r[0] ?? null)
      : null;
    if (questionId && (!existing || existing.bankId !== bankId))
      return { ok: false as const, message: "This question no longer exists." };
    const id = existing?.id ?? crypto.randomUUID();
    const s: Snap = { format: content.format, status, topic: content.topic.trim(), content };
    if (existing && JSON.stringify(snap(existing)) === JSON.stringify(s))
      return { ok: true as const, id, version: existing.version, newVersion: false, message: "No changes." };
    const w = await writeQuestion(tx, actor, bankId, id, s, existing);
    const label = `${existing ? "Edited" : "Added"} the question "${questionSummary(content)}"${w.newVersion ? ` (now version ${w.version})` : ""}`;
    await record(
      tx,
      actor,
      bankId,
      { label, bank: bankFields(bank), questions: { [id]: existing ? snap(existing) : null } },
      { label, bank: bankFields(bank), questions: { [id]: s } },
      existing ? "question.edit" : "question.add",
    );
    return {
      ok: true as const,
      id,
      version: w.version,
      newVersion: w.newVersion,
      message: w.newVersion
        ? `Saved as version ${w.version}. Learners who answered version ${w.version - 1} keep the version they saw.`
        : "Saved.",
    };
  });
}

export async function deleteQuestion(
  db: Database,
  actor: Actor,
  bankId: string,
  id: string,
): Promise<Result> {
  return db.transaction(async (tx) => {
    const bank = await getBank(tx, bankId);
    const [row] = await tx.select().from(questions).where(eq(questions.id, id)).for("update");
    if (!bank || !row || row.bankId !== bankId)
      return { ok: false as const, message: "This question no longer exists." };
    const [any] = await tx
      .select({ id: questionResponses.id })
      .from(questionResponses)
      .where(eq(questionResponses.questionId, id))
      .limit(1);
    if (any)
      return {
        ok: false as const,
        message:
          "This question has been answered, so it is kept for the record. Set it to draft to stop it being used.",
      };
    await tx.delete(questions).where(eq(questions.id, id));
    const label = `Deleted the question "${questionSummary(snap(row).content)}"`;
    await record(
      tx,
      actor,
      bankId,
      { label, bank: bankFields(bank), questions: { [id]: snap(row) } },
      { label, bank: bankFields(bank), questions: { [id]: null } },
      "question.delete",
    );
    return { ok: true as const, message: "Question deleted. Undo it from the change history." };
  });
}

/**
 * Adds several questions in one go, as one entry in the change history: to a bank, or to a new bank made with
 * them. Each is checked as a single question is; one that could not be ready is refused, and nothing is added.
 */
export async function addQuestions(
  db: Database,
  actor: Actor,
  bank: string | { newTitle: string },
  list: { content: unknown; status: QuestionStatus }[],
  what = "Added",
): Promise<Result<{ bankId: string; bankTitle: string; ids: string[]; changeId: string }>> {
  if (list.length === 0) return { ok: false, message: "There are no questions to add." };
  const checked: Snap[] = [];
  for (const [i, q] of list.entries()) {
    const parsed = questionSchema.safeParse(q.content);
    if (!parsed.success) return { ok: false, message: `Question ${i + 1} could not be saved.` };
    const problems = questionProblems(parsed.data);
    if (q.status === "ready" && problems.length)
      return { ok: false, message: `Question ${i + 1} cannot be ready yet: ${problems.join(" ")}` };
    checked.push({
      format: parsed.data.format,
      status: q.status,
      topic: parsed.data.topic.trim(),
      content: parsed.data,
    });
  }
  return db.transaction(async (tx) => {
    type Bank = NonNullable<Awaited<ReturnType<typeof getBank>>>;
    let existing: Bank | null = null;
    let created: Bank | null = null;
    if (typeof bank === "string") {
      existing = await getBank(tx, bank);
      if (!existing) return { ok: false as const, message: "This question bank no longer exists." };
    } else {
      const title = bank.newTitle.trim().slice(0, 200);
      if (!title) return { ok: false as const, message: "Give the bank a name." };
      const [made] = await tx.insert(questionBanks).values({ title, createdBy: actor.id }).returning();
      if (!made) throw new Error("The bank could not be created.");
      created = made;
    }
    const row = existing ?? created;
    if (!row) throw new Error("The bank could not be found.");
    const after: Record<string, Snap> = {};
    const before: Record<string, null> = {};
    for (const s of checked) {
      const id = crypto.randomUUID();
      await writeQuestion(tx, actor, row.id, id, s, null);
      after[id] = s;
      before[id] = null;
    }
    const n = checked.length;
    const label = `${what} ${n} question${n === 1 ? "" : "s"}${created ? `, in the new question bank "${row.title}"` : ""}`;
    const changeId = await record(
      tx,
      actor,
      row.id,
      { label, bank: existing ? bankFields(existing) : null, questions: before },
      { label, bank: bankFields(row), questions: after },
      "question.add-many",
    );
    return {
      ok: true as const,
      bankId: row.id,
      bankTitle: row.title,
      ids: Object.keys(after),
      changeId,
      message: `${label}.`,
    };
  });
}

/** Ready and draft questions in each topic of a bank. */
export async function topicCounts(db: Database, bankId: string) {
  if (!UUID.test(bankId)) return [];
  return db
    .select({ topic: questions.topic, status: questions.status, n: count() })
    .from(questions)
    .where(eq(questions.bankId, bankId))
    .groupBy(questions.topic, questions.status);
}

// ---- Import ----

export type ImportOutcome = { row: number; summary: string; problems: string[] };

/** Checks rows from a template (keyed by column heading), and adds them all if every row is right. */
export async function importQuestions(
  db: Database,
  actor: Actor,
  bankId: string,
  format: string,
  rows: unknown,
  apply: boolean,
): Promise<Result<{ outcomes: ImportOutcome[]; added: number; changeId?: string }>> {
  if (!isFormat(format)) return { ok: false, message: "Choose which kind of question the file holds." };
  if (!Array.isArray(rows) || rows.length === 0)
    return { ok: false, message: "The file has no rows below its headings." };
  if (rows.length > MAX_IMPORT_ROWS)
    return { ok: false, message: `Import at most ${MAX_IMPORT_ROWS} questions at a time.` };
  const parsed = rows.map((r, i) => {
    const row: Record<string, string> = {};
    if (r && typeof r === "object")
      for (const [k, v] of Object.entries(r as Record<string, unknown>))
        row[String(k).slice(0, 80)] = String(v ?? "").slice(0, 10_000);
    return { n: i + 2, result: rowToQuestion(format, row) };
  });
  const outcomes: ImportOutcome[] = parsed.map(({ n, result }) => ({
    row: n,
    summary: result.ok ? questionSummary(result.question) : "",
    problems: result.ok ? [] : result.problems,
  }));
  const bad = outcomes.filter((o) => o.problems.length).length;
  if (!apply || bad > 0)
    return {
      ok: true,
      outcomes,
      added: 0,
      message: bad
        ? `${bad} of ${outcomes.length} rows need fixing. Nothing is added until every row is right.`
        : `All ${outcomes.length} rows are ready to add.`,
    };
  return db.transaction(async (tx) => {
    const bank = await getBank(tx, bankId);
    if (!bank) return { ok: false as const, message: "This question bank no longer exists." };
    const after: Record<string, Snap> = {};
    const before: Record<string, null> = {};
    for (const { result } of parsed) {
      if (!result.ok) continue;
      const id = crypto.randomUUID();
      const s: Snap = {
        format: result.question.format,
        status: result.status,
        topic: result.question.topic,
        content: result.question,
      };
      await writeQuestion(tx, actor, bankId, id, s, null);
      after[id] = s;
      before[id] = null;
    }
    const n = Object.keys(after).length;
    const label = `Imported ${n} ${formatName(format, n)} question${n === 1 ? "" : "s"}`;
    const changeId = await record(
      tx,
      actor,
      bankId,
      { label, bank: bankFields(bank), questions: before },
      { label, bank: bankFields(bank), questions: after },
      "question.import",
    );
    return {
      ok: true as const,
      outcomes,
      added: n,
      changeId,
      message: `${label} into "${bank.title}". One entry in the change history.`,
    };
  });
}

const formatName = (f: Format, _n: number) => FORMATS.find((x) => x.format === f)?.label.toLowerCase() ?? f;

// ---- Undo and history ----

/** Undoes a recorded change to a bank or its questions, as a new recorded change. */
export async function undoBankChange(
  db: Database,
  actor: Actor,
  change: typeof settingChanges.$inferSelect,
): Promise<{ ok: boolean; message: string }> {
  const bankId = change.key.slice("bank:".length);
  const before = change.before as Recorded;
  const after = change.after as Recorded;
  // Stored records come back from the database with their keys reordered, so both sides are rebuilt the same way.
  const norm = (s: Snap | null): Snap | null =>
    s
      ? { format: s.format, status: s.status, topic: s.topic, content: questionSchema.parse(s.content) }
      : null;
  const normBank = (b: Recorded["bank"]) => (b ? { title: b.title, description: b.description } : null);
  return db
    .transaction(async (tx) => {
      const bank = await getBank(tx, bankId);
      const ids = Object.keys(after.questions);
      const rows = ids.length
        ? await tx.select().from(questions).where(inArray(questions.id, ids)).for("update")
        : [];
      const current: Recorded["questions"] = {};
      for (const id of ids) {
        const row = rows.find((r) => r.id === id);
        current[id] = row ? snap(row) : null;
      }
      const bankNow = bank ? bankFields(bank) : null;
      const same =
        JSON.stringify(bankNow) === JSON.stringify(normBank(after.bank)) &&
        ids.every((id) => JSON.stringify(current[id]) === JSON.stringify(norm(after.questions[id] ?? null)));
      if (!same)
        return {
          ok: false,
          message: "These questions have changed again since. Undo the later change first.",
        };
      // Restore the bank first, so its questions have somewhere to go.
      if (before.bank && !bank)
        await tx.insert(questionBanks).values({ id: bankId, ...before.bank, createdBy: actor.id });
      else if (before.bank && bank)
        await tx
          .update(questionBanks)
          .set({ ...before.bank, updatedAt: new Date() })
          .where(eq(questionBanks.id, bankId));
      for (const id of ids) {
        const target = norm(before.questions[id] ?? null);
        const row = rows.find((r) => r.id === id) ?? null;
        if (target === null && row) {
          const [any] = await tx
            .select({ id: questionResponses.id })
            .from(questionResponses)
            .where(eq(questionResponses.questionId, id))
            .limit(1);
          if (any)
            throw new UndoRefused(
              "Some of these questions have since been answered, so they are kept for the record.",
            );
          await tx.delete(questions).where(eq(questions.id, id));
        } else if (target) {
          await writeQuestion(tx, actor, bankId, id, target, row);
        }
      }
      if (!before.bank && bank) {
        const [left] = await tx.select({ n: count() }).from(questions).where(eq(questions.bankId, bankId));
        if ((left?.n ?? 0) > 0) throw new UndoRefused("This bank has questions now, so it is kept.");
        await tx.delete(questionBanks).where(eq(questionBanks.id, bankId));
      }
      const label = `Undid: ${after.label}`;
      await record(
        tx,
        actor,
        bankId,
        { label, bank: bankNow, questions: current },
        {
          label,
          bank: before.bank,
          questions: Object.fromEntries(ids.map((id) => [id, norm(before.questions[id] ?? null)])),
        },
        "bank.undo",
        change.id,
      );
      return { ok: true, message: "Undone." };
    })
    .catch((error: unknown) => {
      if (error instanceof UndoRefused) return { ok: false, message: error.message };
      throw error;
    });
}

class UndoRefused extends Error {}

export function describeBankChange(_before: unknown, after: unknown): string[] {
  return [(after as Recorded).label];
}

// ---- Answers ----

/** Marks and records one answer against the exact version of the question that was shown. */
export async function recordResponse(
  db: Database,
  input: {
    questionId: string;
    version: number;
    userId: string;
    context: "check" | "exam";
    courseId?: string;
    itemId?: string;
    response: Response;
  },
) {
  const [v] = await db
    .select()
    .from(questionVersions)
    .where(
      and(eq(questionVersions.questionId, input.questionId), eq(questionVersions.version, input.version)),
    )
    .limit(1);
  if (!v) return { ok: false as const, message: "That question version does not exist." };
  const m = mark(questionSchema.parse(v.content), input.response);
  await db.insert(questionResponses).values({
    questionId: input.questionId,
    version: input.version,
    userId: input.userId,
    context: input.context,
    courseId: input.courseId ?? null,
    itemId: input.itemId ?? null,
    response: input.response,
    correct: m.correct,
    score: m.score,
  });
  return { ok: true as const, marked: m };
}

export async function listVersions(db: Database, questionId: string) {
  if (!UUID.test(questionId)) return [];
  return db
    .select()
    .from(questionVersions)
    .where(eq(questionVersions.questionId, questionId))
    .orderBy(desc(questionVersions.version));
}

// ---- For course authors and the player ----

/** Every bank with a short line for each question, for choosing questions in the course editor. */
export async function questionChoices(db: Database) {
  const banks = await db
    .select({ id: questionBanks.id, title: questionBanks.title })
    .from(questionBanks)
    .where(isNull(questionBanks.binnedAt))
    .orderBy(asc(questionBanks.title));
  const rows = await db
    .select()
    .from(questions)
    .orderBy(asc(questions.topic), asc(questions.createdAt))
    .limit(5_000);
  return banks.map((b) => ({
    ...b,
    questions: rows
      .filter((r) => r.bankId === b.id)
      .map((r) => {
        const q = questionSchema.parse(r.content);
        return {
          id: r.id,
          topic: r.topic,
          status: r.status as QuestionStatus,
          format: r.format as Format,
          summary: questionSummary(q),
          /** The learning outcome the question was written for, if it names one. */
          outcome: q.outcome,
          /** It has no words at all: the readiness checks name any test that uses it. */
          blank: questionIsBlank(q),
          /**
           * A choice question's answers, shortened, with the right ones marked: shown under it in the builder's test
           * editor (decision 0074). A true or false question's are True and False, its answer marked. Empty for the
           * other formats.
           */
          options:
            q.format === "single" || q.format === "multiple"
              ? q.options.map((o) => ({ text: o.text.slice(0, 160), correct: o.correct }))
              : q.format === "truefalse"
                ? [
                    { text: "True", correct: q.answer },
                    { text: "False", correct: !q.answer },
                  ]
                : [],
        };
      }),
  }));
}

export type PlayableQuestion = { id: string; version: number; topic: string; content: Question };

/** Ready questions for a knowledge check: the chosen ones, or every ready one in a bank and topic to draw from. */
export async function checkPool(
  db: Database,
  item: { mode: "chosen" | "draw"; questionIds: string[]; bankId: string; topic: string },
): Promise<PlayableQuestion[]> {
  const ready = eq(questions.status, "ready");
  let rows: QuestionRow[] = [];
  if (item.mode === "chosen") {
    const ids = item.questionIds.filter((id) => UUID.test(id));
    if (ids.length)
      rows = await db
        .select()
        .from(questions)
        .where(and(inArray(questions.id, ids), ready));
    rows.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  } else if (UUID.test(item.bankId)) {
    rows = await db
      .select()
      .from(questions)
      .where(
        and(
          eq(questions.bankId, item.bankId),
          ready,
          item.topic ? eq(questions.topic, item.topic) : sql`true`,
        ),
      )
      .limit(500);
  }
  return rows.map((r) => ({
    id: r.id,
    version: r.version,
    topic: r.topic,
    content: questionSchema.parse(r.content),
  }));
}
