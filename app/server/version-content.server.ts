import { and, eq } from "drizzle-orm";
import { courseVersions } from "~/db/schema";
import type { Database } from "~/server/db";
import { remember } from "~/server/request-cache";

/** A version not written yet: thrown so the request does not keep the answer (`remember` forgets a failure). */
class NotThere extends Error {}

/**
 * A version of a course, read once in a request: a learner's Home or Learning page shows several courses, and every
 * part of a course's page needs its version, which otherwise meant asking the database for the same large content
 * many times over. A version that is not there yet is not kept, so one written later in the same request is found.
 */
export async function versionContent(
  db: Pick<Database, "select">,
  courseId: string,
  version: number,
): Promise<unknown | null> {
  const read = async () => {
    const [row] = await db
      .select({ content: courseVersions.content })
      .from(courseVersions)
      .where(and(eq(courseVersions.courseId, courseId), eq(courseVersions.version, version)))
      .limit(1);
    if (!row) throw new NotThere();
    return row.content;
  };
  try {
    return await remember(`version:${courseId}:${version}`, read);
  } catch (e) {
    if (e instanceof NotThere) return null;
    throw e;
  }
}
