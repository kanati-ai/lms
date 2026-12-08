import {
  type Block,
  blockSchema,
  blockWords,
  type Course,
  courseCoverSchema,
  courseIconSchema,
  courseSchema,
  cpdWords,
  type Item,
  type ItemKind,
  kindLabel,
  type Module,
  newId,
  newItem,
  newModule,
} from "./course-model";
import { FORMATS, newPartId, type Question, questionProblems, questionSchema } from "./questions";

/**
 * The course builder's hand-over to Claude (docs/features/course-builder-claude.md, decision 0019): the stages,
 * the limits, the sentence a person copies into Claude, and each kind of draft Claude may send. A draft is
 * checked here against the course model when it arrives and applied here, to the course as it then is, when the
 * person keeps it. Nothing in this file reads or writes anything.
 */

export const CLAUDE_STAGES = [
  { stage: "sources", label: "Sources" },
  { stage: "brief", label: "Brief" },
  { stage: "outline", label: "Outline" },
  { stage: "content", label: "Content" },
  { stage: "test", label: "Test" },
  { stage: "look", label: "Look" },
] as const;
export type ClaudeStage = (typeof CLAUDE_STAGES)[number]["stage"];
/** "build" is the one job that covers a whole course ("Build with Claude"). */
export type JobStage = ClaudeStage | "build";
export const isClaudeStage = (s: string): s is ClaudeStage => CLAUDE_STAGES.some((x) => x.stage === s);

export type JobStatus = "waiting" | "handed_over" | "collected" | "done" | "removed";
export const DRAFT_KINDS = [
  "brief",
  "card",
  "outline",
  "page",
  "block",
  "questions",
  "icon",
  "note",
] as const;
export type DraftKind = (typeof DRAFT_KINDS)[number];
export type DraftStatus = "waiting" | "kept" | "discarded";

export const CLAUDE_LIMITS = {
  /** Jobs one person may have open on one course. */
  openJobs: 50,
  /** Drafts one person may have waiting on one course. */
  waitingDrafts: 200,
  action: 200,
  where: 200,
  detail: 2_000,
  /** A note says only what to check: the same limit as every note from an AI (AI_NOTE_LIMIT, decision 0071). */
  note: 500,
  questionsPerDraft: 50,
  /** Characters of text in one page draft. */
  pageChars: 100_000,
  /** The largest a course may be after a draft is kept, the same as the editor's own save allows. */
  courseBytes: 2 * 1024 * 1024,
  /** A collected job stops counting as in progress after this many days. */
  jobActiveDays: 7,
  /** Characters in one section of a source's text, so a tool result stays under about 100,000. */
  sectionChars: 90_000,
  /** A source file larger than this is not read. */
  sourceBytes: 20 * 1024 * 1024,
  /** A PDF larger than this is not read: opening one takes many times its size in memory. */
  pdfBytes: 10 * 1024 * 1024,
  /** The most text kept from one source file. */
  sourceChars: 5_000_000,
} as const;

/** Which stage of the builder each kind of draft belongs to. */
export const DRAFT_STAGE: Record<Exclude<DraftKind, "note">, ClaudeStage> = {
  brief: "brief",
  card: "look",
  outline: "outline",
  page: "content",
  block: "content",
  questions: "test",
  icon: "look",
};

/** The sentence the person copies into their Claude app. */
export function requestSentence(courseTitle: string, siteName: string, kind: "jobs" | "build" = "jobs") {
  const title = courseTitle.trim() || "Untitled course";
  return kind === "build"
    ? `Build the course “${title}” in ${siteName}. Read its source documents, then ask me what people should be able to do afterwards and who it is for. Then draft the brief, the outline, the pages, the test and the icon, and send each one to the course builder for me to check.`
    : `Do my course requests for “${title}” in ${siteName}.`;
}

// ---- What each kind of draft holds once checked ----

const BRIEF_FIELDS = [
  "title",
  "shortName",
  "category",
  "shortDescription",
  "description",
  "audience",
  "outcomes",
  "why",
  "durationMinutes",
  "level",
  "cpdHours",
  "tags",
] as const;
const CARD_FIELDS = ["title", "shortName", "shortDescription", "audience", "category"] as const;
type BriefField = (typeof BRIEF_FIELDS)[number];
type Details = Course["details"];

export type BriefPayload = Partial<Pick<Details, BriefField>>;
export type CardPayload = Partial<Pick<Details, (typeof CARD_FIELDS)[number]>>;
export type OutlinePayload = {
  modules: {
    id: string;
    isNew: boolean;
    title: string;
    /** Null leaves an existing part's introduction as it is. */
    intro: string | null;
    items: { id: string; isNew: boolean; kind: ItemKind; title: string }[];
  }[];
};
/** A page from Claude. `lead` is the page's key point; null leaves it as it is (decision 0022). */
export type PagePayload = { title: string | null; lead?: string | null; blocks: Block[] };
export type BlockPayload = { place: "replace" | "after"; block: Block };
export type QuestionsPayload = { bankId: string; questions: Question[] };
export type IconPayload = { icon: Course["details"]["icon"]; cover?: Course["details"]["cover"] };
export type NotePayload = Record<string, never>;

export type Checked<T> =
  | { ok: true; payload: T; title: string; summary: string[] }
  | { ok: false; problems: string[] };

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const clip = (s: string, n = 80) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** A schema's complaints about one named thing, in plain words. */
function issues(what: string, error: { issues: readonly { path: PropertyKey[]; message: string }[] }) {
  return error.issues
    .slice(0, 5)
    .map((i) => `${what}${i.path.length ? ` (${i.path.join(".")})` : ""}: ${i.message}`);
}

const FIELD_NAMES: Record<BriefField, string> = {
  title: "The title",
  shortName: "The short name",
  category: "The category",
  shortDescription: "The one-line summary (shortDescription)",
  description: "The description",
  audience: "Who it's for (audience)",
  outcomes: "The outcomes",
  why: "What this course is for (why)",
  durationMinutes: "The length in minutes (durationMinutes)",
  level: "The level",
  cpdHours: "CPD hours (cpdHours)",
  tags: "The tags",
};

function checkDetails<F extends BriefField>(
  input: unknown,
  fields: readonly F[],
  what: string,
): Checked<Partial<Pick<Details, F>>> {
  if (!isObject(input)) return { ok: false, problems: [`Send ${what} as an object of fields.`] };
  const problems: string[] = [];
  const payload: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (!(fields as readonly string[]).includes(key)) {
      problems.push(`There is no field called "${key}" in ${what}. Its fields are: ${fields.join(", ")}.`);
      continue;
    }
    const field = key as F;
    const parsed = courseSchema.shape.details.shape[field].safeParse(
      typeof value === "string" ? value.trim() : value,
    );
    if (!parsed.success) problems.push(...issues(FIELD_NAMES[field], parsed.error));
    else payload[field] = parsed.data;
  }
  if (payload.title === "") problems.push("The title can't be empty.");
  if (Array.isArray(payload.outcomes))
    payload.outcomes = (payload.outcomes as string[]).map((o) => o.trim()).filter(Boolean);
  if (problems.length) return { ok: false, problems };
  const keys = Object.keys(payload) as F[];
  if (keys.length === 0)
    return { ok: false, problems: [`Nothing was sent. Give at least one of: ${fields.join(", ")}.`] };
  const summary = keys.map((k) => {
    const v = payload[k];
    if (k === "outcomes") return count((v as string[]).length, "outcome");
    if (k === "tags") return count((v as string[]).length, "tag");
    if (k === "durationMinutes") return v === null ? "No length set" : count(v as number, "minute");
    if (k === "cpdHours") return v === null ? "No CPD hours" : cpdWords(Number(v));
    if (k === "description") return `Description, ${count(words(v as string), "word")}`;
    return `${FIELD_NAMES[k].replace(/ \(.*\)$/, "")}: ${clip(String(v))}`;
  });
  return {
    ok: true,
    payload: payload as Partial<Pick<Details, F>>,
    title: what === "the brief" ? "Brief" : "Card wording",
    summary,
  };
}

export const checkBrief = (input: unknown): Checked<BriefPayload> =>
  checkDetails(input, BRIEF_FIELDS, "the brief");
export const checkCard = (input: unknown): Checked<CardPayload> =>
  checkDetails(input, CARD_FIELDS, "the card wording");

export function applyDetails(doc: Course, payload: BriefPayload | CardPayload): Course {
  return { ...doc, details: { ...doc.details, ...payload } };
}

// ---- Outline ----

/** The kinds of item Claude may add to an outline. A course package is uploaded by a person. */
export const OUTLINE_KINDS: readonly ItemKind[] = ["page", "video", "document", "check", "exam"];

const allItems = (doc: Course) => doc.modules.flatMap((m) => m.items);

/**
 * An outline from Claude: the parts in order, each with its items. Existing parts and items are named by id;
 * new ones are given ids here. Every item already in the course must appear, so nothing can be removed this way.
 */
export function checkOutline(input: unknown, doc: Course): Checked<OutlinePayload> {
  const list = isObject(input) ? input.modules : input;
  if (!Array.isArray(list) || list.length === 0)
    return {
      ok: false,
      problems: ["Send the outline as modules: a list of parts, each with a title and items."],
    };
  if (list.length > 100) return { ok: false, problems: ["A course can have at most 100 parts."] };
  const problems: string[] = [];
  const modulesNow = new Map(doc.modules.map((m) => [m.id, m]));
  const itemsNow = new Map(allItems(doc).map((i) => [i.id, i]));
  const seenModules = new Set<string>();
  const seenItems = new Set<string>();
  const modules: OutlinePayload["modules"] = [];
  list.forEach((raw, mi) => {
    const part = `Part ${mi + 1}`;
    if (!isObject(raw)) {
      problems.push(`${part} should be an object with a title and items.`);
      return;
    }
    const id = typeof raw.id === "string" && raw.id ? raw.id : null;
    const existing = id ? modulesNow.get(id) : undefined;
    if (id && !existing)
      problems.push(`${part}: no part of the course has the id "${id}". Leave the id out for a new part.`);
    if (id && seenModules.has(id)) problems.push(`${part}: the part "${id}" is in the outline twice.`);
    if (id) seenModules.add(id);
    const title = (typeof raw.title === "string" ? raw.title : (existing?.title ?? "")).trim();
    if (!title) problems.push(`${part} needs a title.`);
    if (title.length > 200) problems.push(`${part}: the title is over 200 characters.`);
    const intro = typeof raw.intro === "string" ? raw.intro.trim() : null;
    if (intro && intro.length > 2_000) problems.push(`${part}: the introduction is over 2,000 characters.`);
    const rawItems = Array.isArray(raw.items) ? raw.items : [];
    if (rawItems.length > 200) problems.push(`${part} has more than 200 items.`);
    const items: OutlinePayload["modules"][number]["items"] = [];
    rawItems.slice(0, 200).forEach((rawItem, ii) => {
      const where = `${part}, item ${ii + 1}`;
      if (!isObject(rawItem)) {
        problems.push(`${where} should be an object.`);
        return;
      }
      const itemId = typeof rawItem.id === "string" && rawItem.id ? rawItem.id : null;
      const now = itemId ? itemsNow.get(itemId) : undefined;
      if (itemId && !now) {
        problems.push(
          `${where}: no item of the course has the id "${itemId}". Leave the id out for a new item and give its kind.`,
        );
        return;
      }
      if (itemId && seenItems.has(itemId)) {
        problems.push(`${where}: the item "${itemId}" is in the outline twice.`);
        return;
      }
      const itemTitle = (typeof rawItem.title === "string" ? rawItem.title : (now?.title ?? "")).trim();
      if (!itemTitle) problems.push(`${where} needs a title.`);
      if (itemTitle.length > 200) problems.push(`${where}: the title is over 200 characters.`);
      if (now && itemId) {
        if (typeof rawItem.kind === "string" && rawItem.kind !== now.kind)
          problems.push(
            `${where}: "${now.title}" is a ${kindLabel(now.kind).toLowerCase()} and can't become another kind. Add a new item instead.`,
          );
        seenItems.add(itemId);
        items.push({ id: itemId, isNew: false, kind: now.kind, title: itemTitle });
        return;
      }
      const kind = String(rawItem.kind ?? "");
      if (!OUTLINE_KINDS.includes(kind as ItemKind)) {
        problems.push(`${where}: a new item needs a kind, one of ${OUTLINE_KINDS.join(", ")}.`);
        return;
      }
      items.push({ id: newId(), isNew: true, kind: kind as ItemKind, title: itemTitle });
    });
    modules.push({ id: id && existing ? id : newId(), isNew: !existing, title, intro, items });
  });
  const left = allItems(doc).filter((i) => !seenItems.has(i.id));
  if (left.length)
    problems.push(
      `The outline leaves out ${count(left.length, "item")} already in the course: ${left
        .slice(0, 8)
        .map((i) => `"${i.title}" (${i.id})`)
        .join(
          ", ",
        )}${left.length > 8 ? " and more" : ""}. Include every existing item by its id: an outline can add, rename and move items, and only the person removes them.`,
    );
  if (problems.length) return { ok: false, problems: problems.slice(0, 20) };
  const total = modules.reduce((n, m) => n + m.items.length, 0);
  const added = modules.reduce((n, m) => n + m.items.filter((i) => i.isNew).length, 0);
  const payload = { modules };
  const dry = courseSchema.safeParse(applyOutline(doc, payload));
  if (!dry.success) return { ok: false, problems: issues("The outline", dry.error) };
  return {
    ok: true,
    payload,
    title: "Outline",
    summary: [`${count(modules.length, "part")}, ${count(total, "item")}${added ? ` (${added} new)` : ""}`],
  };
}

/**
 * The course with the outline applied. Existing items keep everything but their title and place; an item added
 * to the course since the outline was drafted stays in its part, or goes to the last part if its own has gone.
 */
export function applyOutline(doc: Course, payload: OutlinePayload): Course {
  const modulesNow = new Map(doc.modules.map((m) => [m.id, m]));
  const itemsNow = new Map(allItems(doc).map((i) => [i.id, i]));
  const placed = new Set(payload.modules.flatMap((m) => m.items.map((i) => i.id)));
  const modules: Module[] = payload.modules.map((m) => {
    const was = modulesNow.get(m.id);
    // An item the person has removed since the outline was drafted is not brought back.
    const items: Item[] = m.items.flatMap((i) => {
      const now = itemsNow.get(i.id);
      if (now) return [{ ...now, title: i.title }];
      return i.isNew ? [{ ...newItem(i.kind, i.title), id: i.id }] : [];
    });
    return was
      ? { ...was, title: m.title, intro: m.intro ?? was.intro, items }
      : { ...newModule(m.title, items), id: m.id, intro: m.intro ?? "" };
  });
  const last = modules[modules.length - 1];
  for (const m of doc.modules)
    for (const item of m.items) {
      if (placed.has(item.id)) continue;
      (modules.find((x) => x.id === m.id) ?? last)?.items.push(item);
    }
  const kept = new Set(modules.map((m) => m.id));
  for (const m of modules)
    m.items = m.items.map((i) =>
      i.kind === "exam" ? { ...i, retakeModules: i.retakeModules.filter((id) => kept.has(id)) } : i,
    );
  return { ...doc, modules };
}

/** A new item in an outline draft, if the outline has one with this id. */
export const newOutlineItem = (payload: OutlinePayload, itemId: string) =>
  payload.modules.flatMap((m) => m.items).find((i) => i.isNew && i.id === itemId) ?? null;

// ---- Pages and blocks ----

const TEXT_TYPES = ["heading", "text", "callout"] as const;
type TextType = (typeof TEXT_TYPES)[number];
const isTextType = (t: unknown): t is TextType => (TEXT_TYPES as readonly unknown[]).includes(t);
/** The kinds of block Claude may write, besides keeping a picture (decision 0022 added the last three). */
const WRITTEN_TYPES = ["heading", "text", "callout", "steps", "example", "question"] as const;
const isWrittenType = (t: unknown): t is (typeof WRITTEN_TYPES)[number] =>
  (WRITTEN_TYPES as readonly unknown[]).includes(t);
const TYPES_TEXT = "heading, text, callout, steps, example or question";
const blockName = (b: Block) =>
  ({
    heading: "Heading",
    text: "Text",
    callout: "Callout",
    image: "Picture",
    video: "Video",
    document: "Document",
    table: "Table",
    steps: "Steps",
    example: "Worked example",
    question: "Quick question",
    addon: b.type === "addon" ? b.label || "Block from an add-on" : "Block from an add-on",
  })[b.type];

/** A block Claude wrote, in the model's shape with fresh ids for its parts (or the problem with it). */
function writtenBlock(raw: Record<string, unknown>, keepId: string): unknown | string {
  const t = raw.type;
  if (isTextType(t)) {
    if (typeof raw.text !== "string" || !raw.text.trim()) return "has no text.";
    if (t !== "callout") return { id: keepId, type: t, text: raw.text.trim() };
    const tone = raw.tone === undefined ? undefined : raw.tone;
    if (tone !== undefined && tone !== "note" && tone !== "key" && tone !== "fault")
      return 'the callout\'s tone should be "note", "key" or "fault".';
    return {
      id: keepId,
      type: t,
      text: raw.text.trim(),
      ...(tone ? { tone } : {}),
      ...(typeof raw.title === "string" && raw.title.trim() ? { title: raw.title.trim() } : {}),
    };
  }
  const rows = Array.isArray(raw.steps) ? raw.steps : [];
  if (t === "steps") {
    if (rows.length === 0) return "needs steps: a list of {title, text}.";
    return {
      id: keepId,
      type: t,
      steps: rows.map((r) => ({
        id: newId(),
        title: isObject(r) && typeof r.title === "string" ? r.title.trim() : "",
        text:
          isObject(r) && typeof r.text === "string" ? r.text.trim() : typeof r === "string" ? r.trim() : "",
      })),
    };
  }
  if (t === "example") {
    if (rows.length === 0) return "needs steps: a list of {text, key}.";
    return {
      id: keepId,
      type: t,
      title: typeof raw.title === "string" ? raw.title.trim() : "",
      steps: rows.map((r) => ({
        id: newId(),
        text:
          isObject(r) && typeof r.text === "string" ? r.text.trim() : typeof r === "string" ? r.trim() : "",
        key: isObject(r) && r.key === true,
      })),
      outcome: typeof raw.outcome === "string" ? raw.outcome.trim() : "",
    };
  }
  // A quick question: one right answer, each with its reason.
  const options = Array.isArray(raw.options) ? raw.options : [];
  if (typeof raw.text !== "string" || !raw.text.trim()) return "has no question (text).";
  if (options.length < 2) return "needs at least two options [{text, correct, feedback}].";
  const right = options.filter((o) => isObject(o) && o.correct === true).length;
  if (right !== 1) return `needs exactly one option marked correct; it has ${right}.`;
  return {
    id: keepId,
    type: "question",
    text: raw.text.trim(),
    options: options.map((o) => ({
      id: newId(),
      text: isObject(o) && typeof o.text === "string" ? o.text.trim() : "",
      correct: isObject(o) && o.correct === true,
      feedback: isObject(o) && typeof o.feedback === "string" ? o.feedback.trim() : "",
    })),
  };
}

function checkOneBlock(raw: unknown, where: string, existing: Block[], used: Set<string>): Block | string {
  if (!isObject(raw)) return `${where} should be an object with a type and text.`;
  const id = typeof raw.id === "string" ? raw.id : "";
  const was = id ? existing.find((b) => b.id === id) : undefined;
  if (raw.type === "image" || (was?.type === "image" && raw.type === undefined)) {
    if (was?.type !== "image")
      return `${where}: Claude can't add a picture. Keep a picture that is already on the page by giving its block id, or ask the person to add one.`;
    if (used.has(was.id)) return `${where}: the picture "${was.id}" is on the page twice.`;
    const next = {
      ...was,
      alt: typeof raw.alt === "string" ? raw.alt.trim() : was.alt,
      caption: typeof raw.caption === "string" ? raw.caption.trim() : was.caption,
      ...(typeof raw.description === "string" ? { description: raw.description.trim() } : {}),
    };
    const parsed = blockSchema.safeParse(next);
    if (!parsed.success) return issues(where, parsed.error).join(" ");
    used.add(was.id);
    return parsed.data;
  }
  // A block from an add-on is the add-on's to draw, and a video or a document inside a page holds a file the person
  // chose: Claude can keep one where it is, by its id, and nothing more.
  const keptType = (["addon", "video", "document"] as const).find(
    (k) => raw.type === k || (was?.type === k && raw.type === undefined),
  );
  if (keptType) {
    if (was?.type !== keptType)
      return keptType === "addon"
        ? `${where}: Claude can't add a block from an add-on. Keep one that is already on the page by giving its block id.`
        : `${where}: Claude can't add a ${keptType}. Keep one that is already on the page by giving its block id, or ask the person to add one.`;
    if (used.has(was.id)) return `${where}: the block "${was.id}" is on the page twice.`;
    used.add(was.id);
    return was;
  }
  if (!isWrittenType(raw.type)) return `${where}: the type should be ${TYPES_TEXT}.`;
  // A block that is still the same kind keeps its id, so comments pinned to it stay with it.
  const keepId = was && was.type === raw.type && !used.has(was.id) ? was.id : newId();
  const made = writtenBlock(raw, keepId);
  if (typeof made === "string") return `${where} ${made}`;
  const parsed = blockSchema.safeParse(made);
  if (!parsed.success) return issues(where, parsed.error).join(" ");
  used.add(keepId);
  return parsed.data;
}

/** The words a block holds, for a draft's length. */
const blockLength = (b: Block) =>
  b.type === "image" || b.type === "video" || b.type === "document" ? "" : blockWords(b);

/** A whole page from Claude. `existing` is the page's blocks now (none for a page not yet made). */
export function checkPage(input: unknown, existing: Block[], pageTitle: string): Checked<PagePayload> {
  if (!isObject(input) || !Array.isArray(input.blocks))
    return {
      ok: false,
      problems: [`Send the page as blocks: a list of blocks in order, each a ${TYPES_TEXT}.`],
    };
  if (input.blocks.length === 0) return { ok: false, problems: ["The page has no blocks."] };
  if (input.blocks.length > 200) return { ok: false, problems: ["A page can have at most 200 blocks."] };
  const problems: string[] = [];
  const used = new Set<string>();
  const blocks: Block[] = [];
  input.blocks.forEach((raw, i) => {
    const r = checkOneBlock(raw, `Block ${i + 1}`, existing, used);
    if (typeof r === "string") problems.push(r);
    else blocks.push(r);
  });
  let title: string | null = null;
  if (input.title !== undefined) {
    title = typeof input.title === "string" ? input.title.trim() : "";
    if (!title || title.length > 200) problems.push("The page's title should be 1 to 200 characters.");
  }
  let lead: string | null = null;
  if (input.lead !== undefined) {
    lead = typeof input.lead === "string" ? input.lead.trim() : "";
    if (lead.length > 600) problems.push("The page's key point (lead) should be 600 characters or fewer.");
  }
  const length = blocks.reduce((n, b) => n + blockLength(b).length, 0);
  if (length > CLAUDE_LIMITS.pageChars)
    problems.push(
      `The page is ${length.toLocaleString("en-GB")} characters; the most in one draft is ${CLAUDE_LIMITS.pageChars.toLocaleString("en-GB")}. Split it into several pages.`,
    );
  if (problems.length) return { ok: false, problems: problems.slice(0, 20) };
  const total = blocks.reduce((n, b) => n + words(blockLength(b)), 0);
  return {
    ok: true,
    payload: { title, ...(lead !== null ? { lead } : {}), blocks },
    title: `Page: ${title ?? pageTitle}`,
    summary: [`${count(blocks.length, "block")}, ${count(total, "word")}`],
  };
}

/** One block from Claude, to replace the block it points at or to go after it. */
export function checkBlock(
  input: unknown,
  place: unknown,
  target: Block,
  pageTitle: string,
): Checked<BlockPayload> {
  if (place !== undefined && place !== "replace" && place !== "after")
    return { ok: false, problems: ['place should be "replace" or "after".'] };
  if (!isObject(input)) return { ok: false, problems: ["Send the block as an object with a type and text."] };
  let block: Block | string;
  if (target.type === "video" || target.type === "document")
    return {
      ok: false,
      problems: [
        `That block is a ${target.type}: Claude can't change it. Ask the person, or work on the words around it.`,
      ],
    };
  if (place === "after") {
    if (input.type === "image" || input.type === "video" || input.type === "document")
      return {
        ok: false,
        problems: [
          `Claude can't add a ${input.type === "image" ? "picture" : input.type}. Ask the person to add one.`,
        ],
      };
    block = checkOneBlock({ ...input, id: undefined }, "The block", [], new Set());
  } else if (target.type === "image") {
    if (input.type !== undefined && input.type !== "image")
      return {
        ok: false,
        problems: [
          "That block is a picture: only its alt text, caption and written description can be changed.",
        ],
      };
    if (
      typeof input.alt !== "string" &&
      typeof input.caption !== "string" &&
      typeof input.description !== "string"
    )
      return {
        ok: false,
        problems: ["Give the picture's alt text, its caption or its written description (description)."],
      };
    block = checkOneBlock({ ...input, type: "image", id: target.id }, "The block", [target], new Set());
  } else {
    // Changing its kind still replaces this block, so it keeps this block's id.
    const type = input.type ?? target.type;
    if (!isWrittenType(type)) return { ok: false, problems: [`The block's type should be ${TYPES_TEXT}.`] };
    const made = writtenBlock({ ...input, type }, target.id);
    if (typeof made === "string") block = `The block ${made}`;
    else {
      const parsed = blockSchema.safeParse(made);
      block = parsed.success ? parsed.data : issues("The block", parsed.error).join(" ");
    }
  }
  if (typeof block === "string") return { ok: false, problems: [block] };
  const about =
    block.type === "image" ? "description and caption" : `${count(words(blockLength(block)), "word")}`;
  return {
    ok: true,
    payload: { place: place === "after" ? "after" : "replace", block },
    title: `${pageTitle}: ${blockName(target).toLowerCase()}`,
    summary: [
      place === "after"
        ? `A new ${blockName(block).toLowerCase()} after it, ${about}`
        : `${blockName(block)}, ${about}`,
    ],
  };
}

type Applied = { ok: true; doc: Course } | { ok: false; message: string };

function mapItem(doc: Course, itemId: string, change: (item: Item) => Item | string): Applied {
  let found = false;
  let refusal = "";
  const modules = doc.modules.map((m) => ({
    ...m,
    items: m.items.map((item) => {
      if (item.id !== itemId) return item;
      found = true;
      const next = change(item);
      if (typeof next === "string") {
        refusal = next;
        return item;
      }
      return next;
    }),
  }));
  if (!found) return { ok: false, message: "That item is no longer in the course." };
  if (refusal) return { ok: false, message: refusal };
  return { ok: true, doc: { ...doc, modules } };
}

export function applyPage(doc: Course, itemId: string, payload: PagePayload): Applied {
  return mapItem(doc, itemId, (item) => {
    if (item.kind !== "page") return `"${item.title}" is not a page.`;
    // A picture the draft kept keeps whatever file the page has for it now.
    const now = new Map(item.blocks.map((b) => [b.id, b]));
    const blocks: Block[] = [];
    for (const b of payload.blocks) {
      const live = now.get(b.id);
      // A video or a document the draft kept is the one on the page now, file and all.
      if (b.type === "video" || b.type === "document") {
        if (live?.type === b.type) blocks.push(live);
      } else if (b.type !== "image") blocks.push(b);
      else if (live?.type === "image")
        blocks.push({
          ...live,
          alt: b.alt,
          caption: b.caption,
          ...(b.description !== undefined ? { description: b.description } : {}),
        });
    }
    return {
      ...item,
      title: payload.title ?? item.title,
      ...(typeof payload.lead === "string" ? { lead: payload.lead } : {}),
      blocks,
    };
  });
}

export function applyBlock(doc: Course, itemId: string, blockId: string, payload: BlockPayload): Applied {
  return mapItem(doc, itemId, (item) => {
    if (item.kind !== "page") return `"${item.title}" is not a page.`;
    const at = item.blocks.findIndex((b) => b.id === blockId);
    const was = item.blocks[at];
    if (!was) return "That block is no longer on the page.";
    const blocks = [...item.blocks];
    if (payload.place === "after") {
      // A fresh id if this draft's block is somehow already there (the draft kept twice by two routes).
      const block = blocks.some((b) => b.id === payload.block.id)
        ? { ...payload.block, id: newId() }
        : payload.block;
      blocks.splice(at + 1, 0, block);
    } else if (payload.block.type === "image") {
      if (was.type !== "image") return "That block is no longer a picture.";
      blocks[at] = {
        ...was,
        alt: payload.block.alt,
        caption: payload.block.caption,
        ...(payload.block.description !== undefined ? { description: payload.block.description } : {}),
      };
    } else blocks[at] = { ...payload.block, id: was.id };
    return { ...item, blocks };
  });
}

// ---- Questions ----

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** One question as Claude sends it (no ids, most fields optional), made into the question model's shape. */
function questionFrom(raw: unknown): unknown {
  if (!isObject(raw)) return raw;
  const format = String(raw.format ?? "");
  const common = {
    text: str(raw.text),
    imageKey: "",
    imageAlt: "",
    topic: str(raw.topic),
    outcome: str(raw.outcome),
    points: typeof raw.points === "number" ? raw.points : 1,
    feedbackRight: str(raw.feedbackRight),
    feedbackWrong: str(raw.feedbackWrong),
    shuffle: typeof raw.shuffle === "boolean" ? raw.shuffle : format !== "truefalse" && format !== "gap",
  };
  const scoring = (fallback: "all" | "partial") => (raw.scoring === undefined ? fallback : raw.scoring);
  switch (format) {
    case "single":
    case "multiple":
      return {
        ...common,
        format,
        options: list(raw.options).map((o) =>
          isObject(o)
            ? { id: newPartId(), text: str(o.text), correct: o.correct === true, feedback: str(o.feedback) }
            : { id: newPartId(), text: str(o), correct: false, feedback: "" },
        ),
        ...(format === "multiple" ? { scoring: scoring("all") } : {}),
      };
    case "truefalse":
      return { ...common, format, answer: raw.answer };
    case "gap":
      return {
        ...common,
        format,
        sentence: str(raw.sentence),
        gaps: list(raw.gaps).map((g) => {
          const gap = isObject(g) ? g : { accepted: g };
          return {
            id: newPartId(),
            accepted: (Array.isArray(gap.accepted) ? gap.accepted : [gap.accepted]).map(str).filter(Boolean),
            choices: list(gap.choices).map(str).filter(Boolean),
            caseSensitive: gap.caseSensitive === true,
          };
        }),
        scoring: scoring("all"),
      };
    case "matching":
      return {
        ...common,
        format,
        pairs: list(raw.pairs).map((p) =>
          isObject(p) ? { id: newPartId(), left: str(p.left), right: str(p.right) } : p,
        ),
        scoring: scoring("partial"),
      };
    case "order":
      return {
        ...common,
        format,
        steps: list(raw.steps).map((s) => ({ id: newPartId(), text: isObject(s) ? str(s.text) : str(s) })),
        scoring: scoring("all"),
      };
    default:
      return { ...common, format };
  }
}

/** Questions from Claude. Each must be usable as it stands; the bank they go to is settled when they are kept. */
export function checkQuestions(input: unknown, bankId: string, forWhat: string): Checked<QuestionsPayload> {
  if (!Array.isArray(input) || input.length === 0)
    return { ok: false, problems: ["Send the questions as a list with at least one question."] };
  if (input.length > CLAUDE_LIMITS.questionsPerDraft)
    return {
      ok: false,
      problems: [
        `Send at most ${CLAUDE_LIMITS.questionsPerDraft} questions in one draft; send the rest as another.`,
      ],
    };
  const problems: string[] = [];
  const questions: Question[] = [];
  input.forEach((raw, i) => {
    const n = `Question ${i + 1}`;
    if (!isObject(raw) || !FORMATS.some((f) => f.format === raw.format)) {
      problems.push(`${n}: give its format, one of ${FORMATS.map((f) => f.format).join(", ")}.`);
      return;
    }
    const parsed = questionSchema.safeParse(questionFrom(raw));
    if (!parsed.success) {
      problems.push(...issues(n, parsed.error));
      return;
    }
    const wrong = questionProblems(parsed.data);
    if (wrong.length) problems.push(`${n}: ${wrong.join(" ")}`);
    else questions.push(parsed.data);
  });
  if (problems.length) return { ok: false, problems: problems.slice(0, 20) };
  const topics = [...new Set(questions.map((q) => q.topic).filter(Boolean))];
  return {
    ok: true,
    payload: { bankId, questions },
    title: `${count(questions.length, "question")}${forWhat ? ` for ${forWhat}` : ""}`,
    summary: [
      count(questions.length, "question"),
      ...(topics.length ? [`Topics: ${topics.slice(0, 6).join(", ")}`] : []),
    ],
  };
}

// ---- Icon ----

/** The stored shape of an icon draft. Whether the picture meets the icon rules is checked by the icon's own code. */
export function checkIconShape(icon: unknown, cover: unknown): IconPayload | null {
  const i = courseIconSchema.safeParse(icon);
  if (!i.success) return null;
  if (cover === undefined) return { icon: i.data };
  const c = courseCoverSchema.nullable().safeParse(cover);
  return c.success ? { icon: i.data, cover: c.data } : null;
}

// ---- Has the target changed since the draft was sent? ----

function fingerprint(value: unknown): string {
  const s = JSON.stringify(value) ?? "";
  let a = 0x811c9dc5;
  let b = 5381;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = (Math.imul(b, 33) + c) | 0;
  }
  return `${(a >>> 0).toString(16)}-${(b >>> 0).toString(16)}-${s.length}`;
}

/** A fingerprint of the part of the course a draft would replace. Empty where a draft only adds. */
export function basisOf(
  kind: DraftKind,
  doc: Course,
  target: { itemId?: string | null; blockId?: string | null; fields?: string[] },
): string {
  const item = target.itemId ? allItems(doc).find((i) => i.id === target.itemId) : undefined;
  switch (kind) {
    case "brief":
    case "card":
      return fingerprint(
        (target.fields ?? []).sort().map((f) => (doc.details as Record<string, unknown>)[f] ?? null),
      );
    case "outline":
      return fingerprint(
        doc.modules.map((m) => [m.id, m.title, m.items.map((i) => [i.id, i.title, i.kind])]),
      );
    case "page":
      return item?.kind === "page" ? fingerprint([item.title, item.blocks]) : "";
    case "block":
      return item?.kind === "page"
        ? fingerprint(item.blocks.find((b) => b.id === target.blockId) ?? null)
        : "";
    case "icon":
      return fingerprint([doc.details.icon, doc.details.cover]);
    default:
      return "";
  }
}
