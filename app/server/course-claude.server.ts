import { and, asc, count, desc, eq, gt, inArray, isNull, max, or, sql } from "drizzle-orm";
import { addToClaudeLink } from "~/config/claude-link";
import { buildText, sendText } from "~/config/claude-send";
import {
  applyBlock,
  applyDetails,
  applyOutline,
  applyPage,
  type BlockPayload,
  type BriefPayload,
  basisOf,
  type Checked,
  CLAUDE_LIMITS,
  checkBlock,
  checkBrief,
  checkCard,
  checkIconShape,
  checkOutline,
  checkPage,
  checkQuestions,
  DRAFT_KINDS,
  DRAFT_STAGE,
  type DraftKind,
  type DraftStatus,
  type IconPayload,
  isClaudeStage,
  type JobStage,
  type JobStatus,
  newOutlineItem,
  type OutlinePayload,
  type PagePayload,
  type QuestionsPayload,
  requestSentence,
} from "~/config/course-claude";
import { findingsText, hasProblems } from "~/config/course-icon";
import { type Course, courseSchema, type Item, newId } from "~/config/course-model";
import { wordingAdvice } from "~/config/course-wording";
import type { Permission } from "~/config/permissions";
import { type Actor, loadSettings } from "~/config/store.server";
import {
  auditEvents,
  courseClaudeDrafts,
  courseClaudeJobs,
  courseVersions,
  oauthAccessToken,
  oauthClient,
  oauthConsent,
  oauthRefreshToken,
  settingChanges,
} from "~/db/schema";
import { MCP_PATH } from "~/server/auth";
import { CONNECT_PERMISSIONS } from "~/server/claude.server";
import { settleArrival, wasDiscarded } from "~/server/claude-arrivals.server";
import { checkCourseArt, setCourseIcon } from "~/server/course-icons.server";
import { getCourse, type SaveOptions, saveDraft, undoCourseChange } from "~/server/courses.server";
import type { Database } from "~/server/db";
import { addQuestions, getBank, undoBankChange } from "~/server/questions.server";

/**
 * The course builder's hand-over to Claude (docs/features/course-builder-claude.md, decision 0019): the list of
 * jobs a person lines up for their own Claude, the drafts Claude sends back, and Keep and Discard. Everything
 * here is for people who may build courses, and each person sees and decides only their own jobs and drafts.
 * A draft changes nothing until its owner keeps it, and Keep goes through the editor's own save.
 */

/** The signed-in person. The `user` that `requireStaff` returns fits. */
export type BuilderPerson = { id: string; permissions: readonly Permission[] };
export type Outcome<T = object> = ({ ok: true; message: string } & T) | { ok: false; message: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_ALLOWED = "Your user type doesn't include building and editing courses.";
const NO_COURSE = "That course could not be found.";
/** How a kept draft is saved: by itself in the change history, under its own name in the audit log. */
const KEPT: SaveOptions = { separate: true, action: "course.claude-draft" };

const may = (person: BuilderPerson) => person.permissions.includes("courses.manage");
const actorOf = (person: BuilderPerson): Actor => ({ id: person.id, kind: "person" });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const allItems = (doc: Course) => doc.modules.flatMap((m) => m.items);
const findItem = (doc: Course, itemId: string | null | undefined) =>
  itemId ? allItems(doc).find((i) => i.id === itemId) : undefined;

async function audit(db: Database, person: BuilderPerson, action: string, target: string, details: object) {
  await db.insert(auditEvents).values({ actorId: person.id, actorKind: "person", action, target, details });
}

// ---- Jobs ----

type JobRow = typeof courseClaudeJobs.$inferSelect;
export type JobView = {
  id: string;
  stage: JobStage;
  /** What to do. */
  action: string;
  /** Where it points, in the person's words. */
  where: string;
  detail: string;
  itemId: string | null;
  blockId: string | null;
  status: JobStatus;
  createdAt: string;
  handedOverAt: string | null;
  collectedAt: string | null;
  doneAt: string | null;
  /** Claude's note when it finished the job. */
  doneNote: string;
  /** How many drafts Claude has sent for it. */
  drafts: number;
};

const jobView = (r: JobRow, drafts = 0): JobView => ({
  id: r.id,
  stage: r.stage as JobStage,
  action: r.action,
  where: r.whereLabel,
  detail: r.detail,
  itemId: r.itemId,
  blockId: r.blockId,
  status: r.status as JobStatus,
  createdAt: r.createdAt.toISOString(),
  handedOverAt: r.handedOverAt?.toISOString() ?? null,
  collectedAt: r.collectedAt?.toISOString() ?? null,
  doneAt: r.doneAt?.toISOString() ?? null,
  doneNote: r.doneNote,
  drafts,
});

const mine = (person: BuilderPerson, courseId: string) =>
  and(eq(courseClaudeJobs.courseId, courseId), eq(courseClaudeJobs.userId, person.id));
const activeSince = () => new Date(Date.now() - CLAUDE_LIMITS.jobActiveDays * 24 * 60 * 60 * 1000);
/** Collected by Claude and still being worked on. */
const inProgress = () =>
  and(eq(courseClaudeJobs.status, "collected"), gt(courseClaudeJobs.collectedAt, activeSince()));
/** On the list: not yet collected, or collected and still being worked on. */
const open = () => or(inArray(courseClaudeJobs.status, ["waiting", "handed_over"]), inProgress());

/** Open jobs (waiting, handed over, collected), oldest first; with `all`, finished ones too. Never removed ones. */
export async function listJobs(
  db: Database,
  person: BuilderPerson,
  courseId: string,
  options: { all?: boolean } = {},
): Promise<JobView[]> {
  if (!may(person) || !UUID.test(courseId)) return [];
  const rows = await db
    .select()
    .from(courseClaudeJobs)
    .where(
      and(mine(person, courseId), options.all ? or(open(), eq(courseClaudeJobs.status, "done")) : open()),
    )
    .orderBy(asc(courseClaudeJobs.createdAt), asc(courseClaudeJobs.id));
  if (rows.length === 0) return [];
  const sent = await db
    .select({ jobId: courseClaudeDrafts.jobId, n: count() })
    .from(courseClaudeDrafts)
    .where(
      inArray(
        courseClaudeDrafts.jobId,
        rows.map((r) => r.id),
      ),
    )
    .groupBy(courseClaudeDrafts.jobId);
  return rows.map((r) => jobView(r, sent.find((s) => s.jobId === r.id)?.n ?? 0));
}

export async function addJob(
  db: Database,
  person: BuilderPerson,
  courseId: string,
  input: {
    stage: string;
    action: string;
    where?: string;
    detail?: string;
    itemId?: string;
    blockId?: string;
  },
): Promise<Outcome<{ job: JobView }>> {
  if (!may(person)) return { ok: false, message: NOT_ALLOWED };
  const course = await getCourse(db, courseId);
  if (!course) return { ok: false, message: NO_COURSE };
  if (!isClaudeStage(input.stage)) return { ok: false, message: "Choose which stage the job is for." };
  const action = input.action.trim();
  const where = (input.where ?? "").trim();
  const detail = (input.detail ?? "").trim();
  if (!action) return { ok: false, message: "Enter what you want Claude to do." };
  if (action.length > CLAUDE_LIMITS.action)
    return {
      ok: false,
      message: `Keep the job to ${CLAUDE_LIMITS.action} characters; put more in the detail.`,
    };
  if (where.length > CLAUDE_LIMITS.where)
    return { ok: false, message: `Keep where it points to ${CLAUDE_LIMITS.where} characters.` };
  if (detail.length > CLAUDE_LIMITS.detail)
    return {
      ok: false,
      message: `Keep the detail to ${CLAUDE_LIMITS.detail.toLocaleString("en-GB")} characters.`,
    };
  const itemId = input.itemId || null;
  const blockId = input.blockId || null;
  const item = findItem(course.doc, itemId);
  if (itemId && !item) return { ok: false, message: "That item is not in this course." };
  if (blockId && !(item?.kind === "page" && item.blocks.some((b) => b.id === blockId)))
    return { ok: false, message: "That block is not on that page." };
  const openNow = await db
    .select()
    .from(courseClaudeJobs)
    .where(and(mine(person, courseId), open()));
  if (
    openNow.some(
      (j) =>
        j.status === "waiting" &&
        j.stage === input.stage &&
        j.action === action &&
        j.whereLabel === where &&
        j.itemId === itemId &&
        j.blockId === blockId,
    )
  )
    return { ok: false, message: "That job is already on the list." };
  if (openNow.length >= CLAUDE_LIMITS.openJobs)
    return {
      ok: false,
      message: `The list holds ${CLAUDE_LIMITS.openJobs} jobs at most. Hand these over, or remove some, first.`,
    };
  const [row] = await db
    .insert(courseClaudeJobs)
    .values({
      courseId: course.id,
      userId: person.id,
      stage: input.stage,
      action,
      whereLabel: where,
      detail,
      itemId,
      blockId,
    })
    .returning();
  if (!row) throw new Error("The job could not be added.");
  return { ok: true, message: "Added to the list for Claude.", job: jobView(row) };
}

export async function removeJob(
  db: Database,
  person: BuilderPerson,
  courseId: string,
  jobId: string,
): Promise<Outcome> {
  if (!may(person)) return { ok: false, message: NOT_ALLOWED };
  if (!UUID.test(courseId) || !UUID.test(jobId))
    return { ok: false, message: "That job is not on your list." };
  const removed = await db
    .update(courseClaudeJobs)
    .set({ status: "removed", removedAt: new Date() })
    .where(
      and(
        mine(person, courseId),
        eq(courseClaudeJobs.id, jobId),
        inArray(courseClaudeJobs.status, ["waiting", "handed_over", "collected"]),
      ),
    )
    .returning({ status: courseClaudeJobs.status });
  if (removed.length === 0) return { ok: false, message: "That job is not on your list." };
  return { ok: true, message: "Removed from the list." };
}

/**
 * Marks the waiting jobs handed over, recording the time, and returns the sentence to copy into Claude. With
 * `build` it starts "Build with Claude": one job that covers the whole course.
 */
export async function handOver(
  db: Database,
  person: BuilderPerson,
  courseId: string,
  siteName: string,
  options: { build?: boolean } = {},
): Promise<Outcome<{ request: string; handedOverAt: string; jobs: number }>> {
  if (!may(person)) return { ok: false, message: NOT_ALLOWED };
  const course = await getCourse(db, courseId);
  if (!course) return { ok: false, message: NO_COURSE };
  const now = new Date();
  if (options.build) {
    const [building] = await db
      .select({ id: courseClaudeJobs.id })
      .from(courseClaudeJobs)
      .where(and(mine(person, course.id), open(), eq(courseClaudeJobs.stage, "build")))
      .limit(1);
    if (!building)
      await db.insert(courseClaudeJobs).values({
        courseId: course.id,
        userId: person.id,
        stage: "build",
        action: "Build this course",
        whereLabel: "The whole course",
      });
  }
  const handed = await db
    .update(courseClaudeJobs)
    .set({ status: "handed_over", handedOverAt: now })
    .where(and(mine(person, course.id), eq(courseClaudeJobs.status, "waiting")))
    .returning({ id: courseClaudeJobs.id });
  const [already] = await db
    .select({ n: count(), at: max(courseClaudeJobs.handedOverAt) })
    .from(courseClaudeJobs)
    .where(and(mine(person, course.id), eq(courseClaudeJobs.status, "handed_over")));
  const total = already?.n ?? 0;
  if (total === 0 && !options.build)
    return { ok: false, message: "There is nothing on the list to hand over. Add a job first." };
  if (handed.length)
    await audit(db, person, "claude.hand-over", course.title, {
      courseId: course.id,
      jobs: handed.length,
      build: Boolean(options.build),
    });
  return {
    ok: true,
    message: "Handed over. Paste the request into your Claude app and send it.",
    request: requestSentence(course.title, siteName, options.build ? "build" : "jobs"),
    handedOverAt: (handed.length ? now : (already?.at ?? now)).toISOString(),
    jobs: total,
  };
}

/**
 * Claude collects the person's jobs for a course: those waiting or handed over are returned and marked
 * collected, so they are given out once. Jobs collected earlier and not finished come back separately.
 */
export async function collectJobs(
  db: Database,
  person: BuilderPerson,
  courseId: string,
  build = false,
): Promise<Outcome<{ courseTitle: string; collected: JobView[]; inProgress: JobView[] }>> {
  if (!may(person)) return { ok: false, message: NOT_ALLOWED };
  const course = await getCourse(db, courseId);
  if (!course) return { ok: false, message: NO_COURSE };
  const now = new Date();
  const before = await db
    .select()
    .from(courseClaudeJobs)
    .where(and(mine(person, course.id), inProgress()))
    .orderBy(asc(courseClaudeJobs.createdAt));
  const taken = await db
    .update(courseClaudeJobs)
    .set({ status: "collected", collectedAt: now })
    .where(and(mine(person, course.id), inArray(courseClaudeJobs.status, ["waiting", "handed_over"])))
    .returning();
  if (build && ![...before, ...taken].some((j) => j.stage === "build")) {
    const [made] = await db
      .insert(courseClaudeJobs)
      .values({
        courseId: course.id,
        userId: person.id,
        stage: "build",
        action: "Build this course",
        whereLabel: "The whole course",
        status: "collected",
        handedOverAt: now,
        collectedAt: now,
      })
      .returning();
    if (made) taken.push(made);
  }
  taken.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  if (taken.length)
    await audit(db, person, "claude.collect", course.title, { courseId: course.id, jobs: taken.length });
  return {
    ok: true,
    message: taken.length ? `${plural(taken.length, "request")} collected.` : "No new requests are waiting.",
    courseTitle: course.title,
    collected: taken.map((j) => jobView(j)),
    inProgress: before.map((j) => jobView(j)),
  };
}

/** Claude marks a job it collected as done. */
export async function finishJob(
  db: Database,
  person: BuilderPerson,
  jobId: string,
  note = "",
): Promise<Outcome> {
  if (!may(person)) return { ok: false, message: NOT_ALLOWED };
  const unknown = { ok: false as const, message: "That request is not one of this person's requests." };
  if (!UUID.test(jobId)) return unknown;
  const [job] = await db
    .select()
    .from(courseClaudeJobs)
    .where(and(eq(courseClaudeJobs.id, jobId), eq(courseClaudeJobs.userId, person.id)));
  if (!job) return unknown;
  if (job.status === "removed")
    return { ok: false, message: "The person took this request off their list. Send nothing more for it." };
  if (job.status === "done") return { ok: false, message: "This request is already marked as done." };
  if (job.status !== "collected")
    return {
      ok: false,
      message: "This request has not been collected yet. Collect the course's requests first.",
    };
  await db
    .update(courseClaudeJobs)
    .set({ status: "done", doneAt: new Date(), doneNote: note.trim().slice(0, CLAUDE_LIMITS.note) })
    .where(and(eq(courseClaudeJobs.id, jobId), eq(courseClaudeJobs.status, "collected")));
  return { ok: true, message: `Marked as done: ${job.action}.` };
}

// ---- Drafts ----

type DraftRow = typeof courseClaudeDrafts.$inferSelect;
/** What is kept in a draft's payload column: the checked content and the lines that describe it. */
type Stored = { content: unknown; summary: string[] };

export type DraftView = {
  id: string;
  kind: DraftKind;
  stage: JobStage;
  title: string;
  /** Claude's note to the person. */
  note: string;
  itemId: string | null;
  blockId: string | null;
  jobId: string | null;
  status: DraftStatus;
  createdAt: string;
  decidedAt: string | null;
  /** Plain lines saying what Keep would do. */
  summary: string[];
  /** The part of the course it would replace has changed since Claude sent it. */
  stale: boolean;
  /** Why it cannot be kept yet, or null. */
  blocked: string | null;
  /** The checked content: see the payload types in `~/config/course-claude`. */
  payload: unknown;
  /** The Change history entry it became, once kept. */
  changeId: string | null;
};

const myDrafts = (person: BuilderPerson, courseId: string) =>
  and(eq(courseClaudeDrafts.courseId, courseId), eq(courseClaudeDrafts.userId, person.id));

/** The outlines of this person's that are still waiting: their new items can already be written for. */
async function waitingOutlines(db: Database, person: BuilderPerson, courseId: string) {
  const rows = await db
    .select({ payload: courseClaudeDrafts.payload })
    .from(courseClaudeDrafts)
    .where(
      and(
        myDrafts(person, courseId),
        eq(courseClaudeDrafts.kind, "outline"),
        eq(courseClaudeDrafts.status, "waiting"),
      ),
    );
  return rows.map((r) => (r.payload as Stored).content as OutlinePayload);
}

const KEEP_OUTLINE_FIRST = "Keep the outline first: this is for one of its new items.";
const ITEM_GONE = "The item this was written for is no longer in the course.";

/** Drafts from Claude: those waiting by default, oldest first. */
export async function listDrafts(
  db: Database,
  person: BuilderPerson,
  courseId: string,
  options: { status?: DraftStatus | "all" } = {},
): Promise<DraftView[]> {
  if (!may(person)) return [];
  const course = await getCourse(db, courseId);
  if (!course) return [];
  const status = options.status ?? "waiting";
  const rows = await db
    .select()
    .from(courseClaudeDrafts)
    .where(
      and(myDrafts(person, course.id), status === "all" ? undefined : eq(courseClaudeDrafts.status, status)),
    )
    .orderBy(asc(courseClaudeDrafts.createdAt), asc(courseClaudeDrafts.id));
  const outlines = rows.some((r) => r.status === "waiting")
    ? await waitingOutlines(db, person, course.id)
    : [];
  return rows.map((r) => {
    const stored = r.payload as Stored;
    const waiting = r.status === "waiting";
    const kind = r.kind as DraftKind;
    let blocked: string | null = null;
    if (waiting && r.itemId && !findItem(course.doc, r.itemId))
      blocked = outlines.some((o) => newOutlineItem(o, r.itemId as string)) ? KEEP_OUTLINE_FIRST : ITEM_GONE;
    const fields = kind === "brief" || kind === "card" ? Object.keys(stored.content as object) : undefined;
    return {
      id: r.id,
      kind,
      stage: r.stage as JobStage,
      title: r.title,
      note: r.note,
      itemId: r.itemId,
      blockId: r.blockId,
      jobId: r.jobId,
      status: r.status as DraftStatus,
      createdAt: r.createdAt.toISOString(),
      decidedAt: r.decidedAt?.toISOString() ?? null,
      summary: stored.summary,
      stale:
        waiting &&
        r.basis !== "" &&
        basisOf(kind, course.doc, { itemId: r.itemId, blockId: r.blockId, fields }) !== r.basis,
      blocked,
      payload: stored.content,
      changeId: r.changeId,
    };
  });
}

export type DraftInput = {
  courseId: string;
  kind: string;
  jobId?: string;
  note?: string;
  itemId?: string;
  blockId?: string;
  place?: string;
  bankId?: string;
  /** For a note with no job: the stage it belongs to. */
  stage?: string;
  /** The content for the kind: the brief's fields, the outline, the page, the block or the questions. */
  content?: unknown;
};
export type DraftResult =
  | {
      ok: true;
      draftId: string;
      title: string;
      /** What it is, in the site's own words, for the person's record of what their AI sent (decision 0071). */
      what: string;
      message: string;
      advice: string[];
      data?: unknown;
    }
  | { ok: false; message: string; problems?: string[] };

const refusedDraft = (problems: string[]): DraftResult => ({
  ok: false,
  message: `Nothing was stored. ${problems.length === 1 ? "Fix this and send it again:" : "Fix these and send it again:"} ${problems.join(" ")}`,
  problems,
});

/** Checks the job a draft says it answers. Returns the job, null for none, or why it cannot be used. */
async function jobFor(db: Database, person: BuilderPerson, courseId: string, jobId: string | undefined) {
  if (!jobId) return null;
  const [job] = UUID.test(jobId)
    ? await db
        .select()
        .from(courseClaudeJobs)
        .where(and(mine(person, courseId), eq(courseClaudeJobs.id, jobId)))
    : [];
  if (!job)
    return "That request is not one of this person's requests for this course. Leave jobId out, or collect the requests again.";
  if (job.status === "removed")
    return "The person took this request off their list, so nothing more is wanted for it.";
  return job;
}

/** A course that can take drafts, with the draft's job, or why not. */
async function draftable(db: Database, person: BuilderPerson, courseId: string, jobId: string | undefined) {
  if (!may(person)) return NOT_ALLOWED;
  const course = await getCourse(db, courseId);
  if (!course) return "That isn't a course on this site. Use read_course with its title to find its id.";
  if (course.state !== "draft" && !course.isTemplate)
    return "This course is in review, so it can't be changed. The person returns it to draft first.";
  const job = await jobFor(db, person, course.id, jobId);
  if (typeof job === "string") return job;
  const [waiting] = await db
    .select({ n: count() })
    .from(courseClaudeDrafts)
    .where(and(myDrafts(person, course.id), eq(courseClaudeDrafts.status, "waiting")));
  if ((waiting?.n ?? 0) >= CLAUDE_LIMITS.waitingDrafts)
    return `${CLAUDE_LIMITS.waitingDrafts} drafts are already waiting for this course. The person needs to keep or discard some before more are sent.`;
  return { course, job };
}

async function store(
  db: Database,
  person: BuilderPerson,
  courseId: string,
  values: {
    kind: DraftKind;
    stage: JobStage;
    jobId: string | null;
    itemId?: string | null;
    blockId?: string | null;
    title: string;
    note: string;
    content: unknown;
    summary: string[];
    basis: string;
  },
) {
  const stored: Stored = { content: values.content, summary: values.summary };
  const [row] = await db
    .insert(courseClaudeDrafts)
    .values({
      courseId,
      userId: person.id,
      jobId: values.jobId,
      kind: values.kind,
      stage: values.stage,
      itemId: values.itemId ?? null,
      blockId: values.blockId ?? null,
      title: values.title.slice(0, 300),
      note: values.note,
      payload: stored,
      basis: values.basis,
    })
    .returning({ id: courseClaudeDrafts.id });
  if (!row) throw new Error("The draft could not be stored.");
  return row.id;
}

const WAITS =
  "It is waiting in the course builder under From Claude. Nothing in the course has changed: the person keeps or discards it there.";

/**
 * Stores a draft from Claude, checked against the course model. Nothing in the course changes. A draft that does
 * not fit is refused with what to fix.
 */
export async function sendDraft(
  db: Database,
  person: BuilderPerson,
  input: DraftInput,
): Promise<DraftResult> {
  const ready = await draftable(db, person, input.courseId, input.jobId);
  if (typeof ready === "string") return { ok: false, message: ready };
  const { course, job } = ready;
  const doc = course.doc;
  const note = (input.note ?? "").trim();
  if (note.length > CLAUDE_LIMITS.note)
    return refusedDraft([`Keep the note to ${CLAUDE_LIMITS.note.toLocaleString("en-GB")} characters.`]);
  if (!(DRAFT_KINDS as readonly string[]).includes(input.kind) || input.kind === "icon")
    return refusedDraft([
      input.kind === "icon"
        ? "Send an icon with set_course_icon, giving the jobId."
        : `kind should be one of: ${DRAFT_KINDS.filter((k) => k !== "icon").join(", ")}.`,
    ]);
  const kind = input.kind as Exclude<DraftKind, "icon">;
  const outlines = await waitingOutlines(db, person, course.id);
  const pending = (itemId: string) => {
    for (const o of outlines) {
      const item = newOutlineItem(o, itemId);
      if (item) return item;
    }
    return null;
  };
  const base = { jobId: job?.id ?? null, note };
  let checked: Checked<unknown>;
  let itemId: string | null = null;
  let blockId: string | null = null;
  let fields: string[] | undefined;
  let data: unknown;
  let advice: string[] = [];
  switch (kind) {
    case "brief":
    case "card": {
      const r = kind === "brief" ? checkBrief(input.content) : checkCard(input.content);
      checked = r;
      if (r.ok) {
        fields = Object.keys(r.payload);
        const after = applyDetails(doc, r.payload as BriefPayload).details;
        advice = wordingAdvice({
          title: after.title,
          summary: after.shortDescription,
          outcomes: after.outcomes,
          shortName: after.shortName,
          audience: after.audience,
        }).map((a) => `${a.text} ${a.fix}`);
      }
      break;
    }
    case "outline": {
      const r = checkOutline(input.content, doc);
      checked = r;
      if (r.ok)
        data = {
          parts: r.payload.modules.map((m) => ({
            id: m.id,
            title: m.title,
            new: m.isNew,
            items: m.items.map((i) => ({ id: i.id, kind: i.kind, title: i.title, new: i.isNew })),
          })),
        };
      break;
    }
    case "page": {
      if (!input.itemId)
        return refusedDraft(["Give the page's itemId (from read_course, or from the outline you sent)."]);
      const item = findItem(doc, input.itemId) ?? pending(input.itemId);
      if (!item) return refusedDraft([`No item of this course has the id "${input.itemId}".`]);
      if (item.kind !== "page")
        return refusedDraft([`"${item.title}" is not a page, so it can't take page content.`]);
      itemId = input.itemId;
      checked = checkPage(input.content, "blocks" in item ? item.blocks : [], item.title);
      break;
    }
    case "block": {
      const item = findItem(doc, input.itemId);
      if (item?.kind !== "page")
        return refusedDraft(["Give the itemId of a page that is in the course (see read_course)."]);
      const target = item.blocks.find((b) => b.id === input.blockId);
      if (!target)
        return refusedDraft([
          `That page has no block with the id "${input.blockId ?? ""}" (see read_course_item).`,
        ]);
      itemId = item.id;
      blockId = target.id;
      checked = checkBlock(input.content, input.place, target, item.title);
      break;
    }
    case "questions": {
      let forWhat = "";
      if (input.itemId) {
        const item = findItem(doc, input.itemId) ?? pending(input.itemId);
        if (!item) return refusedDraft([`No item of this course has the id "${input.itemId}".`]);
        if (item.kind !== "check" && item.kind !== "exam")
          return refusedDraft([
            `"${item.title}" is not a knowledge check or an exam, so it can't take questions.`,
          ]);
        itemId = input.itemId;
        forWhat = item.title;
      }
      if (input.bankId && !(await getBank(db, input.bankId)))
        return refusedDraft([
          "There is no question bank with that bankId. Leave it out to use the item's own bank.",
        ]);
      checked = checkQuestions(input.content, input.bankId ?? "", forWhat);
      break;
    }
    case "note": {
      if (!note) return refusedDraft(["A note needs its text in note."]);
      if (input.itemId) {
        if (!findItem(doc, input.itemId) && !pending(input.itemId))
          return refusedDraft([`No item of this course has the id "${input.itemId}".`]);
        itemId = input.itemId;
      }
      checked = { ok: true, payload: {}, title: job?.action ?? "A note from Claude", summary: [] };
      break;
    }
  }
  if (!checked.ok) return refusedDraft(checked.problems);
  const stage: JobStage =
    kind !== "note"
      ? DRAFT_STAGE[kind]
      : job && job.stage !== "build"
        ? (job.stage as JobStage)
        : input.stage && isClaudeStage(input.stage)
          ? input.stage
          : itemId
            ? "content"
            : "brief";
  const target = itemId ? (findItem(doc, itemId) ?? pending(itemId)) : null;
  const on = target ? ` for “${target.title}”` : "";
  const what =
    kind === "brief"
      ? "Brief"
      : kind === "card"
        ? "Card wording"
        : kind === "outline"
          ? "Outline"
          : kind === "page"
            ? `Page${on}`
            : kind === "block"
              ? `Change to a block${on}`
              : kind === "questions"
                ? `${checked.summary[0] ?? "Questions"}${on}`
                : `Note${on}`;
  const draftId = await store(db, person, course.id, {
    ...base,
    kind,
    stage,
    itemId,
    blockId,
    title: checked.title,
    content: checked.payload,
    summary: checked.summary,
    basis: basisOf(kind, doc, { itemId, blockId, fields }),
  });
  return {
    ok: true,
    draftId,
    title: checked.title,
    what,
    advice,
    data,
    message: `Sent as a draft: ${checked.title}${checked.summary.length ? ` (${checked.summary.join("; ")})` : ""}. ${WAITS}`,
  };
}

/**
 * Whether an icon Claude sets should arrive as a draft: when it names a job, or the person has a collected job
 * in progress for that course. Otherwise the icon tool saves directly, as it always has.
 */
export async function iconHandOver(
  db: Database,
  person: BuilderPerson,
  courseId: string,
  jobId?: string,
): Promise<{ draft: false } | { draft: true; jobId: string | null } | { refused: string }> {
  if (!may(person) || !UUID.test(courseId)) return { draft: false };
  if (jobId) {
    const job = await jobFor(db, person, courseId, jobId);
    if (typeof job === "string") return { refused: job };
    return { draft: true, jobId: job?.id ?? null };
  }
  const working = await db
    .select({ id: courseClaudeJobs.id, stage: courseClaudeJobs.stage })
    .from(courseClaudeJobs)
    .where(and(mine(person, courseId), inProgress()));
  if (working.length === 0) return { draft: false };
  const likely = working.filter((j) => j.stage === "look" || j.stage === "build");
  return { draft: true, jobId: likely.length === 1 ? (likely[0]?.id ?? null) : null };
}

/** Stores an icon (and cover) as a draft, once the site's icon checks find no problem. Saves nothing on the course. */
export async function sendIconDraft(
  db: Database,
  person: BuilderPerson,
  courseId: string,
  icon: unknown,
  cover: unknown,
  jobId: string | null,
  note = "",
): Promise<
  | { ok: true; draftId: string; title: string; findings: Awaited<ReturnType<typeof checkCourseArt>> }
  | { ok: false; message: string; findings?: Awaited<ReturnType<typeof checkCourseArt>> }
> {
  const ready = await draftable(db, person, courseId, jobId ?? undefined);
  if (typeof ready === "string") return { ok: false, message: ready };
  const { course } = ready;
  if (course.isTemplate) return { ok: false, message: NO_COURSE };
  const findings = await checkCourseArt(db, { icon, cover }, course.id);
  const payload = hasProblems(findings) ? null : checkIconShape(icon, cover);
  if (!payload) return { ok: false, message: "The icon has problems, so nothing was saved.", findings };
  const draftId = await store(db, person, course.id, {
    kind: "icon",
    stage: "look",
    jobId,
    title: payload.cover ? "Icon and cover" : "Icon",
    note: note.trim().slice(0, CLAUDE_LIMITS.note),
    content: payload,
    summary: [payload.cover ? "A new icon and cover" : "A new icon"],
    basis: basisOf("icon", course.doc, {}),
  });
  return { ok: true, draftId, title: course.title, findings };
}

/** True when a published version of any course draws its questions from this bank. */
async function bankInUse(db: Database, bankId: string) {
  const [row] = await db
    .select({ id: courseVersions.courseId })
    .from(courseVersions)
    .where(sql`${courseVersions.content}::text like ${`%${bankId}%`}`)
    .limit(1);
  return Boolean(row);
}

/** A Keep that cannot go ahead: everything it did is undone and the draft stays waiting. */
class Refused extends Error {}

type Kept = { message: string; changeId: string | null; extraChangeId?: string | null };

async function keepQuestions(
  db: Database,
  person: BuilderPerson,
  course: NonNullable<Awaited<ReturnType<typeof getCourse>>>,
  draft: DraftRow,
  payload: QuestionsPayload,
): Promise<Kept> {
  const item = findItem(course.doc, draft.itemId);
  const own =
    item?.kind === "check"
      ? item.bankId
      : item?.kind === "exam"
        ? (item.plan.find((p) => p.bankId)?.bankId ?? "")
        : "";
  const bankId = payload.bankId || own;
  if (bankId && !(await getBank(db, bankId)))
    throw new Refused("The question bank these were written for no longer exists. Discard this draft.");
  // Learners already tested from this bank never get questions nobody has made ready there.
  const live = bankId ? await bankInUse(db, bankId) : false;
  const added = await addQuestions(
    db,
    actorOf(person),
    bankId || { newTitle: `${course.title} questions`.slice(0, 200) },
    payload.questions.map((content) => ({ content, status: live ? "draft" : "ready" })),
    "Kept from Claude:",
  );
  if (!added.ok) throw new Refused(added.message);
  const n = plural(added.ids.length, "question");
  if (live)
    return {
      changeId: added.changeId,
      message: `Kept: ${n} added to "${added.bankTitle}" as drafts, because learners are already tested from that bank. Make each one ready in the bank when you have checked it.`,
    };
  let linked = "";
  let next: Item | null = null;
  if (item?.kind === "check" && item.mode === "chosen") {
    next = { ...item, questionIds: [...item.questionIds, ...added.ids].slice(0, 200) };
    linked = ` and to "${item.title}"`;
  } else if (item?.kind === "check" && !item.bankId) {
    next = { ...item, bankId: added.bankId };
    linked = `; "${item.title}" now draws from it`;
  } else if (item?.kind === "exam" && !item.plan.some((p) => p.bankId === added.bankId)) {
    const row = { id: newId(), bankId: added.bankId, topic: "", count: Math.min(added.ids.length, 200) };
    next = { ...item, plan: [...item.plan, row].slice(0, 50) };
    linked = `; "${item.title}" now draws ${row.count} from it`;
  }
  let extraChangeId: string | null = null;
  if (next) {
    const changed = next;
    const doc: Course = {
      ...course.doc,
      modules: course.doc.modules.map((m) => ({
        ...m,
        items: m.items.map((i) => (i.id === changed.id ? changed : i)),
      })),
    };
    const saved = await saveDraft(db, actorOf(person), course.id, course.draftRev, doc, KEPT);
    if (!saved.ok) throw new Refused(saved.message);
    extraChangeId = saved.changeId;
  }
  return {
    changeId: added.changeId,
    extraChangeId,
    message: `Kept: ${n} added to "${added.bankTitle}"${linked}.`,
  };
}

/**
 * Applies a draft to the course as it is now, through the editor's own save, as one entry in the change history
 * that can be undone by itself. It either applies completely or leaves everything as it was, the draft still
 * waiting. `rev` is the course's revision afterwards.
 */
export async function keepDraft(
  db: Database,
  person: BuilderPerson,
  courseId: string,
  draftId: string,
): Promise<Outcome<{ rev: number; changeId: string | null }>> {
  if (!may(person)) return { ok: false, message: NOT_ALLOWED };
  if (!UUID.test(courseId) || !UUID.test(draftId))
    return { ok: false, message: "That draft isn't yours or doesn't exist." };
  try {
    return await db.transaction(async (tx) => {
      const t = tx as unknown as Database;
      const [draft] = await t
        .select()
        .from(courseClaudeDrafts)
        .where(and(myDrafts(person, courseId), eq(courseClaudeDrafts.id, draftId)))
        .for("update");
      if (!draft)
        throw new Refused(
          (await wasDiscarded(t, person.id, draftId))
            ? "This draft was already discarded."
            : "That draft isn't yours or doesn't exist.",
        );
      if (draft.status !== "waiting") throw new Refused(`This draft was already ${draft.status}.`);
      const course = await getCourse(t, courseId);
      if (!course) throw new Refused(NO_COURSE);
      const kind = draft.kind as DraftKind;
      const content = (draft.payload as Stored).content;
      if (kind !== "note" && draft.itemId && !findItem(course.doc, draft.itemId)) {
        const outlines = await waitingOutlines(t, person, course.id);
        throw new Refused(
          outlines.some((o) => newOutlineItem(o, draft.itemId as string)) ? KEEP_OUTLINE_FIRST : ITEM_GONE,
        );
      }
      let kept: Kept;
      if (kind === "note") kept = { changeId: null, message: "Marked as read." };
      else if (kind === "questions")
        kept = await keepQuestions(t, person, course, draft, content as QuestionsPayload);
      else if (kind === "icon") {
        const p = content as IconPayload;
        const r = await setCourseIcon(t, actorOf(person), course.id, p.icon, p.cover, KEPT);
        if (!r.ok)
          throw new Refused(`${r.message}${r.findings?.length ? ` ${findingsText(r.findings)}` : ""}`);
        kept = { changeId: r.changeId, message: "Kept: the icon is saved on the course." };
      } else {
        let applied: { ok: true; doc: Course } | { ok: false; message: string };
        if (kind === "brief" || kind === "card")
          applied = { ok: true, doc: applyDetails(course.doc, content as BriefPayload) };
        else if (kind === "outline")
          applied = { ok: true, doc: applyOutline(course.doc, content as OutlinePayload) };
        else if (kind === "page") applied = applyPage(course.doc, draft.itemId ?? "", content as PagePayload);
        else
          applied = applyBlock(course.doc, draft.itemId ?? "", draft.blockId ?? "", content as BlockPayload);
        if (!applied.ok) throw new Refused(applied.message);
        const next = courseSchema.safeParse(applied.doc);
        if (!next.success)
          throw new Refused(
            "This draft no longer fits the course as it is now. Discard it and ask Claude again.",
          );
        if (new TextEncoder().encode(JSON.stringify(next.data)).length > CLAUDE_LIMITS.courseBytes)
          throw new Refused(
            "Keeping this would make the course too large to save. Discard it and ask Claude for a shorter one.",
          );
        if (JSON.stringify(next.data) === JSON.stringify(course.doc))
          kept = {
            changeId: null,
            message: "Kept. The course already matched this draft, so nothing changed.",
          };
        else {
          const saved = await saveDraft(t, actorOf(person), course.id, course.draftRev, next.data, KEPT);
          if (!saved.ok) throw new Refused(saved.message);
          kept = { changeId: saved.changeId, message: `Kept: ${draft.title}. Undo is in Change history.` };
        }
      }
      await t
        .update(courseClaudeDrafts)
        .set({
          status: "kept",
          decidedAt: new Date(),
          changeId: kept.changeId,
          extraChangeId: kept.extraChangeId ?? null,
        })
        .where(eq(courseClaudeDrafts.id, draft.id));
      await settleArrival(t, person.id, { draftId: draft.id }, "kept");
      await audit(t, person, "claude.draft.keep", course.title, {
        courseId: course.id,
        draftId: draft.id,
        kind,
        changeId: kept.changeId,
      });
      const after = await getCourse(t, course.id);
      return {
        ok: true as const,
        message: kept.message,
        rev: after?.draftRev ?? course.draftRev,
        changeId: kept.changeId,
      };
    });
  } catch (error) {
    if (error instanceof Refused) return { ok: false, message: error.message };
    throw error;
  }
}

/**
 * Drops a draft: it is deleted at once, content and all, and only its line in the person's record of what their AI
 * sent is left, marked discarded (decision 0071). Nothing else changes.
 */
export async function discardDraft(
  db: Database,
  person: BuilderPerson,
  courseId: string,
  draftId: string,
): Promise<Outcome> {
  if (!may(person)) return { ok: false, message: NOT_ALLOWED };
  const unknown = { ok: false as const, message: "That draft isn't yours or doesn't exist." };
  if (!UUID.test(courseId) || !UUID.test(draftId)) return unknown;
  const [dropped] = await db
    .delete(courseClaudeDrafts)
    .where(
      and(
        myDrafts(person, courseId),
        eq(courseClaudeDrafts.id, draftId),
        eq(courseClaudeDrafts.status, "waiting"),
      ),
    )
    .returning({ kind: courseClaudeDrafts.kind });
  if (!dropped) {
    const [was] = await db
      .select({ status: courseClaudeDrafts.status })
      .from(courseClaudeDrafts)
      .where(and(myDrafts(person, courseId), eq(courseClaudeDrafts.id, draftId)));
    if (was) return { ok: false, message: `This draft was already ${was.status}.` };
    return (await wasDiscarded(db, person.id, draftId))
      ? { ok: false, message: "This draft was already discarded." }
      : unknown;
  }
  await settleArrival(db, person.id, { draftId }, "discarded");
  const course = await getCourse(db, courseId);
  await audit(db, person, "claude.draft.discard", course?.title ?? "A course", {
    courseId,
    draftId,
    kind: dropped.kind,
  });
  return { ok: true, message: "Discarded. Nothing was changed." };
}

/**
 * Undo after Keep all (decision 0076): takes back the drafts kept together, latest first, each through its own
 * Change history entries, and puts them back among the drafts waiting, to keep or discard again. It goes back
 * completely or not at all: when one cannot be taken back (the course has changed since), nothing is.
 */
export async function undoKept(
  db: Database,
  person: BuilderPerson,
  courseId: string,
  draftIds: readonly string[],
): Promise<Outcome<{ undone: number }>> {
  if (!may(person)) return { ok: false, message: NOT_ALLOWED };
  const ids = [...new Set(draftIds)].filter((d) => UUID.test(d)).slice(0, CLAUDE_LIMITS.waitingDrafts);
  if (!UUID.test(courseId) || ids.length === 0 || ids.length !== draftIds.length)
    return { ok: false, message: "Those drafts aren't yours or don't exist." };
  try {
    return await db.transaction(async (tx) => {
      const t = tx as unknown as Database;
      const rows = await t
        .select()
        .from(courseClaudeDrafts)
        .where(and(myDrafts(person, courseId), inArray(courseClaudeDrafts.id, ids)))
        .for("update");
      if (rows.length !== ids.length) throw new Refused("Those drafts aren't yours or don't exist.");
      if (rows.some((r) => r.status !== "kept"))
        throw new Refused("Only drafts you have kept can be taken back. Reload to see where they are.");
      // Latest first, and within a draft its second entry (a test pointed at new questions) before its first.
      const latest = [...rows].sort(
        (a, b) =>
          (b.decidedAt?.getTime() ?? 0) - (a.decidedAt?.getTime() ?? 0) ||
          ids.indexOf(b.id) - ids.indexOf(a.id),
      );
      const actor = actorOf(person);
      for (const draft of latest) {
        for (const changeId of [draft.extraChangeId, draft.changeId]) {
          if (!changeId) continue;
          const [change] = await t
            .select()
            .from(settingChanges)
            .where(eq(settingChanges.id, changeId))
            .limit(1);
          if (!change) throw new Refused("A change these drafts made can no longer be found.");
          const r = change.key.startsWith("bank:")
            ? await undoBankChange(t, actor, change)
            : await undoCourseChange(t, actor, change);
          if (!r.ok) throw new Refused(`Nothing was taken back. ${r.message}`);
        }
        await t
          .update(courseClaudeDrafts)
          .set({ status: "waiting", decidedAt: null, changeId: null, extraChangeId: null })
          .where(eq(courseClaudeDrafts.id, draft.id));
        await settleArrival(t, person.id, { draftId: draft.id }, "waiting");
      }
      const course = await getCourse(t, courseId);
      await audit(t, person, "claude.draft.undo", course?.title ?? "A course", {
        courseId,
        drafts: latest.length,
      });
      return {
        ok: true as const,
        undone: latest.length,
        message: `Undone. ${plural(latest.length, "draft")} ${latest.length === 1 ? "is" : "are"} waiting again, and the course is as it was before.`,
      };
    });
  } catch (error) {
    if (error instanceof Refused) return { ok: false, message: error.message };
    throw error;
  }
}

// ---- The connection ----

export type ConnectionStatus =
  | { state: "connected"; app: string; since: string | null; lastUsed: string | null }
  /** Approved once, but its tokens have run out or been withdrawn: connect again. */
  | { state: "lapsed" }
  | { state: "not-connected" }
  /** Connections are switched off for the whole site. */
  | { state: "switched-off" }
  /** The person's user type cannot connect Claude. */
  | { state: "not-allowed" };

/** Whether this person's Claude is connected to the site now. */
export async function connectionStatus(
  db: Database,
  siteName: string,
  person: BuilderPerson,
): Promise<ConnectionStatus> {
  if (!person.permissions.some((p) => CONNECT_PERMISSIONS.includes(p))) return { state: "not-allowed" };
  const settings = await loadSettings(db, siteName);
  if (!settings.claude.on) return { state: "switched-off" };
  const approvals = await db
    .select({ clientId: oauthConsent.clientId, since: oauthConsent.createdAt, app: oauthClient.name })
    .from(oauthConsent)
    .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
    .where(eq(oauthConsent.userId, person.id))
    .orderBy(desc(oauthConsent.createdAt));
  if (approvals.length === 0) return { state: "not-connected" };
  const clients = approvals.map((a) => a.clientId);
  const now = new Date();
  const [refresh, access] = await Promise.all([
    db
      .select({ clientId: oauthRefreshToken.clientId })
      .from(oauthRefreshToken)
      .where(
        and(
          eq(oauthRefreshToken.userId, person.id),
          inArray(oauthRefreshToken.clientId, clients),
          isNull(oauthRefreshToken.revoked),
          gt(oauthRefreshToken.expiresAt, now),
        ),
      ),
    db
      .select({
        clientId: oauthAccessToken.clientId,
        at: oauthAccessToken.createdAt,
        expiresAt: oauthAccessToken.expiresAt,
        revoked: oauthAccessToken.revoked,
      })
      .from(oauthAccessToken)
      .where(and(eq(oauthAccessToken.userId, person.id), inArray(oauthAccessToken.clientId, clients))),
  ]);
  const live = (clientId: string) =>
    refresh.some((r) => r.clientId === clientId) ||
    access.some((a) => a.clientId === clientId && !a.revoked && a.expiresAt && a.expiresAt > now);
  const approval = approvals.find((a) => live(a.clientId));
  if (!approval) return { state: "lapsed" };
  const used = access
    .filter((a) => a.clientId === approval.clientId && a.at)
    .map((a) => (a.at as Date).getTime());
  return {
    state: "connected",
    app: approval.app || "Claude",
    since: approval.since?.toISOString() ?? null,
    lastUsed: used.length ? new Date(Math.max(...used)).toISOString() : null,
  };
}

/**
 * Everything a builder page's loader needs about Claude, in one call. `baseURL` is the site's public address, for
 * the link that adds this site to the person's Claude app (app/config/claude-link.ts).
 */
export async function builderClaude(
  db: Database,
  siteName: string,
  person: BuilderPerson,
  courseId: string,
  baseURL: string,
) {
  const course = may(person) ? await getCourse(db, courseId) : null;
  const title = course?.title ?? "";
  const [connection, jobs, drafts, settings] = await Promise.all([
    connectionStatus(db, siteName, person),
    listJobs(db, person, courseId),
    listDrafts(db, person, courseId),
    loadSettings(db, siteName),
  ]);
  return {
    connection,
    addToClaude: addToClaudeLink(settings.site.name, `${baseURL}${MCP_PATH}`),
    jobs,
    drafts,
    request: requestSentence(title, siteName, "jobs"),
    buildRequest: requestSentence(title, siteName, "build"),
    /** The words Start in Claude types into a new Claude chat for a course just started (decision 0076). */
    buildSend: buildText(title, siteName, courseId),
    /** The words Send to Claude types into a new Claude chat: this course and the jobs it sends (decision 0076). */
    send: sendText(
      title,
      siteName,
      jobs
        .filter((j) => j.status === "waiting" || j.status === "handed_over")
        .map((j) => ({ action: j.action, where: j.where })),
    ),
  };
}
