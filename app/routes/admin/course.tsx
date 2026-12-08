import { data, redirect, type ShouldRevalidateFunctionArgs } from "react-router";
import { CourseBuilder } from "~/components/builder/builder";
import { isStage, topStageLabel, topStageOf } from "~/config/course-stages";
import { loadSettings } from "~/config/store.server";
import type { FrameHandle } from "~/lib/frame";
import { builderStageTitle } from "~/lib/page-titles";
import { requireCourseAccess } from "~/server/admin.server";
import { builderData } from "~/server/course-builder.server";
import {
  changeState,
  createCourse,
  getCourse,
  restoreVersion,
  type StateAction,
} from "~/server/courses.server";
import { processEmailQueue } from "~/server/email-queue.server";
import { grantAdjustment, removeAdjustment } from "~/server/exams.server";
import { logError } from "~/server/log";
import { reviewStageAction } from "~/server/review-stage-actions.server";
import { sendForReview, withdrawReview } from "~/server/reviews.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/course";

type Loaded = Awaited<ReturnType<typeof loader>>;

// The builder is a workspace of its own: it fills the window and draws its own top bar, with no site menu
// (docs/features/course-builder.md, section 16). Help in that bar opens on these guides.
export const handle: FrameHandle<Loaded> = {
  title: "Course builder",
  guides: [
    "ADM-CRS-EX-01",
    "ADM-RVW-HT-01",
    "ADM-RVW-EX-02",
    "ADM-EXM-HT-01",
    "ADM-CRS-HT-06",
    "ADM-CRS-HT-01",
    "ADM-RPT-HT-02",
  ],
  frame: { focus: true },
};

/**
 * Each of the three stages has its own tab title, the stage first (WCAG 2.4.2); it follows the stage as it changes
 * in place. The seven stages' old addresses are parts of Design (decision 0072).
 */
export function meta({ loaderData, location }: Route.MetaArgs) {
  const asked = new URLSearchParams(location.search).get("stage");
  const stage = isStage(asked) ? topStageOf(asked) : "design";
  return [{ title: builderStageTitle(loaderData?.course.title ?? "Course", topStageLabel(stage)) }];
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { user } = await requireCourseAccess(services, request, params.courseId);
  const course = await getCourse(services.db, params.courseId);
  if (!course) throw data("That course could not be found.", { status: 404 });
  return builderData(services, user, course, request);
}

/**
 * Moving between stages changes only the page's address after the "?": the course is not loaded again, so the
 * builder keeps what is being typed, except on arriving at Review or Publish, which read it again for what other
 * people have done since. Anything sent to the server (a state change, a restore) loads it afresh.
 */
export function shouldRevalidate({
  currentUrl,
  nextUrl,
  formMethod,
  defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs) {
  if (!formMethod && currentUrl.pathname === nextUrl.pathname && currentUrl.search !== nextUrl.search) {
    // Review and Publish show what other people do (reviewers' comments and answers, their decisions), so arriving
    // on either reads the course again; moving between the designer's own screens and items does not.
    const stage = (u: URL) => u.searchParams.get("stage") ?? "";
    const to = stage(nextUrl);
    return to !== stage(currentUrl) && (to === "review" || to === "publish");
  }
  return defaultShouldRevalidate;
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor, user } = await requireCourseAccess(services, request, params.courseId);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const id = params.courseId;
  const manage = user.permissions.includes("courses.manage");
  if (intent === "submit") {
    const settings = await loadSettings(services.db, services.siteName);
    const r = await sendForReview(
      services.db,
      actor,
      user.permissions,
      settings.userTypes.custom,
      id,
      {
        reviewerIds: form.getAll("reviewerIds").map(String),
        dueDate: String(form.get("due") ?? ""),
        note: String(form.get("note") ?? ""),
        approverId: String(form.get("approverId") ?? ""),
      },
      { email: services.email, baseURL: services.baseURL, siteName: settings.site.name },
    );
    return { message: r.message, error: !r.ok };
  }
  if (intent === "withdraw") {
    const r = await withdrawReview(services.db, actor, user.permissions, id);
    return { message: r.message, error: !r.ok };
  }
  // The Review stage (decision 0075): each action checks who is asking on the server, as every other does.
  const review = await reviewStageAction(services, actor, user.permissions, id, intent, form);
  if (review) {
    // A reminder, a reviewer taken off or put on, or questions sent: their emails go straight away.
    if (!review.error) await processEmailQueue(services, 25).catch((e) => logError("email.queue", e));
    return review;
  }
  if (["return", "publish", "archive", "restore"].includes(intent)) {
    const r = await changeState(
      services.db,
      actor,
      user.permissions,
      id,
      intent as StateAction,
      intent === "publish" ? String(form.get("notes") ?? "") : undefined,
    );
    return { message: r.message, error: !r.ok };
  }
  if (!manage) return { message: "Your user type does not allow this.", error: true };
  if (intent === "copy" || intent === "template" || intent === "use") {
    const r = await createCourse(services.db, actor, { copyOf: id, asTemplate: intent === "template" });
    if (!r.ok) return { message: r.message, error: true };
    if (intent === "template")
      return {
        message: `Saved as a template.`,
        error: false,
        link: { to: `/admin/courses/${r.id}`, text: "Open the template" },
      };
    throw redirect(`/admin/courses/${r.id}`);
  }
  if (intent === "adjust-grant" || intent === "adjust-remove") {
    const course = await getCourse(services.db, id);
    if (!course) return { message: "This course no longer exists.", error: true };
    const r =
      intent === "adjust-grant"
        ? await grantAdjustment(
            services.db,
            actor,
            {
              courseId: id,
              courseTitle: course.title,
              itemId: String(form.get("itemId") ?? ""),
              email: String(form.get("email") ?? ""),
              extraPercent: Number(form.get("extraPercent") ?? 0),
              noLimit: form.get("noLimit") === "yes",
              note: String(form.get("note") ?? ""),
            },
            services.secret,
          )
        : await removeAdjustment(services.db, actor, {
            courseId: id,
            courseTitle: course.title,
            id: String(form.get("id") ?? ""),
          });
    return { message: r.message, error: !r.ok, adjustment: true };
  }
  if (intent === "restore-version") {
    const r = await restoreVersion(services.db, actor, id, Number(form.get("version")));
    return { message: r.message, error: !r.ok };
  }
  return { message: "That action is not recognised.", error: true };
}

export default function CoursePage({ loaderData }: Route.ComponentProps) {
  // The builder keeps the course it is editing across reloads of this page's data, and takes the server's only
  // when that is newer (a kept draft, a restored version). A different course starts it afresh.
  return <CourseBuilder key={loaderData.course.id} data={loaderData} guides={handle.guides} />;
}
