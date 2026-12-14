import { and, desc, eq, gte, isNotNull, isNull } from "drizzle-orm";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Form,
  Link,
  redirect,
  type ShouldRevalidateFunctionArgs,
  useFetcher,
  useNavigate,
  useRevalidator,
  useSearchParams,
} from "react-router";
import { CourseText } from "~/components/course-text";
import { CourseView, ProgressStrip } from "~/components/course-view/course-view";
import { type FinishedData, FinishedScreen } from "~/components/course-view/finished";
import { ResumeScreen, type WarmUp } from "~/components/course-view/resume";
import { PreviewDevice } from "~/components/preview-device";
import type { ScormContext } from "~/components/scorm-player";
import { Term } from "~/components/term";
import { NotSaved } from "~/components/visitor-demo";
import type { Course } from "~/config/course-model";
import { type PreviewSize, previewSize } from "~/config/course-preview";
import {
  deviceWords,
  itemTimes,
  lastHereText,
  placeName,
  showResume,
  timeLeft,
  viewPages,
  viewParts,
  waitingPage,
} from "~/config/course-view";
import { shownDone } from "~/config/done-rule";
import { channelsOf } from "~/config/help";
import { learnerDoc } from "~/config/learner-doc";
import { afterWords, finishWords } from "~/config/learner-plan";
import type { PracticeQuestion } from "~/config/practice";
import { courseProgress, type ItemStatus } from "~/config/progress";
import type { PackageInfo, PackageVersion } from "~/config/scorm-package";
import { loadSettings } from "~/config/store.server";
import { certificates, examAttempts } from "~/db/schema";
import { paymentNeeded } from "~/integrations/payments/points.server";
import type { FrameHandle } from "~/lib/frame";
import { coursePageTitle } from "~/lib/page-titles";
import { checkUrlFor, scanCode } from "~/server/certificates.server";
import { packageToken } from "~/server/content.server";
import { previewCourse, previewPlayer } from "~/server/course-preview.server";
import { examPools as examPoolsFor } from "~/server/exams.server";
import { learningStreak } from "~/server/home.server";
import { freeRetakeWaiting } from "~/server/integrity.server";
import { followUpsOf, madePlan, needsStart, nextFor, planNow } from "~/server/learner-plan.server";
import {
  catalogue,
  courseAccess,
  finishScenario,
  leaveCourse,
  markDone,
  myCourses,
  saveFormAnswers,
  selfEnrol,
  startAgain,
} from "~/server/learning.server";
import { practiceSet, warmUpFrom } from "~/server/practice.server";
import { packagesById } from "~/server/scorm.server";
import { refusedAsNotFound } from "~/server/security-alerts.server";
import { servicesContext } from "~/server/services";
import { readOnly, requireUser } from "~/server/session.server";
import type { Route } from "./+types/course";

// The course has its own frame: no site menu, top bar or tab bar (docs/features/course-view.md, decision 0022).
// It draws no trail, but names itself for the Back link of the page opened next (decision 0026).
export const handle: FrameHandle<{ title?: string } | undefined> = {
  title: "Course",
  frame: { focus: true, trail: (d) => (d?.title ? { name: d.title } : undefined) },
};

/** Moving between the course's pages changes only `?at=`: nothing need be loaded again for that. */
export function shouldRevalidate({
  currentUrl,
  nextUrl,
  formMethod,
  defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs) {
  if (!formMethod && currentUrl.pathname === nextUrl.pathname && currentUrl.href !== nextUrl.href) {
    const a = new URLSearchParams(currentUrl.search);
    const b = new URLSearchParams(nextUrl.search);
    for (const p of [a, b]) for (const k of ["at", "item", "again"]) p.delete(k);
    if (a.toString() === b.toString()) return false;
  }
  return defaultShouldRevalidate;
}

export function meta({ loaderData, location }: Route.MetaArgs) {
  // Each page of the course has its own title (WCAG 2.4.2): the page's, then the course's.
  const at = new URLSearchParams(location.search).get("at");
  const page =
    loaderData?.mode === "learn" && at
      ? loaderData.doc.modules.flatMap((m) => m.items).find((i) => i.id === at)?.title
      : null;
  return [{ title: coursePageTitle(loaderData?.title ?? "Course", page) }];
}

const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/London",
  });

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  // Preview as a learner, from the course builder: the draft (or a published version) in this same page and
  // player, with nothing recorded (docs/features/course-builder.md, "Preview").
  const url = new URL(request.url);
  const asked = url.searchParams.get("preview");
  if (asked) {
    const shown = await previewCourse(services, request, params.courseId, asked);
    return {
      mode: "preview" as const,
      title: shown.doc.details.title,
      courseId: shown.course.id,
      doc: shown.doc,
      version: shown.version,
      raw: asked,
      size: previewSize(url.searchParams.get("size")),
      // Shown inside the preview's phone or tablet frame (app/components/preview-device.tsx).
      framed: url.searchParams.get("frame") === "preview",
      // "Try it as a learner" opens a chosen item; otherwise the preview starts at the first page.
      defaultAt: url.searchParams.get("item") ?? viewPages(shown.doc)[0]?.item.id ?? "done",
      learnerName: shown.user.name,
      ...(await previewPlayer(services, shown.user, shown.course.id, shown.doc)),
    };
  }
  const user = await requireUser(services, request);
  // The same rules as the course's own page and the catalogue (`courseAccess`).
  const access = await courseAccess(services.db, user.id, params.courseId, new Date(), readOnly(user));
  // A course for people who meet a rule tells everyone else who it is for.
  if (access.kind === "barred")
    return { mode: "barred" as const, title: access.title, message: access.message };
  // Not one the person may see: answered as not found, and recorded as a refused access (ASVS 7.2.2).
  if (access.kind === "none")
    throw await refusedAsNotFound(
      services,
      request,
      "a course they may not see",
      "That course could not be found.",
    );
  if (access.kind === "open") {
    // Not enrolled: offer to enrol if the learner can see the course and choose it themselves.
    const d = access.pub.doc.details;
    return {
      mode: "offer" as const,
      title: d.title,
      description: d.description || d.shortDescription,
      canEnrol: access.canEnrol,
    };
  }
  const lc = access.lc;
  // A course not yet begun opens on its starting screens and the learner's plan (decision 0073), unless a page is
  // asked for. Never while viewing as someone, nor on the visitor demo, where nothing is kept.
  if (
    !readOnly(user) &&
    !services.demoVisitors &&
    !url.searchParams.has("at") &&
    needsStart(lc) &&
    (await loadSettings(services.db, services.siteName)).help.planOn
  )
    throw redirect(`/learn/${params.courseId}/start`);
  // The course as the learner's page is given it: nothing of items not open yet, no exam settings meant for staff,
  // no answers (security review M4). The server works from the full course (`lc.doc`).
  const doc = learnerDoc(lc.doc, lc.progress.items, { keepLocked: Boolean(services.demoVisitors) });
  const items = lc.doc.modules.flatMap((m) => m.items);
  const open = (id: string) => Boolean(services.demoVisitors) || lc.progress.items[id]?.state !== "locked";
  let scorm: ScormContext | null = null;
  if (services.content) {
    // A launch link only for a package the learner can open now.
    const ids = items.flatMap((it) =>
      it.kind === "scorm" && it.packageId && open(it.id) ? [it.packageId] : [],
    );
    const rows = await packagesById(services.db, ids);
    const packages: ScormContext["packages"] = {};
    for (const [id, row] of rows)
      if (row.state === "ready")
        packages[id] = {
          token: await packageToken(services.content.secret, id),
          version: row.version as PackageVersion,
          info: row.info as PackageInfo,
        };
    scorm = {
      contentOrigin: services.content.origin,
      packages,
      learner: { id: user.id, name: user.name || user.email },
      // On the visitor demo packages run as in a preview: nothing is recorded (decision 0030).
      ...(services.demoVisitors ? {} : { record: { courseId: params.courseId } }),
    };
  }
  // Each knowledge check's questions for this go, drawn here and shown without their answers.
  const practice: Record<string, PracticeQuestion[]> = {};
  const exams: Record<string, { attempts: number; lastPassed: boolean | null; freeRetake: boolean }> = {};
  // On the visitor demo exams are taken and marked in the browser, as in a preview, so nothing is kept.
  const examPools: Record<string, Awaited<ReturnType<typeof examPoolsFor>>> | null = services.demoVisitors
    ? {}
    : null;
  // Each item's questions and attempts, and the certificate, are looked up at the same time (each waits on the
  // database), not one item after another.
  const examState = async (id: string) => {
    const [rows, freeRetake] = await Promise.all([
      services.db
        .select({ passed: examAttempts.passed, submittedAt: examAttempts.submittedAt })
        .from(examAttempts)
        .where(
          and(
            eq(examAttempts.courseId, params.courseId),
            eq(examAttempts.itemId, id),
            eq(examAttempts.userId, user.id),
            lc.enrolment.resetAt ? gte(examAttempts.startedAt, lc.enrolment.resetAt) : undefined,
          ),
        )
        .orderBy(desc(examAttempts.number)),
      freeRetakeWaiting(services.db, user.id, params.courseId, id),
    ]);
    exams[id] = {
      attempts: rows.length,
      lastPassed: rows.find((r) => r.submittedAt)?.passed ?? null,
      freeRetake,
    };
  };
  const [[cert]] = await Promise.all([
    lc.enrolment.status === "completed"
      ? services.db
          .select({
            id: certificates.id,
            number: certificates.number,
            expiresAt: certificates.expiresAt,
            cpdHours: certificates.cpdHours,
            organisation: certificates.organisation,
            learnerName: certificates.learnerName,
          })
          .from(certificates)
          .where(and(eq(certificates.enrolmentId, lc.enrolment.id), isNull(certificates.withdrawnAt)))
          .orderBy(desc(certificates.issuedAt))
          .limit(1)
      : [],
    ...items.flatMap((it) => [
      it.kind === "check" && open(it.id)
        ? practiceSet(services.db, it).then((q) => {
            practice[it.id] = q;
          })
        : null,
      it.kind === "exam" && examPools
        ? examPoolsFor(services.db, it).then((pools) => {
            examPools[it.id] = pools;
          })
        : null,
      it.kind === "exam" ? examState(it.id) : null,
    ]),
  ]);
  // The finishing screen (docs/features/learner-journey.md, section 6).
  let finish: FinishedData | null = null;
  if (lc.enrolment.status === "completed") {
    const now = new Date();
    // What the finishing screen shows, looked up at the same time.
    const [[exam], mine, site, followUps] = await Promise.all([
      services.db
        .select({ score: examAttempts.score, maxScore: examAttempts.maxScore, passed: examAttempts.passed })
        .from(examAttempts)
        .where(
          and(
            eq(examAttempts.courseId, params.courseId),
            eq(examAttempts.userId, user.id),
            isNotNull(examAttempts.submittedAt),
          ),
        )
        .orderBy(desc(examAttempts.submittedAt))
        .limit(1),
      myCourses(services.db, user.id, now, readOnly(user)),
      loadSettings(services.db, services.siteName),
      followUpsOf(services.db, lc.enrolment, lc.doc, now),
    ]);
    const assigned = mine.filter((c) => c.courseId !== params.courseId && c.status !== "Complete");
    const nextAssigned =
      assigned.find((c) => c.status === "Overdue") ??
      [...assigned].filter((c) => c.due).sort((a, b) => String(a.due).localeCompare(String(b.due)))[0] ??
      assigned[0];
    const choose = nextAssigned
      ? undefined
      : (await catalogue(services.db, user.id)).find((c) => !c.enrolled && c.canEnrol);
    const reminder = site.notifications.certificateExpiring;
    finish = {
      learnerName: cert?.learnerName ?? user.name,
      organisation: cert?.organisation || site.site.name,
      completedAt: (lc.enrolment.completedAt ?? now).toISOString(),
      support: channelsOf(site.help, site.site.supportEmail),
      percent: exam?.maxScore ? Math.round(((exam.score ?? 0) / exam.maxScore) * 100) : null,
      cpdHours: cert ? cert.cpdHours : doc.details.cpdHours,
      certificate: cert
        ? {
            id: cert.id,
            number: cert.number,
            expiresAt: cert.expiresAt?.toISOString() ?? null,
            check: scanCode(checkUrlFor(services.baseURL, cert.number)),
          }
        : null,
      reminderDays: reminder.on ? reminder.days : null,
      // The follow-up quizzes still to come (decision 0073).
      followUps: followUps
        .filter((f) => f.state === "due" || f.state === "later")
        .map((f) => ({ after: afterWords(f.day), dueOn: f.dueOn, due: f.state === "due" })),
      next: nextAssigned
        ? {
            courseId: nextAssigned.courseId,
            title: nextAssigned.title,
            assigned: true,
            overdue: nextAssigned.status === "Overdue",
            // Begun already, it is carried on with, and the time is what is left of it (as Learning says).
            started: nextAssigned.started || nextAssigned.requiredDone > 0,
            minutes: nextAssigned.minutesLeft ?? null,
          }
        : choose
          ? {
              courseId: choose.courseId,
              title: choose.title,
              assigned: false,
              overdue: false,
              started: false,
              minutes: choose.minutes ?? null,
            }
          : null,
    };
  }
  // Where the course opens when no page is asked for: the finished screen once it is finished; otherwise what is
  // next, by the one rule Home and the course home use (`nextPage`; docs/features/course-view.md, section 14).
  const pages = viewPages(doc);
  const place = pages.find((p) => p.item.id === lc.enrolment.placeItemId);
  const plan = madePlan(lc.enrolment);
  const known = plan?.known ?? [];
  // With nothing next while something waits on staff, the course opens on that item, which says what it waits on.
  const nextUp =
    nextFor(lc, known) ?? waitingPage(lc.doc, { done: lc.done, known, waiting: lc.waiting })?.page ?? null;
  const firstOpen = pages.find((p) => lc.progress.items[p.item.id]?.state === "open");
  // Carry on or start again (docs/features/course-view.md, section 3): for Start again, or after a day or more away.
  const again = url.searchParams.get("again") === "1";
  const resumeShown =
    !user.viewOnly &&
    showResume({
      again,
      askedFor: url.searchParams.has("at"),
      placeAt: lc.enrolment.placeAt,
      hasPlace: Boolean(place),
      finished: lc.enrolment.status === "completed",
      now: new Date(),
    });
  let warmUp: WarmUp | null = null;
  if (resumeShown && place) {
    const beforeId = pages
      .slice(0, pages.indexOf(place))
      .filter((p) => p.item.kind === "check")
      .at(-1)?.item.id;
    const before = items.find((it) => it.id === beforeId);
    if (before?.kind === "check" && open(before.id)) warmUp = await warmUpFrom(services.db, before);
  }
  const defaultAt = resumeShown
    ? "resume"
    : lc.enrolment.status === "completed"
      ? "done"
      : ((nextUp ?? firstOpen ?? pages[0])?.item.id ?? "done");
  const resume = resumeShown
    ? {
        again,
        // Carry on opens what is next, as Continue does everywhere.
        placeId: nextUp?.item.id ?? place?.item.id ?? null,
        when:
          lc.enrolment.placeAt && place
            ? `You were last here ${lastHereText(lc.enrolment.placeAt, new Date())}${deviceWords(lc.enrolment.placeDevice) ? `, on ${deviceWords(lc.enrolment.placeDevice)}` : ""}.`
            : "",
        warmUp,
        learnerName: user.name,
      }
    : null;
  // When the learner's plan finishes at their pace now, in the words every screen gives it (decision 0081), for the
  // end of each module.
  const planFinish =
    plan && lc.enrolment.status === "active"
      ? finishWords(await planNow(services.db, lc, new Date()), doc.rules.certificate === "standard").sentence
      : "";
  // Days in a row of learning, for the Lesson done screen (the agreed learner design).
  const streak = await learningStreak(services.db, user.id, new Date());
  return {
    mode: "learn" as const,
    planFinish: planFinish || null,
    streak,
    // Each item's time from the full course, as every screen gives it; and the modules the needs check skipped.
    times: Object.fromEntries(itemTimes(lc.doc)),
    known,
    // What waits on staff, so the end of a module says what it still needs (decision 0081).
    waiting: lc.waiting,
    defaultAt,
    resume,
    finish,
    /** An administrator viewing as the learner: nothing is sent or saved. */
    viewOnly: Boolean(user.viewOnly),
    /** The visitor demo (decision 0030): everything works on screen and nothing is kept. */
    demo: Boolean(services.demoVisitors),
    examPools,
    title: doc.details.title,
    courseId: params.courseId,
    doc,
    statuses: lc.progress.items,
    percent: lc.enrolment.status === "completed" ? 100 : lc.progress.percent,
    completedAt: lc.enrolment.completedAt?.toISOString() ?? null,
    dueAt: lc.enrolment.dueAt?.toISOString() ?? null,
    accessEnded: lc.progress.accessEnded,
    canLeave: doc.access.canLeave && lc.enrolment.status === "active",
    certificateId: cert?.id ?? null,
    scorm,
    practice,
    exams,
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  if (intent === "done") {
    const r = await markDone(services.db, user.id, params.courseId, String(form.get("itemId") ?? ""), {
      siteName: services.siteName,
    });
    return { message: r.ok ? "" : r.message };
  }
  if (intent === "form") {
    if (user.viewOnly) return { message: "Nothing can be changed while viewing as someone." };
    const r = await saveFormAnswers(
      services.db,
      user.id,
      params.courseId,
      String(form.get("itemId") ?? ""),
      String(form.get("answers") ?? ""),
      { siteName: services.siteName },
    );
    return { message: r.ok ? "" : r.message };
  }
  if (intent === "scenario") {
    // A scenario is done when its path of choices ends well (decision 0077); the server follows the path itself.
    if (user.viewOnly) return { message: "Nothing can be changed while viewing as someone." };
    const r = await finishScenario(
      services.db,
      user.id,
      params.courseId,
      String(form.get("itemId") ?? ""),
      String(form.get("path") ?? ""),
      { siteName: services.siteName },
    );
    return { message: r.ok ? "" : r.message };
  }
  if (intent === "enrol") {
    // A priced course is bought, never enrolled on free (decision 42).
    if (await paymentNeeded(services, params.courseId))
      return { message: "This course is bought from its page, so you cannot enrol yourself on it here." };
    const r = await selfEnrol(services.db, user.id, params.courseId);
    if (r.ok) throw redirect(`/learn/${params.courseId}`);
    return { message: r.message };
  }
  if (intent === "again") {
    // Starting again moves the place only (docs/features/course-view.md, section 3).
    if (user.viewOnly) return { message: "Nothing can be changed while viewing as someone." };
    const first = await startAgain(services.db, user.id, params.courseId);
    if (first) throw redirect(`/learn/${params.courseId}?at=${first}`);
    return { message: "That course could not be started again." };
  }
  if (intent === "leave") {
    const r = await leaveCourse(services.db, user.id, params.courseId);
    // Learning then says so, with Undo (decision 61).
    if (r.ok) throw redirect(`/learning?left=${params.courseId}`);
    return { message: r.message };
  }
  return { message: "That is not recognised." };
}

/**
 * Reports active time on the course every half minute: only while the page is visible and the learner has
 * used it (pointer, keys, touch or scrolling) within the last minute.
 */
function useActiveTime(courseId: string, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    let lastUse = Date.now();
    let since = Date.now();
    let counted = 0;
    const used = () => {
      lastUse = Date.now();
    };
    // Only what a person does counts: the wheel, touch, keys and pointer. A scroll event is not enough, as the page
    // fires one itself when its height changes under a reader at its end (a picture loading, a page marked done), and
    // that once counted a further minute with nobody there. Scrolling by keys, scrollbar or touch is caught by the
    // others. Each is caught on its way down from the window, as the course's page scrolls inside its own pane
    // (docs/features/course-view.md, section 4).
    const events = ["pointerdown", "keydown", "wheel", "touchstart", "touchmove", "mousemove"];
    for (const e of events) window.addEventListener(e, used, { passive: true, capture: true });
    const send = (useBeacon = false) => {
      if (counted <= 0) return;
      const body = JSON.stringify({ seconds: counted });
      counted = 0;
      if (useBeacon && navigator.sendBeacon)
        navigator.sendBeacon(`/learn/${courseId}/time`, new Blob([body], { type: "application/json" }));
      else
        void fetch(`/learn/${courseId}/time`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
          keepalive: true,
        });
    };
    const tick = window.setInterval(() => {
      const now = Date.now();
      if (document.visibilityState === "visible" && now - lastUse < 60_000)
        counted += Math.round((now - since) / 1000);
      since = now;
      if (counted >= 30) send();
    }, 5_000);
    const hide = () => send(true);
    window.addEventListener("pagehide", hide);
    return () => {
      window.clearInterval(tick);
      window.removeEventListener("pagehide", hide);
      for (const e of events) window.removeEventListener(e, used, { capture: true });
      send(true);
    };
  }, [courseId, enabled]);
}

/** Opening an item saves the place, unless nothing is to be recorded. */
function savePlace(courseId: string, itemId: string) {
  void fetch(`/learn/${courseId}/place`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ itemId }),
    keepalive: true,
  }).catch(() => undefined);
}

/** A course a person cannot take, or is offered: one card in the course's frame, with the way back. */
function CourseNote({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="cv-notepage">
      <div className="cv-card cv-tight space-y-4" id="content" tabIndex={-1}>
        <p className="cv-kick">
          <Link to="/learning" className="text-inherit">
            Back to Learning
          </Link>
        </p>
        <h1 className="cv-h1">{title}</h1>
        {children}
      </div>
    </div>
  );
}

export default function LearnCourse({ loaderData, actionData }: Route.ComponentProps) {
  const fetcher = useFetcher<typeof action>();
  const revalidator = useRevalidator();
  // Whether the course was already finished when the page opened.
  const doneAtOpen = useRef(loaderData.mode === "learn" ? loaderData.completedAt : null);
  useActiveTime(
    loaderData.mode === "learn" ? loaderData.courseId : "",
    loaderData.mode === "learn" && !loaderData.viewOnly && !loaderData.demo,
  );
  // On the visitor demo, what the visitor has done on this course while on the page (nothing is kept).
  const [triedDone, setTriedDone] = useState<{ courseId: string; ids: Record<string, string> }>({
    courseId: "",
    ids: {},
  });
  const [params] = useSearchParams();
  const navigate = useNavigate();
  // Where the course opened, kept for the visit: finishing changes the loader's default to the finished screen,
  // which must not move the learner off the page they are on.
  const opened = useRef<{ id: string; at: string } | null>(null);
  if (loaderData.mode === "learn" && opened.current?.id !== loaderData.courseId)
    opened.current = { id: loaderData.courseId, at: loaderData.defaultAt };
  const openedAt = opened.current?.at ?? "";
  const finishedNow =
    loaderData.mode === "learn" && Boolean(loaderData.completedAt) && doneAtOpen.current === null;
  const shownKind =
    loaderData.mode === "learn"
      ? loaderData.doc.modules.flatMap((m) => m.items).find((i) => i.id === (params.get("at") ?? openedAt))
          ?.kind
      : undefined;
  // Set when the last thing done was reaching the end of a page or of a video. Finishing the course that way leaves
  // the learner where they are, so a video or a document further down can still be played or opened; the page says
  // the course is finished, and Finish leads on (docs/features/course-view.md, section 8).
  const seenLast = useRef<string | null>(null);
  // Whether the moment of finishing has been dealt with. The finished screen is offered once, as the course is
  // finished: every page opened after that, from Contents or the finished screen, opens as asked, never the finished
  // screen again for the rest of the visit.
  const finishHandled = useRef(false);
  useEffect(() => {
    if (!finishedNow || finishHandled.current) return;
    finishHandled.current = true;
    // After the exam or a course package its own result stays in view; the page says the course is finished.
    if (!shownKind || shownKind === "exam" || shownKind === "scorm") return;
    if (seenLast.current) return;
    navigate("?at=done", { replace: true });
  }, [finishedNow, shownKind, navigate]);
  const learnId = loaderData.mode === "learn" ? loaderData.courseId : "";
  const recording = loaderData.mode === "learn" && !loaderData.viewOnly && !loaderData.demo;
  const onOpen = useCallback(
    (item: { id: string }) => {
      if (recording) savePlace(learnId, item.id);
    },
    [learnId, recording],
  );
  if (loaderData.mode === "preview") return <Preview d={loaderData} />;
  if (loaderData.mode === "barred")
    return (
      <CourseNote title={loaderData.title}>
        <p className="cv-p">{loaderData.message}</p>
      </CourseNote>
    );
  if (loaderData.mode === "offer")
    return (
      <CourseNote title={loaderData.title}>
        {loaderData.description && <CourseText text={loaderData.description} />}
        {actionData?.message && <p role="status">{actionData.message}</p>}
        {loaderData.canEnrol ? (
          <Form method="post">
            <input type="hidden" name="intent" value="enrol" />
            <button type="submit" className="k-btn k-btn-pri">
              Enrol
            </button>
          </Form>
        ) : (
          <p>
            <Term text={"This course is assigned by an administrator."} />
          </p>
        )}
      </CourseNote>
    );
  const d = loaderData;
  const tried = d.demo && triedDone.courseId === d.courseId ? triedDone.ids : {};
  // The progress the visitor sees: the made-up learner's own, with what they have done on this visit, under the
  // course's rules, so a part they finish opens the next as it would on a real site.
  const statuses: Record<string, ItemStatus> =
    Object.keys(tried).length === 0
      ? d.statuses
      : courseProgress(d.doc, {
          done: {
            ...Object.fromEntries(
              Object.entries(d.statuses).flatMap(([id, st]) =>
                st.state === "done" ? [[id, "earlier"]] : [],
              ),
            ),
            ...tried,
          },
          now: new Date(),
          accessEndsAt: d.accessEnded ? new Date(0) : null,
        }).items;
  const notice = d.accessEnded ? (
    <p className="k-note k-note-warn cv-preview" role="status">
      <Term text={"Your access to this course has ended."} />
    </p>
  ) : d.dueAt && !d.completedAt ? (
    <p className={`k-note cv-preview ${new Date(d.dueAt) < new Date() ? "k-note-warn" : ""}`} data-due="">
      {new Date(d.dueAt) < new Date()
        ? `This course was due on ${longDate(d.dueAt)}.`
        : `Due on ${longDate(d.dueAt)}.`}
    </p>
  ) : null;
  const message = actionData?.message || fetcher.data?.message;
  // Finished while here: after an exam its result stays in view and the page says so, with the way to the finished
  // screen; finishing any other way goes straight to the finished screen (docs/features/course-view.md, section 8).
  const shownAt = params.get("at") ?? openedAt;
  // After the exam its result has its own way to the certificate, so the page says nothing more there.
  const justFinished =
    Boolean(d.completedAt) && doneAtOpen.current === null && shownAt !== "done" && shownKind !== "exam";
  return (
    <CourseView
      key={d.courseId}
      course={d.doc}
      courseId={d.courseId}
      mode={d.viewOnly ? "view-as" : "learn"}
      statuses={statuses}
      completed={Boolean(d.completedAt)}
      finishedAtOpen={doneAtOpen.current !== null}
      defaultAt={openedAt}
      aboutHref={`/learn/${d.courseId}/about`}
      canLeave={d.canLeave}
      planFinish={d.planFinish}
      streak={d.streak}
      times={d.times}
      known={d.known}
      waiting={d.waiting}
      scorm={
        d.scorm
          ? d.viewOnly || d.demo
            ? d.scorm
            : { ...d.scorm, record: { courseId: d.courseId, onSaved: () => revalidator.revalidate() } }
          : null
      }
      practice={d.practice}
      examSummaries={d.exams}
      exams={d.examPools ?? undefined}
      onOpen={onOpen}
      learner={{
        courseId: d.courseId,
        inBrowser: d.demo,
        onDone: (itemId, how = "marked") => {
          if (d.viewOnly || statuses[itemId]?.state === "done") return;
          seenLast.current = how === "seen" ? itemId : null;
          if (d.demo) {
            setTriedDone({ courseId: d.courseId, ids: { ...tried, [itemId]: new Date().toISOString() } });
            return;
          }
          fetcher.submit({ intent: "done", itemId }, { method: "post" });
        },
        onForm: (itemId, answers) => {
          if (d.viewOnly || d.demo) return;
          fetcher.submit({ intent: "form", itemId, answers: JSON.stringify(answers) }, { method: "post" });
        },
        onScenario: (itemId, path) => {
          if (d.viewOnly || statuses[itemId]?.state === "done") return;
          if (d.demo) {
            setTriedDone({ courseId: d.courseId, ids: { ...tried, [itemId]: new Date().toISOString() } });
            return;
          }
          fetcher.submit({ intent: "scenario", itemId, path: JSON.stringify(path) }, { method: "post" });
        },
        onChanged: () => {
          seenLast.current = null;
          revalidator.revalidate();
        },
      }}
      banner={
        <>
          {d.demo && (
            <NotSaved className="cv-preview">
              Your progress, answers and results show while you stay on this page.
            </NotSaved>
          )}
          {message && (
            <p role="alert" className="k-note k-note-warn cv-preview">
              {message}
            </p>
          )}
          {notice}
          {justFinished && (
            <p className="k-note k-note-ok cv-preview" role="status" data-just-finished="">
              You have finished the course.{" "}
              <Link to="?at=done" className="k-lnk">
                See your certificate
              </Link>
            </p>
          )}
        </>
      }
      screens={{
        resume: d.resume
          ? resumeScreen(
              d.doc,
              d.courseId,
              d.resume,
              false,
              d.statuses,
              Boolean(d.completedAt),
              "?",
              d.times,
              d.known,
            )
          : undefined,
        done:
          d.completedAt && d.finish ? (
            <FinishedScreen
              title={d.title}
              courseId={d.courseId}
              icon={d.doc.details.icon}
              data={d.finish}
              justFinished={doneAtOpen.current === null}
            />
          ) : undefined,
      }}
    />
  );
}

/** Carry on or start again, drawn for a learner or a preview (docs/features/course-view.md, section 3). */
function resumeScreen(
  doc: Course,
  courseId: string,
  r: { again: boolean; placeId: string | null; when: string; warmUp: WarmUp | null; learnerName: string },
  preview: boolean,
  statuses: Record<string, { state: string }>,
  completed: boolean,
  /** The address's start for links: "?" for a learner, the preview's own query for a preview. */
  base = "?",
  /** Each item's minutes from the full course; a preview works them out from its own. */
  times: Record<string, number> = Object.fromEntries(itemTimes(doc)),
  /** Modules the needs check showed the learner knows. */
  known: readonly string[] = [],
) {
  const parts = viewParts(doc);
  const pages = parts.flatMap((p) => p.pages);
  const place = pages.find((p) => p.item.id === r.placeId) ?? null;
  const at = place ? pages.indexOf(place) : -1;
  // Done by the one rule, as Contents shows it once Carry on opens the place (`shownDone`): a practice check behind
  // the place is gone through; an optional item never is by being passed.
  const done = (p: (typeof pages)[number]) =>
    shownDone(p, {
      done: statuses[p.item.id]?.state === "done" ? { [p.item.id]: true } : {},
      behind: pages.indexOf(p) < at,
      known,
      finished: completed,
    });
  // The time left as Contents gives it (`timeLeft`).
  const left = timeLeft(new Map(Object.entries(times)), parts, (p) => !done(p), known);
  return (
    <ResumeScreen
      name={r.learnerName}
      courseId={courseId}
      icon={doc.details.icon}
      strip={
        <ProgressStrip parts={parts} state={(p) => (p === place ? "h" : done(p) ? "d" : "t")} done={done} />
      }
      place={place}
      placeName={place ? placeName(place) : ""}
      when={r.when}
      minutesLeft={left || null}
      carryOn={`${base}at=${place?.item.id ?? ""}`}
      firstPage={`${base}at=${pages[0]?.item.id ?? ""}`}
      again={r.again}
      warmUp={r.warmUp}
      preview={preview}
    />
  );
}

/**
 * Preview as a learner: the same course view a learner uses, given a draft or a published version and no
 * enrolment, so nothing done in it is recorded. Someone building a course tries it here at a phone's, a tablet's
 * or a desktop's width.
 */
function Preview({ d }: { d: Extract<Route.ComponentProps["loaderData"], { mode: "preview" }> }) {
  const [size, setSize] = useState<PreviewSize>(d.size);
  const sizes: [PreviewSize, string][] = [
    ["desktop", "Computer"],
    ["tablet", "Tablet"],
    ["phone", "Phone"],
  ];
  // Inside the phone or tablet frame, links keep the page in the frame; outside, they keep the chosen size.
  const sizeParam = d.framed ? "&frame=preview" : size !== "desktop" ? `&size=${size}` : "";
  const banner = (
    <div
      className="k-note k-note-warn cv-preview flex flex-wrap items-center gap-3"
      data-preview={d.version ?? "draft"}
    >
      <p className="min-w-48 flex-1 [&_a]:text-(--acct) [&_a]:underline">
        <strong>Preview{d.version ? ` of version ${d.version}` : " of the draft"}.</strong> This is what a
        learner sees. Nothing is recorded.{" "}
        <Link to={`/admin/courses/${d.courseId}`}>Back to the course builder</Link>
      </p>
      <fieldset className="k-seg">
        <legend className="sr-only">Screen size</legend>
        {sizes.map(([key, label]) => (
          <button key={key} type="button" aria-pressed={size === key} onClick={() => setSize(key)}>
            {label}
          </button>
        ))}
      </fieldset>
    </div>
  );
  // A phone or a tablet: the preview itself, in a frame of that width, so it lays out as on that device.
  if (size !== "desktop" && !d.framed) {
    const item = d.defaultAt && d.defaultAt !== "done" ? `&item=${encodeURIComponent(d.defaultAt)}` : "";
    return (
      <div className="k-page mx-auto w-full max-w-[1440px] space-y-3 p-4">
        {banner}
        <PreviewDevice
          key={size}
          size={size}
          src={`/learn/${d.courseId}?preview=${d.raw}&frame=preview${item}`}
        />
      </div>
    );
  }
  return (
    <CourseView
      course={d.doc}
      courseId={d.courseId}
      mode="preview"
      statuses={{}}
      completed={false}
      defaultAt={d.defaultAt}
      aboutHref={`/learn/${d.courseId}/about?preview=${d.raw}${sizeParam}`}
      scorm={d.scorm}
      checks={d.checks}
      exams={d.exams}
      banner={d.framed ? null : banner}
      screens={{
        // In a preview the carry-on screen is shown as it would be after a day away, at the first page.
        resume: resumeScreen(
          d.doc,
          d.courseId,
          {
            again: false,
            placeId: viewPages(d.doc)[0]?.item.id ?? null,
            when: "In a preview this says when the learner was last here, and on what.",
            warmUp: null,
            learnerName: "",
          },
          true,
          {},
          false,
          `?preview=${d.raw}${sizeParam}&`,
        ),
        done: (
          <div data-preview-done="">
            <FinishedScreen
              title={d.title}
              courseId={d.courseId}
              icon={d.doc.details.icon}
              example
              justFinished={false}
              data={{
                learnerName: d.learnerName,
                organisation: "",
                completedAt: new Date().toISOString(),
                percent: null,
                cpdHours: d.doc.details.cpdHours,
                certificate:
                  d.doc.rules.certificate === "standard"
                    ? { id: "", number: "EXAMPLE", expiresAt: null, check: null }
                    : null,
                reminderDays: null,
                next: null,
                support: null,
              }}
            />
          </div>
        ),
      }}
    />
  );
}
