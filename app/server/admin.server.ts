import { and, eq } from "drizzle-orm";
import { data, redirect } from "react-router";
import { demoRefusal, needsIntent } from "~/config/demo";
import { type CustomType, DEMO_ADMIN, type Permission, userTypeOf } from "~/config/permissions";
import { type Actor, loadSettings } from "~/config/store.server";
import { reviewReviewers, reviewRounds } from "~/db/schema";
import type { Access } from "~/server/people.server";
import type { AppServices } from "~/server/services";
import { checkAddress, currentSession, signedOutTo } from "~/server/session.server";

export type StaffUser = {
  id: string;
  email: string;
  name: string;
  role: string;
  roleLabel: string;
  permissions: Permission[];
  /** A demo administrator, on a demonstration site (app/config/demo.ts). */
  demo: boolean;
  /** The session's id, for what is sealed for this one sign-in (a search in an address, ASVS 8.3.1). */
  sessionId: string;
};

/**
 * Signed-in staff only, with the permission the page needs (or any one of several). Permissions come
 * from the person's user type, built-in or the organisation's own.
 */
export async function requireStaff(
  services: AppServices,
  request: Request,
  permission?: Permission | Permission[],
) {
  const { result, reason, idleMinutes, check } = await currentSession(services, request);
  if (!result) throw redirect(signedOutTo(reason, idleMinutes, request));
  if (check !== "passed") throw redirect(checkAddress(request));
  const settings = await loadSettings(services.db, services.siteName);
  const custom: CustomType[] = settings.userTypes.custom;
  const type = userTypeOf((result.user as { role?: string | null }).role, custom);
  if (type.permissions.length === 0) throw data("You do not have access to this page.", { status: 403 });
  const demo = type.key === DEMO_ADMIN;
  if (demo) {
    // A demo administrator (app/config/demo.ts): only on a demonstration site, and never the refused requests.
    if (!settings.demo.on)
      throw data("Demo administrator accounts work only on a demonstration site.", { status: 403 });
    const path = new URL(request.url).pathname;
    const intent =
      request.method === "POST" && needsIntent(path.replace(/\.data$/, ""))
        ? String((await request.clone().formData()).get("intent") ?? "")
        : "";
    const refusal = demoRefusal(request.method, path, intent);
    if (refusal) throw data(refusal, { status: 403 });
  }
  const needed = permission === undefined ? [] : Array.isArray(permission) ? permission : [permission];
  if (needed.length > 0 && !needed.some((p) => type.permissions.includes(p))) {
    throw data("Your user type does not include this part of administration.", { status: 403 });
  }
  const user: StaffUser = {
    id: result.user.id,
    email: result.user.email,
    name: result.user.name,
    role: type.key,
    roleLabel: type.label,
    permissions: type.permissions,
    demo,
    sessionId: result.session.id,
  };
  const actor: Actor = { id: user.id, kind: "person" };
  const access: Access = {
    permissions: type.permissions,
    custom,
    demoSite: settings.demo.on,
    integrations: Boolean(services.integrations),
    addons: Boolean(services.addons),
    // A demo administrator may give, and change, only learners.
    ...(demo ? { grants: [] } : {}),
  };
  return { user, actor, access, sessionId: result.session.id };
}

/**
 * A course's pages for staff: anyone who can build courses, or a reviewer asked to review this course in any of its
 * rounds. A reviewer sees only the courses they were asked to review (security review M1, 12 November 2026).
 */
export async function requireCourseAccess(services: AppServices, request: Request, courseId: string) {
  const staff = await requireStaff(services, request, ["courses.manage", "courses.review"]);
  if (staff.user.permissions.includes("courses.manage")) return staff;
  if (!(await reviewsCourse(services.db, staff.user.id, courseId)))
    throw data("You can only open the courses you have been asked to review.", { status: 403 });
  return staff;
}

/**
 * The same check for a file of a course under review (an attachment, a source). A file address has no page of its
 * own to explain a refusal, so someone who opens one in the browser and may not have it is sent to the review page,
 * which says so in the site's own page with a way back; anything else asking (a player, a script) is refused plainly.
 */
export async function requireCourseFileAccess(services: AppServices, request: Request, courseId: string) {
  try {
    return await requireCourseAccess(services, request, courseId);
  } catch (error) {
    if (error instanceof Response) throw error;
    const browsing =
      request.headers.get("sec-fetch-dest") === "document" ||
      (request.headers.get("accept") ?? "").includes("text/html");
    if (browsing) throw redirect(`/admin/courses/${courseId}/review`);
    throw error;
  }
}

/** True when the person is a reviewer on any review round of the course. */
export async function reviewsCourse(
  db: AppServices["db"],
  userId: string,
  courseId: string,
): Promise<boolean> {
  const [hit] = await db
    .select({ id: reviewRounds.id })
    .from(reviewRounds)
    .innerJoin(reviewReviewers, eq(reviewReviewers.roundId, reviewRounds.id))
    .where(and(eq(reviewRounds.courseId, courseId), eq(reviewReviewers.userId, userId)))
    .limit(1);
  if (hit) return true;
  // The final approver named for a round reads the course and its review record too (decision 0075).
  const [approver] = await db
    .select({ id: reviewRounds.id })
    .from(reviewRounds)
    .where(and(eq(reviewRounds.courseId, courseId), eq(reviewRounds.approverId, userId)))
    .limit(1);
  return Boolean(approver);
}

/** The ids of the courses a reviewer has been asked to review (or sign off), for lists. */
export async function reviewedCourseIds(db: AppServices["db"], userId: string): Promise<Set<string>> {
  const rows = await db
    .selectDistinct({ id: reviewRounds.courseId })
    .from(reviewRounds)
    .innerJoin(reviewReviewers, eq(reviewReviewers.roundId, reviewRounds.id))
    .where(eq(reviewReviewers.userId, userId));
  const approving = await db
    .selectDistinct({ id: reviewRounds.courseId })
    .from(reviewRounds)
    .where(eq(reviewRounds.approverId, userId));
  return new Set([...rows, ...approving].map((r) => r.id));
}
