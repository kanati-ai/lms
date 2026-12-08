import { sql } from "drizzle-orm";
import type { Database } from "~/server/db";
import { uploadUsage } from "~/server/upload-quota";

/**
 * The byte totals behind the course builder's storage bar (decision 0085), from the sizes the site records as each
 * file is stored, so it works the same on every host. A course's own files are its uploads (pictures, videos,
 * captions, documents, its icon and course picture), its packages and every version of its sources. The site's
 * total is everything the upload quota counts (app/server/upload-quota.ts), with add-ons' own files.
 */

/** Every file the site has stored, in bytes. */
export async function siteStorageBytes(db: Database): Promise<number> {
  const [site, addons] = await Promise.all([
    uploadUsage(db, null),
    db.execute<{ bytes: string | number | null }>(
      sql`select coalesce(sum(size::bigint), 0) as bytes from addon_files`,
    ),
  ]);
  return site.bytes + Number(addons.rows[0]?.bytes ?? 0);
}

/** One course's stored files and the site's, in bytes. */
export async function courseStorage(
  db: Database,
  courseId: string,
): Promise<{ courseBytes: number; siteBytes: number }> {
  const [siteBytes, course] = await Promise.all([
    siteStorageBytes(db),
    db.execute<{ bytes: string | number | null }>(sql`
      select coalesce(sum(bytes), 0) as bytes from (
        select size::bigint as bytes from course_files where course_id = ${courseId}
        union all
        select total_bytes::bigint from scorm_packages where course_id = ${courseId}
        union all
        select v.size::bigint from course_source_versions v
          join course_sources s on s.id = v.source_id where s.course_id = ${courseId}
      ) as held`),
  ]);
  return { courseBytes: Number(course.rows[0]?.bytes ?? 0), siteBytes };
}
