import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { type Course, courseSchema } from "~/config/course-model";
import { detectSource } from "~/config/file-kind";
import { allUserTypes, type CustomType, type Permission } from "~/config/permissions";
import { type Anchor, anchorSchema, isLabel, type Severity, SOURCE_USES } from "~/config/review-model";
import { type Actor, loadSettings } from "~/config/store.server";
import {
  auditEvents,
  courseSources,
  courseSourceVersions,
  courses,
  reviewComments,
  reviewReviewers,
  reviewRounds,
  settingChanges,
  user,
} from "~/db/schema";
import { changeState } from "~/server/courses.server";
import type { Database } from "~/server/db";
import type { EmailSender } from "~/server/email/types";
import { processEmailQueue, queueEmails } from "~/server/email-queue.server";
import { logError } from "~/server/log";
import { byName } from "~/server/people-store.server";
import {
  attachmentQuotaProblem,
  courseAttachments,
  type Pending,
  storeAttachments,
} from "~/server/review-tools.server";
import type { Storage } from "~/server/storage/types";
import { quotaProblem } from "~/server/upload-quota";

/**
 * Course sources and the review cycle (docs/features/course-reviews.md). Every change is audited; source
 * changes also appear in the change history.
 */

type Result<T = object> = ({ ok: true; message: string } & T) | { ok: false; message: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function audit(db: Database, actor: Actor, action: string, target: string, details: object) {
  await db.insert(auditEvents).values({ actorId: actor.id, actorKind: actor.kind, action, target, details });
}

async function courseTitle(db: Database, courseId: string) {
  const [c] = await db
    .select({ title: courses.title })
    .from(courses)
    .where(eq(courses.id, courseId))
    .limit(1);
  return c?.title ?? null;
}

// ---- Sources ----

export const SOURCE_MAX_BYTES = 50 * 1024 * 1024;

/** What a source file really is: decided by its contents, shared with the browser (`app/config/file-kind.ts`). */
export { detectSource };

export async function listSources(db: Database, courseId: string) {
  if (!UUID.test(courseId)) return [];
  const rows = await db
    .select()
    .from(courseSources)
    .where(and(eq(courseSources.courseId, courseId), isNull(courseSources.removedAt)))
    .orderBy(asc(courseSources.createdAt));
  if (rows.length === 0) return [];
  const versions = await db
    .select({ v: courseSourceVersions, by: user.name })
    .from(courseSourceVersions)
    .leftJoin(user, eq(user.id, courseSourceVersions.uploadedBy))
    .where(
      inArray(
        courseSourceVersions.sourceId,
        rows.map((r) => r.id),
      ),
    )
    .orderBy(desc(courseSourceVersions.version));
  return rows.map((r) => {
    const mine = versions.filter((v) => v.v.sourceId === r.id);
    const current = mine.find((v) => v.v.version === r.version);
    return {
      id: r.id,
      title: r.title,
      use: r.use,
      version: r.version,
      fileName: current?.v.fileName ?? "",
      size: current?.v.size ?? 0,
      uploadedBy: current?.by ?? "",
      uploadedAt: (current?.v.uploadedAt ?? r.createdAt).toISOString(),
      earlier: mine
        .filter((v) => v.v.version !== r.version)
        .map((v) => ({
          version: v.v.version,
          fileName: v.v.fileName,
          uploadedAt: v.v.uploadedAt.toISOString(),
        })),
    };
  });
}

async function historyEntry(db: Database, actor: Actor, courseId: string, label: string) {
  await db.insert(settingChanges).values({
    actorId: actor.id,
    actorKind: actor.kind,
    key: `sources:${courseId}`,
    before: { label },
    after: { label },
  });
}

/** Adds a source, or a new version of one, after checking what the file really is. */
export async function uploadSource(
  db: Database,
  storage: Storage,
  actor: Actor,
  courseId: string,
  input: { sourceId?: string; title?: string; use?: string; fileName: string; bytes: Uint8Array },
): Promise<Result<{ id: string; version: number }>> {
  const title = await courseTitle(db, courseId);
  if (!title) return { ok: false, message: "This course no longer exists." };
  if (input.bytes.length === 0) return { ok: false, message: "That file is empty." };
  if (input.bytes.length > SOURCE_MAX_BYTES) return { ok: false, message: "That file is larger than 50 MB." };
  const type = detectSource(input.fileName, input.bytes);
  if (!type)
    return {
      ok: false,
      message: `${input.fileName} is not a file type sources can hold (Word, PDF, PowerPoint, Excel, CSV, text, images or video).`,
    };
  // Within the person's and the site's upload quota (ASVS 12.1.3), before anything is stored.
  const over = await quotaProblem(db, actor.id, { bytes: input.bytes.length, files: 1 });
  if (over) return { ok: false, message: over };
  const key = `sources/${crypto.randomUUID()}.${type.extension}`;
  const fileName = input.fileName.replace(/[^\w .()-]+/g, "_").slice(0, 200) || `source.${type.extension}`;
  await storage.put(key, input.bytes, type.contentType);
  const file = {
    fileKey: key,
    fileName,
    size: input.bytes.length,
    contentType: type.contentType,
    uploadedBy: actor.id,
  };
  if (input.sourceId) {
    if (!UUID.test(input.sourceId)) return { ok: false, message: "That source could not be found." };
    const [src] = await db
      .select()
      .from(courseSources)
      .where(and(eq(courseSources.id, input.sourceId), eq(courseSources.courseId, courseId)))
      .limit(1);
    if (!src || src.removedAt) return { ok: false, message: "That source could not be found." };
    const version = src.version + 1;
    await db.insert(courseSourceVersions).values({ sourceId: src.id, version, ...file });
    await db.update(courseSources).set({ version }).where(eq(courseSources.id, src.id));
    await audit(db, actor, "source.version", title, { courseId, sourceId: src.id, version, fileName });
    await historyEntry(db, actor, courseId, `"${src.title}": version ${version} uploaded (${fileName})`);
    return { ok: true, id: src.id, version, message: `Version ${version} of "${src.title}" uploaded.` };
  }
  const use = SOURCE_USES.some((u) => u.use === input.use) ? (input.use as string) : "lms";
  const name =
    (input.title ?? "").trim().slice(0, 200) || fileName.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ");
  const [src] = await db
    .insert(courseSources)
    .values({ courseId, title: name, use, createdBy: actor.id })
    .returning();
  if (!src) throw new Error("The source could not be saved.");
  await db.insert(courseSourceVersions).values({ sourceId: src.id, version: 1, ...file });
  await audit(db, actor, "source.add", title, { courseId, sourceId: src.id, fileName, use });
  await historyEntry(db, actor, courseId, `Source added: "${name}" (${fileName})`);
  return { ok: true, id: src.id, version: 1, message: `"${name}" added.` };
}

export async function updateSource(
  db: Database,
  actor: Actor,
  courseId: string,
  sourceId: string,
  change: { title?: string; use?: string; remove?: boolean },
): Promise<Result> {
  if (!UUID.test(sourceId)) return { ok: false, message: "That source could not be found." };
  const [src] = await db
    .select()
    .from(courseSources)
    .where(and(eq(courseSources.id, sourceId), eq(courseSources.courseId, courseId)))
    .limit(1);
  const title = await courseTitle(db, courseId);
  if (!src || src.removedAt || !title) return { ok: false, message: "That source could not be found." };
  if (change.remove) {
    await db.update(courseSources).set({ removedAt: new Date() }).where(eq(courseSources.id, sourceId));
    await audit(db, actor, "source.remove", title, { courseId, sourceId, name: src.title });
    await historyEntry(db, actor, courseId, `Source removed: "${src.title}"`);
    return { ok: true, message: `"${src.title}" removed. It stays in the change history and audit log.` };
  }
  const newTitle = change.title?.trim().slice(0, 200) || src.title;
  const newUse = SOURCE_USES.some((u) => u.use === change.use) ? (change.use as string) : src.use;
  if (newTitle === src.title && newUse === src.use) return { ok: true, message: "No changes." };
  await db.update(courseSources).set({ title: newTitle, use: newUse }).where(eq(courseSources.id, sourceId));
  await audit(db, actor, "source.edit", title, {
    courseId,
    sourceId,
    before: { title: src.title, use: src.use },
    after: { title: newTitle, use: newUse },
  });
  await historyEntry(
    db,
    actor,
    courseId,
    `Source "${src.title}"${newTitle !== src.title ? ` renamed to "${newTitle}"` : ""}${newUse !== src.use ? `, use changed` : ""}`,
  );
  return { ok: true, message: "Saved." };
}

/** A source file to download: the current version or a given one. */
export async function sourceFile(db: Database, courseId: string, sourceId: string, version?: number) {
  if (!UUID.test(sourceId) || !UUID.test(courseId)) return null;
  const [src] = await db
    .select()
    .from(courseSources)
    .where(and(eq(courseSources.id, sourceId), eq(courseSources.courseId, courseId)))
    .limit(1);
  if (!src) return null;
  const [v] = await db
    .select()
    .from(courseSourceVersions)
    .where(
      and(
        eq(courseSourceVersions.sourceId, sourceId),
        eq(courseSourceVersions.version, version ?? src.version),
      ),
    )
    .limit(1);
  return v ?? null;
}

// ---- Review rounds ----

/** People who can review courses: those whose user type includes reviewing. */
export async function possibleReviewers(db: Database, custom: readonly CustomType[]) {
  const roles = allUserTypes(custom)
    .filter((t) => t.permissions.includes("courses.review"))
    .map((t) => t.key);
  if (roles.length === 0) return [];
  return byName(
    await db
      .select({ id: user.id, name: user.name, email: user.email })
      .from(user)
      .where(inArray(user.role, roles)),
    (r) => r.name,
  );
}

export async function openRound(db: Database, courseId: string) {
  if (!UUID.test(courseId)) return null;
  const [round] = await db
    .select()
    .from(reviewRounds)
    .where(and(eq(reviewRounds.courseId, courseId), isNull(reviewRounds.closedAt)))
    .limit(1);
  if (!round) return null;
  const reviewers = await db
    .select({
      userId: reviewReviewers.userId,
      decision: reviewReviewers.decision,
      note: reviewReviewers.note,
      name: user.name,
    })
    .from(reviewReviewers)
    .leftJoin(user, eq(user.id, reviewReviewers.userId))
    .where(eq(reviewReviewers.roundId, round.id));
  byName(reviewers, (r) => r.name);
  return { ...round, reviewers };
}

export async function rounds(db: Database, courseId: string) {
  if (!UUID.test(courseId)) return [];
  return db
    .select()
    .from(reviewRounds)
    .where(eq(reviewRounds.courseId, courseId))
    .orderBy(desc(reviewRounds.number));
}

/** The course's latest round, open or closed, with its reviewers: what the Review stage and the sign-off act on. */
export async function latestRound(db: Database, courseId: string) {
  if (!UUID.test(courseId)) return null;
  const [round] = await db
    .select()
    .from(reviewRounds)
    .where(eq(reviewRounds.courseId, courseId))
    .orderBy(desc(reviewRounds.number))
    .limit(1);
  return round ?? null;
}

/**
 * What a round was built from, for the review's Overview: the sources it recorded when it was sent, each with the
 * use the source has now (a source removed since keeps its use), and who sent the round.
 */
export async function roundBrief(db: Database, round: { sources: unknown; sentBy: string | null }) {
  const recorded = (Array.isArray(round.sources) ? round.sources : []).flatMap((s) => {
    const r = s as { id?: unknown; title?: unknown; version?: unknown; fileName?: unknown };
    return typeof r.id === "string" && UUID.test(r.id)
      ? [
          {
            id: r.id,
            title: String(r.title ?? ""),
            version: Number(r.version) || 1,
            fileName: String(r.fileName ?? ""),
          },
        ]
      : [];
  });
  const uses = recorded.length
    ? await db
        .select({ id: courseSources.id, use: courseSources.use })
        .from(courseSources)
        .where(
          inArray(
            courseSources.id,
            recorded.map((r) => r.id),
          ),
        )
    : [];
  const [sender] = round.sentBy
    ? await db.select({ name: user.name }).from(user).where(eq(user.id, round.sentBy)).limit(1)
    : [];
  return {
    sender: sender?.name ?? "",
    sources: recorded.map((r) => ({ ...r, use: uses.find((u) => u.id === r.id)?.use ?? "" })),
  };
}

/** Sends a course for review: checks it is ready, locks it, starts a round and emails the reviewers. */
export async function sendForReview(
  db: Database,
  actor: Actor,
  permissions: readonly Permission[],
  custom: readonly CustomType[],
  courseId: string,
  input: { reviewerIds: string[]; dueDate: string; note: string; approverId?: string },
  mail: { email: EmailSender; baseURL: string; siteName: string },
): Promise<Result<{ round: number }>> {
  const wanted = [...new Set(input.reviewerIds.filter(Boolean))];
  if (wanted.length === 0) return { ok: false, message: "Choose at least one reviewer." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate))
    return { ok: false, message: "Choose the date to review by." };
  const due = new Date(`${input.dueDate}T23:59:59Z`);
  if (due.getTime() < Date.now() - 86_400_000)
    return { ok: false, message: "The review-by date has already passed." };
  const allowed = await possibleReviewers(db, custom);
  const reviewers = allowed.filter((p) => wanted.includes(p.id));
  if (reviewers.length !== wanted.length)
    return { ok: false, message: "Each reviewer must be someone whose user type can review courses." };
  // The final approver (decision 0075): named where the site's rule asks for a final sign-off, and only then.
  const rule = (await loadSettings(db, mail.siteName)).courseReview.rule;
  const approverId = rule === "signoff" ? (input.approverId ?? "").trim() : "";
  if (rule === "signoff" && !approverId)
    return { ok: false, message: "Choose the final approver: this organisation needs a final sign-off." };
  if (approverId && !allowed.some((p) => p.id === approverId))
    return { ok: false, message: "The final approver must be someone whose user type can review courses." };
  const [c] = await db.select().from(courses).where(eq(courses.id, courseId)).limit(1);
  if (!c) return { ok: false, message: "This course no longer exists." };
  const submitted = await changeState(db, actor, permissions, courseId, "submit");
  if (!submitted.ok) return submitted;
  const doc = courseSchema.parse(c.draft);
  const sourceVersions = (await listSources(db, courseId)).map((s) => ({
    id: s.id,
    title: s.title,
    version: s.version,
    fileName: s.fileName,
  }));
  const [last] = await db
    .select({ n: sql<number>`coalesce(max(${reviewRounds.number}), 0)::int` })
    .from(reviewRounds)
    .where(eq(reviewRounds.courseId, courseId));
  const number = (last?.n ?? 0) + 1;
  const note = input.note.trim().slice(0, 1_000);
  // The approver's brief carries on from the round before, for the designer to bring up to date.
  const [before] = await db
    .select({ brief: reviewRounds.approverBrief })
    .from(reviewRounds)
    .where(and(eq(reviewRounds.courseId, courseId), eq(reviewRounds.number, number - 1)))
    .limit(1);
  const [round] = await db
    .insert(reviewRounds)
    .values({
      courseId,
      number,
      content: doc,
      sources: sourceVersions,
      note,
      dueAt: due,
      sentBy: actor.id,
      approverId: approverId || null,
      approverBrief: before?.brief ?? "",
    })
    .returning();
  if (!round) throw new Error("The review could not be started.");
  await db.insert(reviewReviewers).values(reviewers.map((r) => ({ roundId: round.id, userId: r.id })));
  await audit(db, actor, "review.send", c.title, {
    courseId,
    round: number,
    reviewers: reviewers.map((r) => r.name),
    due: input.dueDate,
  });
  // The reviewers' emails go through the queue and the log (docs/features/notifications-and-email-log.md).
  const settings = await loadSettings(db, mail.siteName);
  const emailing = settings.notifications.reviewRequest.on;
  if (emailing) {
    const [sender] = actor.id
      ? await db.select({ name: user.name }).from(user).where(eq(user.id, actor.id)).limit(1)
      : [];
    await queueEmails(
      db,
      actor.id,
      reviewers.map((r) => ({
        kind: "reviewRequest",
        userId: r.id,
        toEmail: r.email,
        data: {
          courseId,
          course: c.title,
          round: String(number),
          reviewBy: due.toISOString(),
          note,
          sender: sender?.name ?? "An administrator",
        },
      })),
    );
    try {
      await processEmailQueue({ db, email: mail.email, baseURL: mail.baseURL, siteName: mail.siteName }, 25);
    } catch (error) {
      logError("review.email", error);
    }
  }
  return {
    ok: true,
    round: number,
    message: `Sent for review (round ${number}). ${
      emailing
        ? `${reviewers.length === 1 ? "The reviewer has" : "The reviewers have"} been emailed.`
        : "Emails to reviewers are switched off, so tell them yourself."
    }`,
  };
}

/** Takes a course back out of review before the reviewers have finished. */
export async function withdrawReview(
  db: Database,
  actor: Actor,
  permissions: readonly Permission[],
  courseId: string,
): Promise<Result> {
  if (!permissions.includes("courses.manage"))
    return { ok: false, message: "Your user type does not allow this." };
  const round = await openRound(db, courseId);
  const r = await changeState(db, actor, permissions, courseId, "return");
  if (!r.ok) return r;
  if (round)
    await db
      .update(reviewRounds)
      .set({ closedAt: new Date(), outcome: "withdrawn" })
      .where(eq(reviewRounds.id, round.id));
  return { ok: true, message: "Taken back out of review. The course is a draft again." };
}

/**
 * Emails the person who sent a round its outcome (the email "Changes asked for" or "Approved", which also shows in
 * their notifications), unless it is switched off or they turned it off.
 */
async function tellSender(
  db: Database,
  round: { id: string; number: number; sentBy: string | null },
  outcome: "approved" | "changes",
  courseId: string,
  title: string,
  siteName?: string,
) {
  const kind = outcome === "approved" ? "reviewApproved" : "reviewChanges";
  const settings = await loadSettings(db, siteName);
  const on = settings.notifications[kind];
  if (!on.on || !round.sentBy) return;
  const [to] = await db
    .select({ id: user.id, email: user.email, banned: user.banned })
    .from(user)
    .where(eq(user.id, round.sentBy))
    .limit(1);
  if (!to || to.banned) return;
  const [open] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(reviewComments)
    .where(
      and(
        eq(reviewComments.courseId, courseId),
        isNull(reviewComments.parentId),
        isNull(reviewComments.resolvedAt),
      ),
    );
  const n = open?.n ?? 0;
  const batch = await queueEmails(db, null, [
    {
      kind,
      userId: to.id,
      toEmail: to.email,
      ref: round.id,
      data: {
        courseId,
        course: title,
        round: String(round.number),
        openComments: `${n} ${n === 1 ? "comment" : "comments"}`,
        notes: notesInWords(await reviewersOf(db, round.id)),
      },
    },
  ]);
  if (on.optOut)
    await db.execute(
      sql`update email_sends set status = 'skipped', last_error = 'Turned off by them.'
          where batch_id = ${batch}::uuid and status = 'queued'
            and user_id in (select user_id from email_preferences where ${kind} = any(off))`,
    );
}

/** Each reviewer of a round, with their decision, their note and when they decided, by name. */
export async function reviewersOf(db: Database, roundId: string) {
  const rows = await db
    .select({
      id: reviewReviewers.userId,
      name: user.name,
      decision: reviewReviewers.decision,
      note: reviewReviewers.note,
      decidedAt: reviewReviewers.decidedAt,
    })
    .from(reviewReviewers)
    .leftJoin(user, eq(user.id, reviewReviewers.userId))
    .where(eq(reviewReviewers.roundId, roundId));
  byName(rows, (r) => r.name);
  return rows.map((r) => ({
    id: r.id,
    name: r.name ?? "Someone",
    decision: r.decision,
    note: r.note ?? "",
    decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
  }));
}

/** The reviewers' decisions and notes, a line each, for an email: "Rae Reviewer asked for changes: “…”". */
export function notesInWords(reviewers: { name: string; decision: string | null; note: string }[]): string {
  return reviewers
    .map(
      (r) =>
        `${r.name} ${r.decision === "approve" ? "approved" : r.decision === "changes" ? "asked for changes" : "has not decided"}${r.note.trim() ? `: “${r.note.trim()}”` : "."}`,
    )
    .join("\n");
}

/** Records one reviewer's decision. When everyone has decided, the course is approved or goes back for changes. */
export async function decide(
  db: Database,
  actor: Actor,
  courseId: string,
  decision: "approve" | "changes",
  note: string,
  /** The site, for its settings: whether the email to the round's sender is on. */
  siteName?: string,
): Promise<Result<{ outcome: "approved" | "changes" | null }>> {
  const round = await openRound(db, courseId);
  if (!round) return { ok: false, message: "This course is not in review." };
  if (!actor.id) return { ok: false, message: "Only a person can decide." };
  const actorId = actor.id;
  const me = round.reviewers.find((r) => r.userId === actorId);
  if (!me) return { ok: false, message: "You are not a reviewer in this round." };
  await db
    .update(reviewReviewers)
    .set({ decision, note: note.trim().slice(0, 1_000), decidedAt: new Date() })
    .where(and(eq(reviewReviewers.roundId, round.id), eq(reviewReviewers.userId, actorId)));
  const title = (await courseTitle(db, courseId)) ?? "Course";
  await audit(db, actor, decision === "approve" ? "review.approve" : "review.changes", title, {
    courseId,
    round: round.number,
    note,
  });
  const closed = await closeIfDecided(db, actor, courseId, siteName);
  if (!closed) {
    // The round stays open: the designer is told this reviewer has finished (decision 0075).
    await tellVerdict(db, round, courseId, title, {
      reviewerId: actorId,
      verdict: decision === "approve" ? "approved" : "asked for changes",
      note,
      siteName,
    });
    return {
      ok: true,
      outcome: null,
      message: decision === "approve" ? "You approved this round." : "You asked for changes.",
    };
  }
  return {
    ok: true,
    outcome: closed.outcome,
    message:
      closed.outcome === "approved"
        ? closed.approver
          ? "Every reviewer approved: the course now waits for its final approver's sign-off."
          : "Every reviewer approved: the course is approved and ready to publish."
        : "Changes were asked for: the course is back in draft for the author.",
  };
}

/**
 * Closes the open round once every reviewer still on it has decided: the course is approved, or goes back to its
 * designer as a draft. The round's sender is told either way; where a final approver is named and every reviewer
 * approved, the approver is asked to sign it off (decision 0075). Returns null while someone has still to decide.
 */
export async function closeIfDecided(
  db: Database,
  actor: Actor,
  courseId: string,
  siteName?: string,
): Promise<{ outcome: "approved" | "changes"; approver: boolean } | null> {
  const round = await openRound(db, courseId);
  if (!round) return null;
  const all = round.reviewers;
  if (all.length === 0 || all.some((r) => !r.decision)) return null;
  const outcome = all.every((r) => r.decision === "approve") ? "approved" : "changes";
  await db.update(reviewRounds).set({ closedAt: new Date(), outcome }).where(eq(reviewRounds.id, round.id));
  const title = (await courseTitle(db, courseId)) ?? "Course";
  // Either way, the person who sent the round is told by email (and so in their notifications), as well
  // as in Actions on their dashboard (dashboard.server.ts, "changes").
  if (round.sentBy) await tellSender(db, round, outcome, courseId, title, siteName);
  // Every reviewer has decided: the round's outcome moves the course on.
  await changeState(
    db,
    actor,
    ["courses.review", "courses.manage"],
    courseId,
    outcome === "approved" ? "approve" : "return",
  );
  if (outcome === "approved" && round.approverId)
    await askForSignoff(db, { ...round, title, courseId }, siteName);
  return { outcome, approver: Boolean(round.approverId) };
}

/** Queues one review email to one person, unless it is switched off, or they turned it off where they may. */
export async function queueReviewEmail(
  db: Database,
  kind:
    | "reviewReminder"
    | "reviewWithdrawn"
    | "reviewQuestions"
    | "reviewVerdict"
    | "reviewSignoff"
    | "reviewRequest",
  toUserId: string,
  ref: string | null,
  data: Record<string, string>,
  siteName?: string,
  from: string | null = null,
): Promise<boolean> {
  const on = (await loadSettings(db, siteName)).notifications[kind];
  if (!on.on) return false;
  const [to] = await db
    .select({ id: user.id, email: user.email, banned: user.banned })
    .from(user)
    .where(eq(user.id, toUserId))
    .limit(1);
  if (!to || to.banned) return false;
  const batch = await queueEmails(db, from, [{ kind, userId: to.id, toEmail: to.email, ref, data }]);
  if (on.optOut)
    await db.execute(
      sql`update email_sends set status = 'skipped', last_error = 'Turned off by them.'
          where batch_id = ${batch}::uuid and status = 'queued'
            and user_id in (select user_id from email_preferences where ${kind} = any(off))`,
    );
  return true;
}

/** Tells the round's sender that one reviewer, or the final approver, has finished (the email "A reviewer has finished"). */
export async function tellVerdict(
  db: Database,
  round: { id: string; number: number; sentBy: string | null },
  courseId: string,
  title: string,
  v: { reviewerId: string; verdict: string; note: string; siteName?: string },
) {
  if (!round.sentBy || round.sentBy === v.reviewerId) return;
  const [who] = await db.select({ name: user.name }).from(user).where(eq(user.id, v.reviewerId)).limit(1);
  const [n] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(reviewComments)
    .where(
      and(
        eq(reviewComments.roundId, round.id),
        eq(reviewComments.authorId, v.reviewerId),
        isNull(reviewComments.parentId),
      ),
    );
  const comments = n?.n ?? 0;
  await queueReviewEmail(
    db,
    "reviewVerdict",
    round.sentBy,
    round.id,
    {
      courseId,
      course: title,
      round: String(round.number),
      reviewer: who?.name ?? "A reviewer",
      verdict: `${v.verdict}${comments ? `, with ${comments} ${comments === 1 ? "comment" : "comments"}` : ""}`,
      note: v.note.trim() ? `“${v.note.trim().slice(0, 1_000)}”` : "",
    },
    v.siteName,
  );
}

/** Asks the named final approver to sign the version off (the email "Ready for your sign-off"). */
async function askForSignoff(
  db: Database,
  round: {
    id: string;
    number: number;
    sentBy: string | null;
    approverId: string | null;
    title: string;
    courseId: string;
  },
  siteName?: string,
) {
  if (!round.approverId) return;
  const [sender] = round.sentBy
    ? await db.select({ name: user.name }).from(user).where(eq(user.id, round.sentBy)).limit(1)
    : [];
  await queueReviewEmail(
    db,
    "reviewSignoff",
    round.approverId,
    round.id,
    {
      courseId: round.courseId,
      course: round.title,
      round: String(round.number),
      sender: sender?.name ?? "The designer",
    },
    siteName,
  );
}

// ---- Comments ----

export async function canComment(
  db: Database,
  actor: Actor,
  permissions: readonly Permission[],
  courseId: string,
) {
  if (permissions.includes("courses.manage")) return true;
  const round = await openRound(db, courseId);
  return Boolean(round?.reviewers.some((r) => r.userId === actor.id));
}

/** People who can see a course's draft, and so can be mentioned: its builders and this round's reviewers. */
export async function mentionable(db: Database, custom: readonly CustomType[], courseId: string) {
  const builders = allUserTypes(custom)
    .filter((t) => t.permissions.includes("courses.manage"))
    .map((t) => t.key);
  const round = await openRound(db, courseId);
  const reviewerIds = (round?.reviewers ?? []).map((r) => r.userId);
  const people = await db
    .select({ id: user.id, name: user.name, role: user.role, banned: user.banned })
    .from(user)
    .where(
      reviewerIds.length
        ? sql`${inArray(user.role, builders.length ? builders : ["-"])} or ${inArray(user.id, reviewerIds)}`
        : inArray(user.role, builders.length ? builders : ["-"]),
    );
  return byName(people, (p) => p.name)
    .filter((p) => !p.banned && p.name)
    .map((p) => ({
      id: p.id,
      name: p.name,
      about: reviewerIds.includes(p.id) ? "Reviewer" : "Course builder",
    }));
}

export async function addComment(
  db: Database,
  actor: Actor,
  permissions: readonly Permission[],
  courseId: string,
  input: {
    anchor: unknown;
    text: string;
    imageKey?: string;
    parentId?: string;
    mentions?: string[];
    custom?: readonly CustomType[];
    site?: string;
    /** A one-tap label (COMMENT_LABELS or QUESTION_LABELS), or empty. */
    label?: string;
    severity?: string;
    /** New wording in place of the quoted words (or the block's whole text when nothing is quoted). */
    suggestion?: string | null;
    /** Files, pictures, links and a spoken comment, already checked (review-tools.server.ts, readAttachments). */
    attachments?: Pending[];
    storage?: Storage;
    /** A designer's question on a reviewer's comment, held until they send their questions (decision 0075). */
    hold?: boolean;
  },
): Promise<Result<{ id: string }>> {
  const text = input.text.trim().slice(0, 4_000);
  const label = (input.label ?? "").trim();
  const suggestion = input.suggestion == null ? null : input.suggestion.trim().slice(0, 4_000);
  const attachments = input.attachments ?? [];
  if (!isLabel(label)) return { ok: false, message: "Choose one of the labels." };
  if (input.parentId && (label || suggestion !== null || attachments.length))
    return { ok: false, message: "A reply is words only." };
  if (suggestion !== null && !suggestion) return { ok: false, message: "Write the wording you suggest." };
  // A spoken comment always has its words written too, for anyone who cannot hear it.
  if (attachments.some((a) => a.kind === "recording") && !text)
    return { ok: false, message: "Write what you said too, so that everyone can read it." };
  if (!text && !label && suggestion === null) return { ok: false, message: "Write the comment first." };
  if (attachments.length && !input.storage) throw new Error("Attachments need the file storage.");
  const may = await canComment(db, actor, permissions, courseId);
  if (!may && !input.parentId)
    return { ok: false, message: "Only this round's reviewers and the course's builders can comment." };
  let anchor: Anchor;
  let parentId: string | null = null;
  let hold = false;
  if (input.parentId) {
    if (!UUID.test(input.parentId)) return { ok: false, message: "That comment could not be found." };
    const [parent] = await db
      .select()
      .from(reviewComments)
      .where(and(eq(reviewComments.id, input.parentId), eq(reviewComments.courseId, courseId)))
      .limit(1);
    if (!parent) return { ok: false, message: "That comment could not be found." };
    anchor = parent.anchor as Anchor;
    parentId = parent.parentId ?? parent.id;
    const [top] =
      parentId === parent.id
        ? [parent]
        : await db.select().from(reviewComments).where(eq(reviewComments.id, parentId)).limit(1);
    // A reviewer answers the designer's questions on their own comment after their round has closed (decision 0075).
    if (!may && !(top && top.authorId === actor.id && (await askedOf(db, top.id, top.authorId))))
      return { ok: false, message: "Only this round's reviewers and the course's builders can comment." };
    // A designer's question waits, with the others, until they send them all to the reviewer in one go.
    if (input.hold) {
      if (!permissions.includes("courses.manage") || !top || top.authorId === actor.id)
        return { ok: false, message: "Only a course builder asks a reviewer about their comment." };
      hold = true;
    }
  } else {
    const parsed = anchorSchema.safeParse(input.anchor);
    if (!parsed.success) return { ok: false, message: "Choose where the comment belongs." };
    anchor = parsed.data;
  }
  if (suggestion !== null) {
    if (anchor.kind !== "item" || !anchor.blockId)
      return { ok: false, message: "Suggest an edit on a block of words." };
    if (anchor.quote && suggestion === anchor.quote.trim())
      return { ok: false, message: "Change the wording first." };
  }
  const imageKey =
    input.imageKey && /^course\/[0-9a-f-]{36}\.(png|jpg|webp)$/.test(input.imageKey) ? input.imageKey : null;
  // A mention counts only for someone who can see the draft and whose @name is still in the text.
  const people = input.mentions?.length && !hold ? await mentionable(db, input.custom ?? [], courseId) : [];
  const mentioned = people.filter(
    (p) => input.mentions?.includes(p.id) && p.id !== actor.id && text.includes(`@${p.name}`),
  );
  const round = await openRound(db, courseId);
  // A comment's number is the next on the course and is kept for good; replies have none. It is taken from the
  // course's own counter, which only goes up: counting the comments there are would give a removed comment's number
  // to the next one. Updating the course's row also makes two comments made at once wait their turn.
  let number: number | null = null;
  if (!parentId) {
    const [seq] = await db
      .update(courses)
      .set({
        lastCommentNumber: sql`greatest(${courses.lastCommentNumber}, (select coalesce(max(${reviewComments.number}), 0) from ${reviewComments} where ${reviewComments.courseId} = ${courseId})) + 1`,
      })
      .where(eq(courses.id, courseId))
      .returning({ n: courses.lastCommentNumber });
    if (!seq) return { ok: false, message: "This course no longer exists." };
    number = seq.n;
  }
  const values = {
    courseId,
    roundId: round?.id ?? null,
    parentId,
    authorId: actor.id ?? "",
    anchor,
    text,
    imageKey,
    mentions: mentioned.map((p) => p.id),
    label,
    severity: parentId ? "suggestion" : input.severity === "must" ? "must" : "suggestion",
    suggestion,
    number,
    held: hold,
  };
  if (attachments.length && input.storage) {
    const over = await attachmentQuotaProblem(db, actor, attachments);
    if (over) return { ok: false, message: over };
  }
  const [row] = await db.insert(reviewComments).values(values).returning({ id: reviewComments.id });
  if (!row) throw new Error("The comment could not be saved.");
  if (attachments.length && input.storage)
    await storeAttachments(db, input.storage, actor, courseId, { commentId: row.id }, attachments);
  if (mentioned.length) {
    const settings = await loadSettings(db, input.site);
    if (settings.notifications.mention.on) {
      const title = (await courseTitle(db, courseId)) ?? "Course";
      const [me] = await db
        .select({ name: user.name })
        .from(user)
        .where(eq(user.id, actor.id ?? ""))
        .limit(1);
      const emails = await db
        .select({ id: user.id, email: user.email })
        .from(user)
        .where(
          inArray(
            user.id,
            mentioned.map((p) => p.id),
          ),
        );
      const batch = await queueEmails(
        db,
        actor.id ?? null,
        emails.map((e) => ({
          kind: "mention" as const,
          userId: e.id,
          toEmail: e.email,
          ref: row.id,
          data: {
            courseId,
            course: title,
            sender: me?.name ?? "Someone",
            comment: text.slice(0, 1000),
            commentId: parentId ?? row.id,
          },
        })),
      );
      // People who turned this email off are logged as not sent, like the scheduled emails.
      if (settings.notifications.mention.optOut)
        await db.execute(
          sql`update email_sends set status = 'skipped', last_error = 'Turned off by them.'
              where batch_id = ${batch}::uuid and status = 'queued'
                and user_id in (select user_id from email_preferences where 'mention' = any(off))`,
        );
    }
  }
  await audit(
    db,
    actor,
    hold ? "review.question" : parentId ? "review.reply" : "review.comment",
    (await courseTitle(db, courseId)) ?? "Course",
    {
      courseId,
      commentId: row.id,
      anchor,
      mentions: mentioned.map((p) => p.name),
      ...(parentId ? {} : { severity: input.severity === "must" ? "must" : "suggestion" }),
      ...(label ? { label } : {}),
      ...(suggestion !== null ? { suggestion: true } : {}),
      ...(attachments.length ? { attached: attachments.map((a) => `${a.kind}: ${a.name}`) } : {}),
    },
  );
  return {
    ok: true,
    id: row.id,
    message: hold
      ? "Question added. It waits with your other questions until you send them."
      : parentId
        ? "Reply added."
        : "Comment added.",
  };
}

/**
 * Whether a course builder has sent the comment's writer a question on it (a reply by someone else, no longer
 * held), so the writer may answer it after their round has closed.
 */
async function askedOf(db: Database, commentId: string, writerId: string) {
  const [hit] = await db
    .select({ id: reviewComments.id })
    .from(reviewComments)
    .where(
      and(
        eq(reviewComments.parentId, commentId),
        eq(reviewComments.held, false),
        sql`${reviewComments.authorId} <> ${writerId}`,
      ),
    )
    .limit(1);
  return Boolean(hit);
}

export async function resolveComment(
  db: Database,
  actor: Actor,
  permissions: readonly Permission[],
  courseId: string,
  commentId: string,
  reopen = false,
): Promise<Result> {
  if (!UUID.test(commentId)) return { ok: false, message: "That comment could not be found." };
  const [c] = await db
    .select()
    .from(reviewComments)
    .where(and(eq(reviewComments.id, commentId), eq(reviewComments.courseId, courseId)))
    .limit(1);
  if (!c || c.parentId) return { ok: false, message: "That comment could not be found." };
  // The designer's job alone (decision 0096): the person who wrote a comment edits or removes it instead.
  if (!permissions.includes("courses.manage"))
    return { ok: false, message: "Only the course's designers can resolve or reopen a comment." };
  await db
    .update(reviewComments)
    .set(
      reopen
        ? { resolvedAt: null, resolvedBy: null, resolvedHow: "" }
        : { resolvedAt: new Date(), resolvedBy: actor.id, resolvedHow: "" },
    )
    .where(eq(reviewComments.id, commentId));
  await audit(
    db,
    actor,
    reopen ? "review.reopen" : "review.resolve",
    (await courseTitle(db, courseId)) ?? "Course",
    { courseId, commentId },
  );
  return { ok: true, message: reopen ? "Comment reopened." : "Comment resolved." };
}

/**
 * Every comment on a course with its replies. A designer's question still held back (decision 0075) is shown only to
 * the person who wrote it, `viewerId`; without one, to nobody.
 */
export async function listComments(db: Database, courseId: string, viewerId?: string) {
  if (!UUID.test(courseId)) return [];
  const rows = (
    await db
      .select({ c: reviewComments, name: user.name, round: reviewRounds.number })
      .from(reviewComments)
      .leftJoin(user, eq(user.id, reviewComments.authorId))
      .leftJoin(reviewRounds, eq(reviewRounds.id, reviewComments.roundId))
      .where(eq(reviewComments.courseId, courseId))
      .orderBy(asc(reviewComments.createdAt))
  ).filter((r) => !r.c.held || (viewerId !== undefined && r.c.authorId === viewerId));
  const ids = [...new Set(rows.flatMap((r) => (r.c.mentions as string[] | null) ?? []))];
  const names = new Map(
    ids.length
      ? (await db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, ids))).map(
          (u) => [u.id, u.name],
        )
      : [],
  );
  const mentionsOf = (list: unknown) =>
    ((list as string[] | null) ?? []).map((id) => names.get(id)).filter((n): n is string => Boolean(n));
  const top = rows.filter((r) => !r.c.parentId);
  const { byComment } = await courseAttachments(db, courseId);
  return top.map((r, i) => ({
    id: r.c.id,
    /** Its number on the course, kept for good: a removed comment leaves a gap. */
    n: r.c.number ?? i + 1,
    anchor: r.c.anchor as Anchor,
    text: r.c.text,
    imageKey: r.c.imageKey,
    label: r.c.label,
    severity: (r.c.severity === "must" ? "must" : "suggestion") as Severity,
    suggestion: r.c.suggestion,
    accepted: Boolean(r.c.acceptedAt),
    roundId: r.c.roundId,
    attachments: byComment.get(r.c.id) ?? [],
    author: r.name ?? "Someone",
    authorId: r.c.authorId,
    round: r.round,
    createdAt: r.c.createdAt.toISOString(),
    resolved: Boolean(r.c.resolvedAt),
    /** "changed" when it was marked done because the designer changed the place it is about (decision 0075). */
    resolvedHow: r.c.resolvedHow,
    mentions: mentionsOf(r.c.mentions),
    replies: rows
      .filter((x) => x.c.parentId === r.c.id)
      .map((x) => ({
        id: x.c.id,
        text: x.c.text,
        author: x.name ?? "Someone",
        authorId: x.c.authorId,
        createdAt: x.c.createdAt.toISOString(),
        imageKey: x.c.imageKey,
        mentions: mentionsOf(x.c.mentions),
        /** A designer's question not sent yet: shown only to them. */
        held: x.c.held,
      })),
  }));
}

/** Rounds for the Reviews page: open ones (with each reviewer's decision and open comments) and finished ones. */
export async function reviewList(db: Database) {
  const rows = await db
    .select({ r: reviewRounds, title: courses.title, sender: user.name })
    .from(reviewRounds)
    .innerJoin(courses, eq(courses.id, reviewRounds.courseId))
    .leftJoin(user, eq(user.id, reviewRounds.sentBy))
    // A course in the recycle bin is out of review until it is restored (decision 0067).
    .where(isNull(courses.binnedAt))
    .orderBy(desc(reviewRounds.sentAt))
    .limit(500);
  if (rows.length === 0) return [];
  const reviewers = await db
    .select({
      roundId: reviewReviewers.roundId,
      userId: reviewReviewers.userId,
      decision: reviewReviewers.decision,
      name: user.name,
    })
    .from(reviewReviewers)
    .leftJoin(user, eq(user.id, reviewReviewers.userId))
    .where(
      inArray(
        reviewReviewers.roundId,
        rows.map((r) => r.r.id),
      ),
    );
  const open = await db
    .select({ courseId: reviewComments.courseId, n: sql<number>`count(*)::int` })
    .from(reviewComments)
    .where(
      and(
        isNull(reviewComments.resolvedAt),
        isNull(reviewComments.parentId),
        inArray(reviewComments.courseId, [...new Set(rows.map((r) => r.r.courseId))]),
      ),
    )
    .groupBy(reviewComments.courseId);
  return rows.map((x) => ({
    id: x.r.id,
    courseId: x.r.courseId,
    title: x.title,
    number: x.r.number,
    sender: x.sender ?? "",
    sentAt: x.r.sentAt.toISOString(),
    dueAt: x.r.dueAt.toISOString(),
    outcome: x.r.outcome,
    closed: Boolean(x.r.closedAt),
    reviewers: reviewers
      .filter((r) => r.roundId === x.r.id)
      .map((r) => ({ userId: r.userId, name: r.name ?? "", decision: r.decision })),
    openComments: open.find((o) => o.courseId === x.r.courseId)?.n ?? 0,
  }));
}

/** Courses waiting for this person's review: open rounds they are a reviewer on and have not yet decided. */
export async function waitingForReview(db: Database, userId: string) {
  const rows = await db
    .select({ courseId: reviewRounds.courseId, title: courses.title, dueAt: reviewRounds.dueAt })
    .from(reviewReviewers)
    .innerJoin(reviewRounds, eq(reviewRounds.id, reviewReviewers.roundId))
    .innerJoin(courses, eq(courses.id, reviewRounds.courseId))
    .where(
      and(
        eq(reviewReviewers.userId, userId),
        isNull(reviewReviewers.decision),
        isNull(reviewRounds.closedAt),
        isNull(courses.binnedAt),
      ),
    )
    .orderBy(asc(reviewRounds.dueAt))
    .limit(20);
  return rows.map((r) => ({ courseId: r.courseId, title: r.title, dueAt: r.dueAt.toISOString() }));
}

/**
 * Courses where the designer has asked this reviewer about their comments and the reviewer has not answered yet: the
 * last word on one of their comments is someone else's sent question. Each with how many and the first comment asked
 * about, so Home and Reviews list it after the reviewer has finished, and its link opens at that comment.
 */
export async function questionsWaiting(db: Database, userId: string) {
  const mine = await db
    .select({ id: reviewComments.id, courseId: reviewComments.courseId, title: courses.title })
    .from(reviewComments)
    .innerJoin(courses, eq(courses.id, reviewComments.courseId))
    .where(
      and(eq(reviewComments.authorId, userId), isNull(reviewComments.parentId), isNull(courses.binnedAt)),
    );
  if (mine.length === 0) return [];
  const replies = await db
    .select({ parentId: reviewComments.parentId, authorId: reviewComments.authorId })
    .from(reviewComments)
    .where(
      and(
        inArray(
          reviewComments.parentId,
          mine.map((c) => c.id),
        ),
        eq(reviewComments.held, false),
      ),
    )
    .orderBy(asc(reviewComments.createdAt));
  const last = new Map<string, string>();
  for (const r of replies) if (r.parentId) last.set(r.parentId, r.authorId);
  const out = new Map<string, { courseId: string; title: string; questions: number; commentId: string }>();
  for (const c of mine) {
    const by = last.get(c.id);
    if (!by || by === userId) continue;
    const at = out.get(c.courseId);
    if (at) at.questions += 1;
    else out.set(c.courseId, { courseId: c.courseId, title: c.title, questions: 1, commentId: c.id });
  }
  return [...out.values()];
}

export const roundContent = (r: { content: unknown }): Course => courseSchema.parse(r.content);
