import { sql } from "drizzle-orm";
import type { Database } from "~/server/db";

/**
 * How much each person may keep uploaded on the site, and the site in all (ASVS 12.1.3), on top of each upload's own
 * size limit. Counted from what the site holds: course files and pictures, course packages, course sources, review
 * attachments and learners' evidence. An upload that would pass a limit is refused before anything is stored, saying which.
 */
export const QUOTA = {
  /** Each person: 5 GB and 5,000 files. */
  personBytes: 5 * 1024 ** 3,
  personFiles: 5_000,
  /** The whole site: 100 GB and 100,000 files. */
  siteBytes: 100 * 1024 ** 3,
  siteFiles: 100_000,
} as const;

export type Usage = { bytes: number; files: number };

/** What one person has uploaded, or the whole site when `personId` is null. */
export async function uploadUsage(db: Database, personId: string | null): Promise<Usage> {
  // Each table's own column for who uploaded it, with the person as a bound value; every row for the whole site.
  const byUploader = personId === null ? sql`true` : sql`uploaded_by = ${personId}`;
  const byOwner = personId === null ? sql`true` : sql`owner_id = ${personId}`;
  const result = await db.execute<{ bytes: string | number | null; files: string | number | null }>(sql`
    select coalesce(sum(bytes), 0) as bytes, coalesce(sum(files), 0) as files from (
      select size::bigint as bytes, 1 as files from course_files where ${byUploader}
      union all
      select total_bytes::bigint, file_count from scorm_packages where ${byUploader}
      union all
      select size::bigint, 1 from course_source_versions where ${byUploader}
      union all
      select coalesce(size, 0)::bigint, 1 from review_attachments where file_key is not null and ${byOwner}
      union all
      select size::bigint, 1 from evidence_files where ${byOwner}
    ) as held`);
  const row = result.rows[0];
  return { bytes: Number(row?.bytes ?? 0), files: Number(row?.files ?? 0) };
}

const size = (bytes: number) => `${Math.round(bytes / 1024 ** 3)} GB`;

/** Why an upload of `adding` by this person can't be kept, or null when it fits. */
export async function quotaProblem(
  db: Database,
  /** The person uploading; null for the site's own steps, which count against the site's quota only. */
  personId: string | null,
  adding: Usage,
  quota: { personBytes: number; personFiles: number; siteBytes: number; siteFiles: number } = QUOTA,
): Promise<string | null> {
  if (personId !== null) {
    const mine = await uploadUsage(db, personId);
    if (mine.bytes + adding.bytes > quota.personBytes)
      return `This would take your uploads past ${size(quota.personBytes)}, the most one person may keep on the site. Delete files you no longer need, or ask an administrator.`;
    if (mine.files + adding.files > quota.personFiles)
      return `This would take your uploads past ${quota.personFiles.toLocaleString("en-GB")} files, the most one person may keep on the site.`;
  }
  const site = await uploadUsage(db, null);
  if (site.bytes + adding.bytes > quota.siteBytes || site.files + adding.files > quota.siteFiles)
    return "The site's file storage is full. Ask an administrator to delete files no longer needed.";
  return null;
}
