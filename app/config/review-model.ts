import * as z from "zod";
import type { Block, Course, Item } from "./course-model";
import { plainMarkup } from "./markup";

const pct = z.number().min(0).max(100);
/** A box on a picture, in percentages of its width and height from its top left corner: inside it, and big enough to see. */
export const areaSchema = z
  .object({ x: pct, y: pct, w: pct, h: pct })
  .refine(
    (a) => a.w >= 2 && a.h >= 2 && a.x + a.w <= 100.5 && a.y + a.h <= 100.5,
    "Draw the box on the picture.",
  );
export type Area = z.infer<typeof areaSchema>;

/** The lines of the course's brief that can each take a comment on the Overview, by key, with their names. */
export const BRIEF_LINES = [
  { field: "audience", label: "Audience" },
  { field: "prerequisites", label: "What they should already know" },
  { field: "why", label: "What this course is for" },
  { field: "length", label: "Level and length" },
  { field: "test", label: "Exam" },
] as const;
export type BriefField = (typeof BRIEF_LINES)[number]["field"];
const BRIEF_FIELDS = BRIEF_LINES.map((b) => b.field) as [BriefField, ...BriefField[]];

/** A moment of a video in minutes and seconds: 75 is "1:15". */
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** Where a review comment is pinned (docs/features/course-reviews.md). */
export const anchorSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("details") }),
  z.object({ kind: z.literal("rules") }),
  z.object({
    kind: z.literal("item"),
    itemId: z.string().max(40),
    blockId: z.string().max(40).default(""),
    quote: z.string().max(500).default(""),
    // Added with the reviewer's tools (decision 0057); left out of comments made before them.
    /** A box drawn on a picture. */
    area: areaSchema.optional(),
    /** A moment of a video, in whole seconds from its start. */
    time: z.number().int().min(0).max(86_400).optional(),
  }),
  z.object({ kind: z.literal("settings"), itemId: z.string().max(40) }),
  // Added with the reviewer's tools (decision 0057): a line of the brief, an outcome, a source the round was built from.
  z.object({ kind: z.literal("brief"), field: z.enum(BRIEF_FIELDS) }),
  z.object({ kind: z.literal("outcome"), index: z.number().int().min(0).max(29) }),
  z.object({ kind: z.literal("source"), sourceId: z.uuid(), title: z.string().max(200).default("") }),
  z.object({
    kind: z.literal("screen"),
    itemId: z.string().max(40),
    location: z.string().max(1000),
    label: z.string().max(200).default(""),
  }),
]);
export type Anchor = z.infer<typeof anchorSchema>;

/**
 * The exact spot of a comment on an item, for showing it where the item is edited (decision 0093): its block, the
 * box drawn on a picture and the words quoted. A comment on anything else has none.
 */
export function anchorSpot(a: Anchor): { blockId: string; area: Area | null; quote: string } {
  return a.kind === "item"
    ? { blockId: a.blockId, area: a.area ?? null, quote: a.quote }
    : { blockId: "", area: null, quote: "" };
}

export const SOURCE_USES = [
  { use: "brief", label: "Brief" },
  { use: "lms", label: "For LMS pages" },
  { use: "package", label: "For the package" },
  { use: "background", label: "Background" },
] as const;
export type SourceUse = (typeof SOURCE_USES)[number]["use"];
export const sourceUseLabel = (u: string) => SOURCE_USES.find((x) => x.use === u)?.label ?? u;

/** The first few words of some text, to name the block it is in: "Fix every ridge tile with…". */
function opening(text: string, words = 6): string {
  const all = plainMarkup(text)
    .replace(/[*_#>`]/g, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  // Cut short, the words end with the ellipsis rather than a full stop or comma before it.
  return all.length > words
    ? `${all
        .slice(0, words)
        .join(" ")
        .replace(/[.,;:]+$/, "")}…`
    : all.join(" ");
}

/**
 * A block of a page in plain words, so a comment says which one it is on: "the text beginning “Fix every ridge
 * tile…”", "the picture “Ridge tile with a clip”".
 */
export function blockName(b: Block): string {
  const named = (what: string, words: string) => (words ? `${what} “${words}”` : what);
  switch (b.type) {
    case "heading":
      return named("the heading", plainMarkup(b.text).trim());
    case "text":
      return named("the text beginning", opening(b.text));
    case "callout":
      return named("the note", opening(b.title?.trim() || b.text));
    case "image":
      return named("the picture", opening(b.alt || b.caption, 8));
    case "video":
      return named("the video", opening(b.caption || b.fileName, 8));
    case "document":
      return named("the document", opening(b.caption || b.fileName, 8));
    case "table":
      return named("the table", opening(b.caption || b.rows[0]?.join(" ") || "", 8));
    case "steps":
      return named("the steps beginning", opening(b.steps[0]?.title || b.steps[0]?.text || ""));
    case "example":
      return named("the example", opening(b.title));
    case "question":
      return named("the question", opening(b.text, 8));
    case "addon":
      return `the ${b.label || "add-on block"}`;
  }
}

/** Each kind of item in words, one and many, for what teaches an outcome. */
const KIND_NAMES: Record<Item["kind"], [string, string]> = {
  page: ["page", "pages"],
  video: ["video", "videos"],
  document: ["document", "documents"],
  scorm: ["course package", "course packages"],
  check: ["knowledge check", "knowledge checks"],
  exam: ["exam", "exams"],
  scenario: ["scenario", "scenarios"],
  example: ["worked example", "worked examples"],
  slides: ["slide deck", "slide decks"],
  audio: ["recording", "recordings"],
  evidence: ["evidence task", "evidence tasks"],
  live: ["live session", "live sessions"],
  form: ["feedback form", "feedback forms"],
};

/** What teaches an outcome, by kind and in words: "2 pages and a video". */
/**
 * How the course covers one outcome, as the outcome map counts it: taught on pages and other items, practised on
 * knowledge checks, tested on exams. "Taught on 2 pages · practised on 1 knowledge check".
 */
export function coverWords(items: readonly Item[]): string {
  const teach = items.filter((it) => it.kind !== "check" && it.kind !== "exam");
  const practice = items.filter((it) => it.kind === "check");
  const exam = items.filter((it) => it.kind === "exam");
  return [
    teach.length ? `Taught on ${taughtOn(teach)}` : "No page says it teaches this yet",
    practice.length ? `practised on ${taughtOn(practice)}` : "",
    exam.length ? `tested on ${taughtOn(exam)}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

export function taughtOn(items: readonly Item[]): string {
  const counts = new Map<Item["kind"], number>();
  for (const it of items) counts.set(it.kind, (counts.get(it.kind) ?? 0) + 1);
  const parts = [...counts].map(([kind, n]) => {
    const [one, many] = KIND_NAMES[kind];
    if (n > 1) return `${n} ${many}`;
    return counts.size > 1 ? `${/^[aeiou]/.test(one) ? "an" : "a"} ${one}` : `1 ${one}`;
  });
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : (parts[0] ?? "");
}

/** Where an anchor is, in plain words. */
export function anchorLabel(a: Anchor, course: Course): string {
  const items = course.modules.flatMap((m) => m.items);
  const item = "itemId" in a ? items.find((i) => i.id === a.itemId) : undefined;
  switch (a.kind) {
    case "details":
      return "Course home";
    case "rules":
      return "Settings";
    case "settings":
      return `Settings: ${item?.title ?? "an item"}`;
    case "item": {
      const block =
        a.blockId && item?.kind === "page" ? item.blocks.find((b) => b.id === a.blockId) : undefined;
      return `Page: ${item?.title ?? "an item"}${block ? `, ${blockName(block)}` : ""}${a.time !== undefined ? `, at ${clock(a.time)}` : a.area ? ", an area of the picture" : ""}`;
    }
    case "brief":
      // Each line under the heading the reviewer finds it by (decision 0096).
      return `${a.field === "test" ? "Settings" : a.field === "why" ? "Learning outcomes" : "Course home"}: ${BRIEF_LINES.find((b) => b.field === a.field)?.label ?? "a line"}`;
    case "outcome":
      return `Outcome ${a.index + 1}${course.details.outcomes[a.index] ? `: ${course.details.outcomes[a.index]}` : ""}`;
    case "source":
      return `Source: ${a.title || "a source"}`;
    case "screen":
      return `Package${item ? ` "${item.title}"` : ""}, ${a.label || (a.location ? `at ${a.location}` : "first screen")}`;
  }
}

const firstUp = (s: string) => (s ? `${s[0]?.toUpperCase()}${s.slice(1)}` : s);

/**
 * Where on its page a comment is, for its card beside that page: the block it is on, and the moment of a video or
 * the area of a picture. Empty for a comment on a page as a whole.
 */
export function placeOnPage(a: Anchor, course: Course): string {
  if (a.kind === "screen") return a.location ? `At "${a.location}"` : "At the start";
  // A page's settings are named as such, on its card and in the decision's list, as every other place is.
  if (a.kind === "settings") return "The page's settings";
  if (a.kind !== "item") return "";
  const item = course.modules.flatMap((m) => m.items).find((i) => i.id === a.itemId);
  const block = a.blockId && item?.kind === "page" ? item.blocks.find((b) => b.id === a.blockId) : undefined;
  const on = block ? firstUp(blockName(block)) : "";
  if (a.time !== undefined) return on ? `${on}, at ${clock(a.time)}` : `At ${clock(a.time)} in the video`;
  // One wording for an area of a picture everywhere: the box, the card and the report.
  if (a.area) return on ? `${on}, an area of the picture` : "An area of the picture";
  return on;
}

/** The words a whole-block suggestion replaces, as the block has them in the course given (empty if it has none). */
export function wordsOfBlock(a: Anchor, course: Course): string {
  if (a.kind !== "item" || !a.blockId) return "";
  const item = course.modules.flatMap((m) => m.items).find((i) => i.id === a.itemId);
  const block = item?.kind === "page" ? item.blocks.find((b) => b.id === a.blockId) : undefined;
  return block ? blockWording(block) : "";
}

/**
 * What changed between two rounds: the ids of items and page blocks that are new or different, and whether
 * the details or rules changed. Used to show only what changed since the previous round.
 */
export function changedParts(
  before: Course | null,
  after: Course,
): { ids: Set<string>; details: boolean; rules: boolean } {
  const ids = new Set<string>();
  if (!before) return { ids, details: false, rules: false };
  const old = new Map(before.modules.flatMap((m) => m.items).map((i) => [i.id, i]));
  for (const it of after.modules.flatMap((m) => m.items)) {
    const prev = old.get(it.id);
    if (!prev) {
      ids.add(it.id);
      continue;
    }
    if (it.kind === "page" && prev.kind === "page") {
      const blocks = new Map(prev.blocks.map((b) => [b.id, JSON.stringify(b)]));
      for (const b of it.blocks) if (blocks.get(b.id) !== JSON.stringify(b)) ids.add(b.id);
      const { blocks: _a, ...restNow } = it;
      const { blocks: _b, ...restThen } = prev;
      if (JSON.stringify(restNow) !== JSON.stringify(restThen) || prev.blocks.length !== it.blocks.length)
        ids.add(it.id);
    } else if (JSON.stringify(it) !== JSON.stringify(prev)) ids.add(it.id);
  }
  return {
    ids,
    details: JSON.stringify(before.details) !== JSON.stringify(after.details),
    rules:
      JSON.stringify(before.rules) !== JSON.stringify(after.rules) ||
      JSON.stringify(before.access) !== JSON.stringify(after.access),
  };
}

// ---- The reviewer's tools (decision 0057) ----

/** One-tap labels for a comment, and those for a question (a quick question, a check or an exam). */
export const COMMENT_LABELS = ["Wrong fact", "Unclear", "Typo", "Out of date", "Missing"] as const;
export const QUESTION_LABELS = ["Wrong answer", "Ambiguous", "Too easy", "Not taught"] as const;
export const isLabel = (s: string) =>
  s === "" ||
  (COMMENT_LABELS as readonly string[]).includes(s) ||
  (QUESTION_LABELS as readonly string[]).includes(s);

/** How much a comment asks for: must fix, or a suggestion the author may take or leave. */
export type Severity = "must" | "suggestion";
export const severityLabel = (s: string) => (s === "must" ? "Must fix" : "Suggestion");

/** The most a comment can carry, and the largest file of each kind (the request as a whole stays under 26 MB). */
export const ATTACH = {
  perComment: 5,
  fileBytes: 20 * 1024 * 1024,
  pictureBytes: 10 * 1024 * 1024,
  recordingBytes: 10 * 1024 * 1024,
  requestBytes: 26 * 1024 * 1024,
  /** The longest spoken comment the browser records, in seconds. */
  recordingSeconds: 300,
  /** The most references one reviewer adds to a round. */
  references: 20,
  /** The most letters a picture's description keeps (its text alternative). */
  descriptionLetters: 250,
} as const;

/** A link a reviewer adds: an http or https address only, with what it is (its site's name when not given). */
export function cleanLink(url: string, name = ""): { url: string; name: string } | null {
  const raw = url.trim();
  if (!raw || raw.length > 2_000 || /\s/.test(raw)) return null;
  let u: URL;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (!u.hostname.includes(".") && u.hostname !== "localhost") return null;
  return { url: u.toString(), name: name.trim().slice(0, 200) || u.hostname };
}

/** The words of a block a reviewer can suggest new wording for, each with how to put new words in its place. */
type Wording = { text: string; put: (text: string) => Block };

function wordingsOf(b: Block): Wording[] {
  switch (b.type) {
    case "heading":
    case "text":
      return [{ text: b.text, put: (text) => ({ ...b, text }) }];
    case "callout":
      return [
        { text: b.text, put: (text) => ({ ...b, text }) },
        ...(b.title ? [{ text: b.title, put: (title: string) => ({ ...b, title }) }] : []),
      ];
    case "steps":
      return b.steps.flatMap((s, i) => [
        {
          text: s.title,
          put: (title: string) => ({ ...b, steps: b.steps.map((x, j) => (j === i ? { ...x, title } : x)) }),
        },
        {
          text: s.text,
          put: (text: string) => ({ ...b, steps: b.steps.map((x, j) => (j === i ? { ...x, text } : x)) }),
        },
      ]);
    default:
      return [];
  }
}

/** Whether a block's words can take a suggested edit: headings, text, callouts and steps. */
export const canSuggest = (b: Block) => wordingsOf(b).length > 0;

/** A block's own words as its author wrote them, for a suggestion on the whole block; empty when it has none. */
export const blockWording = (b: Block) =>
  b.type === "heading" || b.type === "text" || b.type === "callout" ? b.text : "";

/**
 * Puts a suggested wording into the course: in place of the quoted words, which must appear exactly once in the
 * block, or in place of the block's whole text when nothing was quoted. Returns the changed course, or why not.
 */
export function applySuggestion(
  course: Course,
  anchor: Anchor,
  suggestion: string,
): { ok: true; course: Course } | { ok: false; message: string } {
  if (anchor.kind !== "item" || !anchor.blockId)
    return { ok: false, message: "This suggestion is not on a block." };
  const page = course.modules.flatMap((m) => m.items).find((i) => i.id === anchor.itemId);
  const block = page?.kind === "page" ? page.blocks.find((b) => b.id === anchor.blockId) : undefined;
  if (page?.kind !== "page" || !block)
    return { ok: false, message: "The block this suggestion is on is no longer in the course." };
  const quote = anchor.quote.trim();
  let changed: Block;
  if (!quote) {
    if (block.type !== "heading" && block.type !== "text" && block.type !== "callout")
      return { ok: false, message: "Change this block in the course builder." };
    changed = { ...block, text: suggestion };
  } else {
    const hits = wordingsOf(block).flatMap((w) => {
      const at = w.text.indexOf(quote);
      if (at < 0) return [];
      return [{ w, at, again: w.text.indexOf(quote, at + 1) >= 0 }];
    });
    const hit = hits[0];
    if (!hit)
      return {
        ok: false,
        message: "Those words are no longer in the block. Change it in the course builder.",
      };
    if (hits.length > 1 || hit.again)
      return {
        ok: false,
        message: "Those words appear more than once in the block. Change it in the course builder.",
      };
    changed = hit.w.put(hit.w.text.slice(0, hit.at) + suggestion + hit.w.text.slice(hit.at + quote.length));
  }
  const next = structuredClone(course);
  for (const m of next.modules)
    for (const it of m.items)
      if (it.id === page.id && it.kind === "page")
        it.blocks = it.blocks.map((b) => (b.id === block.id ? changed : b));
  return { ok: true, course: next };
}

/**
 * The pages a reviewer has checked in a round: those they ticked in it, and from round 2 those they ticked in the
 * round before that have not changed since.
 */
export function checkedPages(
  now: readonly string[],
  before: readonly string[],
  changed: ReadonlySet<string>,
  course: Course,
): Set<string> {
  const out = new Set(now);
  const items = course.modules.flatMap((m) => m.items);
  for (const id of before) {
    const it = items.find((i) => i.id === id);
    if (!it) continue;
    const touched = changed.has(it.id) || (it.kind === "page" && it.blocks.some((b) => changed.has(b.id)));
    if (!touched) out.add(id);
  }
  return out;
}
