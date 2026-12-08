import * as z from "zod";
import { MAX_CERTIFICATE_MONTHS, monthsText } from "./certificate-expiry";
import { cleanMarkup, TEXT_COLOUR_NAMES } from "./markup";
import { conditionSchema } from "./profile-fields";
import { scenarioGap } from "./scenario";

/**
 * The course document (docs/features/courses.md, decision 0007): details, access, rules and modules of
 * items. The editor and the server share this model; the server validates every save against it.
 * Text is stored as plain text with a small, safe markup (see `app/components/course-text.tsx`), never HTML.
 */

const id = z.string().regex(/^[a-z0-9-]{6,40}$/, "Invalid id.");
const fileKey = z
  .string()
  .regex(/^(course\/[0-9a-f-]{36}\.(png|jpg|webp|mp4|webm|pdf|vtt|mp3|m4a))?$/, "Invalid file.");
const text = (max: number) => z.string().max(max);
/** Course text with its small markup (app/config/markup.ts), made tidy and safe whenever a course is read. */
const richText = (max: number) => z.string().max(max).transform(cleanMarkup);

/** The languages a course can say it is written in (details.language); "" is the site's own. */
export const COURSE_LANGUAGES: readonly { tag: string; name: string }[] = [
  { tag: "", name: "The site's language" },
  { tag: "en-GB", name: "English" },
  { tag: "cy", name: "Welsh (Cymraeg)" },
  { tag: "ga", name: "Irish (Gaeilge)" },
  { tag: "gd", name: "Scottish Gaelic (Gàidhlig)" },
  { tag: "fr", name: "French (Français)" },
  { tag: "de", name: "German (Deutsch)" },
  { tag: "es", name: "Spanish (Español)" },
  { tag: "pl", name: "Polish (Polski)" },
  { tag: "pt", name: "Portuguese (Português)" },
  { tag: "ro", name: "Romanian (Română)" },
];

/** The kinds of callout (docs/features/course-view.md, section 9): a plain note, a key point, or what to do about a fault. */
export const CALLOUT_TONES = ["note", "key", "fault"] as const;
export type CalloutTone = (typeof CALLOUT_TONES)[number];

const ADDON_ID = /^[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9-]*$/;
const ADDON_PART = /^[a-z][a-z0-9-]{0,39}$/;
/** The most an add-on's data for one block, or for its part of the Look stage, can hold as JSON. */
export const ADDON_DATA_CHARS = 20_000;
/** What an add-on keeps in a course: a plain object, small enough to travel with the course. */
const addonData = z.record(z.string(), z.unknown()).refine((v) => {
  try {
    return JSON.stringify(v).length <= ADDON_DATA_CHARS;
  } catch {
    return false;
  }
}, "An add-on's part of the course can hold up to 20,000 characters.");

/**
 * How wide a picture, video or document inside a page is drawn (docs/features/course-view.md, section 4a): the
 * reading column, wider than the column, or the whole pane. On a phone every width runs edge to edge.
 */
export const MEDIA_WIDTHS = ["column", "wide", "full"] as const;
export type MediaWidth = (typeof MEDIA_WIDTHS)[number];
const mediaWidth = z.enum(MEDIA_WIDTHS).optional();

/** How a run of words lines up (decision 0078): to the left when left out. Never justified (WCAG 1.4.8). */
export const ALIGNS = ["center", "end"] as const;
export type Align = (typeof ALIGNS)[number];
const align = z.enum(ALIGNS).optional();
/** The most rows and columns a table can have (decision 0078). */
export const TABLE_LIMITS = { rows: 20, columns: 8, cell: 500 } as const;

export const blockSchema = z.discriminatedUnion("type", [
  z.object({
    id,
    type: z.literal("heading"),
    text: text(200),
    /** A subheading (3) sits under a heading; left out, it is a heading (2). */
    level: z.literal(3).optional(),
    align,
  }),
  z.object({ id, type: z.literal("text"), text: richText(10_000), align }),
  z.object({
    id,
    type: z.literal("callout"),
    text: richText(2_000),
    // Added with the course view (decision 0022); left out of callouts saved before it (a plain note).
    tone: z.enum(CALLOUT_TONES).optional(),
    /** Bold words that lead the callout ("Find a fault? Don't use it."). */
    title: text(200).optional(),
  }),
  z.object({
    id,
    type: z.literal("image"),
    imageKey: fileKey,
    alt: text(300),
    caption: text(300),
    /** A written description of what the picture shows, for anyone who wants it in words. */
    description: text(2_000).optional(),
    /** On a wide screen, show the picture beside the block after it (the words it explains). */
    beside: z.boolean().optional(),
    /** The width the author chose; the reading column when left out (pictures saved before it). */
    width: mediaWidth,
  }),
  z.object({
    id,
    /** A video inside a page, between its words (added with the next-gen builder; a video can still be an item). */
    type: z.literal("video"),
    fileKey,
    fileName: text(200),
    captionsKey: fileKey,
    transcript: text(50_000),
    /**
     * The same video with audio description, for what is shown but not said (WCAG 1.2.5); learners can switch to
     * it in the player. Left out when there is none.
     */
    describedKey: fileKey.optional(),
    caption: text(300),
    /** Wider than the column when left out. */
    width: mediaWidth,
  }),
  z.object({
    id,
    /** A document inside a page, to open or download (a PDF). */
    type: z.literal("document"),
    fileKey,
    fileName: text(200),
    caption: text(300),
    /** The reading column when left out. */
    width: mediaWidth,
  }),
  z.object({
    id,
    /**
     * A simple table (decision 0078): rows of cells in words with their marks, the first row the column headings
     * unless `header` is false, and a caption that names it for everyone.
     */
    type: z.literal("table"),
    caption: text(300),
    header: z.boolean(),
    rows: z
      .array(z.array(richText(TABLE_LIMITS.cell)).min(1).max(TABLE_LIMITS.columns))
      .min(1)
      .max(TABLE_LIMITS.rows)
      .refine(
        (rows) => rows.every((r) => r.length === rows[0]?.length),
        "Every row has the same number of cells.",
      ),
  }),
  z.object({
    id,
    type: z.literal("steps"),
    steps: z.array(z.object({ id, title: text(200), text: text(1_000) })).max(20),
  }),
  z.object({
    id,
    type: z.literal("example"),
    title: text(200),
    steps: z.array(z.object({ id, text: text(1_000), key: z.boolean() })).max(20),
    /** What came of it, after the steps. */
    outcome: text(1_000),
  }),
  z.object({
    id,
    type: z.literal("question"),
    /** A quick question inside a page: one right answer, a reason for each, never counted or recorded. */
    text: text(1_000),
    options: z.array(z.object({ id, text: text(500), correct: z.boolean(), feedback: text(1_000) })).max(6),
  }),
  z.object({
    id,
    /**
     * A kind of block an add-on adds (docs/features/add-ons.md, the `course.block` place). The add-on draws its
     * editing form and how learners see it; the course keeps its data, and the add-on's and the block's names, so it
     * can still say what it was if the add-on is switched off or taken off the site.
     */
    type: z.literal("addon"),
    addon: z.string().regex(ADDON_ID),
    key: z.string().regex(ADDON_PART),
    /** The block's label and the add-on's name, as they were when the block was added. */
    label: text(60),
    name: text(40),
    data: addonData,
    /**
     * Kept knowingly: the author has seen that the add-on is not available and chose to keep the block, so learners
     * see a note in its place. Without this a block whose add-on is not available holds the course back from review.
     */
    keep: z.boolean().optional(),
  }),
]);
export type Block = z.infer<typeof blockSchema>;
export type BlockType = Block["type"];
/** The blocks that are a run of words: these can be turned into one another. */
export type TextBlock = Extract<Block, { type: "heading" | "text" | "callout" }>;
export const isTextBlock = (b: Block): b is TextBlock =>
  b.type === "heading" || b.type === "text" || b.type === "callout";

/** Every word a block holds, for counting words and knowing whether it is empty. */
export function blockWords(b: Block): string {
  switch (b.type) {
    case "heading":
    case "text":
      return b.text;
    case "callout":
      return `${b.title ?? ""} ${b.text}`;
    case "image":
    case "video":
    case "document":
      return b.caption;
    case "table":
      return [b.caption, ...b.rows.flat()].join(" ");
    case "steps":
      return b.steps.map((s) => `${s.title} ${s.text}`).join(" ");
    case "example":
      return [b.title, ...b.steps.map((s) => s.text), b.outcome].join(" ");
    case "question":
      return [b.text, ...b.options.map((o) => `${o.text} ${o.feedback}`)].join(" ");
    case "addon":
      // An add-on's block is drawn by the add-on, so the product counts no words in it.
      return "";
  }
}

/** Whether a block has anything in it yet. An add-on's block counts as soon as it is added. */
export const blockFilled = (b: Block) =>
  b.type === "image"
    ? Boolean(b.imageKey)
    : b.type === "video" || b.type === "document"
      ? Boolean(b.fileKey)
      : b.type === "addon"
        ? true
        : blockWords(b).trim() !== "";

/** The blocks that are media: a picture, a video or a document, each drawn in the media frame. */
export type MediaBlock = Extract<Block, { type: "image" | "video" | "document" }>;
export const isMediaBlock = (b: Block): b is MediaBlock =>
  b.type === "image" || b.type === "video" || b.type === "document";
/** The file a media block shows, or "" for none chosen yet. */
export const mediaKey = (b: MediaBlock) => (b.type === "image" ? b.imageKey : b.fileKey);
/** The width a media block is drawn at: what the author chose, or its kind's own when left out. */
export const widthOf = (b: MediaBlock): MediaWidth => b.width ?? (b.type === "video" ? "wide" : "column");

const base = {
  id,
  title: text(200),
  required: z.boolean(),
  // Added with the course builder (decision 0020). Both are left out of items saved before it.
  /** The outcomes in the brief this item covers, by their place in the list (0 for the first). */
  covers: z.array(z.number().int().min(0).max(29)).max(30).optional(),
  /** Minutes the item takes, when the author says; without it a page's time is worked out from its words. */
  minutes: z.number().int().min(0).max(600).nullable().optional(),
  // Added with the course view (decision 0022). Left out of items saved before it.
  /** The question topics this item teaches: how checks' "Go over it" and the result's pages find it. */
  topics: z.array(text(120)).max(20).optional(),
};
/** Exam integrity as it starts for a new exam: everything on except blocking pasting. */
export const INTEGRITY_DEFAULTS = {
  restAfter: 150,
  record: true,
  fullScreen: true,
  blockPaste: false,
  sharedWrong: true,
  fastSeconds: 5,
  jumpPoints: 40,
  leftTimes: 5,
} as const;

export const itemSchema = z.discriminatedUnion("kind", [
  z.object({
    ...base,
    kind: z.literal("page"),
    blocks: z.array(blockSchema).max(200),
    doneWhen: z.enum(["end", "marked"]),
    /** The point of the page in a sentence or two, shown first, under its title (decision 0022). */
    lead: text(600).optional(),
  }),
  z.object({
    ...base,
    kind: z.literal("video"),
    fileKey,
    fileName: text(200),
    captionsKey: fileKey,
    transcript: text(50_000),
    /** The same video with audio description (WCAG 1.2.5), as for a video block. */
    describedKey: fileKey.optional(),
  }),
  z.object({ ...base, kind: z.literal("document"), fileKey, fileName: text(200), description: text(1_000) }),
  z.object({
    ...base,
    kind: z.literal("scorm"),
    // Defaults let SCORM items placed before packages could be uploaded still be read.
    packageId: z.union([z.uuid(), z.literal("")]).default(""),
    packageName: text(200).default(""),
    packageTitle: text(200).default(""),
    packageVersion: z.enum(["", "1.2", "2004", "cmi5", "xapi"]).default(""),
    /** Goes up when the package is replaced and learners are to start again. */
    packageRev: z.number().int().min(1).max(10_000).default(1),
    doneWhen: z.enum(["passed", "completed", "either"]).default("either"),
    /** 0 to 100; when set, decides pass or fail from the score instead of the package. */
    passMark: z.number().min(0).max(100).nullable().default(null),
    /** Attempts allowed; null for no limit. */
    attempts: z.number().int().min(1).max(100).nullable().default(null),
    scoreCounts: z.enum(["best", "latest", "first"]).default("best"),
  }),
  z.object({
    ...base,
    kind: z.literal("check"),
    // Practice only: a knowledge check never counts towards completion.
    required: z.boolean().transform(() => false),
    intro: text(2_000).default(""),
    /** Questions chosen one by one, or drawn at random from a bank (and topic) each try. */
    mode: z.enum(["chosen", "draw"]).default("chosen"),
    questionIds: z.array(z.uuid()).max(200).default([]),
    bankId: z.union([z.uuid(), z.literal("")]).default(""),
    topic: text(120).default(""),
    drawCount: z.number().int().min(1).max(100).default(5),
    /** The page "Go over it" leads to when a question's topic does not name one ("" for the nearest page before). */
    goOver: z.union([id, z.literal("")]).optional(),
  }),
  z.object({
    ...base,
    kind: z.literal("exam"),
    intro: text(2_000).default(""),
    /** How many ready questions to draw from each bank and topic ("" for any topic), afresh each attempt. */
    plan: z
      .array(
        z.object({
          id,
          bankId: z.union([z.uuid(), z.literal("")]),
          topic: text(120),
          count: z.number().int().min(1).max(200),
        }),
      )
      .max(50)
      .default([]),
    passMark: z.number().min(0).max(100).default(70),
    /** How the pass mark was set, for the record. */
    passMarkNote: text(1_000).default(""),
    /**
     * A pass mark of its own for an outcome (decision 0074): the attempt passes only when the questions written for
     * that outcome reach it as well as the overall mark. Named by the outcome's words, as questions name theirs. Left
     * out of exams saved before it.
     */
    outcomeMarks: z
      .array(z.object({ outcome: text(300).min(1), mark: z.number().int().min(1).max(100) }))
      .max(30)
      .optional(),
    attempts: z.number().int().min(1).max(100).nullable().default(3),
    /** Hours a learner must wait after a failed attempt before the next. */
    waitHours: z.number().min(0).max(720).default(0),
    timeLimitMinutes: z.number().int().min(1).max(600).nullable().default(null),
    /** Free movement, or forward only (no going back to change an answer). */
    navigation: z.enum(["free", "forward"]).default("free"),
    shuffleQuestions: z.boolean().default(true),
    /** What learners see after an attempt: pass or fail; plus score and results by topic; plus their answers and the right ones. */
    feedback: z.enum(["result", "topics", "outcomes", "answers"]).default("topics"),
    /** When the answers are shown: after each attempt, or only once the learner has passed or used every attempt. */
    answersWhen: z.enum(["each", "final"]).default("final"),
    /** After a failed attempt, modules to complete again before the next attempt. */
    retakeModules: z.array(id).max(100).default([]),
    /** Exam integrity (docs/features/exam-integrity.md). A null number switches that check off. */
    integrity: z
      .object({
        /** Rest questions shown more than this many times. */
        restAfter: z.number().int().min(10).max(100_000).nullable(),
        /** Record what happens during an attempt. */
        record: z.boolean(),
        fullScreen: z.boolean(),
        blockPaste: z.boolean(),
        sharedWrong: z.boolean(),
        /** Flag 3 or more correct answers given in under this many seconds each. */
        fastSeconds: z.number().min(1).max(60).nullable(),
        /** Flag a score jump of more than this many points since the previous attempt. */
        jumpPoints: z.number().min(1).max(100).nullable(),
        /** Flag leaving the exam page more than this many times. */
        leftTimes: z.number().int().min(1).max(100).nullable(),
      })
      .default(INTEGRITY_DEFAULTS),
  }),
  // The kinds added with editing in pop-ups (decision 0074). Each keeps the learner's view simple: see
  // docs/features/course-builder.md, section 20.
  z.object({
    ...base,
    kind: z.literal("scenario"),
    /** The situation the learner is put in, before the first decision. */
    situation: text(3_000),
    /**
     * The decisions, the first one first. Each choice shows what happens next, then why. Without branching they are
     * taken in turn; with it (decision 0077) each choice leads to another decision or to an ending.
     */
    steps: z
      .array(
        z.object({
          id,
          prompt: text(1_000),
          choices: z
            .array(
              z.object({
                id,
                text: text(500),
                best: z.boolean(),
                result: text(1_000),
                /**
                 * Where the choice leads (decision 0077): a decision's id or an ending's id; left out, or empty, for
                 * the next decision in order (the end after the last one). Left out of scenarios saved before it.
                 */
                next: z.union([id, z.literal("")]).optional(),
              }),
            )
            .max(4),
        }),
      )
      .max(12),
    /** What the learner is told at the end, when the scenario has no endings of its own. */
    end: text(1_000),
    /**
     * Endings a choice can lead to (decision 0077), each good or not: reaching a good one completes the scenario, and
     * the learner can always try again. Left out of scenarios saved before branching.
     */
    endings: z
      .array(z.object({ id, title: text(120), text: text(1_000), good: z.boolean() }))
      .max(6)
      .optional(),
  }),
  z.object({
    ...base,
    kind: z.literal("example"),
    /** The task the example works through. */
    intro: text(2_000),
    /** Each step with the reason for it. */
    steps: z.array(z.object({ id, text: text(1_000), why: text(1_000) })).max(20),
    /** How many of the last steps the learner works out before seeing them (a faded example); 0 shows them all. */
    tryLast: z.number().int().min(0).max(20),
  }),
  z.object({ ...base, kind: z.literal("slides"), fileKey, fileName: text(200), notes: text(50_000) }),
  z.object({ ...base, kind: z.literal("audio"), fileKey, fileName: text(200), transcript: text(50_000) }),
  z.object({
    ...base,
    kind: z.literal("evidence"),
    /** What the learner does at work and shows, such as a photo of their set-up with a few words on it. */
    task: text(3_000),
    /** What the evidence is judged against. */
    criteria: z.array(text(300)).max(12),
    /** Who the evidence goes to, and how. */
    handIn: text(500),
    /**
     * When the task counts as done (decision 0081): once staff accept it, or as soon as the learner hands it in.
     * Left out of tasks saved before it, which count once accepted.
     */
    doneWhen: z.enum(["accepted", "handed-in"]).optional(),
  }),
  z.object({
    ...base,
    kind: z.literal("live"),
    /** When it starts, as a local date and time ("2027-02-01T09:30"); empty until booked. */
    startsAt: z
      .string()
      .regex(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})?$/)
      .default(""),
    /** Where: a room, or nothing when it is online. */
    place: text(300),
    /** The link to join online: an https address, or empty. */
    joinLink: z.string().regex(/^(https:\/\/[^\s"<>]{1,500})?$/, "The link starts https://."),
    details: text(2_000),
    /** How many places can be booked (decision 0077); null or left out for no limit. */
    capacity: z.number().int().min(1).max(10_000).nullable().optional(),
  }),
  z.object({
    ...base,
    kind: z.literal("form"),
    intro: text(1_000),
    /** A few questions, each answered by choosing one of its answers in words. */
    questions: z.array(z.object({ id, text: text(300), choices: z.array(text(120)).max(6) })).max(8),
    /** Whether learners can add a comment of their own. */
    comment: z.boolean(),
  }),
]);
export type Item = z.infer<typeof itemSchema>;
export type ItemKind = Item["kind"];

export const moduleSchema = z.object({
  id,
  /**
   * The module's own title, or empty while it has none. A module is numbered by its place, so a title that is
   * only a number ("Module 2", as earlier versions gave new modules) is read as no title: kept, it would go on
   * saying 2 after the module moved.
   */
  title: text(200).transform((t) => (placeholderTitle(t) ? "" : t)),
  intro: text(2_000),
  /** When the module opens: straight away, once the previous module is complete, or from a date. */
  opens: z.enum(["straight", "after-previous", "date"]),
  opensOn: z
    .string()
    .regex(/^(\d{4}-\d{2}-\d{2})?$/)
    .default(""),
  items: z.array(itemSchema).max(200),
  /** The end of the module's "You can now" (decision 0022); empty for the outcomes its items cover. */
  canNow: z.array(text(300)).max(10).optional(),
  /**
   * The module's colour (decision 0078), from the site's own text colours (`TEXT_COLOURS`), on its card in the
   * builder and its number in the learner's list of modules. Left out for the site's accent.
   */
  colour: z.enum(TEXT_COLOUR_NAMES).optional(),
});
export type Module = z.infer<typeof moduleSchema>;

export const LEVELS = ["", "introductory", "intermediate", "advanced"] as const;
/** A level as it is written on screen ("Introductory"); "" for a course with none set. */
export const levelName = (level: (typeof LEVELS)[number] | undefined) =>
  level ? level.charAt(0).toUpperCase() + level.slice(1) : "";

/**
 * A course's size (docs/features/course-builder.md, "Course size"; decision 0069): quick (S), standard (M) or in
 * depth (L). What each means, and the house defaults that follow from it, are in `app/config/course-size.ts`.
 */
export const COURSE_SIZES = ["S", "M", "L"] as const;
export type CourseSize = (typeof COURSE_SIZES)[number];

/**
 * How quickly what an outcome teaches fades without practice (docs/features/learner-plan.md, decision 0073): high
 * for what people rarely use and must get exactly right (emergency and rescue steps, inspection criteria), low for
 * what they use every day. Outcomes marked high get follow-up quizzes 3 and 6 months after finishing as well.
 */
export const FADE_RISKS = ["high", "medium", "low"] as const;
export type FadeRisk = (typeof FADE_RISKS)[number];
/** The fade risk of an outcome the designer has not marked. */
export const DEFAULT_FADE: FadeRisk = "medium";
/** The fade risk of the outcome at this place in the list (0 for the first). */
export const fadeOf = (doc: Pick<Course, "details">, outcome: number): FadeRisk =>
  doc.details.outcomeFade?.[outcome] ?? DEFAULT_FADE;

/**
 * The fade list after a change to the outcomes, so each mark stays with its outcome: one marked, one removed, or one
 * moved from one place to another. `count` is how many outcomes there are before the change. Unmarked places are
 * filled with the default; a list that is all medium is left out.
 */
export function withOutcomeFade(
  fade: readonly FadeRisk[] | undefined,
  count: number,
  change: { set: number; to: FadeRisk } | { remove: number } | { move: number; to: number },
): FadeRisk[] | undefined {
  const list = Array.from({ length: count }, (_, i) => fade?.[i] ?? DEFAULT_FADE);
  if ("set" in change) {
    if (change.set >= 0 && change.set < count) list[change.set] = change.to;
  } else if ("remove" in change) list.splice(change.remove, 1);
  else {
    const [moved] = list.splice(change.move, 1);
    if (moved) list.splice(change.to, 0, moved);
  }
  return list.every((f) => f === DEFAULT_FADE) ? undefined : list;
}

/** Is a course the answer to the goal at work? Not decided yet, yes, partly (with other changes), or no. */
export const GOAL_ANSWERS = ["", "yes", "partly", "no"] as const;
export type GoalAnswer = (typeof GOAL_ANSWERS)[number];
export const GOAL_ANSWER_WORDS: Record<GoalAnswer, string> = {
  "": "Not decided yet",
  yes: "Yes, a course will bring the change",
  partly: "Partly: other changes at work are needed too",
  no: "No: something other than a course is needed",
};

const hexColour = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Colours are written #rrggbb.");
/**
 * The course's icon and cover as stored (docs/features/learner-design.md, sections 2 and 3). The picture is a
 * restricted set of SVG shapes, checked by `app/config/course-icon.ts` wherever one is saved; the site draws the
 * background, rounding, shadow and ring itself and only ever shows the result as an image.
 */
export const courseIconSchema = z.object({
  from: hexColour,
  to: hexColour,
  art: text(12_000),
  /**
   * A picture the designer uploaded as the icon (decision 0078): a square PNG, drawn on the background colours in
   * place of `art`, which is then empty. Left out for a picture drawn in shapes.
   */
  imageKey: z
    .string()
    .regex(/^course\/[0-9a-f-]{36}\.png$/, "Invalid file.")
    .optional(),
});
export const courseCoverSchema = z.object({ art: text(40_000) });

export const courseSchema = z.object({
  details: z.object({
    title: text(200),
    shortDescription: text(300),
    description: text(5_000),
    outcomes: z.array(text(300)).max(30),
    /**
     * How quickly each outcome fades, in the same order as `outcomes` (decision 0073). Left out, and for any outcome
     * past its end, an outcome is medium. Whatever adds, moves or removes an outcome keeps this list in step
     * (`withOutcomeFade`).
     */
    outcomeFade: z.array(z.enum(FADE_RISKS)).max(30).optional(),
    category: text(80),
    tags: z.array(text(40)).max(30),
    code: text(40),
    durationMinutes: z.number().int().min(0).max(100_000).nullable(),
    level: z.enum(LEVELS),
    /**
     * The size the designer chose. Left out until they choose, and in courses saved before it: the size is then
     * suggested from the course's length (`courseSize` in app/config/course-size.ts).
     */
    size: z.enum(COURSE_SIZES).optional(),
    cpdHours: z.number().min(0).max(1_000).nullable(),
    imageKey: fileKey,
    imageAlt: text(300),
    // Added with the learner design (decision 0017): the defaults let courses saved before it still be read.
    /** The course icon: two background colours and a picture; null for the automatic one. */
    icon: courseIconSchema.nullable().default(null),
    /** The cover for the catalogue card and course home; null for one made from the icon. */
    cover: courseCoverSchema.nullable().default(null),
    /** Shown under the icon; best at 22 characters or fewer. */
    shortName: text(40).default(""),
    /** "Who it's for", on the course home. */
    audience: text(80).default(""),
    /**
     * The roles a learner can choose from when they start the course ("I lead a team"), each with a line under it
     * (decision 0073). Left out, or empty, and the learner is not asked.
     */
    audienceOptions: z
      .array(z.object({ label: text(60).min(1), hint: text(120).default("") }))
      .max(6)
      .optional(),
    /** What people should already know, from the brief (decision 0020). Left out of courses saved before it. */
    prerequisites: text(300).optional(),
    /** One line on what the course is for, above the outcomes on the course home (decision 0022). */
    why: text(500).optional(),
    /**
     * The goal at work the course serves (decision 0072): the change wanted at work, the actions people must take to
     * bring it about, and whether a course is the answer, with a short note. For the designer and reviewers only;
     * learners never see it. Left out until written, and in courses saved before it.
     */
    goal: z
      .object({
        change: text(500),
        actions: z.array(text(200)).max(12),
        answer: z.enum(GOAL_ANSWERS),
        note: text(500),
      })
      .optional(),
    /**
     * The language the course is written in, as a language tag ("cy" for Welsh); "" for the site's own. Its words
     * are marked with it, so screen readers read them in that language (WCAG 3.1.1 and 3.1.2), while the site's
     * own controls keep the site's language. Left out of courses saved before it.
     */
    language: z
      .string()
      .regex(/^(?:[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*)?$/, "Choose a language from the list.")
      .optional(),
  }),
  access: z.object({
    visibility: z.enum(["groups", "everyone", "rule"]),
    groupIds: z.array(z.string().uuid()).max(5_000),
    /** For "People who meet a rule": every condition must hold (docs/features/profile-fields.md). */
    rule: z
      .object({
        conditions: z.array(conditionSchema).max(20),
        message: text(500),
      })
      .default({ conditions: [], message: "" }),
    selfEnrol: z.boolean(),
    canLeave: z.boolean(),
  }),
  rules: z.object({
    order: z.enum(["module", "any", "sequence"]),
    completion: z.enum(["required", "exam", "both"]),
    dueKind: z.enum(["none", "days", "date"]),
    dueDays: z.number().int().min(1).max(3_650).nullable(),
    dueDate: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/),
    accessDays: z.number().int().min(1).max(3_650).nullable(),
    certificate: z.enum(["standard", "none"]),
    /**
     * How many months a certificate from this course lasts; null or left out for one that never expires
     * (app/config/certificate-expiry.ts). Left out of courses saved before it.
     */
    certificateMonths: z.number().int().min(1).max(MAX_CERTIFICATE_MONTHS).nullable().optional(),
    /** When a new version is published: learners stay on the version they started, or move at a safe point (between modules). */
    newVersion: z.enum(["stay", "move"]).default("stay"),
  }),
  modules: z.array(moduleSchema).max(100),
  /**
   * The course's own look (decision 0089; app/config/course-look.ts): its colour scheme, two colours from which the
   * shades learners see are worked out for the light look and the dark look (null for the site's colours), its
   * logo and its background. Left out of courses saved before it.
   */
  theme: z
    .object({
      scheme: z
        .object({ name: text(40), main: hexColour, heading: hexColour })
        .nullable()
        .default(null),
      /**
       * The course's logo: a PNG or JPEG picture (the formats a certificate can carry), its description for people
       * who cannot see it, and whether learners are shown it. Left out, or null, for a course with none.
       */
      logo: z
        .object({
          imageKey: z.string().regex(/^course\/[0-9a-f-]{36}\.(png|jpg)$/, "Invalid file."),
          alt: text(120),
          show: z.boolean(),
        })
        .nullable()
        .optional(),
      /**
       * The course's background: a tint of the main colour or a stored picture, on the whole course or on the
       * modules and pages named. Left out, or null, for none.
       */
      background: z
        .object({
          kind: z.enum(["colour", "picture"]),
          imageKey: z.string().regex(/^(course\/[0-9a-f-]{36}\.(png|jpg|webp))?$/, "Invalid file."),
          on: z.enum(["all", "some"]),
          moduleIds: z.array(id).max(100),
          itemIds: z.array(id).max(2_000),
        })
        .nullable()
        .optional(),
    })
    .optional(),
  /**
   * What add-ons keep from the Look stage (docs/features/add-ons.md, the `course.look` place), such as a badge
   * design: one entry for each add-on's part. Left out of courses that have none.
   */
  looks: z
    .array(
      z.object({ addon: z.string().regex(ADDON_ID), key: z.string().regex(ADDON_PART), data: addonData }),
    )
    .max(40)
    .optional(),
});
export type Course = z.infer<typeof courseSchema>;
export type CourseLook = NonNullable<Course["looks"]>[number];

export const ITEM_KINDS: { kind: ItemKind; label: string; hint: string; later?: string }[] = [
  { kind: "page", label: "Page", hint: "Text, pictures and callouts" },
  { kind: "video", label: "Video", hint: "With captions and a transcript" },
  { kind: "document", label: "Document", hint: "A PDF to read or download" },
  { kind: "scorm", label: "Course package", hint: "A .zip from an authoring tool: SCORM, cmi5 or xAPI" },
  { kind: "check", label: "Knowledge check", hint: "Practice questions; never counts" },
  { kind: "exam", label: "Exam", hint: "Questions drawn by topic; counts towards completion" },
  { kind: "example", label: "Worked example", hint: "A task worked through step by step, with the reasons" },
  { kind: "scenario", label: "Scenario", hint: "A situation at work with decisions to take" },
  { kind: "slides", label: "Slides", hint: "A slide deck as a PDF, with its notes" },
  { kind: "audio", label: "Audio", hint: "An audio recording with a transcript" },
  {
    kind: "evidence",
    label: "Evidence task",
    hint: "Something learners do at work, hand in and have marked",
  },
  { kind: "live", label: "Live session", hint: "A session learners book a place on, in a room or online" },
  { kind: "form", label: "Feedback form", hint: "A short survey" },
];

export const kindLabel = (k: ItemKind) => ITEM_KINDS.find((x) => x.kind === k)?.label ?? k;

/** A fresh id for a module, item or block, made in the browser or on the server. */
export function newId(): string {
  return crypto.randomUUID().slice(0, 18);
}

export function newItem(kind: ItemKind, title?: string): Item {
  const common = {
    id: newId(),
    title: title ?? `New ${kindLabel(kind).toLowerCase()}`,
    required: kind !== "check" && kind !== "form",
  };
  switch (kind) {
    case "page":
      return { ...common, kind, blocks: [{ id: newId(), type: "text", text: "" }], doneWhen: "end" };
    case "video":
      return { ...common, kind, fileKey: "", fileName: "", captionsKey: "", transcript: "" };
    case "document":
      return { ...common, kind, fileKey: "", fileName: "", description: "" };
    case "exam":
      return {
        ...common,
        kind,
        intro: "",
        plan: [],
        passMark: 70,
        passMarkNote: "",
        attempts: 3,
        waitHours: 0,
        timeLimitMinutes: null,
        navigation: "free",
        shuffleQuestions: true,
        feedback: "topics",
        answersWhen: "final",
        retakeModules: [],
        integrity: { ...INTEGRITY_DEFAULTS },
      };
    case "check":
      return {
        ...common,
        kind,
        required: false,
        intro: "",
        mode: "chosen",
        questionIds: [],
        bankId: "",
        topic: "",
        drawCount: 5,
      };
    case "scorm":
      return {
        ...common,
        kind,
        packageId: "",
        packageName: "",
        packageTitle: "",
        packageVersion: "",
        packageRev: 1,
        doneWhen: "either",
        passMark: null,
        attempts: null,
        scoreCounts: "best",
      };
    case "scenario":
      return {
        ...common,
        kind,
        situation: "",
        steps: [
          {
            id: newId(),
            prompt: "",
            choices: [0, 1, 2].map((n) => ({ id: newId(), text: "", best: n === 0, result: "" })),
          },
        ],
        end: "",
      };
    case "example":
      return { ...common, kind, intro: "", steps: [{ id: newId(), text: "", why: "" }], tryLast: 0 };
    case "slides":
      return { ...common, kind, fileKey: "", fileName: "", notes: "" };
    case "audio":
      return { ...common, kind, fileKey: "", fileName: "", transcript: "" };
    case "evidence":
      return { ...common, kind, task: "", criteria: [""], handIn: "" };
    case "live":
      return { ...common, kind, startsAt: "", place: "", joinLink: "", details: "" };
    case "form":
      return { ...common, kind, intro: "", questions: [], comment: true };
  }
}

/**
 * The readiness survey (decision 0074): a few questions about whether learners understood the course and are ready to
 * use it at work, each answered in words rather than a score, in place of asking whether they enjoyed it.
 */
export function readinessSurvey(): Pick<Extract<Item, { kind: "form" }>, "intro" | "questions" | "comment"> {
  const q = (text: string, choices: string[]) => ({ id: newId(), text, choices });
  return {
    intro: "A few quick questions about using what you learned. There are no right answers.",
    questions: [
      q("How well do you understand what this course covered?", [
        "I'm still unsure about some of it",
        "I understand the main points",
        "I could explain it to someone else",
      ]),
      q("How ready are you to use this at work?", [
        "Not ready yet",
        "Ready with some help",
        "Ready to use it on my next shift",
      ]),
      q("How likely are you to do things differently now?", [
        "I'll carry on as before",
        "I'll try some of it",
        "I'll change how I work",
      ]),
      q("What support will you need afterwards?", [
        "None",
        "A reminder or a checklist",
        "Time with my manager or a colleague",
      ]),
    ],
    comment: true,
  };
}

/**
 * A module whose title is empty or only a place ("Module 2", or a bare "7") has no title of its own: it is shown by
 * its number alone, never as "Module 2 · Module 2" or "Module 2 · 7".
 */
export const placeholderTitle = (title: string) => !title.trim() || /^(module\s+)?\d+$/i.test(title.trim());
/** "Module 2 · Handling complaints", or "Module 2" alone for a module with no title of its own. */
export const moduleHeading = (n: number, title: string) =>
  placeholderTitle(title) ? `Module ${n}` : `Module ${n} · ${title.trim()}`;
/** The module's own title, or "" when it has none. */
export const ownTitle = (title: string) => (placeholderTitle(title) ? "" : title.trim());
/** What to call the module where one name is shown: its own title, or "Module 2" while it has none. */
export const moduleName = (n: number, title: string) => ownTitle(title) || `Module ${n}`;

/** A new module: with no title of its own unless one is given, as it is numbered by its place. */
export function newModule(title = "", items: Item[] = []): Module {
  return { id: newId(), title, intro: "", opens: "after-previous", opensOn: "", items };
}

export function blankCourse(title = "Untitled course"): Course {
  return {
    details: {
      title,
      shortDescription: "",
      description: "",
      outcomes: [],
      category: "",
      tags: [],
      code: "",
      durationMinutes: null,
      level: "",
      cpdHours: null,
      imageKey: "",
      imageAlt: "",
      icon: null,
      cover: null,
      shortName: "",
      audience: "",
    },
    access: {
      visibility: "groups",
      groupIds: [],
      rule: { conditions: [], message: "" },
      selfEnrol: false,
      canLeave: false,
    },
    rules: {
      order: "module",
      completion: "required",
      dueKind: "none",
      dueDays: null,
      dueDate: "",
      accessDays: null,
      certificate: "standard",
      certificateMonths: null,
      newVersion: "stay",
    },
    modules: [newModule()],
  };
}

/** The built-in shapes a new course can start from (templates add to these). */
export const SHAPES = [
  { key: "blank", label: "Blank course", hint: "One empty module to start from" },
  {
    key: "scorm",
    label: "A single course package",
    hint: "SCORM, cmi5 or xAPI, from an authoring tool",
  },
  {
    key: "modules",
    label: "Modules with knowledge checks and a final exam",
    hint: "Three modules, each ending in practice questions, then an exam",
  },
] as const;
export type ShapeKey = (typeof SHAPES)[number]["key"];

export function courseFromShape(shape: ShapeKey, title: string): Course {
  const c = blankCourse(title);
  if (shape === "scorm") {
    c.modules = [newModule("Course", [newItem("scorm", "Course package")])];
    c.rules.completion = "required";
  }
  if (shape === "modules") {
    c.modules = [1, 2, 3].map(() =>
      newModule("", [newItem("page", "Introduction"), newItem("check", "Check your understanding")]),
    );
    c.modules.push(newModule("Final assessment", [newItem("exam", "Final exam")]));
    c.rules.completion = "both";
  }
  return c;
}

/** Gives every module, item and block a new id: used when copying a course or making one from a template. */
export function withNewIds(c: Course): Course {
  // A check's "Go over it" points at an item by its id, so it follows that item to its new id.
  const ids = new Map(c.modules.flatMap((m) => m.items.map((it) => [it.id, newId()] as const)));
  // A background names the modules and pages it is on, so it follows them to their new ids.
  const moduleIds = new Map(c.modules.map((m) => [m.id, newId()] as const));
  const bg = c.theme?.background;
  return {
    ...c,
    ...(c.theme && bg
      ? {
          theme: {
            ...c.theme,
            background: {
              ...bg,
              moduleIds: bg.moduleIds.flatMap((id) => moduleIds.get(id) ?? []),
              itemIds: bg.itemIds.flatMap((id) => ids.get(id) ?? []),
            },
          },
        }
      : {}),
    modules: c.modules.map((m) => ({
      ...m,
      id: moduleIds.get(m.id) ?? newId(),
      items: m.items.map((it) =>
        it.kind === "page"
          ? { ...it, id: ids.get(it.id) ?? newId(), blocks: it.blocks.map((b) => ({ ...b, id: newId() })) }
          : it.kind === "check"
            ? {
                ...it,
                id: ids.get(it.id) ?? newId(),
                ...(it.goOver ? { goOver: ids.get(it.goOver) ?? "" } : {}),
              }
            : { ...it, id: ids.get(it.id) ?? newId() },
      ),
    })),
  };
}

/** The stage of the course builder a check belongs to, which is where it is put right. */
export type ReadyStage = "brief" | "outline" | "content" | "test" | "look" | "publish";
export type ReadyCheck = {
  ok: boolean;
  text: string;
  /** "details", a module's id or an item's id. */
  target: string;
  stage: ReadyStage;
  /** Something not there yet, or something wrong with what is there. */
  level: "missing" | "problem";
  /** The block on a page the check is about, when it is about one: Fix selects it. */
  block?: string;
};

/**
 * Whether a kind of block from an add-on can be drawn on this site now: its add-on is built in, switched on and
 * works with the version the site runs. Left out, none can.
 */
export type AddonBlockCheck = (addon: string, key: string) => boolean;

/**
 * Course packages that hold the course back (docs/features/package-checks.md, "Holding back"), by package id: not
 * found, not checked yet, or the number of checks failed with no exception recorded. Worked out on the server and sent
 * to the builder, so Checks, Ready to send and the send step read the same list. Empty when the site does not hold
 * courses back.
 */
export type PackageHolds = Record<string, "missing" | "unchecked" | number>;

/** What must be true before a course can go for review, in plain words, each pointing at where to fix it. */
export function readiness(
  c: Course,
  addonBlock: AddonBlockCheck = () => false,
  packageHolds: PackageHolds = {},
): ReadyCheck[] {
  const d = c.details;
  const checks: ReadyCheck[] = [];
  // The block being checked, while the blocks of a page are gone through.
  let block: string | undefined;
  const add = (
    ok: boolean,
    text: string,
    target: string,
    stage: ReadyStage,
    level: ReadyCheck["level"] = "missing",
  ) => checks.push({ ok, text, target, stage, level, ...(block ? { block } : {}) });
  add(d.title.trim() !== "" && d.title !== "Untitled course", "Give the course a title", "details", "brief");
  add(d.shortDescription.trim() !== "", "Add a short description", "details", "brief");
  add(
    d.outcomes.some((o) => o.trim()),
    "Add at least one learning outcome",
    "details",
    "brief",
  );
  // A course image is no longer asked for: every course has an icon and a cover (decision 0017).
  if (c.access.visibility === "rule")
    add(
      c.access.rule.conditions.length > 0,
      "Add at least one condition to the rule for who can take the course",
      "details",
      "publish",
    );
  if (c.access.visibility === "groups")
    add(
      c.access.groupIds.length > 0,
      "Choose which groups can see the course, or make it visible to everyone",
      "details",
      "publish",
    );
  if (c.modules.length === 0) add(false, "Add a module", "details", "outline");
  const hasExam = c.modules.some((m) => m.items.some((i) => i.kind === "exam"));
  if (c.rules.completion !== "required")
    add(hasExam, "The course is completed by an exam, but has no exam", "details", "test", "problem");
  // An item whose title another item shares is named with its part too, so two lines never read the same.
  const titleOf = (it: Item) => it.title || kindLabel(it.kind);
  const seen = new Map<string, number>();
  for (const it of c.modules.flatMap((m) => m.items)) seen.set(titleOf(it), (seen.get(titleOf(it)) ?? 0) + 1);
  for (const [mi, m] of c.modules.entries()) {
    // A module needs no title of its own: without one it is shown by its number (decision 0072).
    const own = ownTitle(m.title);
    const mod = own ? `"${own}"` : `Module ${mi + 1}`;
    if (m.items.length === 0) add(false, `${mod} has nothing in it`, m.id, "outline");
    for (const [ii, it] of m.items.entries()) {
      // Two items of one title in the same module are told apart by their place in it too.
      const twinHere = m.items.filter((x) => titleOf(x) === titleOf(it)).length > 1;
      const name = `"${titleOf(it)}"${
        twinHere
          ? ` (item ${ii + 1} in Module ${mi + 1})`
          : (seen.get(titleOf(it)) ?? 0) > 1
            ? ` in Module ${mi + 1}`
            : ""
      }`;
      const stage: ReadyStage = it.kind === "check" || it.kind === "exam" ? "test" : "content";
      if (!it.title.trim()) add(false, `An item in ${mod} has no title`, it.id, "outline");
      if (it.kind === "page") {
        if (!it.blocks.some(blockFilled)) add(false, `The page ${name} is empty`, it.id, stage);
        for (const b of it.blocks) {
          block = b.id;
          // A picture block with no picture is left out for learners, so the designer is told it is still to add.
          if (b.type === "image" && !b.imageKey)
            add(false, `A picture on ${name} has no file yet`, it.id, stage);
          if (b.type === "image" && b.imageKey && !b.alt.trim())
            add(
              false,
              `A picture on ${name} has no description for people who cannot see it`,
              it.id,
              stage,
              "problem",
            );
          if (b.type === "image" && b.imageKey && b.beside && !b.description?.trim())
            add(
              false,
              `A picture beside the words on ${name} has no written description`,
              it.id,
              stage,
              "problem",
            );
          // A table's headings are read out with every cell under them (WCAG 1.3.1), so none can be empty.
          if (b.type === "table" && b.header && (b.rows[0] ?? []).some((c) => !c.trim()))
            add(false, `A table on ${name} has a column with no heading`, it.id, stage, "problem");
          if (b.type === "table" && !b.rows.slice(b.header ? 1 : 0).some((r) => r.some((c) => c.trim())))
            add(false, `A table on ${name} has nothing in it yet`, it.id, stage);
          if (b.type === "video") {
            // Named by its title or its file, so two videos on one page can be told apart.
            const called = b.caption.trim() || b.fileName;
            const video = called ? `The video "${called}"` : "A video";
            if (!b.fileKey) add(false, `A video on ${name} has no file yet`, it.id, stage);
            else {
              if (!b.captionsKey) add(false, `${video} on ${name} has no captions`, it.id, stage, "problem");
              if (!b.transcript.trim())
                add(false, `${video} on ${name} has no transcript`, it.id, stage, "problem");
            }
          }
          if (b.type === "document" && !b.fileKey)
            add(false, `A document on ${name} has no file yet`, it.id, stage);
          if (
            b.type === "steps" &&
            (b.steps.length === 0 || b.steps.some((x) => !`${x.title}${x.text}`.trim()))
          )
            add(false, `A list of steps on ${name} has an empty step`, it.id, stage, "problem");
          if (b.type === "example" && (b.steps.length === 0 || b.steps.some((x) => !x.text.trim())))
            add(false, `The worked example on ${name} needs its steps`, it.id, stage, "problem");
          if (b.type === "addon" && !b.keep && !addonBlock(b.addon, b.key))
            add(
              false,
              `The block "${b.label}" from ${b.name} on ${name} is not available on this site: remove it, or keep it knowingly`,
              it.id,
              stage,
              "problem",
            );
          if (b.type === "question") {
            const right = b.options.filter((o) => o.correct).length;
            if (!b.text.trim() || b.options.length < 2 || b.options.some((o) => !o.text.trim()))
              add(
                false,
                `A quick question on ${name} needs its question and at least two answers`,
                it.id,
                stage,
                "problem",
              );
            else if (right !== 1)
              add(
                false,
                `A quick question on ${name} needs exactly one right answer`,
                it.id,
                stage,
                "problem",
              );
          }
        }
        block = undefined;
      }
      if (it.kind === "video") {
        if (!it.fileKey) add(false, `Upload the video for ${name}`, it.id, stage);
        else if (!it.captionsKey) add(false, `The video ${name} has no captions`, it.id, stage, "problem");
        if (it.fileKey && !it.transcript.trim())
          add(false, `The video ${name} has no transcript`, it.id, stage, "problem");
      }
      if (it.kind === "document" && !it.fileKey) add(false, `Upload the document for ${name}`, it.id, stage);
      if (it.kind === "exam" && (it.plan.length === 0 || it.plan.some((p) => !p.bankId)))
        add(false, `Set out which questions the exam ${name} draws (its plan)`, it.id, stage);
      if (it.kind === "check" && (it.mode === "chosen" ? it.questionIds.length === 0 : !it.bankId))
        add(false, `Choose the questions for the knowledge check ${name}`, it.id, stage);
      if (it.kind === "scorm" && !it.packageId)
        add(false, `Upload the course package for ${name}`, it.id, stage);
      // The same hold the send step makes (docs/features/package-checks.md), so ready never disagrees with send.
      const hold = it.kind === "scorm" && it.packageId ? packageHolds[it.packageId] : undefined;
      if (hold === "missing")
        add(false, `The course package for ${name} could not be found: upload it again`, it.id, stage);
      else if (hold === "unchecked")
        add(false, `The course package for ${name} has not been checked yet: upload it again`, it.id, stage);
      else if (typeof hold === "number")
        add(
          false,
          `The course package for ${name} failed ${hold} check${hold === 1 ? "" : "s"}: fix ${
            hold === 1 ? "it" : "them"
          } in the tool that made it, or an administrator can accept an exception on its checks page`,
          it.id,
          stage,
        );
      if (it.kind === "slides" && !it.fileKey) add(false, `Upload the slides for ${name}`, it.id, stage);
      if (it.kind === "audio") {
        if (!it.fileKey) add(false, `Upload the recording for ${name}`, it.id, stage);
        else if (!it.transcript.trim())
          add(false, `The recording ${name} has no transcript`, it.id, stage, "problem");
      }
      if (it.kind === "example" && (it.steps.length === 0 || it.steps.some((x) => !x.text.trim())))
        add(false, `The worked example ${name} needs its steps`, it.id, stage);
      if (it.kind === "scenario") {
        if (!it.situation.trim()) add(false, `The scenario ${name} needs its situation`, it.id, stage);
        if (
          it.steps.length === 0 ||
          it.steps.some(
            (x) =>
              !x.prompt.trim() ||
              x.choices.length < 2 ||
              x.choices.some((c) => !c.text.trim() || !c.result.trim()),
          )
        )
          add(
            false,
            `Each decision in the scenario ${name} needs its question, choices and what happens`,
            it.id,
            stage,
          );
        else if (it.steps.some((x) => x.choices.filter((c) => c.best).length !== 1))
          add(false, `Each decision in the scenario ${name} needs one best choice`, it.id, stage, "problem");
        else {
          const gap = scenarioGap(it);
          if (gap) add(false, `In the scenario ${name}, ${gap}`, it.id, stage, "problem");
        }
      }
      if (it.kind === "evidence" && !it.task.trim())
        add(false, `Enter instructions for the evidence task ${name}`, it.id, stage);
      if (it.kind === "live" && (!it.startsAt || (!it.place.trim() && !it.joinLink)))
        add(false, `Give the date, time and place or link of the live session ${name}`, it.id, stage);
      if (
        it.kind === "form" &&
        (it.questions.length === 0 ||
          it.questions.some((q) => !q.text.trim() || q.choices.filter((c) => c.trim()).length < 2))
      )
        add(
          false,
          `Each question on the feedback form ${name} needs its words and at least two answers`,
          it.id,
          stage,
        );
      const later = ITEM_KINDS.find((k) => k.kind === it.kind)?.later;
      if (later) add(false, `${name} needs setting up (${later.toLowerCase()})`, it.id, stage);
    }
  }
  return checks;
}

export const isReady = (c: Course, addonBlock?: AddonBlockCheck, packageHolds?: PackageHolds) =>
  readiness(c, addonBlock, packageHolds).every((r) => r.ok);

/** When the course is due and when access ends, in a sentence or two (the reviewer's Settings and the summary). */
export function dueWords(c: Course): string {
  const r = c.rules;
  const due =
    r.dueKind === "days" && r.dueDays
      ? ` Due ${r.dueDays} days after enrolment.`
      : r.dueKind === "date" && r.dueDate
        ? ` Due by ${new Date(`${r.dueDate}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}.`
        : " No due date.";
  const access = r.accessDays ? ` Access ends ${r.accessDays} days after enrolment.` : "";
  return `${due}${access}`.trim();
}

/** CPD hours in words, one hour said in the singular: "1 CPD hour", "1.5 CPD hours". */
export const cpdWords = (hours: number) => `${hours} CPD ${hours === 1 ? "hour" : "hours"}`;

/** The course rules read back as plain sentences, shown beside the settings. */
export function rulesSummary(c: Course): string {
  const r = c.rules;
  const order = {
    module: "Learners go through the modules in order",
    any: "Learners can take the items in any order",
    sequence: "Learners take every item strictly in sequence",
  }[r.order];
  const done = {
    required: "and finish when every required item is done",
    exam: "and finish when they pass the final exam",
    both: "and finish when every required item is done and the final exam is passed",
  }[r.completion];
  const dueAndAccess = ` ${dueWords(c)}`;
  const cert =
    r.certificate === "standard"
      ? ` Certificate on completion${c.details.cpdHours ? `, ${cpdWords(c.details.cpdHours)}` : ""}${r.certificateMonths ? `, lasting ${monthsText(r.certificateMonths)}` : ""}.`
      : " No certificate.";
  return `${order} ${done}.${dueAndAccess}${cert}`;
}

export type CourseState = "draft" | "in_review" | "approved";
export const stateLabel: Record<CourseState, string> = {
  draft: "Draft",
  in_review: "In review",
  approved: "Approved",
};
