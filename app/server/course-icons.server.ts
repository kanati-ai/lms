import { and, eq, isNull, ne, sql } from "drizzle-orm";
import {
  type ArtFinding,
  type CourseCoverData,
  type CourseIconData,
  checkCover,
  checkIcon,
  checkIconAgainstOthers,
  hasProblems,
  iconFor,
  type OtherIcon,
  otherIcon,
} from "~/config/course-icon";
import { courseIconSchema } from "~/config/course-model";
import type { Actor } from "~/config/store.server";
import { courses } from "~/db/schema";
import { getCourse, type SaveOptions, saveDraft } from "~/server/courses.server";
import type { Database } from "~/server/db";

/**
 * Course icons on the server (docs/features/learner-design.md, section 2): the other courses' icons, for the rule
 * that each course's icon should be different, and setting an icon on a draft through the editor's own save path.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The icon each other course shows (its own, or its automatic one), leaving out templates and archived courses. */
export async function otherCourseIcons(db: Database, exceptId = ""): Promise<OtherIcon[]> {
  const rows = await db
    .select({
      id: courses.id,
      title: courses.title,
      icon: sql<unknown>`${courses.draft}->'details'->'icon'`,
    })
    .from(courses)
    .where(
      and(
        eq(courses.isTemplate, false),
        isNull(courses.archivedAt),
        isNull(courses.binnedAt),
        UUID.test(exceptId) ? ne(courses.id, exceptId) : undefined,
      ),
    )
    .limit(1000);
  return rows.map((r) => {
    const own = courseIconSchema.nullable().safeParse(r.icon ?? null);
    return otherIcon(r.title, iconFor(own.success ? own.data : null, r.id));
  });
}

/** Everything the site has to say about an icon (and cover) before it is saved, other courses included. */
export async function checkCourseArt(
  db: Database,
  art: { icon?: unknown; cover?: unknown },
  exceptId = "",
): Promise<ArtFinding[]> {
  const findings: ArtFinding[] = [];
  if (art.icon !== undefined && art.icon !== null) {
    findings.push(...checkIcon(art.icon));
    if (!hasProblems(findings))
      findings.push(
        ...checkIconAgainstOthers(art.icon as CourseIconData, await otherCourseIcons(db, exceptId)),
      );
  }
  if (art.cover !== undefined && art.cover !== null) findings.push(...checkCover(art.cover));
  return findings;
}

export type SetIconResult =
  | { ok: true; title: string; findings: ArtFinding[]; rev: number; changeId: string }
  | { ok: false; message: string; findings?: ArtFinding[] };

/**
 * Sets the icon (and, when given, the cover) on a draft course. It is checked first: with any problem nothing is
 * saved. The save goes through the editor's path, so it is refused for a course in review, and kept for undo.
 */
export async function setCourseIcon(
  db: Database,
  actor: Actor,
  courseId: string,
  icon: unknown,
  cover?: unknown,
  options: SaveOptions = {},
): Promise<SetIconResult> {
  const course = await getCourse(db, courseId);
  if (!course || course.isTemplate) return { ok: false, message: "That course could not be found." };
  const findings = await checkCourseArt(db, { icon, cover }, course.id);
  if (hasProblems(findings))
    return {
      ok: false,
      message: "The icon has problems, so nothing was saved.",
      findings,
    };
  const details = {
    ...course.doc.details,
    icon: icon as CourseIconData,
    ...(cover === undefined ? {} : { cover: cover as CourseCoverData | null }),
  };
  const saved = await saveDraft(db, actor, course.id, course.draftRev, { ...course.doc, details }, options);
  if (!saved.ok) return { ok: false, message: saved.message };
  return { ok: true, title: course.title, findings, rev: saved.rev, changeId: saved.changeId };
}
