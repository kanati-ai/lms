/**
 * The answer-pattern checks of exam integrity (docs/features/exam-integrity.md), as pure functions so they can be
 * tested on their own. A result here is a reason for a person to look, never a finding.
 */

export type AttemptAnswers = {
  /** The questions the attempt was given. */
  questionIds: string[];
  /** The answers given, by question. */
  answers: Record<string, unknown>;
  /** Whether each answer was right, by question. */
  correct: Record<string, boolean>;
};

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * On the questions both attempts were given: how many of `mine`'s wrong answers there are, and how many of them are
 * exactly the same wrong answer as `theirs`.
 */
export function sharedWrong(mine: AttemptAnswers, theirs: AttemptAnswers) {
  const both = mine.questionIds.filter((q) => theirs.questionIds.includes(q));
  const wrong = both.filter((q) => mine.answers[q] !== undefined && !mine.correct[q]);
  const identical = wrong.filter(
    (q) => theirs.answers[q] !== undefined && !theirs.correct[q] && same(mine.answers[q], theirs.answers[q]),
  );
  return { wrong: wrong.length, identical: identical.length };
}

/** At least 4 identical wrong answers, making up at least three quarters of this person's wrong answers there. */
export const SHARED_MIN = 4;
export const sharedIsFlagged = (s: { wrong: number; identical: number }) =>
  s.identical >= SHARED_MIN && s.identical >= 0.75 * s.wrong;

/** How many right answers were given in under `seconds` each. */
export function fastCorrect(
  times: Record<string, number>,
  correct: Record<string, boolean>,
  seconds: number,
) {
  return Object.entries(times).filter(([q, t]) => correct[q] && t < seconds).length;
}
export const FAST_MIN = 3;

export type Reason =
  | { kind: "shared"; text: string; otherAttemptId: string }
  | { kind: "fast" | "jump" | "left"; text: string };

/** Total seconds on each question, from the attempt record's time events. */
export function timesFrom(events: { kind: string; questionId: string | null; seconds: number | null }[]) {
  const out: Record<string, number> = {};
  for (const e of events)
    if (e.kind === "time" && e.questionId && e.seconds !== null)
      out[e.questionId] = (out[e.questionId] ?? 0) + e.seconds;
  return out;
}
