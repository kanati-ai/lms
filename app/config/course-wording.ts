/**
 * The words shown on a course's card and course home (docs/features/learner-design.md, section 4). These are
 * guidelines: the course checker and the editor give them as advice, and none of them stops a course being saved.
 */

export const WORDING = {
  title: 40,
  shortName: 22,
  summary: 70,
  outcomesMin: 3,
  outcomesMax: 5,
  outcome: 70,
  audience: 80,
} as const;

export type WordingField = "title" | "shortName" | "summary" | "outcomes" | "audience" | "category";
export type WordingAdvice = { field: WordingField; text: string; fix: string };

export type CardWords = {
  title: string;
  /** The one-line summary (the course's short description). */
  summary: string;
  /** "What you'll be able to do". */
  outcomes: readonly string[];
  shortName?: string;
  /** "Who it's for". */
  audience?: string;
  /** Leave out where the category is not known. */
  category?: string;
  /** False when the site has no categories yet, so there is none to choose. */
  categoriesExist?: boolean;
};

/** Words an outcome should not start with: it starts with a verb, such as "Confirm a customer's details". */
const NOT_A_VERB = [
  "the",
  "a",
  "an",
  "how",
  "what",
  "why",
  "when",
  "your",
  "our",
  "to",
  "understanding",
  "knowledge",
];

/**
 * Words that name something nobody can see happen (decision 0072): an outcome is an action someone could watch the
 * learner do, so "Know the complaints rules" or "Be aware of the hazards" says nothing that can be checked.
 */
const UNSEEN =
  /\b(know|knows|knowing|understand|understands|understanding|be aware of|aware of|appreciate|learn about|be familiar with|familiar with)\b/i;

/**
 * Advice about one outcome's own words, shown under that outcome as it is written (decision 0072): one that does not
 * start with a doing word, or is longer than fits. Null when there is none. Words nobody can see happen have their
 * own advice (`unseenWords`).
 */
export function outcomeAdvice(outcome: string): string | null {
  const o = outcome.trim();
  if (!o) return null;
  if (NOT_A_VERB.includes((o.split(/\s+/)[0] ?? "").toLowerCase()))
    return "Start with a verb, for example “Confirm a customer’s details”.";
  if (o.length > WORDING.outcome) return `It is ${o.length} characters. Maximum ${WORDING.outcome}.`;
  return null;
}

/** The words in an outcome that cannot be seen happening, if any ("understand"), for advice beside it. */
export function unseenWords(outcome: string): string | null {
  return UNSEEN.exec(outcome)?.[1]?.toLowerCase() ?? null;
}

export function wordingAdvice(w: CardWords): WordingAdvice[] {
  const out: WordingAdvice[] = [];
  const add = (field: WordingField, text: string, fix: string) => out.push({ field, text, fix });
  const title = w.title.trim();
  if (title.length > WORDING.title)
    add(
      "title",
      `The title is ${title.length} characters. Maximum ${WORDING.title}.`,
      "Shorten the title and move detail to the summary.",
    );
  const shortName = (w.shortName ?? "").trim();
  if (shortName.length > WORDING.shortName)
    add(
      "shortName",
      `The short name is ${shortName.length} characters. Maximum ${WORDING.shortName}.`,
      "Use two or three words.",
    );
  const summary = w.summary.trim();
  if (summary.length > WORDING.summary)
    add(
      "summary",
      `The summary is ${summary.length} characters. Maximum ${WORDING.summary}.`,
      "Describe the benefit to the learner in one short sentence.",
    );
  else if (/[.!?]\s+\S/.test(summary))
    add(
      "summary",
      "The summary has more than one sentence.",
      "Use one sentence. Put the rest in the full description.",
    );
  const outcomes = w.outcomes.map((o) => o.trim()).filter(Boolean);
  if (outcomes.length < WORDING.outcomesMin || outcomes.length > WORDING.outcomesMax)
    add(
      "outcomes",
      `There ${outcomes.length === 1 ? "is 1 outcome" : `are ${outcomes.length} outcomes`} under "Learning outcomes"; three to five works best.`,
      outcomes.length < WORDING.outcomesMin
        ? "Add the most useful things the learner will be able to do."
        : "Keep the five that matter most to the learner, or join similar ones.",
    );
  const long = outcomes.filter((o) => o.length > WORDING.outcome);
  if (long.length)
    add(
      "outcomes",
      `${long.length === 1 ? "An outcome is" : `${long.length} outcomes are`} over ${WORDING.outcome} characters: "${(long[0] as string).slice(0, 40)}…".`,
      `Keep each outcome to ${WORDING.outcome} characters or fewer.`,
    );
  const noVerb = outcomes.filter((o) => NOT_A_VERB.includes((o.split(/\s+/)[0] ?? "").toLowerCase()));
  if (noVerb.length)
    add(
      "outcomes",
      `${noVerb.length === 1 ? "An outcome doesn't" : `${noVerb.length} outcomes don't`} start with a verb: "${(noVerb[0] as string).slice(0, 40)}${(noVerb[0] as string).length > 40 ? "…" : ""}".`,
      'Start each outcome with a verb, for example "Confirm a customer’s details".',
    );
  const unseen = outcomes.filter((o) => unseenWords(o));
  if (unseen.length)
    add(
      "outcomes",
      `${unseen.length === 1 ? "An outcome uses" : `${unseen.length} outcomes use`} a word that cannot be observed ("${unseenWords(unseen[0] as string)}"): "${(unseen[0] as string).slice(0, 40)}${(unseen[0] as string).length > 40 ? "…" : ""}".`,
      'Describe an observable action, for example "Choose the right reply to a described complaint".',
    );
  const audience = (w.audience ?? "").trim();
  if (audience.length > WORDING.audience)
    add(
      "audience",
      `"Who it's for" is ${audience.length} characters. Maximum ${WORDING.audience}.`,
      'Describe the audience in a few words, for example "Anyone who works off the ground".',
    );
  if (w.category !== undefined && !w.category.trim())
    add(
      "category",
      "No category selected. The category is shown above the title on the course card.",
      w.categoriesExist === false
        ? "No categories yet. Add a category on the Categories and tags page."
        : "Choose a category.",
    );
  return out;
}
