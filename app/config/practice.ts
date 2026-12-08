import * as z from "zod";
import type { Item } from "./course-model";
import { type PoolQuestion, type Presented, present } from "./exam-engine";
import { mark, type Question, type Response, rightAnswer, shuffled } from "./questions";

/**
 * Knowledge checks as a learner takes them (docs/features/course-view.md, section 5; security review M4). The
 * learner's page holds only the questions drawn for them, each as it is shown, with nothing that gives the answer
 * away; the server marks every answer and sends back the feedback. Shared by the server and the builder's preview,
 * which marks in the browser from the same rules, so both behave alike.
 */

type CheckItem = Extract<Item, { kind: "check" }>;

/** A practice question as the learner's page holds it. */
export type PracticeQuestion = { id: string; version: number; topic: string; presented: Presented };

/** What marking a practice answer tells the learner. */
export interface PracticeMark {
  correct: boolean;
  score: number;
  /**
   * For each part the learner answered (an option, a gap, an item to match or a step as placed), whether it was
   * right. A step is named by the step the learner put in that place, so nothing says where the others belong.
   */
  parts: Record<string, boolean>;
  /** After a wrong answer: the feedback for the answer chosen, or the question's feedback for a wrong answer. */
  feedback: string;
  /** Given once the answer is right, or after the second wrong try: the right answer and why. */
  answer: {
    /** The right answer in words. */
    text: string;
    /** For single choice and true or false: the answer that is right ("true" or "false" for true or false). */
    optionId: string;
    /** Why it is right. */
    reason: string;
    /** For single choice: the wrong answers that have a reason of their own. */
    others: { id: string; text: string; feedback: string }[];
  } | null;
}

/** Wrong tries after which the right answer is shown. */
export const SHOW_ANSWER_AFTER = 2;

/**
 * A question as shown in a check: as in an exam, except that a matching question's choices are named by their own
 * words, so the server can mark them later without keeping anything for the learner.
 */
export function presentPractice(q: Question, random: () => number): Presented {
  const { presented } = present(q, random);
  if (presented.format !== "matching") return presented;
  return { ...presented, matches: presented.matches.map((m) => ({ id: m.text, text: m.text })) };
}

/** The questions for one go at a check: every chosen one, or as many as it asks for drawn at random. */
export function drawPractice(
  item: Pick<CheckItem, "mode" | "drawCount">,
  pool: readonly PoolQuestion[],
  random: () => number,
): PracticeQuestion[] {
  const picked = item.mode === "draw" ? shuffled(pool, random).slice(0, item.drawCount) : pool;
  return picked.map((q) => ({
    id: q.id,
    version: q.version,
    topic: q.topic || q.content.topic,
    presented: presentPractice(q.content, random),
  }));
}

const ids = z.array(z.string().max(200)).max(50);
/** The shape of an answer as a learner's page sends it. Anything else is refused before marking. */
export const responseSchema = z.discriminatedUnion("format", [
  z.object({ format: z.literal("single"), optionId: z.string().max(200) }),
  z.object({ format: z.literal("multiple"), optionIds: ids }),
  z.object({ format: z.literal("truefalse"), answer: z.boolean() }),
  z.object({ format: z.literal("gap"), answers: z.array(z.string().max(500)).max(20) }),
  z.object({
    format: z.literal("matching"),
    matches: z.record(z.string().max(200), z.string().max(600)),
  }),
  z.object({ format: z.literal("order"), stepIds: ids }),
]);

/** An answer as sent from a check, turned into one the marking understands (a match is sent as its words). */
export function practiceResponse(q: Question, r: Response): Response {
  if (r.format !== "matching" || q.format !== "matching") return r;
  const matches: Record<string, string> = {};
  for (const [left, words] of Object.entries(r.matches)) {
    const pair = q.pairs.find((p) => p.right === words);
    if (pair) matches[left] = pair.id;
  }
  return { format: "matching", matches };
}

/** Marks a practice answer, the `attempt`th try at the question, and says what the learner is told. */
export function markPractice(q: Question, sent: Response, attempt: number): PracticeMark {
  const r = practiceResponse(q, sent);
  const m = mark(q, r);
  let parts = m.parts;
  if (q.format === "order" && r.format === "order" && r.stepIds.length === q.steps.length) {
    parts = {};
    r.stepIds.forEach((id, i) => {
      parts[id] = q.steps[i]?.id === id;
    });
  }
  const chosen =
    q.format === "single" && r.format === "single" ? q.options.find((o) => o.id === r.optionId) : null;
  const show = m.correct || attempt >= SHOW_ANSWER_AFTER;
  const right = q.format === "single" ? q.options.find((o) => o.correct) : undefined;
  return {
    correct: m.correct,
    score: m.score,
    parts,
    feedback: m.correct ? "" : chosen?.feedback.trim() || q.feedbackWrong.trim(),
    answer: show
      ? {
          text: rightAnswer(q),
          optionId:
            q.format === "single" ? (right?.id ?? "") : q.format === "truefalse" ? String(q.answer) : "",
          reason: (right?.feedback || q.feedbackRight).trim(),
          others:
            q.format === "single"
              ? q.options
                  .filter((o) => !o.correct && o.feedback.trim())
                  .map((o) => ({ id: o.id, text: o.text, feedback: o.feedback }))
              : [],
        }
      : null,
  };
}

/** Whether an answer gives enough to mark: something chosen, every gap filled, every item matched. */
export function answeredEnough(p: Presented, r: Response | null): boolean {
  if (!r || r.format !== p.format) return p.format === "order";
  switch (r.format) {
    case "single":
      return r.optionId !== "";
    case "multiple":
      return r.optionIds.length > 0;
    case "truefalse":
      return true;
    case "gap":
      return p.format === "gap" && p.gaps.every((_, i) => (r.answers[i] ?? "").trim() !== "");
    case "matching":
      return p.format === "matching" && p.items.every((it) => r.matches[it.id]);
    case "order":
      return true;
  }
}

/**
 * The carry-on screen's "One question from last time": a single choice or true or false question from the check
 * before the learner's place, without its answers; the server marks it.
 */
export type WarmUp = {
  itemId: string;
  questionId: string;
  version: number;
  text: string;
  options: { id: string; text: string }[];
};

/** What a quick question (in a page, or the carry-on screen's question from last time) says to the answer picked. */
export type QuickMark = { correct: boolean; says: string };

/** Marks a quick question: right or not, the reason for the answer picked, or else the right answer and why. */
export function markQuick(
  options: readonly { id: string; text: string; correct: boolean; feedback: string }[],
  optionId: string,
): QuickMark | null {
  const chosen = options.find((o) => o.id === optionId);
  if (!chosen) return null;
  const right = options.find((o) => o.correct);
  return {
    correct: chosen.correct,
    says:
      chosen.feedback ||
      (chosen.correct || !right ? "" : `The answer is "${right.text}". ${right.feedback}`.trim()),
  };
}
