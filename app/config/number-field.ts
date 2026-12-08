/**
 * A number typed into the course builder: kept as typed while it is allowed, refused in words where it is typed if
 * not, and never changed silently to the nearest allowed value (decision 0084).
 */
export type NumberRule = {
  min: number;
  max: number;
  /** Whole numbers only (the default), or steps of a half (CPD hours). */
  step?: 1 | 0.5;
  /** What leaving the box empty means ("for no limit"), when it may be left empty; left out, it must be filled. */
  empty?: string;
};

const n = (v: number) => v.toLocaleString("en-GB");

/** The rule in words: "a whole number from 1 to 10,000, or leave it empty for no limit". */
export function numberRuleWords(rule: NumberRule): string {
  const kind = rule.step === 0.5 ? "a number in halves" : "a whole number";
  return `${kind} from ${n(rule.min)} to ${n(rule.max)}${rule.empty ? `, or leave it empty ${rule.empty}` : ""}`;
}

/** The value typed, if it is allowed: a number, or null for an empty box that may be empty. */
export function readNumber(
  typed: string,
  rule: NumberRule,
): { ok: true; value: number | null } | { ok: false } {
  const v = typed.trim();
  if (v === "") return rule.empty ? { ok: true, value: null } : { ok: false };
  const value = Number(v);
  const steps = rule.step === 0.5 ? value * 2 : value;
  if (!Number.isFinite(value) || !Number.isInteger(steps) || value < rule.min || value > rule.max)
    return { ok: false };
  return { ok: true, value };
}

/**
 * What is wrong with what was typed, in words, and what the setting stays at until it is put right; empty when it can
 * be kept.
 */
export function numberProblem(typed: string, rule: NumberRule, kept: number | null): string {
  if (readNumber(typed, rule).ok) return "";
  const rest = kept === null ? "it stays empty" : `it stays at ${n(kept)}`;
  return `Give ${numberRuleWords(rule)}. Until then ${rest}.`;
}
