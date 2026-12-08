import type { PracticeMark, PracticeQuestion, QuickMark } from "~/config/practice";
import type { Response } from "~/config/questions";

/**
 * The learner's page asking the server about practice (app/routes/learn/check-api.ts): the server holds the answers
 * and marks every one. Each gives null when the answer could not be had (the connection dropped, say).
 */

async function ask<T>(courseId: string, body: Record<string, unknown>): Promise<T | null> {
  try {
    const r = await fetch(`/learn/${courseId}/check`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!r.ok) return null;
    const j = (await r.json()) as T & { ok?: boolean };
    return j.ok ? j : null;
  } catch {
    return null;
  }
}

/** Marks an answer in a knowledge check: the `attempt`th try at that question. */
export const markCheckAnswer = (
  courseId: string,
  itemId: string,
  q: Pick<PracticeQuestion, "id" | "version">,
  response: Response,
  attempt: number,
) =>
  ask<PracticeMark>(courseId, {
    action: "mark",
    itemId,
    questionId: q.id,
    version: q.version,
    response,
    attempt,
  });

/** A fresh set of questions for a knowledge check. */
export const drawCheck = async (courseId: string, itemId: string) =>
  (await ask<{ questions: PracticeQuestion[] }>(courseId, { action: "draw", itemId }))?.questions ?? null;

/** Marks the carry-on screen's question from last time. */
export const markWarmUp = (
  courseId: string,
  w: { itemId: string; questionId: string; version: number },
  optionId: string,
) =>
  // Only the fields the address takes (app/config/request-shapes.ts, checkShape): the question shown may carry more.
  ask<QuickMark>(courseId, {
    action: "warm-up",
    itemId: w.itemId,
    questionId: w.questionId,
    version: w.version,
    optionId,
  });

/** Marks a quick question inside a page. */
export const markQuickQuestion = (courseId: string, itemId: string, blockId: string, optionId: string) =>
  ask<QuickMark>(courseId, { action: "quick", itemId, blockId, optionId });
