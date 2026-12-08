import { sql } from "drizzle-orm";
import { auditEvents } from "~/db/schema";
import type { Database } from "~/server/db";
import { logError } from "~/server/log";
import { packageKey } from "~/server/scorm.server";
import type { Storage } from "~/server/storage/types";

/**
 * Deleting a course removes its stored files once the deletion can no longer be undone (decision 0063,
 * docs/features/courses.md, "Deleting a course"). A deleted course can be brought back from Change history for
 * UNDO_DELETE_DAYS; its files are held until then, listed in `deleted_course_files`, and the hourly clean-up deletes
 * each one a day after the undo ends, a batch at a time, unless another course still uses it: a copy of the course
 * or a course made from a template names the same files.
 */
export const UNDO_DELETE_DAYS = 30;
/** A day after the undo ends, so an undo pressed at the last moment is never overtaken by the clean-up. */
export const CLEAR_AFTER_DAYS = UNDO_DELETE_DAYS + 1;
const DAY = 86_400_000;

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** True while a course deleted at `deletedAt` can still be brought back. */
export const deleteUndoable = (deletedAt: Date, now = new Date()) =>
  now.getTime() - deletedAt.getTime() < UNDO_DELETE_DAYS * DAY;

/**
 * Holds a course's stored files as it is deleted (called in the same transaction, before the course goes): its
 * uploads, its SCORM packages, the files of its source documents and what reviewers attached. A course deleted for
 * good from the recycle bin has already had its 30 days there (decision 0067), so `dueNow` makes its files due at
 * the next hourly clean-up.
 */
export async function holdCourseFiles(tx: Database | Tx, courseId: string, { dueNow = false } = {}) {
  // A minute earlier still, so a clean-up starting in the same moment counts them due.
  const at = dueNow ? new Date(Date.now() - CLEAR_AFTER_DAYS * DAY - 60_000) : new Date();
  await tx.execute(sql`
    insert into deleted_course_files (key, kind, course_id, deleted_at)
    select distinct on (key) key, kind, ${courseId}::uuid, ${at.toISOString()}::timestamptz from (
      select f.key, 'file' as kind from course_files f where f.course_id = ${courseId}
      union all
      select 'scorm/' || p.id || '/', 'package' from scorm_packages p where p.course_id = ${courseId}
      union all
      select v.file_key, 'source' from course_source_versions v
        join course_sources s on s.id = v.source_id where s.course_id = ${courseId}
      union all
      select a.file_key, 'review' from review_attachments a where a.course_id = ${courseId} and a.file_key is not null
    ) held
    on conflict (key) do update set kind = excluded.kind, course_id = excluded.course_id,
      deleted_at = excluded.deleted_at`);
}

/**
 * A deleted course brought back: its uploads and packages are its own again and no longer held. Its source documents
 * and reviewers' attachments went with the deletion and cannot come back, so their files stay held, to go when the
 * time is up.
 */
export async function releaseCourseFiles(tx: Database | Tx, courseId: string) {
  await tx.execute(sql`
    update course_files set course_id = ${courseId}
    where key in (select key from deleted_course_files where course_id = ${courseId} and kind = 'file')`);
  await tx.execute(sql`
    update scorm_packages set course_id = ${courseId}
    where id in (select substring(key from 7 for 36)::uuid from deleted_course_files
      where course_id = ${courseId} and kind = 'package')`);
  await tx.execute(
    sql`delete from deleted_course_files where course_id = ${courseId} and kind in ('file', 'package')`,
  );
}

type Held = { key: string; kind: string; course_id: string };

const rows = async <T>(db: Database, query: ReturnType<typeof sql>) =>
  ((await db.execute(query)) as unknown as { rows: T[] }).rows;

/**
 * Whether anything still uses a held file: a course (any course or template, its draft or a published version), a
 * review round's copy of a course, a review comment's picture or a question, for an upload; a course naming the
 * package, for a SCORM package; a source document or a round's copy of the sources, for a source file; an
 * attachment, for a reviewer's file. A course brought back owns its uploads again, so they are in use too.
 */
async function stillUsed(db: Database, h: Held): Promise<boolean> {
  const named = (needle: string) => sql`(
    exists (select 1 from courses c where position(${needle} in c.draft::text) > 0)
    or exists (select 1 from course_versions v where position(${needle} in v.content::text) > 0)
    or exists (select 1 from review_rounds r where position(${needle} in r.content::text) > 0))`;
  let query: ReturnType<typeof sql>;
  if (h.kind === "file")
    query = sql`select (${named(h.key)}
      or exists (select 1 from course_files f where f.key = ${h.key} and f.course_id is not null)
      or exists (select 1 from review_comments rc where rc.image_key = ${h.key})
      or exists (select 1 from questions q where position(${h.key} in q.content::text) > 0)
      or exists (select 1 from question_versions qv where position(${h.key} in qv.content::text) > 0)) as used`;
  else if (h.kind === "package") {
    const id = h.key.slice("scorm/".length, -1);
    query = sql`select (${named(id)}
      or exists (select 1 from scorm_packages p where p.id::text = ${id} and p.course_id is not null)) as used`;
  } else if (h.kind === "source")
    query = sql`select (exists (select 1 from course_source_versions v where v.file_key = ${h.key})
      or exists (select 1 from review_rounds r where position(${h.key} in r.sources::text) > 0)) as used`;
  else query = sql`select exists (select 1 from review_attachments a where a.file_key = ${h.key}) as used`;
  const [r] = await rows<{ used: boolean }>(db, query);
  return Boolean(r?.used);
}

/**
 * The hourly clean-up's part for deleted courses: deletes from storage, a batch at a time, the files of courses that
 * can no longer be brought back and that nothing else uses, within a time allowance and a most (each deletion is a
 * request to the storage service, so the run stays well inside Cloudflare's limits). Records how many went in the
 * audit log. A file whose deletion fails stays held and is tried on the next run.
 */
export async function clearDeletedCourseFiles(
  db: Database,
  storage: Storage,
  {
    now = new Date(),
    budgetMs = 2 * 60_000,
    most = 1_000,
    clock = Date.now,
  }: { now?: Date; budgetMs?: number; most?: number; clock?: () => number } = {},
): Promise<number> {
  const until = clock() + budgetMs;
  const due = new Date(now.getTime() - CLEAR_AFTER_DAYS * DAY);
  const tried = new Set<string>();
  const courses = new Set<string>();
  let deleted = 0;
  let kept = 0;
  const room = () => clock() < until && deleted < most;
  outer: while (room()) {
    const skip = [...tried];
    const batch = await rows<Held>(
      db,
      sql`select key, kind, course_id from deleted_course_files where deleted_at < ${due}
        ${
          skip.length
            ? sql`and key not in (${sql.join(
                skip.map((k) => sql`${k}`),
                sql`, `,
              )})`
            : sql``
        }
        order by deleted_at, key limit 50`,
    );
    if (batch.length === 0) break;
    for (const h of batch) {
      if (!room()) break outer;
      tried.add(h.key);
      try {
        if (await stillUsed(db, h)) {
          // Another course uses it: it is that course's now, and stays.
          await db.execute(sql`delete from deleted_course_files where key = ${h.key}`);
          kept++;
          continue;
        }
        if (h.kind === "package") {
          const id = h.key.slice("scorm/".length, -1);
          const files = await rows<{ path: string }>(
            db,
            sql`select path from scorm_package_files where package_id::text = ${id} order by path`,
          );
          for (const f of files) {
            if (!room()) break outer;
            await storage.delete(packageKey(id, f.path));
            await db.execute(
              sql`delete from scorm_package_files where package_id::text = ${id} and path = ${f.path}`,
            );
            deleted++;
          }
          await db.execute(sql`delete from scorm_packages where id::text = ${id}`);
        } else {
          await storage.delete(h.key);
          if (h.kind === "file") await db.execute(sql`delete from course_files where key = ${h.key}`);
          deleted++;
        }
        await db.execute(sql`delete from deleted_course_files where key = ${h.key}`);
        courses.add(h.course_id);
      } catch (error) {
        logError("storage.delete", error, { what: "deleted course file" });
      }
    }
  }
  if (deleted > 0)
    await db.insert(auditEvents).values({
      actorKind: "system",
      action: "course.files-removed",
      target: `${deleted.toLocaleString("en-GB")} ${deleted === 1 ? "file" : "files"} of deleted courses`,
      details: { files: deleted, courses: [...courses], keptInUse: kept },
    });
  return deleted;
}
