import { and, eq } from "drizzle-orm";
import type { Item } from "~/config/course-model";
import { warmUpOf } from "~/config/course-view";
import {
  drawPractice,
  markPractice,
  markQuick,
  type PracticeMark,
  type PracticeQuestion,
  practiceResponse,
  type QuickMark,
  responseSchema,
  type WarmUp,
} from "~/config/practice";
import { questionSchema } from "~/config/questions";
import { questions, questionVersions } from "~/db/schema";
import type { Database } from "~/server/db";
import { secureRandom } from "~/server/exams.server";
import { checkPool, recordResponse } from "~/server/questions.server";

/**
 * Knowledge checks for an enrolled learner (security review M4): the server draws the questions each go, holds
 * their answers and marks every answer sent. The learner's page holds only the questions drawn, as shown.
 */

type CheckItem = Extract<Item, { kind: "check" }>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** One go at a check: the questions drawn for it, as the learner is shown them. */
export async function practiceSet(
  db: Database,
  item: CheckItem,
  random: () => number = secureRandom,
): Promise<PracticeQuestion[]> {
  return drawPractice(item, await checkPool(db, item), random);
}

/** The version of a question a learner was shown, if the question belongs to the check. */
async function shownVersion(db: Database, item: CheckItem, questionId: string, version: number) {
  if (!UUID.test(questionId) || !Number.isInteger(version) || version < 1) return null;
  const [row] = await db
    .select({ bankId: questions.bankId, topic: questions.topic })
    .from(questions)
    .where(eq(questions.id, questionId))
    .limit(1);
  if (!row) return null;
  const belongs =
    item.mode === "chosen"
      ? item.questionIds.includes(questionId)
      : item.bankId !== "" && row.bankId === item.bankId && (!item.topic || row.topic === item.topic);
  if (!belongs) return null;
  const [v] = await db
    .select({ content: questionVersions.content })
    .from(questionVersions)
    .where(and(eq(questionVersions.questionId, questionId), eq(questionVersions.version, version)))
    .limit(1);
  return v ? questionSchema.parse(v.content) : null;
}

/**
 * Marks one practice answer against the version shown and says what the learner is told. `record` is left out
 * where nothing is kept (an administrator viewing as the learner, the visitor demo); practice never counts.
 */
export async function markPracticeAnswer(
  db: Database,
  item: CheckItem,
  input: { questionId: string; version: number; response: unknown; attempt: number },
  record: { userId: string; courseId: string } | null,
): Promise<PracticeMark | null> {
  const sent = responseSchema.safeParse(input.response);
  if (!sent.success) return null;
  const q = await shownVersion(db, item, input.questionId, input.version);
  if (!q || sent.data.format !== q.format) return null;
  const attempt = Number.isInteger(input.attempt) && input.attempt > 0 ? input.attempt : 1;
  const result = markPractice(q, sent.data, attempt);
  if (record)
    await recordResponse(db, {
      questionId: input.questionId,
      version: input.version,
      userId: record.userId,
      context: "check",
      courseId: record.courseId,
      itemId: item.id,
      response: practiceResponse(q, sent.data),
    });
  return result;
}

/** The carry-on screen's "One question from last time": the first one in the check that can be asked that way. */
export async function warmUpFrom(db: Database, item: CheckItem): Promise<WarmUp | null> {
  for (const q of await checkPool(db, item)) {
    const w = warmUpOf(q.content);
    if (w)
      return {
        itemId: item.id,
        questionId: q.id,
        version: q.version,
        text: w.text,
        options: w.options.map((o) => ({ id: o.id, text: o.text })),
      };
  }
  return null;
}

/** The carry-on screen's "One question from last time", answered: marked here, never recorded. */
export async function markWarmUp(
  db: Database,
  item: CheckItem,
  input: { questionId: string; version: number; optionId: string },
): Promise<QuickMark | null> {
  const q = await shownVersion(db, item, input.questionId, input.version);
  const w = q ? warmUpOf(q) : null;
  return w ? markQuick(w.options, String(input.optionId)) : null;
}

/** A quick question inside a page the learner can open, answered: marked here, never recorded. */
export function markPageQuestion(
  item: Item | undefined,
  blockId: string,
  optionId: string,
): QuickMark | null {
  if (item?.kind !== "page") return null;
  const block = item.blocks.find((b) => b.id === blockId);
  return block?.type === "question" ? markQuick(block.options, optionId) : null;
}
