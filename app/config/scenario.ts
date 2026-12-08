import type { Item } from "./course-model";

/**
 * A branching scenario (decision 0077; docs/features/course-view.md, section 12): each choice leads to another
 * decision or to an ending, good or not. Shared by the learner's view, which follows the choices, the server, which
 * checks a learner's path before recording the scenario as done, and the readiness list.
 */

export type Scenario = Extract<Item, { kind: "scenario" }>;
type Choice = Scenario["steps"][number]["choices"][number];
export type Ending = NonNullable<Scenario["endings"]>[number];

/** Where a choice leads: a decision by its place, an ending, the plain end (no endings), or nowhere (a broken link). */
export type Target = { step: number } | { ending: Ending } | { end: true } | { missing: true };

/** The most choices a path may hold: a loop can be walked round, but never without end. */
export const MAX_PATH = 40;

/** True when the scenario branches: it has endings, or a choice names where it leads. */
export const branches = (s: Scenario) =>
  Boolean(s.endings?.length) || s.steps.some((st) => st.choices.some((c) => Boolean(c.next)));

export function targetOf(s: Scenario, from: number, choice: Choice): Target {
  if (choice.next) {
    const step = s.steps.findIndex((st) => st.id === choice.next);
    if (step >= 0) return { step };
    const ending = s.endings?.find((e) => e.id === choice.next);
    return ending ? { ending } : { missing: true };
  }
  if (from + 1 < s.steps.length) return { step: from + 1 };
  // After the last decision: a scenario with endings needs each last choice to name one.
  return s.endings?.length ? { missing: true } : { end: true };
}

/** Whether reaching this target finishes the scenario well: a good ending, or the plain end of one without endings. */
export const endsWell = (t: Target) => ("ending" in t ? t.ending.good : "end" in t);

/**
 * Follows a learner's choices from the first decision. A path is finished when its last choice reaches an ending (or
 * the plain end); it is refused when a choice is not one of the decision it was made at, or comes after the end.
 */
export function walk(
  s: Scenario,
  path: readonly string[],
): { ok: true; finished: boolean; good: boolean } | { ok: false } {
  if (path.length > MAX_PATH || s.steps.length === 0) return { ok: false };
  let at = 0;
  for (const [i, id] of path.entries()) {
    const step = s.steps[at];
    const choice = step?.choices.find((c) => c.id === id);
    if (!choice) return { ok: false };
    const t = targetOf(s, at, choice);
    if ("missing" in t) return { ok: false };
    if ("step" in t) {
      at = t.step;
      continue;
    }
    // An ending: nothing may follow it.
    if (i !== path.length - 1) return { ok: false };
    return { ok: true, finished: true, good: endsWell(t) };
  }
  return { ok: true, finished: false, good: false };
}

/**
 * What is missing from a branching scenario before learners can take it, in words that follow "In the scenario X, ",
 * or "" when nothing is: every choice leads somewhere that exists, every ending has its words, and a good ending can
 * be reached from the first decision.
 */
export function scenarioGap(s: Scenario): string {
  if (!branches(s)) return "";
  for (const [i, st] of s.steps.entries())
    for (const c of st.choices)
      if ("missing" in targetOf(s, i, c))
        return `a choice at decision ${i + 1} leads to a decision or ending that is not there`;
  if (s.endings?.some((e) => !e.text.trim())) return "each ending needs its words";
  if (s.endings?.length && !s.endings.some((e) => e.good))
    return "at least one ending needs to be a good one";
  // A good ending reachable from the first decision.
  const seen = new Set<number>();
  const queue = [0];
  while (queue.length) {
    const at = queue.shift() as number;
    if (seen.has(at)) continue;
    seen.add(at);
    for (const c of s.steps[at]?.choices ?? []) {
      const t = targetOf(s, at, c);
      if ("step" in t) queue.push(t.step);
      else if (endsWell(t)) return "";
    }
  }
  return "no path of choices reaches a good ending";
}
