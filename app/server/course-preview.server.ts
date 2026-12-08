import { data } from "react-router";
import type { Course } from "~/config/course-model";
import type { PackageInfo, PackageVersion } from "~/config/scorm-package";
import { requireCourseAccess, type StaffUser } from "~/server/admin.server";
import { packageToken } from "~/server/content.server";
import { getCourse, getVersion } from "~/server/courses.server";
import { examPools } from "~/server/exams.server";
import { checkPool } from "~/server/questions.server";
import { packagesById } from "~/server/scorm.server";
import type { AppServices } from "~/server/services";

/**
 * Preview as a learner (docs/features/course-builder.md, "Preview"): the learner's own course page and player,
 * shown to someone who builds or reviews courses with the draft (or a published version) in place of an
 * enrolment. Nothing is recorded: no enrolment, progress, attempts, time or certificate.
 */

/** The course a preview shows: the draft for "draft", or the published version with that number. */
export async function previewCourse(services: AppServices, request: Request, courseId: string, raw: string) {
  const { user } = await requireCourseAccess(services, request, courseId);
  const course = await getCourse(services.db, courseId);
  if (!course) throw data("That course could not be found.", { status: 404 });
  const version = raw === "draft" ? 0 : Math.max(0, Math.floor(Number(raw)) || 0);
  const doc = version ? await getVersion(services.db, course.id, version) : course.doc;
  if (!doc) throw data("That version could not be found.", { status: 404 });
  return { user, course, doc, version: version || null };
}

/** What the player needs to run a course with nothing recorded: packages, practice questions and exam pools. */
export async function previewPlayer(services: AppServices, user: StaffUser, courseId: string, doc: Course) {
  // Packages run from the content address, each reached by a signed link.
  let scorm: {
    contentOrigin: string;
    packages: Record<string, { token: string; version: PackageVersion; info: PackageInfo }>;
    learner: { id: string; name: string };
    courseId: string;
  } | null = null;
  const ids = doc.modules.flatMap((m) =>
    m.items.flatMap((it) => (it.kind === "scorm" && it.packageId ? [it.packageId] : [])),
  );
  if (services.content) {
    const content = services.content;
    const rows = await packagesById(services.db, ids);
    const packages: Record<string, { token: string; version: PackageVersion; info: PackageInfo }> = {};
    for (const [id, row] of rows)
      if (row.state === "ready")
        packages[id] = {
          token: await packageToken(content.secret, id),
          version: row.version as PackageVersion,
          info: row.info as PackageInfo,
        };
    scorm = {
      contentOrigin: content.origin,
      packages,
      learner: { id: user.id, name: user.name || user.email },
      courseId,
    };
  }
  const checks: Record<string, Awaited<ReturnType<typeof checkPool>>> = {};
  const exams: Record<string, Awaited<ReturnType<typeof examPools>>> = {};
  for (const m of doc.modules)
    for (const it of m.items) {
      if (it.kind === "check") checks[it.id] = await checkPool(services.db, it);
      if (it.kind === "exam") exams[it.id] = await examPools(services.db, it);
    }
  return { scorm, checks, exams };
}
