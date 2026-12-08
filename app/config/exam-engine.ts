import type { Item } from "./course-model";
import { type Marked, mark, type Question, type Response, shuffled } from "./questions";

/**
 * Exams (docs/features/courses.md, decision 0007): drawing questions by the exam's plan, the version of each
 * question a learner is shown (with nothing that gives the answer away), marking, results by topic and
 * learning outcome, time limits with reasonable adjustments, and when another attempt is allowed.
 * Shared by the server, which keeps the record, and the author's preview, which keeps nothing.
 */

export type ExamItem = Extract<Item, { kind: "exam" }>;
export type PoolQuestion = { id: string; version: number; topic: string; content: Question };

/** A question as a learner sees it in an exam: no right answers, no feedback, nothing to work them out from. */
export type Presented = { text: string; imageKey: string; imageAlt: string; points: number } & (
  | { format: "single" | "multiple"; options: { id: string; text: string }[] }
  | { format: "truefalse" }
  | { format: "gap"; sentence: string; gaps: { id: string; choices: string[] }[] }
  | { format: "matching"; items: { id: string; text: string }[]; matches: { id: string; text: string }[] }
  | { format: "order"; steps: { id: string; text: string }[] }
);

/** One question drawn for an attempt: exactly what was shown, and the version it came from. */
export interface Drawn {
  questionId: string;
  version: number;
  topic: string;
  outcome: string;
  /** The full question, kept with the attempt so later edits never change it. Never sent to the learner. */
  content: Question;
  presented: Presented;
  /** For matching: which pair each shown match belongs to. */
  matchKey: Record<string, string>;
}

const opaque = (random: () => number) =>
  Math.floor(random() * 2 ** 48)
    .toString(36)
    .padStart(9, "0");

export function present(
  q: Question,
  random: () => number,
): { presented: Presented; matchKey: Record<string, string> } {
  const common = { text: q.text, imageKey: q.imageKey, imageAlt: q.imageAlt, points: q.points };
  switch (q.format) {
    case "single":
    case "multiple": {
      const options = q.options.map((o) => ({ id: o.id, text: o.text }));
      return {
        presented: { ...common, format: q.format, options: q.shuffle ? shuffled(options, random) : options },
        matchKey: {},
      };
    }
    case "truefalse":
      return { presented: { ...common, format: "truefalse" }, matchKey: {} };
    case "gap":
      return {
        presented: {
          ...common,
          format: "gap",
          sentence: q.sentence,
          gaps: q.gaps.map((g) => ({ id: g.id, choices: shuffled(g.choices, random) })),
        },
        matchKey: {},
      };
    case "matching": {
      const matchKey: Record<string, string> = {};
      const matches = q.pairs.map((p) => {
        const id = opaque(random);
        matchKey[id] = p.id;
        return { id, text: p.right };
      });
      return {
        presented: {
          ...common,
          format: "matching",
          items: q.pairs.map((p) => ({ id: p.id, text: p.left })),
          matches: shuffled(matches, random),
        },
        matchKey,
      };
    }
    case "order": {
      let steps = shuffled(q.steps, random);
      for (let i = 0; i < 5 && steps.length > 1 && steps.every((s, n) => s.id === q.steps[n]?.id); i++)
        steps = shuffled(q.steps, random);
      return {
        presented: { ...common, format: "order", steps: steps.map((s) => ({ id: s.id, text: s.text })) },
        matchKey: {},
      };
    }
  }
}

export type Shortfall = { rowId: string; topic: string; wanted: number; available: number };

/**
 * Draws an attempt's questions: for each row of the plan, that many ready questions from its bank and topic,
 * at random, never the same question twice; then the questions are shuffled if the exam says so. Questions in
 * `avoid` (those the person has already seen) are drawn only when there are not enough others, so each attempt
 * is as fresh a paper as the bank allows.
 */
export function drawExam(
  item: Pick<ExamItem, "plan" | "shuffleQuestions">,
  pools: Record<string, PoolQuestion[]>,
  random: () => number,
  avoid: ReadonlySet<string> = new Set(),
): { drawn: Drawn[]; shortfalls: Shortfall[] } {
  const used = new Set<string>();
  const drawn: Drawn[] = [];
  const shortfalls: Shortfall[] = [];
  for (const row of item.plan) {
    const pool = (pools[row.id] ?? []).filter((q) => !used.has(q.id));
    if (pool.length < row.count)
      shortfalls.push({ rowId: row.id, topic: row.topic, wanted: row.count, available: pool.length });
    const order = [
      ...shuffled(
        pool.filter((q) => !avoid.has(q.id)),
        random,
      ),
      ...shuffled(
        pool.filter((q) => avoid.has(q.id)),
        random,
      ),
    ];
    for (const q of order.slice(0, row.count)) {
      used.add(q.id);
      const { presented, matchKey } = present(q.content, random);
      drawn.push({
        questionId: q.id,
        version: q.version,
        topic: q.topic,
        outcome: q.content.outcome,
        content: q.content,
        presented,
        matchKey,
      });
    }
  }
  return { drawn: item.shuffleQuestions ? shuffled(drawn, random) : drawn, shortfalls };
}

/** A learner's answer as sent from the exam page, turned back into one the marking understands. */
export function toResponse(d: Drawn, answer: Response | undefined): Response | null {
  if (!answer || answer.format !== d.content.format) return null;
  if (answer.format === "matching") {
    const matches: Record<string, string> = {};
    for (const [left, shown] of Object.entries(answer.matches)) {
      const pair = d.matchKey[shown];
      if (pair) matches[left] = pair;
    }
    return { format: "matching", matches };
  }
  return answer;
}

export interface TopicResult {
  name: string;
  score: number;
  max: number;
  right: number;
  total: number;
  percent: number;
}

export interface ExamResult {
  score: number;
  max: number;
  percent: number;
  passed: boolean;
  topics: TopicResult[];
  outcomes: TopicResult[];
  marks: Record<string, Marked>;
}

const round = (n: number) => Math.round(n * 100) / 100;

/**
 * Marks an attempt: total, pass or fail against the pass mark, and results by topic and by learning outcome. With
 * pass marks for outcomes (decision 0074), the attempt passes only when each outcome it drew questions for reaches its
 * own mark as well; an outcome it drew none for is not held against it.
 */
export function scoreExam(
  drawn: Drawn[],
  answers: Record<string, Response>,
  passMark: number,
  outcomeMarks: readonly { outcome: string; mark: number }[] = [],
): ExamResult {
  const marks: Record<string, Marked> = {};
  let score = 0;
  let max = 0;
  const groups = (key: (d: Drawn) => string) => {
    const by = new Map<string, TopicResult>();
    for (const d of drawn) {
      const name = key(d) || "Other";
      const m = marks[d.questionId] as Marked;
      const g = by.get(name) ?? { name, score: 0, max: 0, right: 0, total: 0, percent: 0 };
      g.score += m.score;
      g.max += d.content.points;
      g.right += m.correct ? 1 : 0;
      g.total += 1;
      by.set(name, g);
    }
    return [...by.values()].map((g) => ({
      ...g,
      score: round(g.score),
      percent: g.max ? Math.round((g.score / g.max) * 100) : 0,
    }));
  };
  for (const d of drawn) {
    const m = mark(d.content, toResponse(d, answers[d.questionId]));
    marks[d.questionId] = m;
    score += m.score;
    max += d.content.points;
  }
  const percent = max ? Math.round((score / max) * 10_000) / 100 : 0;
  const outcomes = groups((d) => d.outcome);
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const short = outcomeMarks.filter((m) => {
    const g = outcomes.find((o) => same(o.name, m.outcome));
    return g !== undefined && g.percent < m.mark;
  });
  return {
    score: round(score),
    max: round(max),
    percent,
    passed: percent >= passMark && short.length === 0,
    topics: groups((d) => d.topic),
    outcomes,
    marks,
  };
}

export type Adjustment = { extraPercent: number; noLimit: boolean };

/** The time allowed, in seconds, after any reasonable adjustment; null when there is no time limit. */
export function timeAllowed(minutes: number | null, adjustment: Adjustment | null): number | null {
  if (minutes === null || adjustment?.noLimit) return null;
  return Math.round(minutes * 60 * (1 + (adjustment?.extraPercent ?? 0) / 100));
}

/** When the warning that time is running out is given: 5 minutes before the end, or halfway for short exams. */
export const warningAt = (allowedSeconds: number) => Math.min(300, Math.floor(allowedSeconds / 2));

/** A few seconds' grace for answers already on their way when time runs out. */
export const GRACE_SECONDS = 15;

export type AttemptSummary = { submitted: boolean; passed: boolean | null; submittedAt: Date | null };

/** Whether a new attempt may start now, and if not, why and when. */
export function mayStart(
  item: Pick<ExamItem, "attempts" | "waitHours">,
  previous: AttemptSummary[],
  now: Date,
  /** A free retake offered after an integrity review: open even after a pass, with no waiting time. */
  freeRetake = false,
): { ok: true } | { ok: false; reason: string; from?: Date } {
  if (!freeRetake && previous.some((a) => a.passed))
    return { ok: false, reason: "You have passed this exam." };
  const done = previous.filter((a) => a.submitted);
  if (item.attempts !== null && done.length >= item.attempts)
    return {
      ok: false,
      reason: `You have used all ${item.attempts} attempt${item.attempts === 1 ? "" : "s"}.`,
    };
  const last = done.map((a) => a.submittedAt?.getTime() ?? 0).sort((a, b) => b - a)[0];
  if (last && item.waitHours > 0 && !freeRetake) {
    const from = new Date(last + item.waitHours * 3_600_000);
    if (from > now) return { ok: false, reason: "You can try again after a waiting time.", from };
  }
  return { ok: true };
}

/** Whether learners see their answers and the right ones after this attempt. */
export function showsAnswers(
  item: Pick<ExamItem, "feedback" | "answersWhen" | "attempts">,
  result: { passed: boolean },
  attemptsUsed: number,
): boolean {
  if (item.feedback !== "answers") return false;
  if (item.answersWhen === "each") return true;
  return result.passed || (item.attempts !== null && attemptsUsed >= item.attempts);
}

/** The exam's rules as a plain sentence, shown beside its settings and to learners before they start. */
export function examSummary(item: ExamItem): string {
  const n = item.plan.reduce((t, r) => t + r.count, 0);
  const time = item.timeLimitMinutes
    ? `${item.timeLimitMinutes} minute${item.timeLimitMinutes === 1 ? "" : "s"}`
    : "no time limit";
  const attempts =
    item.attempts === null
      ? "unlimited attempts"
      : `${item.attempts} attempt${item.attempts === 1 ? "" : "s"}`;
  const wait = item.waitHours > 0 ? `, ${item.waitHours} hour${item.waitHours === 1 ? "" : "s"} apart` : "";
  const nav = item.navigation === "forward" ? " Answers cannot be changed once you move on." : "";
  return `${n} question${n === 1 ? "" : "s"}, ${time}. Pass mark ${item.passMark}%. ${attempts[0]?.toUpperCase()}${attempts.slice(1)}${wait}.${nav}`;
}

export type Variety = { rowId: string; draws: number; ready: number; level: "good" | "fair" | "low" };

/**
 * How varied papers can be: for each plan row, good when the bank holds at least three times what is drawn,
 * fair at one and a half times, low below that; and how many questions two candidates' papers share on average.
 */
export function paperVariety(plan: readonly { id: string; count: number }[], ready: Record<string, number>) {
  const rows: Variety[] = plan.map((r) => {
    const n = ready[r.id] ?? 0;
    const ratio = r.count ? n / r.count : 0;
    return {
      rowId: r.id,
      draws: r.count,
      ready: n,
      level: ratio >= 3 ? "good" : ratio >= 1.5 ? "fair" : "low",
    };
  });
  // Two random draws of k from n share k*k/n questions on average (all of them when the bank holds no more).
  const shared = rows.reduce((sum, r) => {
    const k = Math.min(r.draws, r.ready);
    return sum + (r.ready > 0 ? (k * k) / r.ready : 0);
  }, 0);
  const total = rows.reduce((sum, r) => sum + Math.min(r.draws, r.ready), 0);
  return { rows, shared: Math.round(shared * 10) / 10, total };
}
