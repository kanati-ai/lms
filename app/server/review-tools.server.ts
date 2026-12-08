import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Permission } from "~/config/permissions";
import {
  type Anchor,
  ATTACH,
  applySuggestion,
  changedParts,
  checkedPages,
  cleanLink,
  clock,
} from "~/config/review-model";
import type { Actor } from "~/config/store.server";
import { user } from "~/db/auth-schema";
import {
  auditEvents,
  courses,
  reviewAttachments,
  reviewChecks,
  reviewComments,
  reviewReviewers,
  reviewRounds,
  storageDeletions,
} from "~/db/schema";
import { getCourse, saveDraft } from "~/server/courses.server";
import type { Database } from "~/server/db";
import { type FileScanner, scanProblem } from "~/server/file-scan";
import { logError } from "~/server/log";
import { detectSource, roundContent } from "~/server/reviews.server";
import type { Storage } from "~/server/storage/types";
import { assertValidKey } from "~/server/storage/types";
import { quotaProblem } from "~/server/upload-quota";

/**
 * The reviewer's tools (docs/features/course-reviews.md, "The reviewer's tools"; decision 0057): files, pictures,
 * links and spoken comments on a comment, a reviewer's own references for a round, pages ticked off as checked,
 * removing a comment of one's own, and accepting a suggested wording into the draft. Every change is audited.
 */

type Result<T = object> = ({ ok: true; message: string } & T) | { ok: false; message: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

export type AttachmentKind = "file" | "picture" | "link" | "recording";

/** Something to attach, checked and ready to store: a file's bytes and what they really are, or a link. */
export type Pending =
  | {
      kind: "file" | "picture" | "recording";
      name: string;
      /** For a picture on a comment: its short description, its text alternative (WCAG 1.1.1). */
      description?: string;
      bytes: Uint8Array;
      extension: string;
      contentType: string;
    }
  | { kind: "link"; name: string; url: string };

const AUDIO: Record<string, string> = { webm: "audio/webm", ogg: "audio/ogg", m4a: "audio/mp4" };

/** What a spoken comment really is, from its contents: WebM, Ogg or MP4 sound, as browsers record. */
export function detectRecording(bytes: Uint8Array): { extension: string; contentType: string } | null {
  const b = (i: number) => bytes[i] ?? -1;
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
  let ext = "";
  if (b(0) === 0x1a && b(1) === 0x45 && b(2) === 0xdf && b(3) === 0xa3) ext = "webm";
  else if (ascii(0, 4) === "OggS") ext = "ogg";
  else if (ascii(4, 8) === "ftyp") ext = "m4a";
  return ext ? { extension: ext, contentType: AUDIO[ext] as string } : null;
}

const PICTURES = new Set(["png", "jpg", "webp", "gif"]);
/** The endings of the files a comment can carry, as people name them, to tell a damaged one from the wrong kind. */
const NAMED_PICTURES = new Set(["png", "jpg", "jpeg", "webp", "gif"]);
const NAMED_FILES = new Set(["pdf", "doc", "docx", "ppt", "pptx", "xls", "xlsx", "csv", "txt"]);

/**
 * Reads what a reviewer attached from the form: files and pictures (the fields `attachment`), links (`link`, each
 * `{"url","name"}` as JSON) and a spoken comment (`recording`). Each file is checked by its contents and its size;
 * documents and pictures only (no video), up to five in all. With `describePictures` (a comment), each picture needs
 * the short description given beside it (`attachment_description`, one for each file, in the same order), which
 * becomes its text alternative: a file's name is never used as one. Returns the list, or why one was refused.
 */
export async function readAttachments(
  form: FormData,
  { describePictures = false }: { describePictures?: boolean } = {},
): Promise<{ ok: true; items: Pending[] } | { ok: false; message: string }> {
  const items: Pending[] = [];
  const descriptions = form.getAll("attachment_description").map((d) => String(d).trim());
  for (const [i, f] of form.getAll("attachment").entries()) {
    if (!(f instanceof File) || f.size === 0) continue;
    const bytes = new Uint8Array(await f.arrayBuffer());
    const type = detectSource(f.name, bytes);
    if (!type || type.extension === "mp4" || type.extension === "webm") {
      // A file named as one a comment can carry whose contents are not that is damaged, or not what it says.
      const named = (/\.([a-z0-9]+)$/i.exec(f.name)?.[1] ?? "").toLowerCase();
      if (NAMED_PICTURES.has(named))
        return {
          ok: false,
          message: `${f.name} does not open as a picture: it may be damaged. Save it again and attach the new copy.`,
        };
      if (NAMED_FILES.has(named))
        return {
          ok: false,
          message: `${f.name} does not open as the kind of file its name says: it may be damaged. Save it again and attach the new copy.`,
        };
      return {
        ok: false,
        message: `${f.name} is not a file a comment can carry (Word, PDF, PowerPoint, Excel, CSV, text or a picture).`,
      };
    }
    const picture = PICTURES.has(type.extension);
    const max = picture ? ATTACH.pictureBytes : ATTACH.fileBytes;
    if (f.size > max) return { ok: false, message: `${f.name} is larger than ${max / 1024 / 1024} MB.` };
    const description =
      picture && describePictures ? (descriptions[i] ?? "").slice(0, ATTACH.descriptionLetters) : "";
    if (picture && describePictures && !description)
      return {
        ok: false,
        message: `Describe the picture ${f.name} in a few words, for anyone who cannot see it.`,
      };
    items.push({
      kind: picture ? "picture" : "file",
      name: cleanName(f.name, type.extension),
      ...(description ? { description } : {}),
      bytes,
      ...type,
    });
  }
  for (const raw of form.getAll("link")) {
    let v: { url?: unknown; name?: unknown } = {};
    try {
      v = JSON.parse(String(raw));
    } catch {
      return { ok: false, message: "That link could not be read." };
    }
    const link = cleanLink(String(v.url ?? ""), String(v.name ?? ""));
    if (!link) return { ok: false, message: "A link must be a web address starting https:// or http://." };
    items.push({ kind: "link", ...link });
  }
  // A link from a plain form, which works without the page's scripts.
  const typed = String(form.get("link_url") ?? "").trim();
  if (typed) {
    const link = cleanLink(typed, String(form.get("link_name") ?? ""));
    if (!link) return { ok: false, message: "A link must be a web address starting https:// or http://." };
    items.push({ kind: "link", ...link });
  }
  const rec = form.get("recording");
  if (rec instanceof File && rec.size > 0) {
    if (rec.size > ATTACH.recordingBytes) return { ok: false, message: "That recording is too long." };
    const bytes = new Uint8Array(await rec.arrayBuffer());
    const type = detectRecording(bytes);
    if (!type) return { ok: false, message: "That recording could not be read. Record it again." };
    // Named with its length, as the browser told it, so the card says how long it is before it is played.
    const seconds = Math.floor(Number(form.get("recording_seconds") ?? 0));
    const name =
      seconds > 0 && seconds <= ATTACH.recordingSeconds
        ? `Spoken comment, ${clock(seconds)}`
        : "Spoken comment";
    items.push({ kind: "recording", name, bytes, ...type });
  }
  if (items.length > ATTACH.perComment)
    return { ok: false, message: `A comment can carry up to ${ATTACH.perComment} files and links.` };
  return { ok: true, items };
}

const cleanName = (name: string, ext: string) =>
  name.replace(/[^\w .()-]+/g, "_").slice(0, 200) || `file.${ext}`;

/** Why one of these attachments may not be kept after a virus scan (ASVS 12.4.2, app/server/file-scan.ts), or null. */
export async function attachmentScanProblem(scanner: FileScanner | undefined, items: Pending[]) {
  for (const a of items) {
    if (a.kind === "link") continue;
    const problem = await scanProblem(scanner, { bytes: a.bytes, name: a.name });
    if (problem) return problem;
  }
  return null;
}

/** Why these attachments would take the person or the site past the upload quota (ASVS 12.1.3), or null. */
export async function attachmentQuotaProblem(db: Database | Tx, actor: Actor, items: Pending[]) {
  const files = items.filter((a) => a.kind !== "link");
  if (files.length === 0) return null;
  const bytes = files.reduce((n, a) => n + ("bytes" in a ? a.bytes.length : 0), 0);
  return quotaProblem(db as Database, actor.id, { bytes, files: files.length });
}

/** Stores each attachment (files under review/, with a random name) and records it, on a comment or a round. */
export async function storeAttachments(
  db: Database | Tx,
  storage: Storage,
  actor: Actor,
  courseId: string,
  to: { commentId: string } | { roundId: string },
  items: Pending[],
) {
  for (const a of items) {
    if (a.kind === "link") {
      await db
        .insert(reviewAttachments)
        .values({ courseId, ...to, ownerId: actor.id ?? "", kind: "link", name: a.name, url: a.url });
      continue;
    }
    const key = `review/${crypto.randomUUID()}.${a.extension}`;
    assertValidKey(key);
    await storage.put(key, a.bytes, a.contentType);
    await db.insert(reviewAttachments).values({
      courseId,
      ...to,
      ownerId: actor.id ?? "",
      kind: a.kind,
      name: a.name,
      description: a.description ?? null,
      fileKey: key,
      contentType: a.contentType,
      size: a.bytes.length,
    });
  }
}

export type Attachment = {
  id: string;
  kind: AttachmentKind;
  name: string;
  /** A picture's description, its text alternative; null for anything else and pictures attached before. */
  description: string | null;
  url: string | null;
  size: number | null;
  contentType: string | null;
  ownerId: string;
  createdAt: string;
};

const shape = (r: typeof reviewAttachments.$inferSelect): Attachment => ({
  id: r.id,
  kind: r.kind as AttachmentKind,
  name: r.name,
  description: r.description,
  url: r.url,
  size: r.size,
  contentType: r.contentType,
  ownerId: r.ownerId,
  createdAt: r.createdAt.toISOString(),
});

/**
 * Everything attached to a course's review: on each comment, and each round's references, each reference with the
 * name of the reviewer who added it (empty if they are no longer on the site).
 */
export async function courseAttachments(db: Database, courseId: string) {
  if (!UUID.test(courseId))
    return { byComment: new Map<string, Attachment[]>(), references: [] as Reference[] };
  const rows = await db
    .select({ a: reviewAttachments, owner: user.name })
    .from(reviewAttachments)
    .leftJoin(user, eq(user.id, reviewAttachments.ownerId))
    .where(eq(reviewAttachments.courseId, courseId))
    .orderBy(asc(reviewAttachments.createdAt));
  const byComment = new Map<string, Attachment[]>();
  const references: Reference[] = [];
  for (const { a: r, owner } of rows) {
    if (r.commentId) byComment.set(r.commentId, [...(byComment.get(r.commentId) ?? []), shape(r)]);
    else if (r.roundId) references.push({ ...shape(r), roundId: r.roundId, ownerName: owner ?? "" });
  }
  return { byComment, references };
}

export type Reference = Attachment & { roundId: string; ownerName: string };

/** One attachment's stored file, for the review's own address. Null for a link, or one that is not this course's. */
export async function attachmentFile(db: Database, courseId: string, id: string) {
  if (!UUID.test(courseId) || !UUID.test(id)) return null;
  const [r] = await db
    .select()
    .from(reviewAttachments)
    .where(and(eq(reviewAttachments.id, id), eq(reviewAttachments.courseId, courseId)))
    .limit(1);
  return r?.fileKey ? r : null;
}

async function audit(db: Database | Tx, actor: Actor, action: string, courseId: string, details: object) {
  const [c] = await db
    .select({ title: courses.title })
    .from(courses)
    .where(eq(courses.id, courseId))
    .limit(1);
  await db.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: actor.kind,
    action,
    target: c?.title ?? "Course",
    details: { courseId, ...details },
  });
}

async function openRoundOf(db: Database, courseId: string) {
  const [round] = await db
    .select()
    .from(reviewRounds)
    .where(and(eq(reviewRounds.courseId, courseId), isNull(reviewRounds.closedAt)))
    .limit(1);
  return round ?? null;
}

async function isReviewer(db: Database, roundId: string, userId: string | null) {
  if (!userId) return false;
  const [r] = await db
    .select({ id: reviewReviewers.userId })
    .from(reviewReviewers)
    .where(and(eq(reviewReviewers.roundId, roundId), eq(reviewReviewers.userId, userId)))
    .limit(1);
  return Boolean(r);
}

// ---- References: what a reviewer gives the author to work from ----

/** Adds a reviewer's own reference (a file, a picture or a link) to the open round. Reviewers in the round only. */
export async function addReferences(
  db: Database,
  storage: Storage,
  actor: Actor,
  courseId: string,
  items: Pending[],
): Promise<Result> {
  const round = await openRoundOf(db, courseId);
  if (!round) return { ok: false, message: "This course is not in review." };
  if (!(await isReviewer(db, round.id, actor.id)))
    return { ok: false, message: "Only this round's reviewers can add references." };
  if (items.length === 0) return { ok: false, message: "Choose a file or give a link first." };
  if (items.some((i) => i.kind === "recording"))
    return { ok: false, message: "A reference is a file, a picture or a link." };
  const [had] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(reviewAttachments)
    .where(and(eq(reviewAttachments.roundId, round.id), eq(reviewAttachments.ownerId, actor.id ?? "")));
  if ((had?.n ?? 0) + items.length > ATTACH.references)
    return { ok: false, message: `You can add up to ${ATTACH.references} references to a round.` };
  const over = await attachmentQuotaProblem(db, actor, items);
  if (over) return { ok: false, message: over };
  await storeAttachments(db, storage, actor, courseId, { roundId: round.id }, items);
  await audit(db, actor, "review.reference", courseId, {
    round: round.number,
    added: items.map((i) => i.name),
  });
  return {
    ok: true,
    message:
      items.length === 1 ? `"${items[0]?.name}" added to your references.` : "Added to your references.",
  };
}

/** Removes a reference: by the reviewer who added it, while the round is open. Its file is deleted. */
export async function removeReference(
  db: Database,
  storage: Storage,
  actor: Actor,
  courseId: string,
  id: string,
): Promise<Result> {
  if (!UUID.test(id)) return { ok: false, message: "That reference could not be found." };
  const [r] = await db
    .select({ a: reviewAttachments, closed: reviewRounds.closedAt, number: reviewRounds.number })
    .from(reviewAttachments)
    .innerJoin(reviewRounds, eq(reviewRounds.id, reviewAttachments.roundId))
    .where(
      and(
        eq(reviewAttachments.id, id),
        eq(reviewAttachments.courseId, courseId),
        isNull(reviewAttachments.commentId),
      ),
    )
    .limit(1);
  if (!r) return { ok: false, message: "That reference could not be found." };
  if (r.a.ownerId !== actor.id)
    return { ok: false, message: "Only the reviewer who added it can remove it." };
  if (r.closed) return { ok: false, message: "The round has closed, so its references are kept." };
  await db.delete(reviewAttachments).where(eq(reviewAttachments.id, id));
  if (r.a.fileKey) await storage.delete(r.a.fileKey);
  await audit(db, actor, "review.reference-remove", courseId, { round: r.number, name: r.a.name });
  return { ok: true, message: `"${r.a.name}" removed from your references.` };
}

// ---- Removing a comment ----

/**
 * Removes a comment and its replies: by the person who wrote it, while it is open and in the open round (a comment
 * from an earlier round, or one resolved, is part of the record). Its files are deleted from storage.
 */
export async function removeComment(
  db: Database,
  storage: Storage,
  actor: Actor,
  courseId: string,
  commentId: string,
): Promise<Result> {
  if (!UUID.test(commentId)) return { ok: false, message: "That comment could not be found." };
  const [c] = await db
    .select()
    .from(reviewComments)
    .where(and(eq(reviewComments.id, commentId), eq(reviewComments.courseId, courseId)))
    .limit(1);
  if (!c || c.parentId) return { ok: false, message: "That comment could not be found." };
  if (c.authorId !== actor.id)
    return { ok: false, message: "Only the person who wrote a comment can remove it." };
  const round = await openRoundOf(db, courseId);
  if (!round || c.roundId !== round.id || c.resolvedAt)
    return {
      ok: false,
      message: "This comment is part of the review's record, so it is kept.",
    };
  const thread = await db
    .select({ id: reviewComments.id })
    .from(reviewComments)
    .where(sql`${reviewComments.id} = ${commentId} or ${reviewComments.parentId} = ${commentId}`);
  const ids = thread.map((t) => t.id);
  const files = await db
    .select({ key: reviewAttachments.fileKey })
    .from(reviewAttachments)
    .where(inArray(reviewAttachments.commentId, ids));
  const images = await db
    .select({ key: reviewComments.imageKey })
    .from(reviewComments)
    .where(inArray(reviewComments.id, ids));
  await db.delete(reviewComments).where(inArray(reviewComments.id, ids));
  for (const k of files) if (k.key) await storage.delete(k.key);
  for (const k of images) if (k.key) await storage.delete(k.key);
  await audit(db, actor, "review.remove", courseId, { commentId, round: round.number });
  return { ok: true, message: "Comment removed." };
}

// ---- Accepting a suggested wording ----

/**
 * Puts a suggested wording into the draft, through the course's own save (so it is in the change history and can
 * be undone there), and resolves the comment. Course builders only, while the course is a draft.
 */
export async function acceptSuggestion(
  db: Database,
  actor: Actor,
  permissions: readonly Permission[],
  courseId: string,
  commentId: string,
): Promise<Result> {
  if (!permissions.includes("courses.manage"))
    return { ok: false, message: "Only the course's builders can accept a suggestion." };
  if (!UUID.test(commentId)) return { ok: false, message: "That suggestion could not be found." };
  const [c] = await db
    .select()
    .from(reviewComments)
    .where(and(eq(reviewComments.id, commentId), eq(reviewComments.courseId, courseId)))
    .limit(1);
  if (!c || c.parentId || c.suggestion === null)
    return { ok: false, message: "That suggestion could not be found." };
  if (c.acceptedAt) return { ok: false, message: "This suggestion has already been accepted." };
  const course = await getCourse(db, courseId);
  if (!course) return { ok: false, message: "This course no longer exists." };
  if (course.state !== "draft")
    return {
      ok: false,
      message: "The course is locked while it is in review. Accept suggestions once it is a draft again.",
    };
  const put = applySuggestion(course.doc, c.anchor as Anchor, c.suggestion);
  if (!put.ok) return put;
  // Change history says which suggestion it was and what it changed, so the right one can be undone.
  const [writer] = await db.select({ name: user.name }).from(user).where(eq(user.id, c.authorId)).limit(1);
  const short = (s: string) => {
    const t = s.replace(/\s+/g, " ").trim();
    return t.length > 80 ? `${t.slice(0, 79)}…` : t;
  };
  const was = (c.anchor as Anchor).kind === "item" ? (c.anchor as { quote: string }).quote : "";
  const note = `suggestion ${c.number ?? ""}${writer?.name ? ` from ${writer.name}` : ""} accepted, ${
    was ? `“${short(was)}” to “${short(c.suggestion)}”` : `the block now reads “${short(c.suggestion)}”`
  }`.replace("suggestion  ", "suggestion ");
  const saved = await saveDraft(db, actor, courseId, course.draftRev, put.course, {
    separate: true,
    action: "review.accept",
    note,
  });
  if (!saved.ok) return { ok: false, message: saved.message };
  await db
    .update(reviewComments)
    .set({ acceptedAt: new Date(), acceptedBy: actor.id, resolvedAt: new Date(), resolvedBy: actor.id })
    .where(eq(reviewComments.id, commentId));
  return { ok: true, message: "Suggestion accepted into the draft, and the comment resolved." };
}

// ---- Pages ticked off as checked ----

/** Ticks a page off as checked in the open round, or takes the tick away. Reviewers in the round only. */
export async function checkPage(
  db: Database,
  actor: Actor,
  courseId: string,
  itemId: string,
  checked = true,
): Promise<Result> {
  const round = await openRoundOf(db, courseId);
  if (!round) return { ok: false, message: "This course is not in review." };
  if (!(await isReviewer(db, round.id, actor.id)))
    return { ok: false, message: "Only this round's reviewers tick pages off." };
  const doc = (round.content ?? {}) as { modules?: { items?: { id?: string }[] }[] };
  const inCourse = (doc.modules ?? []).some((m) => (m.items ?? []).some((i) => i.id === itemId));
  if (!inCourse) return { ok: false, message: "That page is not in this round." };
  const userId = actor.id ?? "";
  if (checked)
    await db.insert(reviewChecks).values({ roundId: round.id, userId, itemId }).onConflictDoNothing();
  else
    await db
      .delete(reviewChecks)
      .where(
        and(
          eq(reviewChecks.roundId, round.id),
          eq(reviewChecks.userId, userId),
          eq(reviewChecks.itemId, itemId),
        ),
      );
  return { ok: true, message: checked ? "Marked as checked." : "No longer marked as checked." };
}

/**
 * The pages a person has checked in a round, as the review shows them: those they ticked in it, and those ticked in
 * the rounds before that have not changed since (checkedPages, round by round from the first).
 */
export async function checksThrough(db: Database, courseId: string, roundNumber: number, userId: string) {
  const all = await db
    .select()
    .from(reviewRounds)
    .where(eq(reviewRounds.courseId, courseId))
    .orderBy(asc(reviewRounds.number));
  // Carried ticks are worked out, never stored, so they are carried on round by round from the first: taking only the
  // round before's own ticks lost those it had carried itself (DT56).
  let carried: string[] = [];
  let before: ReturnType<typeof roundContent> | null = null;
  for (const r of all.filter((x) => x.number <= roundNumber)) {
    const content = roundContent(r);
    const own = await checksIn(db, r.id, userId);
    carried = [...checkedPages(own, carried, changedParts(before, content).ids, content)];
    before = content;
  }
  return carried;
}

/** The pages a person ticked off in a round. */
export async function checksIn(db: Database, roundId: string | null | undefined, userId: string) {
  if (!roundId) return [];
  const rows = await db
    .select({ itemId: reviewChecks.itemId })
    .from(reviewChecks)
    .where(and(eq(reviewChecks.roundId, roundId), eq(reviewChecks.userId, userId)));
  return rows.map((r) => r.itemId);
}

// ---- Deleting stored files later, where the database change cannot reach storage ----

/** Queues stored files to be deleted by the hourly job (inside the caller's transaction). */
export async function queueDeletion(db: Database | Tx, keys: (string | null)[]) {
  const list = [...new Set(keys.filter((k): k is string => Boolean(k)))];
  if (list.length)
    await db
      .insert(storageDeletions)
      .values(list.map((key) => ({ key })))
      .onConflictDoNothing();
}

/** Deletes queued files from storage. Run each hour, and straight after deleting a person. */
export async function deleteQueuedFiles(db: Database, storage: Storage, max = 500) {
  const rows = await db.select().from(storageDeletions).limit(max);
  let done = 0;
  for (const r of rows) {
    try {
      await storage.delete(r.key);
      await db.delete(storageDeletions).where(eq(storageDeletions.key, r.key));
      done++;
    } catch (error) {
      logError("storage.delete", error);
    }
  }
  return done;
}
