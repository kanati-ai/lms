import { logError } from "~/server/log";
import { questionChoices } from "~/server/questions.server";
import "~/review.css";
import { type CSSProperties, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  data,
  Form,
  Link,
  redirect,
  useLocation,
  useNavigate,
  useNavigation,
  useSearchParams,
} from "react-router";
import { useIconFor } from "~/components/brand-context";
import type { CheckQuestions } from "~/components/check-view";
import { CourseIcon } from "~/components/course-art";
import { fileUrl } from "~/components/course-view/blocks";
import { CvIcon, type CvIconName } from "~/components/course-view/icons";
import { Avatar } from "~/components/kanati";
import {
  CommentCard,
  Composer,
  type Reviewing,
  ReviewingContext,
  type StartMode,
} from "~/components/review/comments";
import { ReviewMap } from "~/components/review/course-map";
import { type Confirming, DECISION_FORM, Decision } from "~/components/review/decision";
import { RvIcon } from "~/components/review/icons";
import { dayMonth, Overview } from "~/components/review/overview";
import { ItemPage } from "~/components/review/page";
import { useReviewPanels } from "~/components/review/panels";
import { DECISION, markQuotes, type Numbered, OVERVIEW, placeKey, stepOf } from "~/components/review/places";
import { ModeSwitch, ReviewerClaude, Verdict, WholeCourse } from "~/components/review/review-stage";
import { RoleMenu } from "~/components/role-menu";
import type { PreviewAttempts, ScormContext } from "~/components/scorm-player";
import { useScreenTour } from "~/components/screen-tour";
import { ThemeSwitch } from "~/components/shell";
import { backgroundFor, backgroundProps, lookProps, shownLogo } from "~/config/course-look";
import { type Item, ownTitle } from "~/config/course-model";
import { PREVIEW_SIZES } from "~/config/course-preview";
import { minutesOf } from "~/config/course-stages";
import { courseTimeWords, itemTimes, type ViewPage, viewParts } from "~/config/course-view";
import { type MapBank, outcomeMap } from "~/config/outcome-map";
import { type Anchor, ATTACH, changedParts, placeOnPage } from "~/config/review-model";
import { REVIEW_TOUR } from "~/config/role-tours";
import type { PackageInfo, PackageVersion } from "~/config/scorm-package";
import { loadSettings } from "~/config/store.server";
import type { FrameHandle } from "~/lib/frame";
import { keepTabInside } from "~/lib/keep-focus";
import { requireCourseAccess } from "~/server/admin.server";
import { packageToken } from "~/server/content.server";
import { connectionStatus } from "~/server/course-claude.server";
import {
  detectCourseFile,
  getCourse,
  notThatKind,
  recordUpload,
  UPLOAD_KINDS,
} from "~/server/courses.server";
import { processEmailQueue } from "~/server/email-queue.server";
import { scanProblem } from "~/server/file-scan";
import { checkPool } from "~/server/questions.server";
import { readWithin } from "~/server/request-body";
import {
  decideReviewDraft,
  myReviewDrafts,
  nameOf,
  reviewerRow,
  setMyClaude,
} from "~/server/review-stage.server";
import {
  acceptSuggestion,
  addReferences,
  attachmentScanProblem,
  checkPage,
  checksThrough,
  courseAttachments,
  readAttachments,
  removeComment,
  removeReference,
} from "~/server/review-tools.server";
import {
  addComment,
  canComment,
  decide,
  listComments,
  mentionable,
  openRound,
  resolveComment,
  reviewersOf,
  roundBrief,
  roundContent,
  rounds,
} from "~/server/reviews.server";
import { packagesById } from "~/server/scorm.server";
import { REVIEW_PERMISSIONS_POLICY } from "~/server/security";
import { servicesContext } from "~/server/services";
import { quotaProblem } from "~/server/upload-quota";
import type { Route } from "./+types/course-review";

/**
 * A course under review (docs/features/course-reviews.md, "The review screen"; decision 0054). The screen draws its
 * own frame, the course view's: the list of pages on the left, the page in the middle as a learner sees it, the
 * comments on the right, and a glass bar at the top and the foot of the page. It goes in one line, Overview, the
 * pages, the decision, and the step shown is in the address (`?at=`).
 */

// The screen has no site frame: the way out is at the top of its list of pages.
export const handle: FrameHandle = {
  title: "Review",
  guides: ["ADM-RVW-EX-01", "AUT-CRS-HT-10"],
  frame: { focus: true },
};

/** The review page alone may use the microphone, from this site, for spoken comments (decision 0057). */
export function headers() {
  return { "Permissions-Policy": REVIEW_PERMISSIONS_POLICY };
}

type PolicyDocument = Document & {
  permissionsPolicy?: { allowsFeature(feature: string): boolean };
  featurePolicy?: { allowsFeature(feature: string): boolean };
};

/**
 * Arriving from another page of the site keeps that page's rules, which allow no microphone, so a spoken comment
 * would be refused. The review page is then loaded afresh, under its own rules (decision 0057). Browsers that do
 * not report the rules do not apply them to the microphone either, so they carry on as usual.
 */
export async function clientLoader({ request, serverLoader }: Route.ClientLoaderArgs) {
  const doc = document as PolicyDocument;
  const policy = doc.permissionsPolicy ?? doc.featurePolicy;
  if (policy && !policy.allowsFeature("microphone")) {
    window.location.assign(request.url);
    return new Promise<never>(() => {});
  }
  return serverLoader();
}

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `Review | ${loaderData?.course.title ?? "Course"} | Administration` }];
}

/** The day a moment falls on, counted in whole days, for "4 days left". */
const dayOf = (d: Date) => Math.floor(d.getTime() / 86_400_000);

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { user, actor } = await requireCourseAccess(services, request, params.courseId);
  const course = await getCourse(services.db, params.courseId);
  if (!course || course.isTemplate) throw data("That course could not be found.", { status: 404 });
  const custom = (await loadSettings(services.db, services.siteName)).userTypes.custom;
  const [round, allRounds, comments, people] = await Promise.all([
    openRound(services.db, course.id),
    rounds(services.db, course.id),
    listComments(services.db, course.id),
    mentionable(services.db, custom, course.id),
  ]);
  // A link from a mention email opens at its comment.
  const wanted = new URL(request.url).searchParams.get("comment");
  const focus = comments.find((c) => c.id === wanted || c.replies.some((r) => r.id === wanted))?.id ?? null;
  // The round under review (or the latest), and the one before it, to show what changed.
  const current = round ?? allRounds[0] ?? null;
  const previous = current ? allRounds.find((r) => r.number === current.number - 1) : undefined;
  const brief = current ? await roundBrief(services.db, current) : null;
  const decisions = (current ? await reviewersOf(services.db, current.id) : []).map((r) => ({
    ...r,
    note: current?.closedAt || r.id === user.id ? r.note : "",
  }));
  const doc = course.doc;
  const items = doc.modules.flatMap((m) => m.items);
  let scorm: ScormContext | null = null;
  if (services.content) {
    const rows = await packagesById(
      services.db,
      items.flatMap((it) => (it.kind === "scorm" && it.packageId ? [it.packageId] : [])),
    );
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
      courseId: course.id,
    };
  }
  const checks: CheckQuestions = {};
  for (const it of items) if (it.kind === "check") checks[it.id] = await checkPool(services.db, it);
  const me = round?.reviewers.find((r) => r.userId === user.id);
  // The pages this reviewer has ticked off in the open round: from round 2, those ticked in any round before that
  // have not changed since stay ticked (decision 0057).
  const previousDoc = previous ? roundContent(previous) : null;
  const checked = round && me ? await checksThrough(services.db, course.id, round.number, user.id) : [];
  // The reviewers' own references, with who added each and in which round: the round shown first, then those of
  // earlier rounds, which the author may still be working from.
  const { references } = await courseAttachments(services.db, course.id);
  const roundOf = new Map(allRounds.map((r) => [r.id, r.number] as const));
  // The Review stage (decision 0075): who this reviewer took over from, their own Claude for this review and what it
  // drafted (theirs alone), and whether they are the final approver.
  const [mineRow] = round && me ? await reviewerRow(services.db, round.id, user.id) : [];
  const handedFrom = mineRow?.handedFrom ? await nameOf(services.db, mineRow.handedFrom) : "";
  const drafts = me ? await myReviewDrafts(services.db, user.id, course.id) : [];
  const claudeConnected =
    me && mineRow?.claude
      ? (await connectionStatus(services.db, services.siteName, user)).state === "connected"
      : false;
  return {
    reviewerClaude: me
      ? {
          on: Boolean(mineRow?.claude),
          connected: claudeConnected,
          drafts: drafts.map((x) => ({
            ...x,
            where: (() => {
              const on = placeOnPage(x.anchor, doc);
              const step = stepOf(x.anchor);
              const title = items.find((i) => i.id === step)?.title ?? "Overview";
              return on ? `${title}: ${on[0]?.toLowerCase()}${on.slice(1)}` : title;
            })(),
          })),
        }
      : null,
    handedFrom,
    isApprover: allRounds[0]?.approverId === user.id,
    // The designer's outcome map, worked out here so a reviewer is sent the items' names and how many questions
    // there are for each outcome, never the questions themselves (decision 0094; security review M1).
    outcomeMap: outcomeMap(doc, (await questionChoices(services.db)) as MapBank[]),
    course: { id: course.id, title: course.title, state: course.state },
    checked,
    references: references
      .filter((r) => roundOf.has(r.roundId))
      .map((r) => ({
        ...r,
        by: r.ownerName || "a reviewer no longer on the site",
        round: roundOf.get(r.roundId) ?? 0,
        current: Boolean(current && r.roundId === current.id),
      }))
      .sort((a, b) => b.round - a.round),
    doc,
    previousDoc,
    round: round
      ? {
          id: round.id,
          number: round.number,
          dueAt: round.dueAt.toISOString(),
          daysLeft: dayOf(round.dueAt) - dayOf(new Date()),
          note: round.note,
          sender: brief?.sender ?? "",
          reviewers: round.reviewers.map((r) => ({ id: r.userId, name: r.name ?? "", decision: r.decision })),
        }
      : null,
    lastRound: allRounds[0] ? { number: allRounds[0].number, outcome: allRounds[0].outcome } : null,
    // Each reviewer of the round shown with their decision; their note once the round has closed (and their own).
    decisions,
    // The sources the round shown recorded when it was sent.
    built: current && brief ? { round: current.number, sources: brief.sources } : null,
    roundNumbers: allRounds.map((r) => r.number),
    comments,
    me: {
      id: user.id,
      name: user.name || user.email,
      decided: me?.decision ?? null,
      isReviewer: Boolean(me),
      canManage: user.permissions.includes("courses.manage"),
    },
    canComment: await canComment(services.db, actor, user.permissions, course.id),
    people: people.filter((p) => p.id !== user.id),
    focus,
    scorm,
    checks,
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor, user } = await requireCourseAccess(services, request, params.courseId);
  const form = await readWithin(request, ATTACH.requestBytes, (r) => r.formData());
  if (!form) return { message: "What you attached is too large: up to 25 MB in all.", error: true };
  const intent = String(form.get("intent") ?? "");
  const courseId = params.courseId;
  // Ticking a page off as checked, and going on to the next step (the page's "Checked, next").
  if (intent === "check" || intent === "uncheck") {
    const r = await checkPage(
      services.db,
      actor,
      courseId,
      String(form.get("itemId") ?? ""),
      intent === "check",
    );
    const next = String(form.get("next") ?? "");
    if (r.ok && next && /^[\w-]{1,40}$/.test(next))
      return redirect(`/admin/courses/${courseId}/review?at=${encodeURIComponent(next)}`);
    return { message: r.message, error: !r.ok };
  }
  // The reviewer's own Claude for this review, and the comments it drafted for them (decision 0075).
  if (intent === "claude") {
    const r = await setMyClaude(services.db, actor, courseId, form.get("on") === "1");
    return { message: r.message, error: !r.ok };
  }
  if (intent === "draft-keep" || intent === "draft-discard") {
    const r = await decideReviewDraft(
      services.db,
      actor,
      user.permissions,
      courseId,
      String(form.get("draftId") ?? ""),
      intent === "draft-keep",
      services.siteName,
    );
    return { message: r.message, error: !r.ok };
  }
  if (intent === "remove") {
    const r = await removeComment(
      services.db,
      services.storage,
      actor,
      courseId,
      String(form.get("commentId") ?? ""),
    );
    return { message: r.message, error: !r.ok };
  }
  if (intent === "accept") {
    const r = await acceptSuggestion(
      services.db,
      actor,
      user.permissions,
      courseId,
      String(form.get("commentId") ?? ""),
    );
    return { message: r.message, error: !r.ok };
  }
  if (intent === "reference") {
    // Which form it came from, so its message is shown beside it rather than at the top of the Overview.
    const at = form.has("link_url") ? "reference-link" : "reference-files";
    const read = await readAttachments(form);
    if (!read.ok) return { message: read.message, error: true, at };
    const infected = await attachmentScanProblem(services.fileScan, read.items);
    if (infected) return { message: infected, error: true, at };
    if (read.items.length === 0)
      return {
        message:
          at === "reference-link" ? "Type the link's web address first." : "Choose a file or picture first.",
        error: true,
        at,
      };
    const r = await addReferences(services.db, services.storage, actor, courseId, read.items);
    return { message: r.message, error: !r.ok, at };
  }
  if (intent === "reference-remove") {
    const r = await removeReference(
      services.db,
      services.storage,
      actor,
      courseId,
      String(form.get("id") ?? ""),
    );
    return { message: r.message, error: !r.ok };
  }
  if (intent === "comment") {
    let imageKey: string | undefined;
    const file = form.get("image");
    if (file instanceof File && file.size > 0) {
      if (!(await canComment(services.db, actor, user.permissions, courseId)))
        return { message: "Only this round's reviewers and the course's builders can comment.", error: true };
      if (file.size > UPLOAD_KINDS.image.max)
        return { message: `That picture is too large. Attach ${UPLOAD_KINDS.image.label}.`, error: true };
      const bytes = new Uint8Array(await file.arrayBuffer());
      const type = detectCourseFile("image", bytes);
      if (!type) return { message: notThatKind("image"), error: true };
      // Within the upload quota (ASVS 12.1.3) and scanned for viruses (ASVS 12.4.2), as every upload is.
      const over = await quotaProblem(services.db, actor.id, { bytes: file.size, files: 1 });
      if (over) return { message: over, error: true };
      const infected = await scanProblem(services.fileScan, { bytes, name: file.name });
      if (infected) return { message: infected, error: true };
      imageKey = `course/${crypto.randomUUID()}.${type.extension}`;
      await services.storage.put(imageKey, bytes, type.contentType);
      await recordUpload(
        services.db,
        actor,
        courseId,
        {
          key: imageKey,
          kind: "image",
          name: file.name.slice(0, 200) || "screenshot",
          size: file.size,
          contentType: type.contentType,
        },
        "Review comment",
      );
    }
    let anchor: unknown = null;
    try {
      anchor = JSON.parse(String(form.get("anchor") ?? "null"));
    } catch {
      anchor = null;
    }
    const read = await readAttachments(form, { describePictures: true });
    if (!read.ok) return { message: read.message, error: true };
    const infected = await attachmentScanProblem(services.fileScan, read.items);
    if (infected) return { message: infected, error: true };
    const r = await addComment(services.db, actor, user.permissions, courseId, {
      anchor,
      text: String(form.get("text") ?? ""),
      label: String(form.get("label") ?? ""),
      severity: String(form.get("severity") ?? ""),
      suggestion: form.has("suggestion") ? String(form.get("suggestion") ?? "") : null,
      attachments: read.items,
      storage: services.storage,
      imageKey,
      parentId: String(form.get("parentId") ?? "") || undefined,
      mentions: form.getAll("mention").map(String),
      custom: (await loadSettings(services.db, services.siteName)).userTypes.custom,
      site: services.siteName,
    });
    // Send any mention emails straight away rather than at the next queue run.
    if (r.ok) await processEmailQueue(services, 25).catch((e) => logError("email.queue", e));
    return { message: r.message, error: !r.ok };
  }
  if (intent === "resolve" || intent === "reopen") {
    const r = await resolveComment(
      services.db,
      actor,
      user.permissions,
      courseId,
      String(form.get("commentId") ?? ""),
      intent === "reopen",
    );
    return { message: r.message, error: !r.ok };
  }
  if (intent === "approve" || intent === "changes") {
    const r = await decide(
      services.db,
      actor,
      courseId,
      intent,
      String(form.get("note") ?? ""),
      services.siteName,
    );
    // The email to the round's sender (this reviewer's verdict, or the round's outcome) goes straight away.
    if (r.ok) await processEmailQueue(services, 25).catch((e) => logError("email.queue", e));
    return { message: r.message, error: !r.ok };
  }
  return { message: "That is not recognised.", error: true };
}

export type ReviewData = Route.ComponentProps["loaderData"];

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** The whole course on one page (decision 0075), beside the Overview in the address. */
const WHOLE = "course";

/** The icon for each kind of page, as in a course's Contents. */
const KIND_ICON: Record<Item["kind"], CvIconName> = {
  page: "page",
  video: "video",
  document: "doc",
  scorm: "pack",
  check: "practice",
  exam: "test",
  scenario: "branch",
  example: "practice",
  slides: "doc",
  audio: "sound",
  evidence: "photo",
  live: "date",
  form: "page",
};
/** Each kind of page in a word, for a screen reader. */
const KIND_WORD: Record<Item["kind"], string> = {
  page: "Page",
  video: "Video",
  document: "Document",
  scorm: "Course package",
  check: "Knowledge check",
  exam: "Exam",
  scenario: "Scenario",
  example: "Worked example",
  slides: "Slides",
  audio: "Audio",
  evidence: "Evidence task",
  live: "Live session",
  form: "Feedback form",
};

const shown = (el: HTMLElement | null | undefined) => Boolean(el && el.getClientRects().length > 0);
/** The button for a panel that is on screen now: the one in the top bar, or on a phone the one in the bottom bar. */
const buttonFor = (frame: HTMLElement | null, panel: string) =>
  [...(frame?.querySelectorAll<HTMLElement>(`button[aria-controls="${panel}"]`) ?? [])].find(shown);

/** The count of open comments on a step: highlighter yellow, with its meaning in words. */
function OpenCount({ n }: { n: number }) {
  if (n === 0) return null;
  return (
    <span className="rv-cn tabular-nums" data-open-comments={n}>
      {n}
      <span className="sr-only"> open {n === 1 ? "comment" : "comments"}</span>
    </span>
  );
}

export default function CourseReview({ loaderData, actionData }: Route.ComponentProps) {
  const d = loaderData;
  const { course, doc, previousDoc, round, me } = d;
  const parts = useMemo(() => viewParts(doc), [doc]);
  const pages = useMemo(() => parts.flatMap((p) => p.pages), [parts]);
  const lessons = parts.filter((p) => !p.test).length;
  // Every comment has a number, given in the order comments were made on the course and kept for good.
  const comments: Numbered[] = d.comments;
  const open = comments.filter((c) => !c.resolved);
  // A comment of mine the designer has asked about stays in my list until I answer, even once the designer's change
  // has marked it done, so their question can always be answered.
  const asksMe = (c: Numbered) => c.authorId === me.id && (c.replies.at(-1)?.authorId ?? me.id) !== me.id;
  const listedOpen = comments.filter((c) => !c.resolved || asksMe(c));
  const openAt = useMemo(() => {
    const at = new Map<string, Numbered[]>();
    for (const c of comments.filter((x) => !x.resolved)) {
      const key = placeKey(c.anchor);
      at.set(key, [...(at.get(key) ?? []), c]);
    }
    return at;
  }, [comments]);
  const openOn = (step: string) => open.filter((c) => stepOf(c.anchor) === step).length;

  // What changed since the round before, from the second round.
  const changes = useMemo(() => changedParts(previousDoc, doc), [previousDoc, doc]);
  const since = previousDoc ? (round?.number ?? d.lastRound?.number ?? 1) - 1 : null;
  const pageChanged = (it: Item) =>
    since !== null &&
    (changes.ids.has(it.id) || (it.kind === "page" && it.blocks.some((b) => changes.ids.has(b.id))));
  const [only, setOnly] = useState(false);
  const listed = (pg: ViewPage) => !only || pageChanged(pg.item);

  // The step shown, from the address: the Overview, a page or the decision.
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const focused = comments.find((c) => c.id === d.focus);
  const at = params.get("at") ?? (focused ? stepOf(focused.anchor) : OVERVIEW);
  const index = pages.findIndex((p) => p.item.id === at);
  const page = pages[index];
  const here = page ? page.item.id : at === DECISION ? DECISION : at === WHOLE ? WHOLE : OVERVIEW;
  /** The address of a step, keeping the rest of the address. */
  const to = (key: string) => {
    const p = new URLSearchParams(location.search);
    p.set("at", key);
    p.delete("comment");
    return { pathname: location.pathname, search: `?${p.toString()}` };
  };
  // The line of travel follows the list as it is shown: with "Only what changed" on, the pages that changed. The
  // whole course on one page sits beside the Overview, before the first page (decision 0075).
  const place = page ? index : here === OVERVIEW || here === WHOLE ? -1 : pages.length;
  const nextKey = pages.slice(place + 1).find(listed)?.item.id ?? DECISION;
  const prevKey = pages.slice(0, Math.max(0, place)).reverse().find(listed)?.item.id ?? OVERVIEW;
  const decisionName = round && me.isReviewer ? "Your decision" : "The decision";
  const nameOf = (key: string) =>
    key === OVERVIEW
      ? "Overview"
      : key === WHOLE
        ? "The whole course"
        : key === DECISION
          ? decisionName
          : (pages.find((p) => p.item.id === key)?.item.title ?? "Overview");
  const firstPage = pages.find(listed)?.item.id ?? pages[0]?.item.id ?? null;
  const modeSwitch = (
    <ModeSwitch
      here={here === WHOLE ? "course" : page ? "learner" : null}
      course={to(WHOLE)}
      learner={page ? to(page.item.id) : firstPage ? to(firstPage) : null}
    />
  );
  const deciding = Boolean(round && me.isReviewer && !me.decided);
  // Pages ticked off as checked: a reviewer who has not decided ticks each one with "Checked, next".
  const checked = useMemo(() => new Set(d.checked), [d.checked]);
  const ticking = deciding;
  const checkedCount = pages.filter((p) => checked.has(p.item.id)).length;
  const mine = open
    .filter((c) => c.authorId === me.id)
    .sort((a, b) => {
      const order = (c: Numbered) => pages.findIndex((p) => p.item.id === stepOf(c.anchor));
      return order(a) - order(b) || a.n - b.n;
    });
  const mustFix = mine.filter((c) => c.severity === "must").length;

  // The panels: the list of pages and the comments.
  const panels = useReviewPanels();
  const { over, show: showPanel } = panels;
  const frame = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const side = useRef<HTMLDivElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLElement>(null);
  const listOpener = useRef<HTMLElement | null>(null);
  const focusList = useRef(false);
  const focusSide = useRef(false);
  const listOpen = panels.list === "open";
  const sideOpen = panels.comments === "open";
  const closeList = useCallback(
    (focusBack = true) => {
      showPanel("list", false);
      if (!focusBack) return;
      // Once the page is no longer under the panel (and so can take focus again), focus goes back to the button.
      requestAnimationFrame(() =>
        (shown(listOpener.current) ? listOpener.current : buttonFor(frame.current, "review-pages"))?.focus({
          preventScroll: true,
        }),
      );
    },
    [showPanel],
  );
  const toggleList = (opener: HTMLElement | null) => {
    if (listOpen) return closeList();
    listOpener.current = opener;
    focusList.current = true;
    showPanel("list", true);
  };
  const closeSide = useCallback(
    (focusBack = true) => {
      showPanel("comments", false);
      if (focusBack) buttonFor(frame.current, "review-comments")?.focus({ preventScroll: true });
    },
    [showPanel],
  );
  // Opened with its button, focus moves into a panel: in the list, to the place you are.
  useEffect(() => {
    if (panels.list !== "open" || !focusList.current) return;
    focusList.current = false;
    const rows = list.current?.querySelector<HTMLElement>("[data-contents]");
    const row =
      list.current?.querySelector<HTMLElement>('[aria-current="step"]') ??
      list.current?.querySelector<HTMLElement>("a[href]");
    if (rows && row) rows.scrollTop = Math.max(0, row.offsetTop - rows.clientHeight / 2);
    row?.focus({ preventScroll: true });
  }, [panels.list]);
  useEffect(() => {
    if (panels.comments !== "open" || !focusSide.current) return;
    focusSide.current = false;
    side.current?.focus({ preventScroll: true });
  }, [panels.comments]);
  // Escape closes a panel lying over the page from anywhere, and the list beside the page while focus is in it.
  useEffect(() => {
    if (!listOpen && !sideOpen) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (sideOpen && over) {
        e.preventDefault();
        closeSide();
      } else if (listOpen && (over || list.current?.contains(document.activeElement))) {
        e.preventDefault();
        closeList();
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [listOpen, sideOpen, over, closeList, closeSide]);

  // Moving to another step starts at its top, with focus on it, as a new page would.
  const shownStep = useRef(here);
  const [reported, setReported] = useState("");
  useEffect(() => {
    if (shownStep.current === here) return;
    shownStep.current = here;
    setReported("");
    setMarking(null);
    pane.current?.scrollTo({ top: 0 });
    card.current?.focus({ preventScroll: true });
  }, [here]);

  // Writing a comment, and finding one: from its pin to its card, and from its card to its place.
  const [composer, setComposer] = useState<{ anchor: Anchor; mode: StartMode } | null>(null);
  const composerOpener = useRef<HTMLElement | null>(null);
  // Marking an area of a picture: which picture, and the button that started it (focus goes back to it).
  const [marking, setMarking] = useState<{ place: string; anchor: Anchor; opener: HTMLElement } | null>(null);
  const cards = useRef<HTMLDivElement>(null);
  // View as a computer, a tablet or a phone: the page is drawn at the width the designer's preview uses for each,
  // in the course's own look, so reviewer, designer and learner see the same page (decision 0094).
  const [viewAs, setViewAs] = useState<"computer" | "tablet" | "phone">("computer");
  const [view, setView] = useState<"here" | "all" | "claude">(
    params.get("panel") === "claude" && d.reviewerClaude
      ? "claude"
      : // From the designer's questions, sent before they named a comment: every comment waiting, listed.
        params.get("comments") === "all"
        ? "all"
        : // Someone who is not reviewing this round (the designer) sees everyone's comments; a reviewer, their own.
          me.isReviewer && round
          ? "here"
          : "all",
  );
  const [said, setSaid] = useState("");
  // "Comment added." belongs to the page it was said on: going to another page clears it.
  const saidOn = useRef(here);
  useEffect(() => {
    if (saidOn.current === here) return;
    saidOn.current = here;
    setSaid("");
  }, [here]);
  const [wanted, setWanted] = useState<string | null>(d.focus);
  const [found, setFound] = useState<{ step: string; place: string; id: string; time?: number } | null>(null);
  const [start, setStart] = useState<{ itemId: string; location: string; n: number }>({
    itemId: "",
    location: "",
    n: 0,
  });
  const memory = useRef<PreviewAttempts>(new Map());
  const reviewing: Reviewing = {
    courseId: course.id,
    canComment: d.canComment,
    courseState: course.state,
    roundId: round?.id ?? null,
    open: openAt,
    start: (anchor, opener, mode = {}) => {
      composerOpener.current = opener;
      setSaid("");
      setMarking(null);
      setView((v) => (v === "claude" ? "here" : v));
      setComposer({ anchor, mode });
      showPanel("comments", true);
    },
    mark: (place, anchor, opener) => {
      setComposer(null);
      setMarking({ place, anchor, opener });
      // Over the page the comments panel would cover the picture, so it folds while the box is drawn.
      if (over) showPanel("comments", false);
    },
    show: (id) => {
      setView("here");
      setWanted(id);
      showPanel("comments", true);
    },
  };
  // A link from a mention email opens the comments, at its comment.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, as the page opens.
  useEffect(() => {
    if (d.focus || view !== "here") showPanel("comments", true);
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: looks again whenever the cards may have been drawn.
  useEffect(() => {
    if (!wanted || !sideOpen) return;
    const el = document.getElementById(`comment-${wanted}`);
    if (!el) return;
    el.scrollIntoView({ block: "nearest" });
    el.focus({ preventScroll: true });
    setWanted(null);
  }, [wanted, sideOpen, view, here, comments]);
  const find = (c: Numbered) => {
    const step = stepOf(c.anchor);
    const target = step === OVERVIEW || pages.some((p) => p.item.id === step) ? step : OVERVIEW;
    if (target !== here) navigate(to(target), { preventScrollReset: true });
    if (c.anchor.kind === "screen") {
      const { itemId, location: bookmark } = c.anchor;
      setStart((s) => ({ itemId, location: bookmark, n: s.n + 1 }));
    }
    setFound({
      step: target,
      place: placeKey(c.anchor),
      id: c.id,
      time: c.anchor.kind === "item" ? c.anchor.time : undefined,
    });
    if (over) closeSide(false);
  };
  useEffect(() => {
    if (!found || found.step !== here) return;
    const el = [...(pane.current?.querySelectorAll<HTMLElement>("[data-place]") ?? [])].find(
      (x) => x.dataset.place === found.place,
    );
    setFound(null);
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    // The place shows itself for a moment, and takes focus so the keyboard carries on from it.
    el.classList.remove("rv-flash");
    void el.offsetWidth;
    el.classList.add("rv-flash");
    // A comment at a moment of a video takes the video to that moment.
    const v =
      found.time !== undefined
        ? (el.querySelector("video") ??
          (el.matches(".rv-under") ? pane.current?.querySelector("video") : null))
        : null;
    if (v && found.time !== undefined) v.currentTime = found.time;
    (
      el.querySelector<HTMLElement>(`[data-pin="${found.id}"]`) ??
      el.querySelector<HTMLElement>("[data-pin], .rv-cb") ??
      card.current
    )?.focus({ preventScroll: true });
  }, [found, here]);
  // The words open comments quote are marked on the page.
  // biome-ignore lint/correctness/useExhaustiveDependencies: marked again when the page or its comments change.
  useEffect(() => {
    if (!pane.current) return;
    return markQuotes(
      pane.current,
      open.flatMap((c) =>
        c.anchor.kind === "item" && c.anchor.quote && stepOf(c.anchor) === here
          ? [{ place: placeKey(c.anchor), quote: c.anchor.quote }]
          : [],
      ),
    );
  }, [here, comments]);

  // The course's own colour, for small marks only, as in a course.
  const iconOf = useIconFor();
  const courseColour = iconOf(doc.details.icon, course.id).from;
  const tour = useScreenTour(REVIEW_TOUR, { reviewer: me.isReviewer });
  // A page of the course is drawn as learners see it: in the course's scheme, with its logo and its background.
  const asLearner = Boolean(page);
  const look = lookProps(doc.theme);
  const logo = shownLogo(doc.theme);
  const ground = backgroundProps(
    backgroundFor(doc.theme, page ? { moduleId: page.module.id, itemId: page.item.id } : null),
  );
  const busy = useNavigation().state !== "idle";

  // Deciding takes two presses: Approve or Ask for changes leads to a step that says what will happen and shows
  // the note, and only confirming there decides. Going back returns focus to the button that was pressed.
  const [confirming, setConfirming] = useState<Confirming | null>(null);
  const pressed = useRef<Confirming["intent"] | null>(null);
  const askToConfirm = (intent: Confirming["intent"]) => {
    const note = (document.getElementById("decision-note") as HTMLTextAreaElement | null)?.value.trim() ?? "";
    setConfirming({ intent, note });
    pane.current?.scrollTo({ top: 0 });
  };
  const goBack = () => {
    pressed.current = confirming?.intent ?? null;
    setConfirming(null);
  };
  useEffect(() => {
    if (confirming || !pressed.current) return;
    const button = frame.current?.querySelector<HTMLElement>(`button[data-decide="${pressed.current}"]`);
    pressed.current = null;
    button?.focus({ preventScroll: true });
  }, [confirming]);
  // Leaving the decision, or having decided, ends the confirm step.
  useEffect(() => {
    if (confirming && (here !== DECISION || !deciding)) setConfirming(null);
  }, [confirming, here, deciding]);

  /** The list's button in the bottom bar, shown on a phone. */
  const listButton = (words: string, name = words) => (
    <button
      type="button"
      className="k-btn k-btn-alt cv-fm"
      aria-label={name ? `Items, ${name}` : "Items"}
      aria-expanded={listOpen}
      aria-controls="review-pages"
      onClick={(e) => toggleList(e.currentTarget)}
    >
      <CvIcon name="toc" size={16} />
      {words && <span className="tabular-nums">{words}</span>}
    </button>
  );
  const back = (
    <Link to={to(prevKey)} className="k-btn k-btn-alt cv-bk" aria-label={`Back: ${nameOf(prevKey)}`}>
      <CvIcon name="back" size={16} />
      <span className="cv-lbl">Back</span>
    </Link>
  );
  const bar = (children: ReactNode, two = false) => (
    <>
      <div className="cv-gap" aria-hidden="true" />
      <nav className={`cv-nav${two ? " rv-two" : ""}`} aria-label="Steps of the review">
        {children}
      </nav>
    </>
  );

  let title = "Overview";
  let sub = round ? `Round ${round.number} of review` : "Not in review";
  let body: ReactNode;
  let nav: ReactNode;
  if (page) {
    const it = page.item;
    const n = openOn(it.id);
    title = it.title;
    sub = page.test ? "Exam" : `Module ${page.part} of ${lessons} · page ${page.n} of ${page.of}`;
    body = (
      <ItemPage
        page={page}
        scorm={d.scorm}
        checks={d.checks}
        memory={memory.current}
        location={reported}
        onLocation={setReported}
        start={start.n && start.itemId === it.id ? start : undefined}
        changed={changes.ids}
        since={since}
        marking={
          marking
            ? {
                place: marking.place,
                onMarked: (area) => {
                  const m = marking;
                  setMarking(null);
                  if (m.anchor.kind === "item") reviewing.start({ ...m.anchor, quote: "", area }, m.opener);
                },
                onStop: () => {
                  const m = marking;
                  setMarking(null);
                  m.opener.focus({ preventScroll: true });
                },
              }
            : null
        }
      />
    );
    nav = bar(
      <>
        {back}
        <p className="cv-pos" data-page-position="">
          {page.test ? "Exam" : `Page ${page.n} of ${page.of} in this module`}
          {n ? ` · ${plural(n, "open comment")}` : ""}
          {ticking && checked.has(it.id) ? " · checked" : ""}
        </p>
        {page.test ? listButton("Items", "") : listButton(`${page.n} of ${page.of}`)}
        {ticking && !checked.has(it.id) ? (
          // The one main button for a reviewer: tick the page off as checked, and go on.
          <Form method="post" className="rv-chkf" preventScrollReset>
            <input type="hidden" name="intent" value="check" />
            <input type="hidden" name="itemId" value={it.id} />
            <input type="hidden" name="next" value={nextKey} />
            <button
              type="submit"
              className="k-btn k-btn-pri"
              aria-label={`Checked, next: ${nameOf(nextKey)}`}
              data-checked-next=""
              disabled={busy}
            >
              Checked, next
              <CvIcon name="next" size={16} />
            </button>
          </Form>
        ) : (
          <Link to={to(nextKey)} className="k-btn k-btn-pri" aria-label={`Next: ${nameOf(nextKey)}`}>
            Next
            <CvIcon name="next" size={16} />
          </Link>
        )}
      </>,
    );
  } else if (here === DECISION) {
    title = decisionName;
    sub = round ? `Round ${round.number} of review` : "Not in review";
    body = (
      <Decision
        data={d}
        mine={mine}
        openComments={open.length}
        where={(c) => {
          // The page, and the block on it, so each comment says where it is.
          const on = placeOnPage(c.anchor, doc);
          return on
            ? `${nameOf(stepOf(c.anchor))}: ${on[0]?.toLowerCase()}${on.slice(1)}`
            : nameOf(stepOf(c.anchor));
        }}
        onFind={find}
        confirming={deciding ? confirming : null}
        onCancel={goBack}
        checks={{
          done: checkedCount,
          total: pages.length,
          left: pages
            .filter((p) => !checked.has(p.item.id) && (since === null || pageChanged(p.item)))
            .map((p) => ({ id: p.item.id, title: p.item.title })),
          changedOnly: since !== null,
        }}
        to={(key) => to(key)}
      />
    );
    // While the reviewer has a must-fix comment of their own open, asking for changes is the main button.
    const [first, second] = (
      mustFix > 0
        ? [
            ["approve", "Approve"],
            ["changes", "Ask for changes"],
          ]
        : [
            ["changes", "Ask for changes"],
            ["approve", "Approve"],
          ]
    ) as [Confirming["intent"], string][];
    nav =
      deciding && confirming
        ? bar(
            <>
              <button
                type="button"
                className="k-btn k-btn-alt cv-bk"
                aria-label="Go back: nothing is decided"
                onClick={goBack}
              >
                <CvIcon name="back" size={16} />
                <span className="cv-lbl">Go back</span>
              </button>
              <p className="cv-pos">Nothing is decided yet</p>
              {/* A part of the bar of its own (the key): were the button that was pressed kept and turned into
                  this one, the press that asked to confirm would also send the form, and decide. */}
              <span className="rv-end" key="confirm">
                <button
                  key={`confirm-${confirming.intent}`}
                  type="submit"
                  form={DECISION_FORM}
                  name="intent"
                  value={confirming.intent}
                  className="k-btn k-btn-pri"
                  disabled={busy}
                >
                  {confirming.intent === "approve" ? "Confirm approval" : "Confirm: ask for changes"}
                </button>
              </span>
            </>,
            true,
          )
        : deciding
          ? bar(
              <>
                {back}
                <p className="cv-pos">
                  {mustFix
                    ? `${plural(mustFix, "must-fix comment")} of yours open`
                    : mine.length
                      ? `${plural(mine.length, "open comment")} of yours, none must fix`
                      : "No open comments of yours"}
                </p>
                <span className="rv-end" key="choose">
                  {first && (
                    <button
                      key={first[0]}
                      type="button"
                      data-decide={first[0]}
                      className="k-btn k-btn-alt"
                      onClick={() => askToConfirm(first[0])}
                    >
                      {first[1]}
                    </button>
                  )}
                  {second && (
                    <button
                      key={second[0]}
                      type="button"
                      data-decide={second[0]}
                      className="k-btn k-btn-pri"
                      onClick={() => askToConfirm(second[0])}
                    >
                      {second[1]}
                    </button>
                  )}
                </span>
              </>,
              true,
            )
          : bar(
              <>
                {back}
                <p className="cv-pos">{sub}</p>
                {listButton("Items", "")}
                <Link to="/admin/reviews" className="k-btn k-btn-alt">
                  Back to Reviews
                </Link>
              </>,
            );
  } else if (here === WHOLE) {
    title = "The whole course";
    body = (
      <WholeCourse
        doc={doc}
        parts={parts}
        openOn={openOn}
        to={to}
        mode={<div className="rs-pagemode">{modeSwitch}</div>}
        intro={
          d.handedFrom ? (
            <p className="rv-hint" data-handed-from="">
              You take over from {d.handedFrom}: their comments so far are with the course, yours to pick up.
            </p>
          ) : null
        }
      />
    );
    nav = bar(
      <>
        <Link to={to(OVERVIEW)} className="k-btn k-btn-alt cv-bk" aria-label="Back: Overview">
          <CvIcon name="back" size={16} />
          <span className="cv-lbl">Back</span>
        </Link>
        <p className="cv-pos">{round ? `Round ${round.number} · the whole course` : "The whole course"}</p>
        {listButton("Items", "")}
        <Link
          to={to(nextKey)}
          className="k-btn k-btn-pri"
          aria-label={`Preview as a learner: ${nameOf(nextKey)}`}
        >
          Preview as a learner
          <CvIcon name="next" size={16} />
        </Link>
      </>,
    );
  } else {
    body = (
      <Overview
        data={d}
        since={since}
        changed={since === null ? { details: false, rules: false } : changes}
        changedPages={since === null ? null : pages.filter((p) => pageChanged(p.item)).length}
        changedMinutes={
          since === null ? null : minutesOf(pages.filter((p) => pageChanged(p.item)).map((p) => p.item))
        }
        earlier={(() => {
          // A reviewer's own comments from the rounds before, and how many of them have been resolved.
          const theirs = comments.filter(
            (c) => c.authorId === me.id && round && c.round !== null && c.round < round.number,
          );
          return me.isReviewer && theirs.length
            ? { total: theirs.length, resolved: theirs.filter((c) => c.resolved).length }
            : null;
        })()}
        openComments={open.length}
        map={
          <ReviewMap
            parts={parts}
            time={courseTimeWords(doc)}
            times={itemTimes(doc)}
            since={since}
            changed={(id) => {
              const pg = pages.find((p) => p.item.id === id);
              return Boolean(pg && pageChanged(pg.item));
            }}
            commented={(id) => open.filter((c) => stepOf(c.anchor) === id).length}
            onOpen={(id) => navigate(to(id))}
          />
        }
      />
    );
    nav = bar(
      <>
        <span className="cv-spacer" />
        <p className="cv-pos">
          {round ? `Round ${round.number} · review by ${dayMonth(round.dueAt)}` : "Not in review"}
        </p>
        {listButton("Items", "")}
        <Link to={to(nextKey)} className="k-btn k-btn-pri">
          {only && nextKey !== DECISION
            ? "Start with what changed"
            : me.isReviewer
              ? "Start reviewing"
              : "Go through the course"}
          <CvIcon name="next" size={16} />
        </Link>
      </>,
    );
  }

  // Mine, Everyone's or Claude (agreed design): Mine lists the reviewer's own comments, wherever they are, and
  // Everyone's every comment still open, so a reviewer can agree with one rather than repeat it.
  // On a page, a comment of mine there stays listed once it is done, so its thread can still be read and answered.
  const myComments = comments.filter(
    (c) => c.authorId === me.id && (!c.resolved || asksMe(c) || stepOf(c.anchor) === here),
  );
  const all = here === DECISION || view === "all";
  // On a page, a comment there stays listed once it is done (accepted, answered), so what became of it can be read.
  const everyone = comments.filter((c) => !c.resolved || asksMe(c) || (page && stepOf(c.anchor) === here));
  const inPanel = all ? everyone : myComments;
  const hereOpen = here === DECISION ? open.length : openOn(here);
  /** A row of the list: a step of the line of travel. */
  const row = (key: string, icon: ReactNode, label: ReactNode, extra?: ReactNode, tour?: string) => (
    <Link
      to={to(key)}
      className={`cv-ti rv-ti${key === here ? " h" : ""}`}
      aria-current={key === here ? "step" : undefined}
      // Beside the page the list stays open; lying over it, choosing a step closes it.
      onClick={() => (over ? closeList(false) : undefined)}
      data-review-step={key}
      data-tour={tour}
    >
      {icon}
      <span className="cv-tt">{label}</span>
      {extra}
    </Link>
  );

  return (
    <ReviewingContext.Provider value={reviewing}>
      {tour.node}
      {/* The same bar as the designer's screens, across the whole width, with the panels beneath it (decision 0094):
          the way out and the course on the left, the role menu and help on the right. */}
      <header className="rv-top" id="review-top" data-review-top="">
        <div className="rv-tcrs">
          <Link
            to="/admin/reviews"
            className="cv-ib"
            aria-label="Leave the review: back to Reviews"
            title="Back to Reviews"
          >
            <CvIcon name="back" size={20} />
          </Link>
          <span aria-hidden="true" className="rv-tmark">
            <CourseIcon icon={doc.details.icon} courseId={course.id} size={24} />
          </span>
          <div className="rv-tname">
            <p className="rv-ttitle" data-course-name="" data-shortened="" title={course.title}>
              {course.title}
            </p>
            <p className="rv-tsub" data-review-round="" data-shortened="">
              {round && round.daysLeft < 0 ? (
                <b className="rv-late" data-overdue="">
                  Round {round.number} · overdue, was due {dayMonth(round.dueAt)}
                </b>
              ) : round ? (
                `Round ${round.number} · review by ${dayMonth(round.dueAt)}`
              ) : d.lastRound ? (
                `Not in review · last round ${d.lastRound.number}`
              ) : (
                "Not in review"
              )}
            </p>
          </div>
        </div>
        {/* In the middle, as the designer's stages are: the two ways to review, and the screen to view a page on. */}
        <div className="rv-sbar" data-review-sbar="">
          <span className="rv-sg">
            <span className="rv-sl" id="rv-how">
              Review
            </span>
            {/* biome-ignore lint/a11y/useSemanticElements: two links that choose how to go through the course. */}
            <span className="k-seg" role="group" aria-labelledby="rv-how">
              <Link to={to(WHOLE)} aria-current={here === WHOLE ? "page" : undefined}>
                The whole course
              </Link>
              <Link to={to(pages.find(listed)?.item.id ?? OVERVIEW)} aria-current={page ? "page" : undefined}>
                Preview as a learner
              </Link>
            </span>
          </span>
          <span className="rv-sg">
            <span className="rv-sl" id="rv-viewas">
              View as
            </span>
            {/* biome-ignore lint/a11y/useSemanticElements: two buttons that choose the screen size, not a form. */}
            <span className="k-seg" role="group" aria-labelledby="rv-viewas">
              <button
                type="button"
                aria-pressed={viewAs === "computer"}
                onClick={() => setViewAs("computer")}
              >
                Computer
              </button>
              <button type="button" aria-pressed={viewAs === "tablet"} onClick={() => setViewAs("tablet")}>
                Tablet
              </button>
              <button type="button" aria-pressed={viewAs === "phone"} onClick={() => setViewAs("phone")}>
                Phone
              </button>
            </span>
          </span>
        </div>
        <div className="rv-ttools">
          {/* Someone who designs and reviews this course, or signs it off, switches between their roles here. */}
          <RoleMenu
            courseId={course.id}
            current="reviewer"
            roles={[
              "reviewer",
              ...(me.canManage ? (["designer"] as const) : []),
              ...(d.isApprover ? (["approver"] as const) : []),
            ]}
          />
          {/* Help with reviewing is a tour of this screen (decision 0095): where to press and what happens. The
              reviewer's guide is linked at the foot of the list. */}
          <button
            type="button"
            className="cv-ib rv-thelp"
            id="review-help"
            aria-label="Help with reviewing: take the tour"
            title="Help with reviewing: take the tour"
            hidden={!tour.available}
            onClick={(e) => tour.start(e.currentTarget)}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <circle cx="8" cy="8" r="6.25" stroke="currentColor" strokeWidth="1.5" />
              <path
                d="M6.4 6.3a1.7 1.7 0 1 1 2.5 1.5c-.6.3-.9.7-.9 1.3"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
              <circle cx="8" cy="11.3" r=".85" fill="currentColor" />
            </svg>
          </button>
        </div>
      </header>
      <div
        ref={frame}
        className="cv-frame rv-frame"
        id="review-frame"
        data-contents={panels.list}
        data-help={panels.comments}
        // The decision's two buttons take the bottom bar, so on a phone the list's button is in the top bar.
        data-deciding={here === DECISION && deciding ? "" : undefined}
        style={
          /^#[0-9a-f]{6}$/i.test(courseColour)
            ? ({ "--cv-course": courseColour } as CSSProperties)
            : undefined
        }
      >
        {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: a navigation landmark beside the page, a dialog (which takes aria-modal) when it lies over it. */}
        {/* biome-ignore lint/a11y/noStaticElementInteractions: as a dialog it keeps Tab inside itself. */}
        <div
          ref={list}
          className="cv-toc"
          id="review-pages"
          role={over ? "dialog" : "navigation"}
          aria-modal={over ? "true" : undefined}
          aria-label="What to review"
          tabIndex={-1}
          onKeyDown={(e) => {
            if (over) keepTabInside(e, list.current);
          }}
        >
          <div className="cv-toc-in">
            <div className="cv-thead">
              <span className="rv-lhead">Review</span>
              <button
                type="button"
                className="cv-ib cv-tclose"
                aria-label="Close the list of items"
                onClick={() => closeList()}
              >
                <CvIcon name="x" size={16} />
              </button>
            </div>
            <div className="cv-cinfo">
              {ticking && (
                <div className="rv-prog" data-checked-count={checkedCount}>
                  <span className="rv-bar" aria-hidden="true">
                    <i style={{ width: `${pages.length ? (checkedCount / pages.length) * 100 : 0}%` }} />
                  </span>
                  <small>
                    {checkedCount} of {pages.length} checked
                  </small>
                </div>
              )}
              {d.handedFrom && (
                <p className="cv-csum" data-handed-from-short="">
                  Taken over from {d.handedFrom}
                </p>
              )}
            </div>
            {/* The left column of the agreed design: the designer's note for the round, then what changed since the
                round before, then the course's items. */}
            {round?.note && (
              <section className="rv-lsec" aria-labelledby="rv-brief-h" data-designer-brief="">
                <h2 className="rv-lh" id="rv-brief-h">
                  Note from the designer
                </h2>
                <p>{round.note}</p>
                {round.sender && <small className="rv-lfrom">From {round.sender}</small>}
              </section>
            )}
            {since !== null && (
              <section className="rv-lsec" aria-labelledby="rv-changed-h" data-what-changed="">
                <h2 className="rv-lh" id="rv-changed-h">
                  What changed since round {since}
                </h2>
                {pages.some((p) => pageChanged(p.item)) ? (
                  <ul className="rv-lchg">
                    {pages
                      .filter((p) => pageChanged(p.item))
                      .map((p) => (
                        <li key={p.item.id}>
                          <Link to={to(p.item.id)}>
                            <b>{p.item.title}</b>
                            <small>{p.test ? "Exam" : `Module ${p.part}`}</small>
                          </Link>
                        </li>
                      ))}
                  </ul>
                ) : (
                  <p>No items changed.</p>
                )}
              </section>
            )}
            <h2 className="rv-lh rv-lpages">Items</h2>
            <div className="cv-tlist" data-contents="">
              {row(OVERVIEW, <RvIcon name="over" />, "Overview", <OpenCount n={openOn(OVERVIEW)} />)}
              {row(WHOLE, <CvIcon name="toc" size={20} />, "The whole course")}
              {parts.map((p) => {
                const rows = p.pages.filter(listed);
                if (rows.length === 0) return null;
                return (
                  <section key={p.module.id} className="cv-tp" aria-labelledby={`review-part-${p.module.id}`}>
                    <h2 className="cv-th" id={`review-part-${p.module.id}`}>
                      {p.test ? (
                        <span>
                          <b>Exam</b>
                        </span>
                      ) : (
                        <span>
                          Module {p.number}
                          {ownTitle(p.module.title) && (
                            <>
                              <span className="sr-only"> · </span>
                              <b>{ownTitle(p.module.title)}</b>
                            </>
                          )}
                        </span>
                      )}
                    </h2>
                    <ol>
                      {rows.map((pg) => (
                        <li key={pg.item.id}>
                          {row(
                            pg.item.id,
                            <CvIcon name={KIND_ICON[pg.item.kind]} size={20} />,
                            <>
                              {pg.item.id === here && <span className="sr-only">You are here: </span>}
                              {pg.item.title}
                              <span className="sr-only"> ({KIND_WORD[pg.item.kind]})</span>
                            </>,
                            <span className="rv-te">
                              {pageChanged(pg.item) && <span className="rv-chw">Changed</span>}
                              <OpenCount n={openOn(pg.item.id)} />
                              {ticking && checked.has(pg.item.id) && (
                                <span className="rv-tk" data-checked="">
                                  <RvIcon name="tick" size={16} />
                                  <span className="sr-only"> (checked)</span>
                                </span>
                              )}
                            </span>,
                          )}
                        </li>
                      ))}
                    </ol>
                  </section>
                );
              })}
              <h2 className="cv-th rv-last">
                <span>
                  <b>When you have finished</b>
                </span>
              </h2>
              {row(
                DECISION,
                <RvIcon name="flag" />,
                decisionName,
                undefined,
                deciding ? "review-decide" : undefined,
              )}
              {/* Each round's report, in the list where it is always in view (decision 0094): the round's comments
                  collated by where they were made. The Overview lists them too, at its foot. */}
              {d.roundNumbers.length > 0 && (
                <>
                  <h2 className="cv-th rv-last">
                    <span>
                      <b>Reports</b>
                    </span>
                  </h2>
                  {d.roundNumbers.map((n) => (
                    <Link
                      key={n}
                      to={`/admin/courses/${course.id}/review/report?round=${n}`}
                      className="cv-ti rv-ti"
                      data-round-report={n}
                    >
                      <CvIcon name={KIND_ICON.page} size={20} />
                      <span className="cv-tt">Round {n} report</span>
                    </Link>
                  ))}
                </>
              )}
            </div>
            <div className="cv-tfoot rv-tfoot">
              {since !== null && (
                <label className="rv-sw">
                  <span>
                    Only what changed<span className="sr-only"> since round {since}</span>
                  </span>
                  <input
                    type="checkbox"
                    role="switch"
                    aria-checked={only}
                    className="k-switch"
                    checked={only}
                    onChange={(e) => setOnly(e.target.checked)}
                  />
                </label>
              )}
              <ThemeSwitch words />
              {/* This is the reviewer's screen, so its guide is the reviewer's, whoever opens it. */}
              <Link className="cv-leave" to="/guides/REV-REV-HT-01" id="review-guide">
                Reviewing guide
              </Link>
              <div className="rv-who">
                <Avatar name={me.name} size={28} />
                <div className="min-w-0">
                  <b>{me.name}</b>
                  <small>
                    {round && me.isReviewer
                      ? `Reviewer in round ${round.number}`
                      : me.canManage
                        ? "Course builder"
                        : "Reviewer"}
                  </small>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="cv-main" id="cv-main" ref={pane}>
          <header className="cv-bar" id="review-bar">
            <button
              type="button"
              className="cv-ib cv-btoc"
              aria-label="Items"
              title="Items"
              aria-expanded={panels.list !== "closed"}
              aria-controls="review-pages"
              onClick={(e) => toggleList(e.currentTarget)}
            >
              <CvIcon name="side" size={20} />
            </button>
            {/* The name is shortened to one line when it is long; the whole of it is the page's heading beneath. */}
            <div className="cv-where rv-where" data-shortened="">
              <p className="cv-wt" aria-hidden="true">
                {title}
              </p>
              <span className="cv-sub" data-review-place="">
                {sub}
              </span>
            </div>
            <button
              type="button"
              className="cv-ib rv-bfb"
              aria-label={
                !sideOpen && hereOpen ? `Comments, ${plural(hereOpen, "open comment")} here` : "Comments"
              }
              title="Comments"
              aria-expanded={panels.comments !== "closed"}
              aria-controls="review-comments"
              onClick={() => {
                if (sideOpen) return closeSide();
                focusSide.current = true;
                showPanel("comments", true);
              }}
            >
              <RvIcon name="say" size={20} />
              {hereOpen > 0 && (
                <span className="rv-badge tabular-nums" aria-hidden="true" data-folded-count="">
                  {hereOpen}
                </span>
              )}
            </button>
          </header>
          {/* Lying under a panel that is over it, the page cannot be reached until the panel closes. */}
          <div className="cv-page" inert={over && (listOpen || sideOpen) ? true : undefined}>
            {actionData?.message && !("at" in actionData && actionData.at) && (
              <p
                role={actionData.error ? "alert" : "status"}
                className={`k-note ${actionData.error ? "k-note-bad" : "k-note-ok"}`}
              >
                {actionData.message}
              </p>
            )}
            <article
              className={["cv-card rv-card", asLearner && look.className, asLearner && ground.className]
                .filter(Boolean)
                .join(" ")}
              id="content"
              tabIndex={-1}
              ref={card}
              aria-labelledby="page-title"
              data-review-shows={here}
              data-view-as={viewAs}
              data-course-look={asLearner && look.className ? "own" : undefined}
              data-course-background={
                asLearner && ground.className
                  ? ground.className === "cv-bgp"
                    ? "picture"
                    : "colour"
                  : undefined
              }
              style={
                asLearner
                  ? ({
                      ...look.style,
                      ...ground.style,
                      ...(viewAs === "computer" ? {} : { maxWidth: PREVIEW_SIZES[viewAs] }),
                    } as CSSProperties)
                  : undefined
              }
            >
              {asLearner && logo && (
                <p className="rv-logo">
                  <img className="cv-logo" src={fileUrl(logo.imageKey)} alt={logo.alt} data-course-logo="" />
                </p>
              )}
              {body}
              {nav}
            </article>
          </div>
        </div>

        {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: a landmark beside the page, a dialog (which takes aria-modal) when it lies over it. */}
        {/* biome-ignore lint/a11y/noStaticElementInteractions: as a dialog it keeps Tab inside itself. */}
        <div
          ref={side}
          className="cv-help rv-fb"
          id="review-comments"
          role={over ? "dialog" : "complementary"}
          aria-modal={over ? "true" : undefined}
          aria-label="Comments"
          tabIndex={-1}
          onKeyDown={(e) => {
            if (over) keepTabInside(e, side.current);
          }}
        >
          <div className="cv-help-in rv-fb-in">
            <div className="cv-hh rv-hh">
              <h2>Comments</h2>
              <button type="button" className="cv-ib" aria-label="Close comments" onClick={() => closeSide()}>
                <CvIcon name="x" size={16} />
              </button>
              {(here !== DECISION || d.reviewerClaude) && (
                // biome-ignore lint/a11y/useSemanticElements: two buttons that choose which comments show, not a form.
                <span className="k-seg" role="group" aria-label="Which comments">
                  {here !== DECISION && (
                    <>
                      <button type="button" aria-pressed={view === "here"} onClick={() => setView("here")}>
                        Mine ({myComments.length})
                      </button>
                      <button type="button" aria-pressed={view === "all"} onClick={() => setView("all")}>
                        Everyone's ({listedOpen.length})
                      </button>
                    </>
                  )}
                  {/* The reviewer's own Claude for this review (decision 0075). */}
                  {d.reviewerClaude && (
                    <button
                      type="button"
                      aria-pressed={view === "claude"}
                      onClick={() => setView(view === "claude" ? "here" : "claude")}
                      data-claude-tab=""
                    >
                      Claude
                      {d.reviewerClaude.drafts.length > 0 && (
                        <span className="tabular-nums"> ({d.reviewerClaude.drafts.length})</span>
                      )}
                    </button>
                  )}
                </span>
              )}
            </div>
            <div className="cv-hb rv-hb" ref={cards} tabIndex={-1}>
              <p className="sr-only" role="status">
                {said}
              </p>
              {view === "claude" && d.reviewerClaude && !composer && (
                <ReviewerClaude
                  on={d.reviewerClaude.on}
                  connected={d.reviewerClaude.connected}
                  drafts={d.reviewerClaude.drafts}
                  title={course.title}
                />
              )}
              {composer && (
                <Composer
                  key={JSON.stringify(composer)}
                  anchor={composer.anchor}
                  mode={composer.mode}
                  doc={doc}
                  people={d.people}
                  onSaved={() => {
                    setComposer(null);
                    setSaid("Comment added.");
                    cards.current?.focus({ preventScroll: true });
                  }}
                  onCancel={() => {
                    setComposer(null);
                    // Over the page the panel closes with the box, so the button that opened it can be reached.
                    if (over) showPanel("comments", false);
                    // Once the panel has closed and the page can take focus again.
                    if (over)
                      requestAnimationFrame(() => composerOpener.current?.focus({ preventScroll: true }));
                    else composerOpener.current?.focus({ preventScroll: true });
                  }}
                />
              )}
              {view !== "claude" && inPanel.length === 0 && !composer && (
                <p className="rv-hint" data-no-comments="">
                  <b>{all ? "No comments open" : "No comments of yours yet"}</b>
                  {d.canComment
                    ? "Click any item to read it and add a comment beside it. Select words first to quote them."
                    : "Comments on the course show here."}
                </p>
              )}
              {(view !== "claude" || composer) && (
                <ul className="rv-cards">
                  {inPanel.map((c) => (
                    <CommentCard
                      key={c.id}
                      c={c}
                      doc={doc}
                      me={me}
                      showWhere={all || stepOf(c.anchor) !== here}
                      onGo={() => find(c)}
                      // A reviewer answers the designer's questions on their own comment after their round has
                      // closed (decision 0075).
                      canReply={
                        d.canComment || (c.authorId === me.id && c.replies.some((x) => x.authorId !== me.id))
                      }
                      people={d.people}
                    />
                  ))}
                </ul>
              )}
              {/* The verdict, with "Finish my review" beside it, for a reviewer who has not finished. */}
              {deciding && view !== "claude" && here !== DECISION && (
                <Verdict mine={mine.length} mustFix={mustFix} />
              )}
            </div>
          </div>
        </div>
        {/* biome-ignore lint/a11y/noStaticElementInteractions: the dimmed page is a mouse shortcut; Escape and each panel's own button do the same. */}
        {/* biome-ignore lint/a11y/useKeyWithClickEvents: as above. */}
        <div
          className="cv-scrim"
          onClick={() => {
            if (sideOpen) closeSide();
            if (listOpen) closeList();
          }}
        />
      </div>
    </ReviewingContext.Provider>
  );
}
