import type { Block, Course, Item } from "./course-model";
import { blockFilled, blockWords, isMediaBlock, newId } from "./course-model";
import { type BankFacts, itemMinutes, outcomeCover, pageWords, type StageCheck } from "./course-stages";
import { courseTime, timeWords } from "./course-view";
import { type MapBank, outcomeMap } from "./outcome-map";
import { coloursIn, colourVerdict } from "./text-colour";

/**
 * The coach (docs/features/course-builder.md, "The coach"): beside the readiness list, which holds a course back,
 * advice that never does. Every piece of advice is worked out from the course itself, says where it is and why,
 * and can be acted on or left.
 */

export type Advice = {
  id: string;
  title: string;
  text: string;
  /** The item it is about, to open it; null for the course as a whole. */
  itemId: string | null;
  /** Good news about the page that is open, not a thing to change. */
  good?: boolean;
};

type Page = Extract<Item, { kind: "page" }>;
const sentences = (text: string) =>
  text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.split(/\s+/).length > 2);
const wordCount = (s: string) => s.split(/\s+/).filter(Boolean).length;
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** A list in words: "a", "a and b", "a, b and c". */
const list = (words: readonly string[]) =>
  words.length <= 1 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
/** The most words a page should have before it is better as two (about five minutes' reading). */
export const LONG_PAGE_WORDS = 1_000;
/** Sentences longer than this, on average, are hard going. */
export const LONG_SENTENCE_WORDS = 25;

/** The words a page is read in: its key point, its text, headings and callouts. */
function pageText(p: Page): string {
  return [p.lead ?? "", ...p.blocks.map((b) => (isMediaBlock(b) ? "" : blockWords(b)))].join(" ");
}

function median(list: number[]): number {
  const s = [...list].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? (s[mid] ?? 0) : ((s[mid - 1] ?? 0) + (s[mid] ?? 0)) / 2;
}

/** Advice for the course, with good news about the open page (`openId`) when it has some. */
export function courseAdvice(
  doc: Course,
  checks: readonly StageCheck[],
  banks: readonly BankFacts[],
  openId?: string | null,
): Advice[] {
  const out: Advice[] = [];
  const items = doc.modules.flatMap((m) => m.items);
  const timed = items
    .map((it) => ({ it, m: itemMinutes(it) }))
    .filter((x): x is { it: Item; m: number } => x.m !== null);

  // One item much longer than the rest.
  if (timed.length >= 4) {
    const usual = median(timed.map((x) => x.m));
    for (const { it, m } of timed)
      if (m >= 6 && m >= usual * 2.5 && it.kind !== "exam")
        out.push({
          id: `long:${it.id}`,
          itemId: it.id,
          title: "One item is much longer than the rest",
          text: `“${it.title}” takes ${m} minutes. Most items take ${Math.round(usual)}. Consider splitting it into shorter items.`,
        });
  }

  // Outcomes: not taught, or taught but never tested.
  const cover = outcomeCover(doc, checks, banks);
  const hasTest = items.some((it) => it.kind === "exam" || it.kind === "check");
  for (const o of cover) {
    if (o.items === 0)
      out.push({
        id: `untaught:${o.index}`,
        itemId: null,
        title: "An outcome is not taught anywhere",
        text: `No item covers “${o.text}”. Select this outcome under “Covers” on the items that teach it, or remove the outcome in “Edit course home”.`,
      });
    else if (hasTest && o.questions === 0)
      out.push({
        id: `untested:${o.index}`,
        itemId: null,
        title: "An outcome is taught but never tested",
        text: `“${o.text}” is covered by ${count(o.items, "item")}but has no questions. Add a question for this outcome.`,
      });
  }

  // Pages.
  for (const it of items) {
    if (it.kind !== "page" || !it.blocks.some(blockFilled)) continue;
    const words = pageWords(it);
    if (words > LONG_PAGE_WORDS)
      out.push({
        id: `words:${it.id}`,
        itemId: it.id,
        title: "A page is long",
        text: `“${it.title}” has ${words.toLocaleString("en-GB")} words. Consider splitting it into two shorter pages.`,
      });
    const said = sentences(pageText(it));
    const average = said.length ? said.reduce((n, s) => n + wordCount(s), 0) / said.length : 0;
    if (said.length >= 3 && average > LONG_SENTENCE_WORDS)
      out.push({
        id: `sentences:${it.id}`,
        itemId: it.id,
        title: "Long sentences",
        text: `Sentences on “${it.title}” average ${Math.round(average)} words. Aim for fewer than 20.`,
      });
    if (!it.lead?.trim() && words >= 120)
      out.push({
        id: `lead:${it.id}`,
        itemId: it.id,
        title: "A page has no key point",
        text: `“${it.title}” has no key point. Add one or two sentences summarising the main message.`,
      });
    const plain = it.blocks.every((b) => b.type === "text" || b.type === "heading");
    if (plain && words >= 350)
      out.push({
        id: `plain:${it.id}`,
        itemId: it.id,
        title: "A page is all words",
        text: `“${it.title}” has ${words} words and no other content. Consider adding a picture, numbered steps or a quick question.`,
      });
  }

  // Picked text colours that are hard to read (decision 0091): used as picked, and listed here, one card for each
  // item, naming each colour and the look it is hard to read in.
  for (const it of items) {
    const hard = coloursIn(it).flatMap((c) => {
      const { where } = colourVerdict(c);
      return where ? [`${c} ${where}`] : [];
    });
    if (hard.length)
      out.push({
        id: `colour:${it.id}`,
        itemId: it.id,
        title: hard.length === 1 ? "A text colour is hard to read" : "Text colours are hard to read",
        text: `On “${it.title}”: ${list(hard)}. The six named colours under “Course colours” are readable on both.`,
      });
  }

  // The whole course against its target length: the course's one time, as learners are told it (decision 0083).
  const total = courseTime(doc) ?? 0;
  const target = doc.details.durationMinutes;
  if (target && total > 0 && Math.abs(total - target) > Math.max(10, target * 0.25))
    out.push({
      id: "length",
      itemId: null,
      title:
        total > target ? "The course is longer than its target" : "The course is shorter than its target",
      text: `Length: about ${timeWords(total)}. Target: ${timeWords(target)}.`,
    });

  // Good news about the page that is open.
  const open = items.find((it) => it.id === openId);
  if (open?.kind === "page" && open.blocks.some(blockFilled) && !out.some((a) => a.itemId === open.id)) {
    const minutes = itemMinutes(open);
    out.push({
      id: `good:${open.id}`,
      itemId: open.id,
      good: true,
      title: "This page reads well",
      text: `About ${minutes ?? 1} ${minutes === 1 ? "minute" : "minutes"}, short sentences, one idea. Nothing to change.`,
    });
  }
  return out;
}

/**
 * Checks' Worth doing (decision 0083): the outcome map's gaps, one card for each outcome and gap, then the coach's
 * advice. The coach's own lines about an outcome not taught or never tested say what the map's gaps already say, so
 * they are left out here, and each gap is listed once, with one Add for Claude.
 */
export function worthDoing<B extends BankFacts & MapBank>(
  doc: Course,
  checks: readonly StageCheck[],
  banks: readonly B[],
): Advice[] {
  const gaps = outcomeMap(doc, banks).rows.flatMap((r) =>
    r.gaps.map(
      (g): Advice => ({
        id: `gap-${r.index}-${g}`,
        title: `Outcome ${r.index + 1}: ${g.charAt(0).toUpperCase()}${g.slice(1)}`,
        text:
          g === "not tested"
            ? `Add exam questions written for “${r.text}”.`
            : g === "no practice"
              ? `Add practice questions on “${r.text}” to a knowledge check.`
              : `Select “${r.text}” under “Covers” on the items that teach it, or add an item.`,
        itemId: null,
      }),
    ),
  );
  const advice = courseAdvice(doc, checks, banks).filter(
    (a) => !a.good && !a.id.startsWith("untaught:") && !a.id.startsWith("untested:"),
  );
  return [...gaps, ...advice];
}

// ---- Guided: a page step by step, and layouts to start from ----

export type GuidedStep = {
  key: "title" | "lead" | "explain" | "show" | "describe" | "check";
  title: string;
  hint: string;
  done: boolean;
};

/** The steps of writing a page, each done or not, for Guided (docs/features/course-builder.md, "Guided and Full"). */
export function pageSteps(page: Page): GuidedStep[] {
  const media = page.blocks.filter(isMediaBlock);
  const placed = media.filter((b) => (b.type === "image" ? b.imageKey : b.fileKey));
  const described = placed.every((b) =>
    b.type === "image"
      ? b.alt.trim() !== ""
      : b.type === "video"
        ? b.captionsKey !== "" && b.transcript.trim() !== ""
        : true,
  );
  const named = placed.map((b) =>
    b.type === "image" ? "a picture" : b.type === "video" ? "a video" : "a document",
  );
  return [
    {
      key: "title",
      title: "Give the page a title",
      hint: "",
      done: page.title.trim() !== "" && !/^New page$/i.test(page.title.trim()),
    },
    {
      key: "lead",
      title: "Add the key point",
      hint: "One or two sentences",
      done: Boolean(page.lead?.trim()),
    },
    {
      key: "explain",
      title: "Explain it in plain words",
      hint: "",
      done: page.blocks.some(
        (b) => (b.type === "text" || b.type === "callout" || b.type === "steps") && blockFilled(b),
      ),
    },
    {
      key: "show",
      title: "Show it",
      hint: named.length
        ? `${[...new Set(named)].join(" and ").replace(/^a/, "A")} on the page`
        : "A picture, a video or a document",
      done: placed.length > 0,
    },
    {
      key: "describe",
      title: "Add alt text and captions",
      hint: "Pictures need alt text. Videos need captions and a transcript.",
      done: placed.length > 0 && described,
    },
    {
      key: "check",
      title: "Check they have understood",
      hint: "One quick question, which never counts",
      done: page.blocks.some((b) => b.type === "question" && blockFilled(b)),
    },
  ];
}

export const LAYOUTS = [
  { key: "explain", label: "Explain an idea", hint: "Words, a picture, then more words" },
  { key: "steps", label: "Show the steps", hint: "Words, numbered steps, then the key point" },
  { key: "watch", label: "Watch and check", hint: "A video, words, then a quick question" },
] as const;
export type LayoutKey = (typeof LAYOUTS)[number]["key"];

/** The blocks a page starts with in a layout: empty, ready to be written. */
export function layoutBlocks(layout: LayoutKey): Block[] {
  const text = (): Block => ({ id: newId(), type: "text", text: "" });
  const question = (): Block => ({
    id: newId(),
    type: "question",
    text: "",
    options: [
      { id: newId(), text: "", correct: true, feedback: "" },
      { id: newId(), text: "", correct: false, feedback: "" },
    ],
  });
  switch (layout) {
    case "explain":
      return [text(), { id: newId(), type: "image", imageKey: "", alt: "", caption: "" }, text()];
    case "steps":
      return [
        text(),
        { id: newId(), type: "steps", steps: [1, 2, 3].map(() => ({ id: newId(), title: "", text: "" })) },
        { id: newId(), type: "callout", tone: "key", text: "" },
      ];
    case "watch":
      return [
        {
          id: newId(),
          type: "video",
          fileKey: "",
          fileName: "",
          captionsKey: "",
          transcript: "",
          caption: "",
        },
        text(),
        question(),
      ];
  }
}
