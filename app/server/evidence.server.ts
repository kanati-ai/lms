import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type { Item } from "~/config/course-model";
import { EVIDENCE, evidenceFileProblem } from "~/config/evidence";
import { detectSource } from "~/config/file-kind";
import { type CustomType, userTypeOf } from "~/config/permissions";
import { type Actor, loadSettings } from "~/config/store.server";
import { user } from "~/db/auth-schema";
import {
  auditEvents,
  courses,
  enrolments,
  evidenceFiles,
  evidenceSubmissions,
  itemProgress,
} from "~/db/schema";
import type { Database } from "~/server/db";
import { queueEmails } from "~/server/email-queue.server";
import { scanProblem } from "~/server/file-scan";
import {
  learnerCourse,
  refreshCompletion,
  takeBackCompletion,
  touch,
  versionDoc,
} from "~/server/learning.server";
import type { AppServices } from "~/server/services";
import { assertValidKey } from "~/server/storage/types";
import { quotaProblem } from "~/server/upload-quota";

/**
 * Evidence tasks (decision 0077; docs/features/course-view.md, section 12): the learner adds photos, PDFs or
 * documents and a short note and hands it in; someone who marks evidence accepts it or asks for more, with a comment.
 * A required task counts as done once accepted, or once handed in where its designer chose so (decision 0081). The
 * files are the learner's and the markers' alone: every read checks who is asking.
 */

type Result<T = object> = ({ ok: true; message: string } & T) | { ok: false; message: string };
type Evidence = Extract<Item, { kind: "evidence" }>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The limits and kinds of file are shared with the learner's page (`app/config/evidence.ts`). */
export { EVIDENCE };

export type EvidenceStatus = "none" | "draft" | "waiting" | "accepted" | "more";

export type EvidenceFile = { id: string; name: string; size: number; contentType: string };

export type EvidenceState = {
  status: EvidenceStatus;
  note: string;
  comment: string;
  handedInAt: string | null;
  decidedAt: string | null;
  files: EvidenceFile[];
};

/** Who may mark evidence and see it: people who build and run courses (administrators and content managers). */
export const canMarkEvidence = (role: string | null | undefined, custom: readonly CustomType[] = []) =>
  userTypeOf(role, custom).permissions.includes("courses.manage");

async function filesOf(db: Database, submissionId: string): Promise<EvidenceFile[]> {
  const rows = await db
    .select()
    .from(evidenceFiles)
    .where(eq(evidenceFiles.submissionId, submissionId))
    .orderBy(asc(evidenceFiles.addedAt));
  return rows.map((f) => ({ id: f.id, name: f.name, size: f.size, contentType: f.contentType }));
}

/** A learner's evidence for one task on their place on a course, as they see it. */
export async function evidenceState(
  db: Database,
  enrolmentId: string,
  itemId: string,
): Promise<EvidenceState> {
  const [s] = await db
    .select()
    .from(evidenceSubmissions)
    .where(and(eq(evidenceSubmissions.enrolmentId, enrolmentId), eq(evidenceSubmissions.itemId, itemId)))
    .limit(1);
  if (!s) return { status: "none", note: "", comment: "", handedInAt: null, decidedAt: null, files: [] };
  return {
    status: s.status as EvidenceStatus,
    note: s.note,
    comment: s.comment,
    handedInAt: s.handedInAt?.toISOString() ?? null,
    decidedAt: s.decidedAt?.toISOString() ?? null,
    files: await filesOf(db, s.id),
  };
}

/** The learner's place and the evidence task, when it is theirs to work on; otherwise why not. */
async function placeFor(db: Database, userId: string, courseId: string, itemId: string) {
  if (!UUID.test(courseId)) return { ok: false as const, message: "You are not on this course." };
  const lc = await learnerCourse(db, userId, courseId);
  if (!lc) return { ok: false as const, message: "You are not on this course." };
  const item = lc.doc.modules.flatMap((m) => m.items).find((i) => i.id === itemId);
  if (item?.kind !== "evidence")
    return { ok: false as const, message: "That evidence task is not part of the course." };
  const status = lc.progress.items[itemId];
  if (status?.state === "locked")
    return { ok: false as const, message: status.reason ?? "That task is not open yet." };
  return { ok: true as const, lc, item: item as Evidence };
}

/** The learner's evidence for a task, read for their own course view. */
export async function myEvidence(db: Database, userId: string, courseId: string, itemId: string) {
  const p = await placeFor(db, userId, courseId, itemId);
  if (!p.ok) return p;
  return { ok: true as const, state: await evidenceState(db, p.lc.enrolment.id, itemId) };
}

type Pending = { name: string; bytes: Uint8Array; extension: string; contentType: string };

/** Reads the files a learner chose (form field `file`): each checked by its contents and its size. */
export async function readEvidenceFiles(
  form: FormData,
): Promise<{ ok: true; files: Pending[] } | { ok: false; message: string }> {
  const files: Pending[] = [];
  for (const f of form.getAll("file")) {
    if (!(f instanceof File) || f.size === 0) continue;
    // The same check the learner's page makes as the file is chosen; the server never trusts that it was made.
    if (f.size > EVIDENCE.fileBytes)
      return { ok: false, message: evidenceFileProblem(f, new Uint8Array()) as string };
    const bytes = new Uint8Array(await f.arrayBuffer());
    const problem = evidenceFileProblem(f, bytes);
    const type = detectSource(f.name, bytes);
    if (problem || !type) return { ok: false, message: problem ?? "That file cannot be read." };
    const name = f.name.replace(/[^\w .()-]+/g, "_").slice(0, 200) || `file.${type.extension}`;
    files.push({ name, bytes, ...type });
    if (files.length > EVIDENCE.perHandIn)
      return { ok: false, message: `Add up to ${EVIDENCE.perHandIn} files at a time.` };
  }
  return { ok: true, files };
}

/**
 * Saves what the learner added (files and the note) and, with `handIn`, hands it in to be marked. Nothing can be
 * changed while it waits to be marked or once accepted. Handing in needs a file or a note.
 */
export async function saveEvidence(
  services: Pick<AppServices, "db" | "storage" | "fileScan" | "siteName">,
  learner: { id: string; name: string; email: string },
  courseId: string,
  itemId: string,
  input: { note: string; files: Pending[]; handIn: boolean },
): Promise<Result<{ state: EvidenceState }>> {
  const db = services.db;
  const p = await placeFor(db, learner.id, courseId, itemId);
  if (!p.ok) return p;
  const note = input.note.trim();
  if (note.length > EVIDENCE.noteLetters)
    return {
      ok: false,
      message: `Keep the note to ${EVIDENCE.noteLetters.toLocaleString("en-GB")} characters.`,
    };
  const before = await evidenceState(db, p.lc.enrolment.id, itemId);
  if (before.status === "waiting")
    return { ok: false, message: "Your evidence is waiting to be marked, so it cannot be changed now." };
  if (before.status === "accepted") return { ok: false, message: "Your evidence has been accepted already." };
  if (before.files.length + input.files.length > EVIDENCE.perTask)
    return {
      ok: false,
      message: `A task can hold up to ${EVIDENCE.perTask} files. Remove one to add another.`,
    };
  if (input.handIn && !note && before.files.length + input.files.length === 0)
    return { ok: false, message: "Add a file or write a note before handing it in." };
  for (const f of input.files) {
    const problem = await scanProblem(services.fileScan, { bytes: f.bytes, name: f.name });
    if (problem) return { ok: false, message: problem };
  }
  if (input.files.length) {
    const bytes = input.files.reduce((n, f) => n + f.bytes.length, 0);
    const quota = await quotaProblem(db, learner.id, { bytes, files: input.files.length });
    if (quota) return { ok: false, message: quota };
  }
  const now = new Date();
  const status = input.handIn ? "waiting" : before.status === "more" ? "more" : "draft";
  const [row] = await db
    .insert(evidenceSubmissions)
    .values({
      enrolmentId: p.lc.enrolment.id,
      itemId,
      status,
      note,
      handedInAt: input.handIn ? now : null,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [evidenceSubmissions.enrolmentId, evidenceSubmissions.itemId],
      set: { status, note, updatedAt: now, ...(input.handIn ? { handedInAt: now } : {}) },
    })
    .returning({ id: evidenceSubmissions.id });
  if (!row) return { ok: false, message: "Your evidence could not be saved." };
  for (const f of input.files) {
    const key = `evidence/${crypto.randomUUID()}.${f.extension}`;
    assertValidKey(key);
    await services.storage.put(key, f.bytes, f.contentType);
    await db.insert(evidenceFiles).values({
      submissionId: row.id,
      ownerId: learner.id,
      key,
      name: f.name,
      contentType: f.contentType,
      size: f.bytes.length,
    });
  }
  await touch(db, p.lc.enrolment);
  if (input.handIn) {
    await tellMarkers(db, learner, p.lc.doc.details.title, p.item, row.id, services.siteName);
    // A task whose designer chose "The learner hands it in" is done now, which may finish the course (decision 0081).
    await refreshCompletion(db, learner.id, courseId, { siteName: services.siteName });
  }
  return {
    ok: true,
    message: input.handIn ? "Handed in. You'll hear when it has been marked." : "Saved.",
    state: await evidenceState(db, p.lc.enrolment.id, itemId),
  };
}

/** Emails the people who mark evidence that some is waiting, when that email is switched on. */
async function tellMarkers(
  db: Database,
  learner: { id: string; name: string; email: string },
  course: string,
  item: Evidence,
  submissionId: string,
  siteName: string,
) {
  const s = await loadSettings(db, siteName);
  if (!s.notifications.evidenceHandedIn.on) return;
  const to = (await markers(db, s.userTypes.custom as CustomType[])).filter((m) => m.id !== learner.id);
  await queueEmails(
    db,
    learner.id,
    to.map((m) => ({
      kind: "evidenceHandedIn" as const,
      userId: m.id,
      toEmail: m.email,
      ref: `${submissionId}:${Date.now()}`,
      data: { submissionId, course, task: item.title, sender: learner.name || learner.email },
    })),
  );
}

/** Everyone who may mark evidence, not deactivated. */
export async function markers(db: Database, custom: CustomType[]) {
  const people = await db
    .select({ id: user.id, email: user.email, role: user.role, banned: user.banned })
    .from(user);
  return people.filter((p) => !p.banned && canMarkEvidence(p.role, custom));
}

/** Removes one of the learner's own files, while their evidence can still be changed. */
export async function removeEvidenceFile(
  services: Pick<AppServices, "db" | "storage">,
  learnerId: string,
  courseId: string,
  itemId: string,
  fileId: string,
): Promise<Result<{ state: EvidenceState }>> {
  const db = services.db;
  const p = await placeFor(db, learnerId, courseId, itemId);
  if (!p.ok) return p;
  if (!UUID.test(fileId)) return { ok: false, message: "That file is not part of your evidence." };
  const [f] = await db
    .select({ id: evidenceFiles.id, key: evidenceFiles.key, status: evidenceSubmissions.status })
    .from(evidenceFiles)
    .innerJoin(evidenceSubmissions, eq(evidenceSubmissions.id, evidenceFiles.submissionId))
    .where(
      and(
        eq(evidenceFiles.id, fileId),
        eq(evidenceSubmissions.enrolmentId, p.lc.enrolment.id),
        eq(evidenceSubmissions.itemId, itemId),
      ),
    )
    .limit(1);
  if (!f) return { ok: false, message: "That file is not part of your evidence." };
  if (f.status === "waiting" || f.status === "accepted")
    return { ok: false, message: "Your evidence cannot be changed now." };
  // Deleting the row queues the stored file for deletion (migration 0054); it is deleted straight away too.
  await db.delete(evidenceFiles).where(eq(evidenceFiles.id, f.id));
  await services.storage.delete(f.key).catch(() => undefined);
  return { ok: true, message: "Removed.", state: await evidenceState(db, p.lc.enrolment.id, itemId) };
}

/** A stored evidence file, for someone allowed to see it: the learner who added it, or someone who marks evidence. */
export async function evidenceFileFor(
  db: Database,
  viewer: { id: string; role: string | null | undefined },
  fileId: string,
  siteName?: string,
) {
  if (!UUID.test(fileId)) return null;
  const [f] = await db
    .select({ f: evidenceFiles, learnerId: enrolments.userId })
    .from(evidenceFiles)
    .innerJoin(evidenceSubmissions, eq(evidenceSubmissions.id, evidenceFiles.submissionId))
    .innerJoin(enrolments, eq(enrolments.id, evidenceSubmissions.enrolmentId))
    .where(eq(evidenceFiles.id, fileId))
    .limit(1);
  if (!f) return null;
  if (f.learnerId === viewer.id) return f.f;
  const s = await loadSettings(db, siteName);
  return canMarkEvidence(viewer.role, s.userTypes.custom as CustomType[]) ? f.f : null;
}

// ---- Marking ----

export type QueueRow = {
  id: string;
  status: EvidenceStatus;
  learner: string;
  learnerId: string;
  course: string;
  courseId: string;
  task: string;
  handedInAt: string | null;
  decidedAt: string | null;
  files: number;
};

/** Evidence waiting to be marked (oldest first), or marked already (newest first). */
export async function evidenceQueue(db: Database, which: "waiting" | "marked"): Promise<QueueRow[]> {
  const rows = await db
    .select({ s: evidenceSubmissions, e: enrolments, learner: user.name, course: courses.title })
    .from(evidenceSubmissions)
    .innerJoin(enrolments, eq(enrolments.id, evidenceSubmissions.enrolmentId))
    .innerJoin(courses, eq(courses.id, enrolments.courseId))
    .innerJoin(user, eq(user.id, enrolments.userId))
    .where(
      which === "waiting"
        ? eq(evidenceSubmissions.status, "waiting")
        : inArray(evidenceSubmissions.status, ["accepted", "more"]),
    )
    .orderBy(which === "waiting" ? asc(evidenceSubmissions.handedInAt) : desc(evidenceSubmissions.decidedAt))
    .limit(500);
  const counts = rows.length
    ? await db
        .select({ id: evidenceFiles.submissionId })
        .from(evidenceFiles)
        .where(
          inArray(
            evidenceFiles.submissionId,
            rows.map((r) => r.s.id),
          ),
        )
    : [];
  const docs = new Map<string, Awaited<ReturnType<typeof versionDoc>>>();
  const out: QueueRow[] = [];
  for (const r of rows) {
    const k = `${r.e.courseId}:${r.e.courseVersion}`;
    if (!docs.has(k)) docs.set(k, await versionDoc(db, r.e.courseId, r.e.courseVersion));
    const task = docs
      .get(k)
      ?.modules.flatMap((m) => m.items)
      .find((i) => i.id === r.s.itemId)?.title;
    out.push({
      id: r.s.id,
      status: r.s.status as EvidenceStatus,
      learner: r.learner,
      learnerId: r.e.userId,
      course: r.course,
      courseId: r.e.courseId,
      task: task ?? "An evidence task no longer in the course",
      handedInAt: r.s.handedInAt?.toISOString() ?? null,
      decidedAt: r.s.decidedAt?.toISOString() ?? null,
      files: counts.filter((c) => c.id === r.s.id).length,
    });
  }
  return out;
}

/** One learner's evidence, with the task it answers, for someone marking it. */
export async function evidenceToMark(db: Database, submissionId: string) {
  if (!UUID.test(submissionId)) return null;
  const [r] = await db
    .select({ s: evidenceSubmissions, e: enrolments, learner: user.name, course: courses.title })
    .from(evidenceSubmissions)
    .innerJoin(enrolments, eq(enrolments.id, evidenceSubmissions.enrolmentId))
    .innerJoin(courses, eq(courses.id, enrolments.courseId))
    .innerJoin(user, eq(user.id, enrolments.userId))
    .where(eq(evidenceSubmissions.id, submissionId))
    .limit(1);
  if (!r) return null;
  const doc = await versionDoc(db, r.e.courseId, r.e.courseVersion);
  const item = doc?.modules.flatMap((m) => m.items).find((i) => i.id === r.s.itemId);
  const [by] = r.s.decidedBy
    ? await db.select({ name: user.name }).from(user).where(eq(user.id, r.s.decidedBy)).limit(1)
    : [];
  return {
    id: r.s.id,
    status: r.s.status as EvidenceStatus,
    note: r.s.note,
    comment: r.s.comment,
    handedInAt: r.s.handedInAt?.toISOString() ?? null,
    decidedAt: r.s.decidedAt?.toISOString() ?? null,
    decidedBy: by?.name ?? null,
    learner: r.learner,
    learnerId: r.e.userId,
    course: r.course,
    courseId: r.e.courseId,
    // The course is finished: Needs more on a task that already counts takes that back (decision 0081).
    finished: r.e.status === "completed",
    task: item?.kind === "evidence" ? item : null,
    files: await filesOf(db, r.s.id),
  };
}

/**
 * A learner's evidence sent back for more on courses they are still on (decision 0081): Home lists each under Needs
 * you, as the course waits on them adding to it.
 */
export async function sentBackForMore(
  db: Database,
  userId: string,
): Promise<{ courseId: string; title: string; itemId: string; task: string }[]> {
  const rows = await db
    .select({ s: evidenceSubmissions, e: enrolments, title: courses.title })
    .from(evidenceSubmissions)
    .innerJoin(enrolments, eq(enrolments.id, evidenceSubmissions.enrolmentId))
    .innerJoin(courses, eq(courses.id, enrolments.courseId))
    .where(
      and(
        eq(enrolments.userId, userId),
        eq(enrolments.status, "active"),
        eq(evidenceSubmissions.status, "more"),
      ),
    )
    .orderBy(desc(evidenceSubmissions.decidedAt));
  const out: { courseId: string; title: string; itemId: string; task: string }[] = [];
  for (const r of rows) {
    const doc = await versionDoc(db, r.e.courseId, r.e.courseVersion);
    const item = doc?.modules.flatMap((m) => m.items).find((i) => i.id === r.s.itemId);
    // A task no longer in the course the learner is on holds nothing up.
    if (item?.kind === "evidence")
      out.push({ courseId: r.e.courseId, title: r.title, itemId: item.id, task: item.title });
  }
  return out;
}

/**
 * Marks evidence that is waiting: accepted, which records the task as done (and may complete the course), or needs
 * more, which needs a comment saying what. Nobody marks their own. The learner is emailed, and it is audited.
 */
export async function markEvidence(
  services: Pick<AppServices, "db" | "siteName">,
  actor: Actor & { id: string },
  submissionId: string,
  decision: string,
  commentIn: string,
): Promise<Result> {
  const db = services.db;
  if (decision !== "accepted" && decision !== "more")
    return { ok: false, message: "Choose Accepted or Needs more." };
  const comment = commentIn.trim();
  if (comment.length > EVIDENCE.commentLetters)
    return {
      ok: false,
      message: `Keep the comment to ${EVIDENCE.commentLetters.toLocaleString("en-GB")} characters.`,
    };
  if (decision === "more" && !comment) return { ok: false, message: "Enter what more is needed." };
  const ev = await evidenceToMark(db, submissionId);
  if (!ev) return { ok: false, message: "That evidence could not be found." };
  if (ev.learnerId === actor.id) return { ok: false, message: "You cannot mark your own evidence." };
  // Evidence already accepted can still be sent back for more, which takes back its being done (decision 0081).
  const reopening = ev.status === "accepted" && decision === "more";
  if (ev.status !== "waiting" && !reopening)
    return { ok: false, message: "That evidence is not waiting to be marked." };
  const now = new Date();
  const [updated] = await db
    .update(evidenceSubmissions)
    .set({ status: decision, comment, decidedAt: now, decidedBy: actor.id, updatedAt: now })
    .where(and(eq(evidenceSubmissions.id, submissionId), eq(evidenceSubmissions.status, ev.status)))
    .returning({ enrolmentId: evidenceSubmissions.enrolmentId, itemId: evidenceSubmissions.itemId });
  if (!updated) return { ok: false, message: "That evidence is not waiting to be marked." };
  // What finishing taken back means, in the words Home gives it, for the email and the notification (decision 0081).
  let takenBackWords: string | null = null;
  if (decision === "accepted") {
    await db
      .insert(itemProgress)
      .values({ enrolmentId: updated.enrolmentId, itemId: updated.itemId })
      .onConflictDoNothing();
    await refreshCompletion(db, ev.learnerId, ev.courseId, { siteName: services.siteName });
  } else {
    // Needs more: the task is not done, whether it had been accepted or counted once handed in.
    await db
      .delete(itemProgress)
      .where(and(eq(itemProgress.enrolmentId, updated.enrolmentId), eq(itemProgress.itemId, updated.itemId)));
    takenBackWords = await takeBackCompletion(db, actor, ev.learnerId, ev.courseId, {
      kind: "evidence",
      itemId: updated.itemId,
    });
  }
  await db.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: actor.kind,
    action: "evidence.mark",
    target: ev.learnerId,
    details: { userId: ev.learnerId, courseId: ev.courseId, itemId: updated.itemId, decision },
  });
  const s = await loadSettings(db, services.siteName);
  if (s.notifications.evidenceMarked.on) {
    const [to] = await db.select({ email: user.email }).from(user).where(eq(user.id, ev.learnerId)).limit(1);
    if (to)
      await queueEmails(db, actor.id, [
        {
          kind: "evidenceMarked",
          userId: ev.learnerId,
          toEmail: to.email,
          ref: `${submissionId}:${now.getTime()}`,
          data: {
            courseId: ev.courseId,
            itemId: updated.itemId,
            course: ev.course,
            task: ev.task?.title ?? "your evidence",
            verdict: decision === "accepted" ? "accepted" : "needs more",
            comment: comment || "No comment.",
            // What it means for finishing the course, as the attendance message says it.
            detail:
              decision === "accepted"
                ? "The task is done."
                : `${takenBackWords ? `${takenBackWords} ` : ""}Add what is asked and hand it in again.`,
          },
        },
      ]);
  }
  return { ok: true, message: decision === "accepted" ? "Accepted." : "Sent back for more." };
}
