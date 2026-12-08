import { and, asc, desc, eq, ilike, inArray, isNull, ne, sql } from "drizzle-orm";
import { checkCover, checkIcon, findingsText } from "~/config/course-icon";
import {
  type Course,
  courseFromShape,
  courseSchema,
  isReady,
  SHAPES,
  type ShapeKey,
  withNewIds,
} from "~/config/course-model";
import { courseSize, isCourseSize, sizeName } from "~/config/course-size";
import type { Permission } from "~/config/permissions";
import type { Actor } from "~/config/store.server";
import { loadSettings } from "~/config/store.server";
import {
  auditEvents,
  courseFiles,
  courses,
  courseVersions,
  enrolments,
  reviewRounds,
  scormPackages,
  settingChanges,
  user,
} from "~/db/schema";
import {
  deleteUndoable,
  holdCourseFiles,
  releaseCourseFiles,
  UNDO_DELETE_DAYS,
} from "~/server/course-files-clear.server";
import type { Database } from "~/server/db";
import { heldBackWords, packageHolds } from "~/server/package-checks/packages.server";
import { courseNotBinned } from "~/server/recycle-bin.server";
import { unusablePackages } from "~/server/scorm.server";
import { isStarter } from "~/server/starter-courses.server";
import type { StoredExtension } from "~/server/storage/types";

/**
 * Courses and templates (docs/features/courses.md, decision 0007). The single route by which courses
 * change: every save is validated, recorded for undo and audited. Drafts are saved as the author types;
 * a run of saves by one person within a few minutes is kept as one entry in the change history.
 */

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Db = Database | Tx;
export type CourseRow = typeof courses.$inferSelect;
export type Result<T = object> = ({ ok: true; message: string } & T) | { ok: false; message: string };

const UUID = /^[0-9a-f-]{36}$/;
const SESSION_MINUTES = 15;

/** A course as kept in the change history; `absent` means it did not exist (before creation, after deletion). */
type Recorded = { title: string; isTemplate: boolean; draft: Course } | { absent: true };
const isAbsent = (r: Recorded): r is { absent: true } => "absent" in r;

export async function getCourse(db: Db, id: string): Promise<(CourseRow & { doc: Course }) | null> {
  if (!UUID.test(id)) return null;
  // A course in the recycle bin cannot be opened until it is restored (decision 0067).
  const [row] = await db
    .select()
    .from(courses)
    .where(and(eq(courses.id, id), courseNotBinned))
    .limit(1);
  if (!row) return null;
  return { ...row, doc: courseSchema.parse(row.draft) };
}

export async function listCourses(db: Database, options: { templates: boolean; q?: string }) {
  const q = (options.q ?? "").trim().slice(0, 80);
  const rows = await db
    .select({
      id: courses.id,
      title: courses.title,
      state: courses.state,
      publishedVersion: courses.publishedVersion,
      archivedAt: courses.archivedAt,
      createdBy: courses.createdBy,
      /** The author: who made it. Null when that was not recorded, or the person is no longer on the site. */
      author: user.name,
      updatedAt: courses.updatedAt,
      modules: sql<number>`jsonb_array_length(${courses.draft}->'modules')`,
      category: sql<string>`${courses.draft}->'details'->>'category'`,
      imageKey: sql<string>`${courses.draft}->'details'->>'imageKey'`,
      /** The course's own icon, or null for the automatic one. */
      icon: sql<{ from: string; to: string; art: string } | null>`${courses.draft}->'details'->'icon'`,
    })
    .from(courses)
    .leftJoin(user, eq(user.id, courses.createdBy))
    .where(
      and(
        eq(courses.isTemplate, options.templates),
        courseNotBinned,
        q ? ilike(courses.title, `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`) : undefined,
      ),
    )
    .orderBy(asc(sql`${courses.archivedAt} is not null`), desc(courses.updatedAt));
  return rows;
}

async function recordChange(
  tx: Tx,
  actor: Actor,
  courseId: string,
  before: Recorded,
  after: Recorded,
  action: string,
  options: { undoOf?: string | null; collapse?: boolean; note?: string } = {},
): Promise<string> {
  const key = `course:${courseId}`;
  if (options.collapse) {
    // Saves made as the author types: keep extending the latest entry from the same person.
    const [last] = await tx
      .select()
      .from(settingChanges)
      .where(eq(settingChanges.key, key))
      .orderBy(desc(settingChanges.changedAt))
      .limit(1);
    if (
      last &&
      !last.undoOf &&
      last.actorId === actor.id &&
      (last.after as { edit?: boolean }).edit &&
      Date.now() - last.changedAt.getTime() < SESSION_MINUTES * 60_000
    ) {
      await tx
        .update(settingChanges)
        .set({ after: { ...after, edit: true }, changedAt: new Date() })
        .where(eq(settingChanges.id, last.id));
      return last.id;
    }
  }
  const [change] = await tx
    .insert(settingChanges)
    .values({
      actorId: actor.id,
      actorKind: actor.kind,
      key,
      before,
      // A change that says what it was (an accepted suggestion) keeps those words for Change history.
      after: options.collapse
        ? { ...after, edit: true }
        : options.note
          ? { ...after, note: options.note }
          : after,
      undoOf: options.undoOf ?? null,
    })
    .returning({ id: settingChanges.id });
  if (!change) throw new Error("The change could not be recorded.");
  const title = isAbsent(after) ? (before as { title: string }).title : after.title;
  await tx.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: actor.kind,
    action,
    target: title,
    details: { courseId, changeId: change.id, undoOf: options.undoOf ?? null },
  });
  return change.id;
}

async function audit(tx: Db, actor: Actor, action: string, target: string, details: object) {
  await tx.insert(auditEvents).values({ actorId: actor.id, actorKind: actor.kind, action, target, details });
}

const snapshot = (row: CourseRow): Recorded => ({
  title: row.title,
  isTemplate: row.isTemplate,
  draft: courseSchema.parse(row.draft),
});

/** Creates a course (or template) from a built-in shape, a template or a copy of another course. */
export async function createCourse(
  db: Database,
  actor: Actor,
  from:
    | { shape: ShapeKey; title: string; asTemplate?: boolean }
    | { copyOf: string; asTemplate: boolean; title?: string },
): Promise<Result<{ id: string }>> {
  return db.transaction(async (tx) => {
    let doc: Course;
    let isTemplate = false;
    let action = "course.add";
    if ("shape" in from) {
      if (!SHAPES.some((s) => s.key === from.shape))
        return { ok: false as const, message: "Choose how to start." };
      // With no title given the Brief's Title box starts empty, for the author to type in; the course is listed as
      // "Untitled course" until it has one.
      doc = courseFromShape(from.shape, from.title.trim().slice(0, 200));
      // A template can start empty too, from the New template button on Templates.
      if (from.asTemplate) {
        isTemplate = true;
        action = "course.template.add";
      }
    } else {
      const source = await getCourse(tx, from.copyOf);
      if (!source) return { ok: false as const, message: "That course could not be found." };
      isTemplate = from.asTemplate;
      const title =
        from.title?.trim().slice(0, 200) ||
        (from.asTemplate ? source.title : source.isTemplate ? source.title : `Copy of ${source.title}`).slice(
          0,
          200,
        );
      doc = withNewIds({ ...source.doc, details: { ...source.doc.details, title, code: "" } });
      action = from.asTemplate
        ? "course.template"
        : source.isTemplate
          ? "course.from-template"
          : "course.copy";
    }
    const [row] = await tx
      .insert(courses)
      .values({
        title: doc.details.title.trim() || (isTemplate ? "Untitled template" : "Untitled course"),
        isTemplate,
        draft: doc,
        createdBy: actor.id,
      })
      .returning();
    if (!row) throw new Error("The course could not be saved.");
    await recordChange(tx, actor, row.id, { absent: true }, snapshot(row), action);
    const what = isTemplate ? "Template" : "Course";
    return { ok: true as const, id: row.id, message: `${what} "${row.title}" created.` };
  });
}

export type SaveResult =
  | { ok: true; rev: number; changeId: string }
  | { ok: false; message: string; conflict?: boolean; fields?: string[] };

/**
 * How a save is kept in the change history. By default it joins the person's run of edits; a save that must be
 * undone by itself (a draft from Claude the person kept) is `separate` and names its own audit action.
 */
/** `note` says in words what the change was, for Change history (an accepted suggestion); it is never collapsed. */
export type SaveOptions = { separate?: boolean; action?: string; note?: string };

/** A course file's key, as a course's draft names it (app/config/course-model.ts, fileKey). */
const COURSE_FILE_KEY = /course\/[0-9a-f-]{36}\.(?:png|jpg|webp|mp4|webm|pdf|vtt)/g;

/** Saves the working draft. Refused if someone else saved since (`rev`), or if it is not being edited. */
export async function saveDraft(
  db: Database,
  actor: Actor,
  id: string,
  rev: number,
  input: unknown,
  options: SaveOptions = {},
): Promise<SaveResult> {
  const parsed = courseSchema.safeParse(input);
  if (!parsed.success)
    return {
      ok: false,
      message: "Some of this could not be saved. Check the highlighted fields.",
      fields: parsed.error.issues.map((i) => i.path.join(".")),
    };
  const doc = parsed.data;
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(courses).where(eq(courses.id, id)).for("update");
    if (!row || row.binnedAt) return { ok: false as const, message: "This course no longer exists." };
    if (row.state !== "draft" && !row.isTemplate)
      return { ok: false as const, message: "This course is in review. Return it to draft to make changes." };
    if (row.draftRev !== rev)
      return {
        ok: false as const,
        conflict: true,
        message: "Someone else has changed this course since you opened it. Reload to see their changes.",
      };
    // A course's size changes only when its designer changes it (decision 0081). One still on the size its length
    // suggested keeps the size it showed before this save, so adding items never moves it from Standard to In depth
    // by itself; the builder then says what the length suggests.
    if (!isCourseSize(doc.details.size)) {
      const before = courseSchema.safeParse(row.draft);
      if (before.success) doc.details.size = courseSize(before.data).size;
    }
    if (doc.details.code && !row.isTemplate) {
      const [clash] = await tx
        .select({ id: courses.id })
        .from(courses)
        .where(
          and(
            eq(courses.isTemplate, false),
            ne(courses.id, id),
            sql`lower(${courses.draft}->'details'->>'code') = lower(${doc.details.code})`,
          ),
        )
        .limit(1);
      if (clash)
        return {
          ok: false as const,
          message: `Another course already has the code ${doc.details.code}. Choose a different code.`,
          fields: ["details.code"],
        };
    }
    // An icon or cover that changes is checked against the rules; one with problems is never saved
    // (docs/features/learner-design.md, sections 2 and 3). One already stored is left alone.
    const stored = (
      row.draft as { details?: { icon?: Record<string, unknown>; cover?: Record<string, unknown> } } | null
    )?.details;
    const { icon, cover } = doc.details;
    const iconKept =
      icon && stored?.icon?.from === icon.from && stored.icon.to === icon.to && stored.icon.art === icon.art;
    const coverKept = cover && stored?.cover?.art === cover.art;
    const art = [
      ...(icon && !iconKept ? checkIcon(icon) : []),
      ...(cover && !coverKept ? checkCover(cover) : []),
    ].filter((f) => f.level === "problem");
    if (art.length)
      return {
        ok: false as const,
        message: `The course icon can't be saved. ${findingsText(art)}`,
        fields: ["details.icon"],
      };
    // A file the draft names for the first time may not be one uploaded for another course (a template's files
    // are shared by every course made from it), so a course can't show another course's file by naming its key
    // (ASVS 4.2.1). Files the draft already named (from a copy or a template) are left as they are.
    const named = (value: unknown) => new Set(JSON.stringify(value ?? null).match(COURSE_FILE_KEY) ?? []);
    const had = named(row.draft);
    const added = [...named(doc)].filter((k) => !had.has(k));
    if (added.length) {
      const others = await tx
        .select({ key: courseFiles.key })
        .from(courseFiles)
        .innerJoin(courses, eq(courses.id, courseFiles.courseId))
        .where(
          and(inArray(courseFiles.key, added), ne(courseFiles.courseId, id), eq(courses.isTemplate, false)),
        )
        .limit(1);
      if (others.length)
        return {
          ok: false as const,
          message: "This course names a file uploaded for another course. Upload the file to this course.",
        };
    }
    const packageIds = doc.modules.flatMap((m) =>
      m.items.flatMap((it) => (it.kind === "scorm" && it.packageId ? [it.packageId] : [])),
    );
    if ((await unusablePackages(tx, packageIds)).length)
      return {
        ok: false as const,
        message:
          "A SCORM package in this course has not finished uploading or no longer exists. Upload it again.",
      };
    const before = snapshot(row);
    const title = doc.details.title.trim() || "Untitled course";
    const [updated] = await tx
      .update(courses)
      .set({ draft: doc, title, draftRev: row.draftRev + 1, updatedAt: new Date() })
      .where(eq(courses.id, id))
      .returning();
    if (!updated) throw new Error("The course could not be saved.");
    const changeId = await recordChange(
      tx,
      actor,
      id,
      before,
      snapshot(updated),
      options.action ?? "course.edit",
      { collapse: !options.separate && !options.note, note: options.note },
    );
    return { ok: true as const, rev: updated.draftRev, changeId };
  });
}

export type StateAction = "submit" | "approve" | "return" | "publish" | "archive" | "restore";

/** The rights each step needs, all of them. */
const needs: Record<StateAction, Permission[]> = {
  submit: ["courses.manage"],
  // A reviewer's decision moves the course through decide() (reviews.server.ts), which holds both; a reviewer
  // cannot approve or return a course directly, nor a builder approve their own (security review M1).
  approve: ["courses.manage", "courses.review"],
  return: ["courses.manage", "courses.review"],
  publish: ["courses.manage"],
  archive: ["courses.manage"],
  restore: ["courses.manage"],
};

/** Moves a course through review and publishing, or archives it. Each step is audited. */
export async function changeState(
  db: Database,
  actor: Actor,
  permissions: readonly Permission[],
  id: string,
  action: StateAction,
  /** On publishing: the "What's new" note kept with the version (from Compare, as the person left it). */
  notes?: string,
): Promise<Result> {
  if (!needs[action]) return { ok: false, message: "That is not something a course can do." };
  const can = needs[action].every((p) => permissions.includes(p));
  if (!can) return { ok: false, message: "Your user type does not allow this." };
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(courses).where(eq(courses.id, id)).for("update");
    if (!row || row.isTemplate || row.binnedAt)
      return { ok: false as const, message: "That course could not be found." };
    const doc = courseSchema.parse(row.draft);
    // Packages that failed their checks hold a course back, if the site says so (docs/features/package-checks.md).
    // The same holds are on the readiness list (Checks and Ready to send), so ready never disagrees with send.
    const holds =
      action === "submit" || action === "publish" ? await packageHolds(tx as unknown as Database, doc) : {};
    const held = heldBackWords(holds);
    if (held) return { ok: false as const, message: held };
    const set = (values: Partial<typeof courses.$inferInsert>) =>
      tx
        .update(courses)
        .set({ ...values, updatedAt: new Date() })
        .where(eq(courses.id, id));
    // A block from an add-on that is not available holds the course back until it is removed or kept knowingly
    // (docs/features/add-ons.md, section 8). Only a course that has one asks which add-ons are on.
    const usesAddonBlocks = doc.modules.some((m) =>
      m.items.some((i) => i.kind === "page" && i.blocks.some((b) => b.type === "addon" && !b.keep)),
    );
    const addonBlock =
      usesAddonBlocks && (action === "submit" || action === "publish")
        ? (await import("~/server/addons/run.server")).addonBlockCheck(
            await loadSettings(tx as unknown as Database),
          )
        : undefined;
    if (action === "submit") {
      if (row.state !== "draft") return { ok: false as const, message: "This course is already in review." };
      if (!isReady(doc, addonBlock, holds))
        return {
          ok: false as const,
          message: "Some things still need putting right. They are listed under Checks.",
        };
      await set({ state: "in_review" });
      await audit(tx, actor, "course.submit", row.title, { courseId: id });
      return { ok: true as const, message: "Sent for review." };
    }
    if (action === "approve") {
      if (row.state !== "in_review") return { ok: false as const, message: "This course is not in review." };
      await set({ state: "approved" });
      await audit(tx, actor, "course.approve", row.title, { courseId: id });
      return { ok: true as const, message: "Approved. It can now be published." };
    }
    if (action === "return") {
      if (isStarter(doc.details.code))
        return {
          ok: false as const,
          message:
            "This course is provided by Kanati LMS and kept up to date with each release. Copy it to make your own.",
        };
      if (row.state === "draft") return { ok: false as const, message: "This course is already a draft." };
      await set({ state: "draft" });
      await audit(tx, actor, "course.return", row.title, { courseId: id });
      return { ok: true as const, message: "Returned to draft for changes." };
    }
    if (action === "publish") {
      // The site's rule for what a course needs before it is published (decision 0075): a review, a review and a
      // final sign-off, or neither, in which case a draft is published once its checks are done.
      const rule = (await loadSettings(tx as unknown as Database)).courseReview.rule;
      if (rule === "none" && row.state === "draft") {
        if (!isReady(doc, addonBlock, holds))
          return {
            ok: false as const,
            message: "Some things still need putting right. They are listed under Checks.",
          };
      } else if (row.state !== "approved")
        return { ok: false as const, message: "A course is published once it has been approved." };
      if (rule === "signoff") {
        const [latest] = await tx
          .select({ signoff: reviewRounds.signoff, outcome: reviewRounds.outcome })
          .from(reviewRounds)
          .where(eq(reviewRounds.courseId, id))
          .orderBy(desc(reviewRounds.number))
          .limit(1);
        if (latest?.outcome !== "approved" || latest.signoff !== "signed")
          return {
            ok: false as const,
            message: "This version needs its final approver's sign-off before it is published.",
          };
      }
      // An add-on switched off while the course was in review: its block must be dealt with first.
      if (
        addonBlock &&
        doc.modules.some((m) =>
          m.items.some(
            (i) =>
              i.kind === "page" &&
              i.blocks.some((b) => b.type === "addon" && !b.keep && !addonBlock(b.addon, b.key)),
          ),
        )
      )
        return {
          ok: false as const,
          message:
            "A block from an add-on is no longer available on this site. Return the course to draft, then remove the block or keep it knowingly.",
        };
      const version = (row.publishedVersion ?? 0) + 1;
      const note = (notes ?? "").replace(/\r\n?/g, "\n").trim().slice(0, WHATS_NEW_CHARS);
      await tx
        .insert(courseVersions)
        .values({ courseId: id, version, content: doc, publishedBy: actor.id, notes: note || null });
      await set({ state: "draft", publishedVersion: version, archivedAt: null });
      await audit(tx, actor, "course.publish", row.title, { courseId: id, version });
      return { ok: true as const, message: `Published as version ${version}.` };
    }
    if (action === "archive") {
      if (row.archivedAt) return { ok: false as const, message: "This course is already archived." };
      await set({ archivedAt: new Date() });
      await audit(tx, actor, "course.archive", row.title, { courseId: id });
      return { ok: true as const, message: "Archived. No one new can enrol; current learners can finish." };
    }
    if (!row.archivedAt) return { ok: false as const, message: "This course is not archived." };
    await set({ archivedAt: null });
    await audit(tx, actor, "course.restore", row.title, { courseId: id });
    return { ok: true as const, message: "Taken out of the archive." };
  });
}

/** The most a "What's new" note can hold. */
export const WHATS_NEW_CHARS = 4_000;

/**
 * Each published version with what the builder's versions show of it (docs/features/course-builder.md, "Versions
 * and Compare"): when and by whom it was published, its "What's new" note and how many people are on it now
 * (enrolled and not finished).
 */
export async function versionFacts(db: Database, id: string) {
  if (!UUID.test(id)) return [];
  const rows = await db
    .select({
      version: courseVersions.version,
      publishedAt: courseVersions.publishedAt,
      by: user.name,
      notes: courseVersions.notes,
    })
    .from(courseVersions)
    .leftJoin(user, eq(user.id, courseVersions.publishedBy))
    .where(eq(courseVersions.courseId, id))
    .orderBy(desc(courseVersions.version));
  if (rows.length === 0) return [];
  const on = await db
    .select({ version: enrolments.courseVersion, n: sql<number>`count(*)::int` })
    .from(enrolments)
    .where(and(eq(enrolments.courseId, id), eq(enrolments.status, "active")))
    .groupBy(enrolments.courseVersion);
  const people = new Map(on.map((r) => [r.version, Number(r.n)]));
  return rows.map((r) => ({
    version: r.version,
    publishedAt: r.publishedAt.toISOString(),
    by: r.by ?? "",
    notes: r.notes ?? "",
    people: people.get(r.version) ?? 0,
  }));
}

export async function listVersions(db: Database, id: string) {
  if (!UUID.test(id)) return [];
  return db
    .select({ version: courseVersions.version, publishedAt: courseVersions.publishedAt })
    .from(courseVersions)
    .where(eq(courseVersions.courseId, id))
    .orderBy(desc(courseVersions.version));
}

export async function getVersion(db: Database, id: string, version: number): Promise<Course | null> {
  if (!UUID.test(id)) return null;
  const [row] = await db
    .select({ content: courseVersions.content })
    .from(courseVersions)
    .where(and(eq(courseVersions.courseId, id), eq(courseVersions.version, version)))
    .limit(1);
  return row ? courseSchema.parse(row.content) : null;
}

/** Copies a published version back into the draft, as a recorded change that can be undone. */
export async function restoreVersion(
  db: Database,
  actor: Actor,
  id: string,
  version: number,
): Promise<Result> {
  const content = await getVersion(db, id, version);
  if (!content) return { ok: false, message: "That version could not be found." };
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(courses).where(eq(courses.id, id)).for("update");
    if (!row || row.binnedAt) return { ok: false as const, message: "That course could not be found." };
    if (row.state !== "draft") return { ok: false as const, message: "Return the course to draft first." };
    const before = snapshot(row);
    const [updated] = await tx
      .update(courses)
      .set({
        draft: content,
        title: content.details.title,
        draftRev: row.draftRev + 1,
        updatedAt: new Date(),
      })
      .where(eq(courses.id, id))
      .returning();
    if (!updated) throw new Error("The course could not be saved.");
    await recordChange(tx, actor, id, before, snapshot(updated), "course.restore-version");
    return {
      ok: true as const,
      message: `Version ${version} copied into the draft. Undo it from the change history.`,
    };
  });
}

/** Deletes a template, or a course that has never been published (nothing learners could have used). */
export async function deleteCourse(db: Database, actor: Actor, id: string): Promise<Result> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(courses).where(eq(courses.id, id)).for("update");
    if (!row) return { ok: false as const, message: "That course could not be found." };
    if (!row.isTemplate && row.publishedVersion !== null)
      return {
        ok: false as const,
        message: "A course that has been published is archived, never deleted, so its records are kept.",
      };
    await recordChange(
      tx,
      actor,
      id,
      snapshot(row),
      { absent: true },
      row.isTemplate ? "course.template.delete" : "course.delete",
    );
    // Its stored files are held while the deletion can be undone, then deleted (decision 0063).
    await holdCourseFiles(tx, id);
    await tx.update(courseFiles).set({ courseId: null }).where(eq(courseFiles.courseId, id));
    await tx.delete(courses).where(eq(courses.id, id));
    return {
      ok: true as const,
      message: `"${row.title}" deleted. Undo it from the change history within ${UNDO_DELETE_DAYS} days.`,
    };
  });
}

/** Undoes a recorded course change, as a new recorded change. Refused if the course has changed since. */
export async function undoCourseChange(
  db: Database,
  actor: Actor,
  change: typeof settingChanges.$inferSelect,
): Promise<{ ok: boolean; message: string }> {
  const id = change.key.slice("course:".length);
  // Stored drafts come back from the database with their keys reordered, so both sides are read through the model.
  const strip = (r: Recorded): Recorded =>
    isAbsent(r)
      ? { absent: true }
      : { title: r.title, isTemplate: r.isTemplate, draft: courseSchema.parse(r.draft) };
  const before = strip(change.before as Recorded);
  const after = strip(change.after as Recorded);
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(courses).where(eq(courses.id, id)).for("update");
    if (row?.binnedAt)
      return { ok: false, message: "This course is in the recycle bin. Restore it from there first." };
    const current: Recorded = row ? snapshot(row) : { absent: true };
    if (JSON.stringify(current) !== JSON.stringify(after))
      return { ok: false, message: "This course has changed again since. Undo the later change first." };
    if (row && row.state !== "draft" && !row.isTemplate)
      return { ok: false, message: "Return the course to draft first." };
    if (isAbsent(before)) {
      if (row?.publishedVersion)
        return {
          ok: false,
          message: "This course has been published, so it is archived rather than removed.",
        };
      // Removed like any deleted course: its files are held while this can be undone (decision 0063).
      await holdCourseFiles(tx, id);
      await tx.update(courseFiles).set({ courseId: null }).where(eq(courseFiles.courseId, id));
      await tx.delete(courses).where(eq(courses.id, id));
    } else if (!row) {
      // A deleted course can be brought back for a time only: after that its files are deleted (decision 0063).
      if (!deleteUndoable(change.changedAt))
        return {
          ok: false,
          message: `A deleted course can be brought back for ${UNDO_DELETE_DAYS} days only. This one was deleted longer ago, and its files have gone.`,
        };
      await tx.insert(courses).values({
        id,
        title: before.title,
        isTemplate: before.isTemplate,
        draft: before.draft,
        createdBy: actor.id,
      });
      await releaseCourseFiles(tx, id);
    } else {
      await tx
        .update(courses)
        .set({ draft: before.draft, title: before.title, draftRev: row.draftRev + 1, updatedAt: new Date() })
        .where(eq(courses.id, id));
    }
    await recordChange(tx, actor, id, current, before, "course.undo", { undoOf: change.id });
    return { ok: true, message: "Undone. The course is back to how it was before that change." };
  });
}

/** History lines for a recorded course change. */
export function describeCourseChange(before: unknown, after: unknown, undo: boolean): string[] {
  const b = before as Recorded;
  const a = after as Recorded;
  const kind = (r: Recorded) => (!isAbsent(r) && r.isTemplate ? "template" : "course");
  if (isAbsent(b) && isAbsent(a)) return [];
  if (isAbsent(b))
    return [`${undo ? "Restored" : "Created"} the ${kind(a)} "${(a as { title: string }).title}"`];
  if (isAbsent(a)) return [`${undo ? "Removed" : "Deleted"} the ${kind(b)} "${b.title}"`];
  const lines: string[] = [];
  // A change recorded with what it was, such as a reviewer's suggestion accepted, says so first.
  const note = (after as { note?: unknown }).note;
  if (typeof note === "string" && note && !undo) lines.push(`"${a.title}": ${note}`);
  if (b.title !== a.title) lines.push(`Title: ${b.title} → ${a.title}`);
  const count = (c: Course) => c.modules.reduce((n, m) => n + m.items.length, 0);
  const bm = b.draft.modules.length;
  const am = a.draft.modules.length;
  if (bm !== am) lines.push(`"${a.title}": modules ${bm} → ${am}`);
  if (count(b.draft) !== count(a.draft))
    lines.push(`"${a.title}": items ${count(b.draft)} → ${count(a.draft)}`);
  if (b.draft.details.size !== a.draft.details.size) {
    const sized = (s: Course["details"]["size"]) => (s ? sizeName(s) : "not chosen");
    lines.push(`"${a.title}": course size ${sized(b.draft.details.size)} → ${sized(a.draft.details.size)}`);
  }
  const others = (c: Course) => JSON.stringify({ ...c.details, size: undefined });
  if (others(b.draft) !== others(a.draft) && b.title === a.title)
    lines.push(`"${a.title}": course details edited`);
  if (
    JSON.stringify(b.draft.rules) !== JSON.stringify(a.draft.rules) ||
    JSON.stringify(b.draft.access) !== JSON.stringify(a.draft.access)
  )
    lines.push(`"${a.title}": rules or access changed`);
  if (lines.length === 0) lines.push(`"${a.title}": content edited`);
  return lines;
}

/**
 * Uploaded course files: what each kind may be, how big, how to recognise it from its first bytes, and what to do
 * when a file is not that kind (`fix`), said with the refusal.
 */
export const UPLOAD_KINDS = {
  image: {
    max: 5 * 1024 * 1024,
    label: "a picture (PNG, JPEG or WebP, up to 5 MB)",
    fix: "Save the picture as a PNG or JPEG, then upload that.",
  },
  video: {
    max: 50 * 1024 * 1024,
    label: "a video (MP4 or WebM, up to 50 MB)",
    fix: "Export the video as an MP4 from your video editor, then upload that.",
  },
  captions: {
    max: 1024 * 1024,
    label: "a captions file (the .vtt file your video editing or captioning tool saved, up to 1 MB)",
    fix: "Save the captions as WebVTT (.vtt) from your captioning tool, then upload that.",
  },
  document: {
    max: 20 * 1024 * 1024,
    label: "a PDF (up to 20 MB)",
    fix: "Save it as a PDF from the program it was made in (Save as, or Export, then PDF), then upload that.",
  },
  audio: {
    max: 30 * 1024 * 1024,
    label: "a recording (MP3 or M4A, up to 30 MB)",
    fix: "Export the recording as an MP3 from your recording app, then upload that.",
  },
  /** The course's own icon (decision 0078): a square PNG, or an SVG made into the icon's shapes and not stored. */
  icon: {
    max: 1024 * 1024,
    label: "an icon (a square PNG of 256 to 2,048 pixels, or an SVG, up to 1 MB)",
    fix: "Save the icon as a square PNG or an SVG, then upload that.",
  },
} as const;
export type UploadKind = keyof typeof UPLOAD_KINDS;
/** The refusal for a file that is not the kind asked for: what it should be, and what to do. */
export const notThatKind = (kind: UploadKind) =>
  `That is not ${UPLOAD_KINDS[kind].label}. ${UPLOAD_KINDS[kind].fix}`;

export function detectCourseFile(
  kind: UploadKind,
  bytes: Uint8Array,
): { extension: StoredExtension; contentType: string } | null {
  const at = (sig: number[], offset = 0) => sig.every((b, i) => bytes[offset + i] === b);
  if (kind === "image") {
    if (at([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
      return { extension: "png", contentType: "image/png" };
    if (at([0xff, 0xd8, 0xff])) return { extension: "jpg", contentType: "image/jpeg" };
    if (at([0x52, 0x49, 0x46, 0x46]) && at([0x57, 0x45, 0x42, 0x50], 8))
      return { extension: "webp", contentType: "image/webp" };
  }
  if (kind === "video") {
    if (at([0x66, 0x74, 0x79, 0x70], 4)) return { extension: "mp4", contentType: "video/mp4" };
    if (at([0x1a, 0x45, 0xdf, 0xa3])) return { extension: "webm", contentType: "video/webm" };
  }
  if (kind === "audio") {
    // MP3: an ID3 tag, or straight into an MPEG audio frame. M4A: an MPEG-4 file whose brand is M4A.
    if (at([0x49, 0x44, 0x33]) || (bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe0) === 0xe0))
      return { extension: "mp3", contentType: "audio/mpeg" };
    if (at([0x66, 0x74, 0x79, 0x70], 4) && at([0x4d, 0x34, 0x41], 8))
      return { extension: "m4a", contentType: "audio/mp4" };
  }
  if (kind === "icon" && at([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    return { extension: "png", contentType: "image/png" };
  if (kind === "document" && at([0x25, 0x50, 0x44, 0x46, 0x2d]))
    return { extension: "pdf", contentType: "application/pdf" };
  if (kind === "captions") {
    const start = new TextDecoder().decode(bytes.slice(0, 16)).replace(/^﻿/, "");
    if (start.startsWith("WEBVTT")) return { extension: "vtt", contentType: "text/vtt" };
  }
  return null;
}

export async function recordUpload(
  db: Database,
  actor: Actor,
  courseId: string,
  file: { key: string; kind: UploadKind; name: string; size: number; contentType: string },
  courseTitle: string,
) {
  await db.insert(courseFiles).values({ ...file, courseId, uploadedBy: actor.id });
  await audit(db, actor, "course.upload", courseTitle, {
    courseId,
    key: file.key,
    name: file.name,
    kind: file.kind,
  });
}

/** The kinds of file a course's media library lists; a package is listed by its id, the rest by their stored key. */
export const MEDIA_KINDS = ["image", "video", "document", "audio", "captions", "icon", "package"] as const;

/**
 * A file in a course's media library: a picture, video, document, recording, captions file or icon uploaded for it,
 * or a course package.
 */
export type CourseMedia = {
  key: string;
  kind: (typeof MEDIA_KINDS)[number];
  name: string;
  size: number;
  uploadedAt: string;
};

/**
 * The course's media library (docs/features/course-builder.md, "The media library"): every file uploaded for the
 * course, newest first, whether the draft uses it or not, so it lists what the course's file storage counts
 * (decision 0085): its pictures, videos, documents, recordings, captions files, uploaded icon and packages.
 */
export async function listCourseMedia(db: Database, courseId: string): Promise<CourseMedia[]> {
  if (!UUID.test(courseId)) return [];
  const [files, packages] = await Promise.all([
    db
      .select({
        key: courseFiles.key,
        kind: courseFiles.kind,
        name: courseFiles.name,
        size: courseFiles.size,
        uploadedAt: courseFiles.uploadedAt,
      })
      .from(courseFiles)
      .where(eq(courseFiles.courseId, courseId))
      .orderBy(desc(courseFiles.uploadedAt))
      .limit(500),
    db
      .select({
        key: scormPackages.id,
        name: scormPackages.fileName,
        size: scormPackages.totalBytes,
        uploadedAt: scormPackages.uploadedAt,
      })
      .from(scormPackages)
      .where(and(eq(scormPackages.courseId, courseId), eq(scormPackages.state, "ready")))
      .orderBy(desc(scormPackages.uploadedAt))
      .limit(100),
  ]);
  const listed = (kind: string): kind is CourseMedia["kind"] =>
    (MEDIA_KINDS as readonly string[]).includes(kind);
  return [
    ...files.flatMap((r) => (listed(r.kind) ? [{ ...r, kind: r.kind }] : [])),
    ...packages.map((r) => ({ ...r, kind: "package" as const })),
  ]
    .sort((x, y) => y.uploadedAt.getTime() - x.uploadedAt.getTime())
    .map((r) => ({ ...r, uploadedAt: r.uploadedAt.toISOString() }));
}

/** The name each file uploaded for a course was uploaded with (captions included), by its key. */
export async function courseFileNames(db: Database, courseId: string): Promise<Record<string, string>> {
  if (!UUID.test(courseId)) return {};
  const rows = await db
    .select({ key: courseFiles.key, name: courseFiles.name })
    .from(courseFiles)
    .where(eq(courseFiles.courseId, courseId))
    .limit(2000);
  return Object.fromEntries(rows.map((r) => [r.key, r.name]));
}

export async function courseFileName(db: Database, key: string): Promise<string | null> {
  const [row] = await db
    .select({ name: courseFiles.name })
    .from(courseFiles)
    .where(eq(courseFiles.key, key))
    .limit(1);
  return row?.name ?? null;
}

export const activeCourses = isNull(courses.archivedAt);
