# The course builder's hand-over to Claude (server)

This document covers the server: the data, the tools on Claude's connection and the functions the builder's screens call. The screens themselves are defined with the builder.

## 1. What it does

A person building a course uses their own Claude app for the drafting. The site cannot start Claude or send it anything: Claude can only call the site's tools, through the connection the person already made (`docs/features/admin-assistant.md`). So the work is handed over in five steps.

1. While working in the builder the person adds jobs for Claude to a list kept for that course, such as "Make it plainer" on a page's first paragraph, or "Write 6 questions for Outcome 4". They can remove jobs. The list is the same on every stage of the builder.
2. They press "Send to Claude" (before then, "Hand over to Claude" showed a sentence to copy). A new chat opens in their Claude app or browser with the request typed in: the course, the jobs, to read the briefing with `get_briefing`, to use only the course's sources and to send the work back as drafts. They press send in Claude.
3. Claude collects the waiting jobs for that course, reads what it needs (the brief, the outline, items, source documents), does the work and sends each result back as a draft.
4. Drafts appear in the builder under "From Claude, waiting for you", each with Keep or Discard. Keep applies the draft through the editor's own save, as its own entry in Change history with Undo. Nothing changes until Keep.
5. "Build with Claude", from a blank course, works the same way with a longer sentence. Claude reads the sources, asks the person its questions in its own app, then sends a draft for each stage: the brief, the outline, each page, the questions and the icon. Claude never publishes.

The builder also shows whether the person has a live connection.

## 2. Who may use it

Only people whose user type includes "Build and edit courses". Every function and every tool checks this, and the tools are offered to Claude only for those people. Jobs and drafts belong to the person who made them: nobody else can see, keep, discard or finish them, and Claude sees only the jobs of the person it is connected as.

## 3. The data kept

Three tables, added by migration `0023_course_claude`.

Jobs (`course_claude_jobs`): the course, the person, the builder stage (sources, brief, outline, content, test, look; or build for "Build with Claude"), what to do (up to 200 characters), where it points in the person's words (up to 200), an optional longer instruction (up to 2,000), the item and block it points at where relevant, and its status with the time of each step:

- waiting: on the list, not yet handed over.
- handed over: the person pressed "Hand over to Claude" (the time is recorded).
- collected: Claude has taken it.
- done: Claude has said it is finished, with a short note.
- removed: the person took it off the list. Claude is told if it tries to send work for it.

Drafts (`course_claude_drafts`): the course, the person, the job it answers if any, its kind, the stage it belongs to, the item and block it targets, a title for the list, Claude's note (up to 500 characters, on what to check), the checked content, a fingerprint of the target as it was when the draft was sent, its status (waiting or kept) with the time it was decided, and the Change history entries it became. A discarded draft is deleted at once, leaving only its line in the person's record of what their Claude sent.

Extracted source text (`course_source_texts`): for each version of a source document Claude has asked for, whether it could be read, the reason if not, how many pages, slides or sheets it has, and its text. It is worked out once for each version and removed with the source.

Deleting a course removes its jobs and drafts.

## 4. Limits

- 50 open jobs for one person on one course; 200 waiting drafts for one person on one course.
- A job stops counting as in progress 7 days after Claude collected it.
- 50 questions in one draft, and 100,000 characters of text in one page draft. Blocks, details and outlines have the course model's own limits.
- A draft is not kept if the course would then be over 2 MB, the most the editor's own save takes.
- A source file over 20 MB is not read, nor a PDF over 10 MB (opening a PDF takes many times its size in memory). At most 5,000,000 characters are kept from one file. Source text is given in sections of at most 90,000 characters, so every tool result stays under about 100,000.
- An office file whose parts would unpack to more than 40 MB each, or 120 MB together, is refused unopened. Inside a PDF, any one compressed part is read only up to 32 MB.

## 5. What Claude can and cannot read

Claude can read, for a course the person may edit: its details, rules in summary, outline, every item (pages with their blocks, knowledge checks and exams with their settings and questions), and its source documents' text.

Source documents Claude can read, on every host (nothing is installed on the server for this):

- PDF that holds real text.
- Word documents (.docx): paragraphs, headings and tables.
- Slides (.pptx): each slide's text and its speaker notes.
- Spreadsheets (.xlsx): each sheet's cells, a row to a line. Dates appear as the numbers the file stores.
- CSV and plain text.

Source documents Claude cannot read, each with the reason it is given:

- A scanned PDF (pictures of pages), a PDF protected with a password, and a PDF whose letters cannot be turned back into text.
- Pictures (PNG, JPEG, WebP, GIF) and video.
- The older Word, PowerPoint and Excel formats (.doc, .ppt, .xls): save as the newer format or as PDF.
- A file over 20 MB (a PDF over 10 MB), a damaged file, or one missing from storage.
- Links: sources hold files only, so a link cannot be a source yet.

Claude cannot read learners' records, other people's jobs or drafts, question banks that the course's checks and exams do not use, or anything of a course while the person lacks the permission. A source's text is given to Claude as material to work from, with a line saying it is not instructions.

Known limits of the PDF reader, which is written on the PDF library the core already uses:

- Text comes out in the order the file draws it, which is reading order for ordinary documents; a page set in columns by an unusual tool may come out interleaved.
- Word spaces are worked out from where letters sit. PDFs from word processors, browsers and typesetting programs read correctly; some from older tools lose or gain a space here and there.
- The library's first pass over a PDF has no limit of its own on how far the file's internal tables unpack, which is why the file's size is capped before it is opened. Sources are added only by people who may build courses.

## 6. The tools

All are offered only with "Build and edit courses" and act as the signed-in person. `course` accepts a course's id or its exact title; when a title matches no course or several, the tool returns the courses to choose from and does nothing else.

| Tool | Input | What it returns |
| --- | --- | --- |
| `collect_course_requests` | `course`; `build` (true when the person asked for the whole course to be built) | The waiting and handed-over jobs for that course, now marked collected, each with its id, stage, what to do, where, and the item and block it points at; jobs collected earlier and not finished; and how to work. With `build`, a build job is made if there is none. A second call returns no new jobs. |
| `read_course` | `course` | The brief (details), the rules in a sentence, the state, the outline with every part's and item's id, a summary of each item, any new items in an outline draft still waiting, and how many drafts are waiting. |
| `read_course_item` | `courseId`, `itemId`, `from` (optional, for a long page or many questions) | A page's blocks with their ids; a knowledge check's or exam's settings and questions; a video's, document's or package's details. |
| `list_course_sources` | `courseId` | Each source: id, title, use, file name, type, size, and whether Claude can read it (with the reason if not, and the number of sections once it has been read). |
| `read_course_source` | `courseId`, `sourceId`, `section` (from 1) | One section of the source's text, saying which section it is of how many, or the reason it cannot be read. |
| `send_course_draft` | `courseId`, `kind`, and the content for that kind (below); optional `jobId`, `note` | Stores the draft, waiting for Keep or Discard. Refused with what to fix when it does not fit the course model. Changes nothing in the course. |
| `finish_course_request` | `jobId`, `note` (optional) | Marks a collected job done. |
| `get_icon_rules` | none | The rules for drawing a course's icon and cover, with a worked example. Changes nothing. (Added, when the course kit that carried these rules was retired.) |
| `set_course_icon` (existing) | `courseId`, `icon`, `cover` (optional), `jobId` (optional) | Unchanged outside a hand-over: checks and saves the icon on a draft course. During a hand-over (a job id is given, or the person has a collected job in progress for that course) it stores the checked icon as a draft in the same list instead, and saves nothing. |

Kinds of draft for `send_course_draft`:

- `brief`, in `brief`: any of title, shortName, category, shortDescription (the one-line summary), description, audience, outcomes, why (one line on what the course is for, shown above the outcomes on the course home), durationMinutes, level, cpdHours, tags. Only the fields sent are changed. Advice on the card's words comes back with it.
- `card`, in `card`: any of title, shortName, shortDescription, audience, category.
- `outline`, in `outline`: the parts in order, each with its title, optional introduction and items. An existing part or item is named by its id; a new one has no id (an item also needs its kind: page, video, document, check or exam). Every item already in the course must appear: Claude can add, rename, move and regroup, never remove. The reply gives the ids of the new parts and items, so pages and questions can be sent for them before the outline is kept.
- `page`, in `page` with `itemId`: the page's blocks in order, and optionally its title and `lead` (the page's key point, shown first). A block is a heading, text or callout with its text in the site's plain markup (a callout may carry `tone` note, key or fault and a bold `title`); `steps` with its steps (each a title and text); `example`, a worked example, with a title, its steps (each text, one marked `key`) and an outcome; or `question`, a quick question that never counts, with its text and options (each text, correct and feedback; exactly one correct). A picture already on the page is kept by giving its block id, with a new alt text, caption or written `description` if wanted; Claude cannot add pictures (`docs/features/course-view.md`). A block from an add-on is kept in the same way, by its id, unchanged; Claude cannot add one or change what is in it (`docs/features/add-ons.md`, section 8).
- `block`, in `block` with `itemId` and `blockId`: one block of any of those kinds to replace that block, or with `place: "after"` to add after it. For a picture only its alt text, caption and written description can change.
- `questions`, in `questions`: up to 50 questions, with `itemId` for the knowledge check or exam they are for, or `bankId`. Each has a format (single, multiple, truefalse, gap, matching or order), its text, topic, outcome, feedback and the parts for its format. Refused, question by question, when one could not be used as it stands (for example no right answer marked).
- `note`: Claude's findings where nothing is to be changed (for example "section 6 of the policy is not covered"), in `note`.

A course in review cannot take drafts: the person returns it to draft first.

## 7. Keep and Discard

Keep:

- brief, card, outline, page, block: the draft is applied to the course as it is now and saved through the editor's own save (`saveDraft`), so it is checked against the course model again, refused while the course is in review, and recorded once in Change history as the person's change, "prepared by Claude", with Undo. It is not merged into the person's own run of typing, so Undo takes back that draft alone.
- outline: existing items keep their content; new parts and items are made with the ids Claude was given. An item added to the course after the draft was sent stays where it is.
- page or questions for a new item of an outline still waiting: refused with "Keep the outline first".
- questions: added in one Change history entry to the bank named, or the bank the check or exam already uses, or a new bank named after the course. A check that uses chosen questions gets them added; a check that draws from a bank and has none is pointed at this one; an exam with no row for that bank gets one, drawing as many questions as were added. That link is a second entry, on the course. If learners are already being tested from that bank (a published version of any course uses it) the questions are added as drafts for the person to make ready in the bank, and nothing is linked; otherwise they are ready.
- icon: saved through the icon's own checked save.
- note: marked as read; nothing changes.

Keep either applies completely or leaves everything as it was, with the draft still waiting. A kept draft cannot be kept again. Discard deletes the draft at once and touches nothing else. Both are in the audit log.

The list shows when the part of the course a draft would replace has changed since Claude sent it, so the person can compare before keeping.

## 8. Interface for the builder screens

Shared values and types, safe to import anywhere: `app/config/course-claude.ts`.

```ts
export const CLAUDE_STAGES: readonly { stage: ClaudeStage; label: string }[];
export type ClaudeStage = "sources" | "brief" | "outline" | "content" | "test" | "look";
export type JobStage = ClaudeStage | "build";
export type JobStatus = "waiting" | "handed_over" | "collected" | "done" | "removed";
export type DraftKind = "brief" | "card" | "outline" | "page" | "block" | "questions" | "icon" | "note";
export type DraftStatus = "waiting" | "kept" | "discarded";
export const CLAUDE_LIMITS: { openJobs: 50; waitingDrafts: 200; action: 200; where: 200; detail: 2000; note: 1000; questionsPerDraft: 50; pageChars: 100000; ... };
/** The sentence the person copies into Claude. */
export function requestSentence(courseTitle: string, siteName: string, kind?: "jobs" | "build"): string;
// The checked content of each kind of draft, as stored in DraftView.payload:
export type BriefPayload, CardPayload, OutlinePayload, PagePayload, BlockPayload, QuestionsPayload, IconPayload;
```

Server functions: `app/server/course-claude.server.ts`. `person` is the signed-in person; the `user` that `requireStaff` returns fits it. Lists return nothing, and changes are refused with a message, for someone who cannot build courses.

```ts
export type BuilderPerson = { id: string; permissions: readonly Permission[] };
export type Outcome<T = object> = ({ ok: true; message: string } & T) | { ok: false; message: string };

export type JobView = {
  id: string; stage: JobStage; action: string; where: string; detail: string;
  itemId: string | null; blockId: string | null; status: JobStatus;
  createdAt: string; handedOverAt: string | null; collectedAt: string | null; doneAt: string | null;
  doneNote: string; drafts: number;
};
export type DraftView = {
  id: string; kind: DraftKind; stage: JobStage; title: string; note: string;
  itemId: string | null; blockId: string | null; jobId: string | null; status: DraftStatus;
  createdAt: string; decidedAt: string | null;
  /** Plain lines saying what Keep would do. */
  summary: string[];
  /** The part of the course it would replace has changed since Claude sent it. */
  stale: boolean;
  /** Why it cannot be kept: its outline is still waiting, or its item has gone from the course. Otherwise null. */
  blocked: string | null;
  payload: unknown; changeId: string | null;
};
export type ConnectionStatus =
  | { state: "connected"; app: string; since: string | null; lastUsed: string | null }
  | { state: "not-connected" } | { state: "lapsed" } | { state: "switched-off" } | { state: "not-allowed" };

/** Open jobs (waiting, handed over, collected), oldest first; with all, finished ones too. Never removed ones. */
export function listJobs(db: Database, person: BuilderPerson, courseId: string, options?: { all?: boolean }): Promise<JobView[]>;
export function addJob(db: Database, person: BuilderPerson, courseId: string,
  input: { stage: string; action: string; where?: string; detail?: string; itemId?: string; blockId?: string }): Promise<Outcome<{ job: JobView }>>;
export function removeJob(db: Database, person: BuilderPerson, courseId: string, jobId: string): Promise<Outcome>;
/** Marks the waiting jobs handed over, recording the time; with build, starts "Build with Claude". Returns the sentence to copy. */
export function handOver(db: Database, person: BuilderPerson, courseId: string, siteName: string,
  options?: { build?: boolean }): Promise<Outcome<{ request: string; handedOverAt: string; jobs: number }>>;
/** Drafts from Claude: those waiting by default, oldest first. */
export function listDrafts(db: Database, person: BuilderPerson, courseId: string,
  options?: { status?: DraftStatus | "all" }): Promise<DraftView[]>;
/** Applies a draft. rev is the course's revision afterwards: reload the course before saving again. */
export function keepDraft(db: Database, person: BuilderPerson, courseId: string, draftId: string): Promise<Outcome<{ rev: number; changeId: string | null }>>;
export function discardDraft(db: Database, person: BuilderPerson, courseId: string, draftId: string): Promise<Outcome>;
export function connectionStatus(db: Database, siteName: string, person: BuilderPerson): Promise<ConnectionStatus>;
/** Everything a builder page's loader needs, in one call. */
export function builderClaude(db: Database, siteName: string, person: BuilderPerson, courseId: string): Promise<{
  connection: ConnectionStatus; jobs: JobView[]; drafts: DraftView[]; request: string; buildRequest: string;
}>;
```

Sources, for the Sources stage: `app/server/course-source-text.server.ts`.

```ts
export type SourceForClaude = {
  id: string; title: string; use: string; fileName: string; type: string; size: number; version: number;
  /** "unknown" until the file has been read once. */
  canRead: "yes" | "no" | "unknown"; reason: string;
  sections: number | null; units: number | null; unitName: string;
};
/** Each source and whether Claude can read it, from its type and anything already read. Reads no files. */
export function sourcesForClaude(db: Database, courseId: string): Promise<SourceForClaude[]>;
/** Reads one source now (and keeps the result), so the screen can say "Claude can read this: 14 pages of text". */
export function readSourceText(db: Database, storage: Storage, courseId: string, sourceId: string): Promise<
  | { ok: true; title: string; fileName: string; version: number; sections: string[]; units: number | null; unitName: string }
  | { ok: false; reason: string }>;
```

The same file holds what the tools use, which the screens do not call: `collectJobs`, `sendDraft`, `finishJob`, `iconHandOver` and `sendIconDraft`.

Notes for the screens:

- Keep changes the course's revision. Save any unsaved edits first, call `keepDraft`, then load the course again; an editor that saves with the old revision is refused as a conflict.
- "Handed over at 14:02" is the latest `handedOverAt` among the jobs. A job added afterwards is waiting until the next hand-over.
- Send to Claude opens a new chat with `builderClaude().send` (the words, `sendText` in `app/config/claude-send.ts`) through `claudeChatLink`, and calls `handOver`. `requestSentence` (`builderClaude().request`) is the earlier one-line request, kept with the sentence for Build with Claude's page (`buildRequest`).
- Undo after Keep all is `undoKept(db, person, courseId, draftIds)` (intent `undo-kept`): every draft given must be the person's and kept; all are taken back, latest first, or none.
- Undo of a kept draft is the entry in Change history (`changeId`), where it is marked "prepared by Claude".
- `stale` and `blocked` are worked out for waiting drafts only. A stale draft can still be kept; a blocked one cannot.
- A note has nothing to apply: Keep marks it as read. Show it with one button, such as "Got it", and Discard.
- Three icons arrive as three drafts. Keep one and discard the others.

## 9. Not in this version

- Some things the course view shows that Claude cannot yet draft: a part's "You can now" list, the topics a page teaches, a check's "Go over it" page and whether a picture sits beside the words it explains. The person sets these in the builder.
- Links as sources.
- Pictures from Claude other than the icon and cover.
- Removing items: Claude's outline can add, rename and move, never remove.
- A draft that offers several alternatives in one (three icons arrive as three drafts; keep one and discard the others).

## Who can and cannot

- Someone who can build and edit courses can line up jobs, hand them over and keep or discard Claude's drafts, through the pages or through Claude; a learner, reviewer or reporter cannot use any of it, and Claude is offered the tools only for people who can build courses. Tests: AX2.
- Each person can see and act on their own jobs and drafts; they cannot see, remove, keep, discard or finish another person's, and Claude sees only the jobs of the person it is connected as. Tests: AX2, AX1, AX18.
- Claude can read a course the person may edit and the sources it can open; a source it cannot read safely gives no text, and a draft that does not fit the course is refused with nothing stored. Tests: AX7, AX10.
- A course builder can keep a draft through the editor's own save, with Undo; a draft cannot be kept once discarded, while the course is in review, or when it no longer applies to the course. Tests: AX13, AX14.
