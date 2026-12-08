import * as z from "zod";
import { parseInline, plainInline } from "./markup";

/**
 * Questions and their formats (docs/features/courses.md, decision 0007). Shared by the question editor,
 * the import, the knowledge check player and the server, which checks every save against it.
 * Question text uses the same safe markup as course pages, never HTML.
 */

export const FORMATS = [
  { format: "single", label: "Single choice", hint: "One right answer from a list" },
  { format: "multiple", label: "Multiple response", hint: "Several right answers from a list" },
  { format: "truefalse", label: "True or false", hint: "A statement that is true or false" },
  { format: "gap", label: "Fill the gap", hint: "Typed words, or picked from a list, in a sentence" },
  { format: "matching", label: "Matching", hint: "Pair each item with its match" },
  { format: "order", label: "Put in order", hint: "Arrange steps in the right order" },
] as const;
export type Format = (typeof FORMATS)[number]["format"];
export const formatLabel = (f: Format) => FORMATS.find((x) => x.format === f)?.label ?? f;

/** Formats arriving in later phases, shown so authors know they are coming. */
export const LATER_FORMATS = [
  "Short answer",
  "Number",
  "Dropdown in text",
  "Picture choice",
  "Sort into groups",
  "Rating scale",
  "Picture hotspot",
  "Written answer",
  "File upload",
  "Audio or video answer",
];

const id = z.string().regex(/^[a-z0-9-]{1,40}$/, "Invalid id.");
const text = (max: number) => z.string().max(max);
const imageKey = z.string().regex(/^(course\/[0-9a-f-]{36}\.(png|jpg|webp))?$/, "Invalid image.");
const option = z.object({ id, text: text(1_000), correct: z.boolean(), feedback: text(1_000) });

/** The part every format shares. */
const common = {
  text: text(5_000),
  imageKey,
  imageAlt: text(300),
  topic: text(120),
  outcome: text(300),
  points: z.number().min(0.5).max(100),
  feedbackRight: text(2_000),
  feedbackWrong: text(2_000),
  shuffle: z.boolean(),
};
const scoring = z.enum(["all", "partial"]);

export const questionSchema = z.discriminatedUnion("format", [
  z.object({ ...common, format: z.literal("single"), options: z.array(option).max(10) }),
  z.object({ ...common, format: z.literal("multiple"), options: z.array(option).max(12), scoring }),
  z.object({ ...common, format: z.literal("truefalse"), answer: z.boolean() }),
  z.object({
    ...common,
    format: z.literal("gap"),
    /** The sentence, with ___ (three underscores) where each gap goes. */
    sentence: text(2_000),
    gaps: z
      .array(
        z.object({
          id,
          /** Accepted answers; the first is shown as the right answer. */
          accepted: z.array(text(200)).max(20),
          /** When set, learners pick from this list instead of typing. */
          choices: z.array(text(200)).max(20),
          caseSensitive: z.boolean(),
        }),
      )
      .max(10),
    scoring,
  }),
  z.object({
    ...common,
    format: z.literal("matching"),
    pairs: z.array(z.object({ id, left: text(500), right: text(500) })).max(12),
    scoring,
  }),
  z.object({
    ...common,
    format: z.literal("order"),
    /** In the right order. */
    steps: z.array(z.object({ id, text: text(500) })).max(12),
    scoring,
  }),
]);
export type Question = z.infer<typeof questionSchema>;
export type QuestionStatus = "draft" | "ready";

export const newPartId = () => crypto.randomUUID().slice(0, 12);

export function blankQuestion(format: Format): Question {
  const base = {
    text: "",
    imageKey: "",
    imageAlt: "",
    topic: "",
    outcome: "",
    points: 1,
    feedbackRight: "",
    feedbackWrong: "",
    shuffle: true,
  };
  const opt = (correct = false) => ({ id: newPartId(), text: "", correct, feedback: "" });
  switch (format) {
    case "single":
      // Three answers to start: one right and two believable wrong ones (decision 0074); a fourth can be added.
      return { ...base, format, options: [opt(true), opt(), opt()] };
    case "multiple":
      return { ...base, format, options: [opt(true), opt(true), opt(), opt()], scoring: "all" };
    case "truefalse":
      return { ...base, format, answer: true, shuffle: false };
    case "gap":
      return {
        ...base,
        format,
        sentence: "",
        gaps: [{ id: newPartId(), accepted: [""], choices: [], caseSensitive: false }],
        scoring: "all",
        shuffle: false,
      };
    case "matching":
      return {
        ...base,
        format,
        pairs: [1, 2, 3].map(() => ({ id: newPartId(), left: "", right: "" })),
        scoring: "partial",
      };
    case "order":
      return { ...base, format, steps: [1, 2, 3].map(() => ({ id: newPartId(), text: "" })), scoring: "all" };
  }
}

export const GAP = "___";
export const gapCount = (sentence: string) => sentence.split(GAP).length - 1;

/**
 * A question with no words at all: no question written (no sentence, for gaps). Never saved from the course builder,
 * and named by the readiness checks wherever a test uses one.
 */
export const questionIsBlank = (q: { format?: unknown; text?: unknown; sentence?: unknown }) => {
  const words = q.format === "gap" ? q.sentence : q.text;
  return typeof words !== "string" || !words.trim();
};

/** Said when a question with no words is saved from the course builder. */
export const BLANK_QUESTION = "Write the question before saving it: a question with no words can't be kept.";

/** What stops a question being ready, in plain words. Empty when it can be used. */
export function questionProblems(q: Question): string[] {
  const p: string[] = [];
  if (!q.text.trim() && q.format !== "gap") p.push("Write the question.");
  if (q.imageKey && !q.imageAlt.trim()) p.push("Describe the image for people who cannot see it.");
  if (q.format === "single" || q.format === "multiple") {
    const filled = q.options.filter((o) => o.text.trim());
    if (filled.length < 2) p.push("Give at least two answers to choose from.");
    if (filled.length !== q.options.length) p.push("Fill in or remove the empty answers.");
    const right = q.options.filter((o) => o.correct).length;
    if (q.format === "single" && right !== 1) p.push("Mark exactly one answer as right.");
    if (q.format === "multiple" && right < 1) p.push("Mark at least one answer as right.");
    const texts = filled.map((o) => o.text.trim().toLowerCase());
    if (new Set(texts).size !== texts.length) p.push("Two answers say the same thing.");
  }
  if (q.format === "gap") {
    if (!q.sentence.trim()) p.push("Write the sentence, with ___ where each gap goes.");
    const n = gapCount(q.sentence);
    if (n === 0 && q.sentence.trim())
      p.push("Put ___ (three underscores) in the sentence where each gap goes.");
    if (n !== q.gaps.length)
      p.push(
        `The sentence has ${n} gap${n === 1 ? "" : "s"} but ${q.gaps.length} answer${q.gaps.length === 1 ? " is" : "s are"} set.`,
      );
    q.gaps.forEach((g, i) => {
      if (!g.accepted.some((a) => a.trim())) p.push(`Give the right answer for gap ${i + 1}.`);
      if (g.choices.length && !g.accepted.some((a) => g.choices.includes(a)))
        p.push(`The list for gap ${i + 1} must include its right answer.`);
    });
  }
  if (q.format === "matching") {
    if (q.pairs.length < 2) p.push("Give at least two pairs.");
    if (q.pairs.some((x) => !x.left.trim() || !x.right.trim()))
      p.push("Fill in both sides of every pair, or remove it.");
    const rights = q.pairs.map((x) => x.right.trim().toLowerCase());
    if (new Set(rights).size !== rights.length) p.push("Two pairs have the same match.");
  }
  if (q.format === "order") {
    if (q.steps.length < 2) p.push("Give at least two steps.");
    if (q.steps.some((s) => !s.text.trim())) p.push("Fill in every step, or remove it.");
  }
  return p;
}

// ---- Answering and marking ----

export type Response =
  | { format: "single"; optionId: string }
  | { format: "multiple"; optionIds: string[] }
  | { format: "truefalse"; answer: boolean }
  | { format: "gap"; answers: string[] }
  | { format: "matching"; matches: Record<string, string> }
  | { format: "order"; stepIds: string[] };

export interface Marked {
  correct: boolean;
  /** Points earned, out of the question's points. */
  score: number;
  /** For each part (option, gap, pair or step), whether it was right. */
  parts: Record<string, boolean>;
}

const norm = (s: string, caseSensitive: boolean) => {
  const t = s.trim().replace(/\s+/g, " ");
  return caseSensitive ? t : t.toLowerCase();
};

/** Marks a response. A response in the wrong shape scores nothing. */
export function mark(q: Question, r: Response | null): Marked {
  const none: Marked = { correct: false, score: 0, parts: {} };
  if (!r || r.format !== q.format) return none;
  const result = (parts: Record<string, boolean>, scoring: "all" | "partial" = "all"): Marked => {
    const values = Object.values(parts);
    const right = values.filter(Boolean).length;
    const correct = values.length > 0 && right === values.length;
    const score = correct
      ? q.points
      : scoring === "partial" && values.length
        ? (q.points * right) / values.length
        : 0;
    return { correct, score: Math.round(score * 100) / 100, parts };
  };
  switch (q.format) {
    case "single": {
      const rr = r as Extract<Response, { format: "single" }>;
      const chosen = q.options.find((o) => o.id === rr.optionId);
      return result({ [rr.optionId]: chosen?.correct === true });
    }
    case "multiple": {
      const rr = r as Extract<Response, { format: "multiple" }>;
      const picked = new Set(rr.optionIds);
      const parts: Record<string, boolean> = {};
      for (const o of q.options) parts[o.id] = picked.has(o.id) === o.correct;
      return result(parts, q.scoring);
    }
    case "truefalse": {
      const rr = r as Extract<Response, { format: "truefalse" }>;
      return result({ answer: rr.answer === q.answer });
    }
    case "gap": {
      const rr = r as Extract<Response, { format: "gap" }>;
      const parts: Record<string, boolean> = {};
      q.gaps.forEach((g, i) => {
        const given = norm(rr.answers[i] ?? "", g.caseSensitive);
        parts[g.id] = given !== "" && g.accepted.some((a) => norm(a, g.caseSensitive) === given);
      });
      return result(parts, q.scoring);
    }
    case "matching": {
      const rr = r as Extract<Response, { format: "matching" }>;
      const parts: Record<string, boolean> = {};
      for (const p of q.pairs) parts[p.id] = rr.matches[p.id] === p.id;
      return result(parts, q.scoring);
    }
    case "order": {
      const rr = r as Extract<Response, { format: "order" }>;
      const parts: Record<string, boolean> = {};
      q.steps.forEach((s, i) => {
        parts[s.id] = rr.stepIds[i] === s.id;
      });
      if (rr.stepIds.length !== q.steps.length) return none;
      return result(parts, q.scoring);
    }
  }
}

/** The right answer in plain words, shown after a wrong answer. */
export function rightAnswer(q: Question): string {
  switch (q.format) {
    case "single":
    case "multiple":
      return q.options
        .filter((o) => o.correct)
        .map((o) => o.text)
        .join("; ");
    case "truefalse":
      return q.answer ? "True" : "False";
    case "gap": {
      let i = 0;
      return q.sentence
        .split(GAP)
        .reduce((acc, part, n) => (n === 0 ? part : `${acc}${q.gaps[i++]?.accepted[0] ?? ""}${part}`), "");
    }
    case "matching":
      return q.pairs.map((p) => `${p.left}: ${p.right}`).join("; ");
    case "order":
      return q.steps.map((s, i) => `${i + 1}. ${s.text}`).join(" ");
  }
}

/**
 * A short line describing a question, for lists (the bank, an import's check): its words as a learner reads them, the
 * marks of course text taken off and every other character kept, so "pre-use" stays "pre-use".
 */
export function questionSummary(q: Question): string {
  const t = (q.format === "gap" ? q.sentence.replaceAll(GAP, "…") : q.text)
    .split("\n")
    .map((line) => plainInline(parseInline(line.trim())))
    .filter(Boolean)
    .join(" ")
    .trim();
  return t.length > 140 ? `${t.slice(0, 137)}…` : t || "(no text yet)";
}

/** Shuffles a copy of a list (Fisher and Yates). */
export function shuffled<T>(list: readonly T[], random: () => number = Math.random): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j] as T, a[i] as T];
  }
  return a;
}

// ---- Importing from a spreadsheet (one template per format) ----

export const MAX_IMPORT_ROWS = 1_000;

const MAX_PARTS = { single: 6, multiple: 8, gap: 4, matching: 8, order: 8 } as const;

const COMMON_COLUMNS = [
  "Question",
  "Topic",
  "Learning outcome",
  "Points",
  "Status",
  "Feedback if right",
  "Feedback if wrong",
];

/** The columns of each format's template, in order. */
export function importColumns(format: Format): string[] {
  const n = (label: string, count: number) =>
    Array.from({ length: count }, (_, i) => label.replace("#", String(i + 1)));
  switch (format) {
    case "single":
      return [...COMMON_COLUMNS, ...n("Answer #", MAX_PARTS.single), "Right answer"];
    case "multiple":
      return [...COMMON_COLUMNS, ...n("Answer #", MAX_PARTS.multiple), "Right answers", "Scoring"];
    case "truefalse":
      return [...COMMON_COLUMNS, "Answer"];
    case "gap":
      return [
        ...COMMON_COLUMNS,
        "Sentence",
        ...n("Gap # answers", MAX_PARTS.gap),
        ...n("Gap # list", MAX_PARTS.gap),
        "Scoring",
      ];
    case "matching":
      return [
        ...COMMON_COLUMNS,
        ...Array.from({ length: MAX_PARTS.matching }, (_, i) => [`Item ${i + 1}`, `Match ${i + 1}`]).flat(),
        "Scoring",
      ];
    case "order":
      return [...COMMON_COLUMNS, ...n("Step #", MAX_PARTS.order), "Scoring"];
  }
}

/** An example row for each template, so the layout is obvious. */
export function importExample(format: Format): string[] {
  const common = [
    "",
    "Customer calls",
    "Confirm a caller's identity",
    "1",
    "ready",
    "Well done.",
    "Look again at the guidance on checking callers.",
  ];
  const cols = importColumns(format);
  const row = new Array(cols.length).fill("");
  const set = (col: string, v: string) => {
    row[cols.indexOf(col)] = v;
  };
  common.forEach((v, i) => {
    row[i] = v;
  });
  switch (format) {
    case "single":
      set("Question", "How many security questions should a caller answer?");
      set("Answer 1", "One");
      set("Answer 2", "Two");
      set("Answer 3", "None");
      set("Right answer", "2");
      break;
    case "multiple":
      set("Question", "Which of these should you check before discussing an account?");
      set("Answer 1", "The name");
      set("Answer 2", "The date of birth");
      set("Answer 3", "The weather");
      set("Right answers", "1, 2");
      set("Scoring", "all");
      break;
    case "truefalse":
      set("Question", "You can discuss an account before checking who is calling.");
      set("Answer", "False");
      break;
    case "gap":
      set("Question", "Complete the sentence.");
      set("Sentence", "A caller should answer ___ security questions.");
      set("Gap 1 answers", "2 | two");
      set("Scoring", "all");
      break;
    case "matching":
      set("Question", "Match each item to its use.");
      set("Item 1", "Complaint");
      set("Match 1", "Log it and reply within two days");
      set("Item 2", "Change of address");
      set("Match 2", "Check identity, then update the record");
      set("Scoring", "partial");
      break;
    case "order":
      set("Question", "Put these steps in order.");
      set("Step 1", "Greet the caller");
      set("Step 2", "Check who they are");
      set("Step 3", "Deal with the request");
      set("Scoring", "all");
      break;
  }
  return row;
}

export type ImportedRow =
  | { ok: true; question: Question; status: QuestionStatus }
  | { ok: false; problems: string[] };

/** Turns one spreadsheet row (keyed by column heading) into a question, or says what is wrong with it. */
export function rowToQuestion(format: Format, row: Record<string, string>): ImportedRow {
  const get = (col: string) => (row[col] ?? "").trim();
  const problems: string[] = [];
  const list = (v: string) =>
    v
      .split("|")
      .map((s) => s.trim())
      .filter(Boolean);
  const q = blankQuestion(format) as Question;
  q.text = get("Question");
  q.topic = get("Topic");
  q.outcome = get("Learning outcome");
  q.feedbackRight = get("Feedback if right");
  q.feedbackWrong = get("Feedback if wrong");
  const points = get("Points") === "" ? 1 : Number(get("Points"));
  if (!Number.isFinite(points) || points < 0.5 || points > 100)
    problems.push("Points must be a number from 0.5 to 100.");
  else q.points = points;
  const statusText = get("Status").toLowerCase() || "ready";
  if (statusText !== "ready" && statusText !== "draft") problems.push('Status must be "ready" or "draft".');
  const scoringText = get("Scoring").toLowerCase();
  const scoringValue =
    scoringText === "" ? undefined : scoringText === "all" || scoringText === "partial" ? scoringText : null;
  if (scoringValue === null) problems.push('Scoring must be "all" or "partial".');
  if ("scoring" in q && scoringValue) q.scoring = scoringValue;

  const answers = (count: number) =>
    Array.from({ length: count }, (_, i) => get(`Answer ${i + 1}`))
      .map((t, i) => ({ t, n: i + 1 }))
      .filter((x) => x.t);
  const numbers = (v: string) =>
    v
      .split(/[,;\s]+/)
      .filter(Boolean)
      .map(Number);
  if (q.format === "single" || q.format === "multiple") {
    const given = answers(MAX_PARTS[q.format]);
    const rightCol = q.format === "single" ? "Right answer" : "Right answers";
    const right = numbers(get(rightCol));
    if (right.some((n) => !given.some((g) => g.n === n)))
      problems.push(`"${rightCol}" must give the number of an answer that is filled in (for example 2).`);
    q.options = given.map((g) => ({
      id: newPartId(),
      text: g.t,
      correct: right.includes(g.n),
      feedback: "",
    }));
  }
  if (q.format === "truefalse") {
    const a = get("Answer").toLowerCase();
    if (a !== "true" && a !== "false") problems.push('Answer must be "True" or "False".');
    q.answer = a === "true";
  }
  if (q.format === "gap") {
    q.sentence = get("Sentence");
    if (!q.text) q.text = "Complete the sentence.";
    q.gaps = [];
    for (let i = 1; i <= MAX_PARTS.gap; i++) {
      const accepted = list(get(`Gap ${i} answers`));
      const choices = list(get(`Gap ${i} list`));
      if (accepted.length || choices.length)
        q.gaps.push({ id: newPartId(), accepted, choices, caseSensitive: false });
    }
  }
  if (q.format === "matching") {
    q.pairs = [];
    for (let i = 1; i <= MAX_PARTS.matching; i++) {
      const left = get(`Item ${i}`);
      const right = get(`Match ${i}`);
      if (left || right) q.pairs.push({ id: newPartId(), left, right });
    }
  }
  if (q.format === "order") {
    q.steps = [];
    for (let i = 1; i <= MAX_PARTS.order; i++) {
      const t = get(`Step ${i}`);
      if (t) q.steps.push({ id: newPartId(), text: t });
    }
  }
  const parsed = questionSchema.safeParse(q);
  if (!parsed.success) problems.push("Some of this row is too long.");
  problems.push(...questionProblems(q));
  if (problems.length) return { ok: false, problems: [...new Set(problems)] };
  return { ok: true, question: parsed.success ? parsed.data : q, status: statusText as QuestionStatus };
}
