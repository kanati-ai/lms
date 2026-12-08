import { type BuilderWay, wayCookieValue, wayFor } from "~/config/builder-way";
import type { Course, CourseState } from "~/config/course-model";
import { type BankFacts, type StageFacts, stageStatuses } from "~/config/course-stages";
import { activeFields } from "~/config/profile-fields";
import { anchorLabel, anchorSpot, wordsOfBlock } from "~/config/review-model";
import { publishGate, type ReviewRule } from "~/config/review-rule";
import { loadSettings } from "~/config/store.server";
import { groups } from "~/db/schema";
import { priceCard } from "~/integrations/payments/points.server";
import { recordAccess } from "~/server/access-log.server";
import { addonBlockCheck } from "~/server/addons/run.server";
import type { StaffUser } from "~/server/admin.server";
import { builderClaude } from "~/server/course-claude.server";
import { otherCourseIcons } from "~/server/course-icons.server";
import { courseStorage } from "~/server/course-storage.server";
import {
  type CourseRow,
  courseFileNames,
  getVersion,
  listCourseMedia,
  versionFacts,
} from "~/server/courses.server";
import { listAdjustments } from "~/server/exams.server";
import { formSummaries } from "~/server/learning.server";
import { packageHolds } from "~/server/package-checks/packages.server";
import { questionChoices } from "~/server/questions.server";
import { reviewFeedback } from "~/server/review-feedback.server";
import {
  latestRound,
  listComments,
  listSources,
  possibleReviewers,
  reviewersOf,
  rounds,
} from "~/server/reviews.server";
import { packagesById } from "~/server/scorm.server";
import type { AppServices } from "~/server/services";

/**
 * What the course builder's pages load (docs/features/course-builder.md): the frame every builder page shares
 * (stage bar, the way of working, Claude's list and drafts), and everything the stages need.
 */

export type BuilderMode = "manual" | "ai";
const MODE_COOKIE = "kanati-builder-mode";

/**
 * Whether the person last worked with Claude: the way a course they have not chosen one for opens (kept in a cookie
 * so the page arrives the right way round).
 */
export function builderMode(request: Request): BuilderMode {
  const cookie = request.headers.get("cookie") ?? "";
  return new RegExp(`(?:^|;\\s*)${MODE_COOKIE}=ai(?:;|$)`).test(cookie) ? "ai" : "manual";
}

/**
 * How the person builds this course: by themselves, with the coach or with Claude (app/config/builder-way.ts). Kept
 * for each course in a cookie, so the server draws the right panel the right way round. A course with no choice yet
 * takes the person's last way of working, and `chosen` says whether to ask them once.
 */
export function builderWay(request: Request, courseId: string): { way: BuilderWay; chosen: boolean } {
  const kept = wayFor(wayCookieValue(request.headers.get("cookie") ?? ""), courseId);
  if (kept) return { way: kept, chosen: true };
  return { way: builderMode(request) === "ai" ? "claude" : "self", chosen: false };
}

type Loaded = CourseRow & { doc: Course };

const wayOf = (request: Request, courseId: string) => {
  const w = builderWay(request, courseId);
  return { way: w.way, wayChosen: w.chosen };
};

const courseOf = (course: Loaded) => ({
  id: course.id,
  title: course.title,
  isTemplate: course.isTemplate,
  state: course.state as CourseState,
  publishedVersion: course.publishedVersion,
  archived: Boolean(course.archivedAt),
  // The course's own icon, for its mark in the builder's top bar.
  icon: course.doc.details.icon ?? null,
});

/**
 * Whether the course may be published now under the site's rule (decision 0075), and if not why, with the words the
 * top bar uses for the lock.
 */
async function gateOf(services: AppServices, course: Loaded, rule: ReviewRule) {
  const latest = course.isTemplate ? null : await latestRound(services.db, course.id);
  const gate = publishGate(rule, {
    isTemplate: course.isTemplate,
    state: course.state,
    signedOff: latest?.outcome === "approved" && latest.signoff === "signed",
    approver: Boolean(latest?.approverId),
  });
  return {
    publishOpen: gate.open,
    publishWhy: gate.why,
    lockWords:
      rule === "signoff" && course.state === "approved"
        ? "locked until the final approver signs off this version"
        : rule === "none"
          ? "locked while the course is in review"
          : "locked until the reviewers approve this version",
  };
}

/** Claude's side of the builder, or null for someone who cannot build courses. */
async function claudeFor(services: AppServices, user: StaffUser, courseId: string) {
  if (!user.permissions.includes("courses.manage")) return null;
  return builderClaude(services.db, services.siteName, user, courseId, services.baseURL);
}

/** The frame alone, for the builder's pages that do not edit the course (Sources, Build with Claude). */
export async function builderFrame(services: AppServices, user: StaffUser, course: Loaded, request: Request) {
  const settings = await loadSettings(services.db, services.siteName);
  const [sources, banks, allRounds, comments, claude] = await Promise.all([
    listSources(services.db, course.id),
    questionChoices(services.db),
    rounds(services.db, course.id),
    listComments(services.db, course.id),
    claudeFor(services, user, course.id),
  ]);
  const facts: StageFacts = {
    state: course.state as CourseState,
    publishedVersion: course.publishedVersion,
    isTemplate: course.isTemplate,
    banks: banks as BankFacts[],
    openComments: comments.filter((c) => !c.resolved).length,
    lastOutcome: allRounds[0]?.outcome ?? null,
    addonBlock: addonBlockCheck(settings),
    packageHolds: await packageHolds(services.db, course.doc, services.siteName),
  };
  return {
    course: { ...courseOf(course), ...(await gateOf(services, course, settings.courseReview.rule)) },
    sourceCount: sources.length,
    statuses: stageStatuses(course.doc, facts),
    claude,
    ...wayOf(request, course.id),
    siteName: services.siteName,
  };
}

/** Everything the builder's stages need. */
export async function builderData(services: AppServices, user: StaffUser, course: Loaded, request: Request) {
  const settings = await loadSettings(services.db, services.siteName);
  const [
    groupRows,
    versions,
    banks,
    adjustments,
    reviewers,
    allRounds,
    comments,
    sources,
    otherIcons,
    claude,
    media,
    fileNames,
    live,
    forms,
  ] = await Promise.all([
    services.db.select({ id: groups.id, name: groups.name }).from(groups).orderBy(groups.name),
    versionFacts(services.db, course.id),
    // Question banks and people's exam adjustments are for course builders, not reviewers (security review M1). A
    // reviewer gets the facts the checks are worked out from (how many questions, ready or not, for which topic and
    // outcome), without a question's words or answers, so the checks they see are the designer's.
    user.permissions.includes("courses.manage")
      ? questionChoices(services.db)
      : questionChoices(services.db).then((banks) =>
          banks.map((bank) => ({
            ...bank,
            questions: bank.questions.map((q) => ({ ...q, summary: "", options: [] })),
          })),
        ),
    user.permissions.includes("courses.manage")
      ? listAdjustments(services.db, course.id, services.secret)
      : Promise.resolve([]),
    possibleReviewers(services.db, settings.userTypes.custom),
    rounds(services.db, course.id),
    listComments(services.db, course.id),
    listSources(services.db, course.id),
    otherCourseIcons(services.db, course.id),
    claudeFor(services, user, course.id),
    listCourseMedia(services.db, course.id),
    courseFileNames(services.db, course.id),
    // The live version, for Compare (docs/features/course-builder.md, "Versions and Compare").
    course.publishedVersion !== null && !course.isTemplate
      ? getVersion(services.db, course.id, course.publishedVersion)
      : Promise.resolve(null),
    // What learners answered on the course's feedback forms, counted (decision 0074), for its builders.
    user.permissions.includes("courses.manage")
      ? formSummaries(services.db, course.id, course.doc)
      : Promise.resolve({}),
  ]);
  // The adjustments' notes can be about people's health: each time they are shown, it is recorded (ASVS 8.3.5).
  if (adjustments.length)
    await recordAccess(services, { id: user.id, kind: "person" }, "access.adjustments", course.title, {
      courseId: course.id,
      people: adjustments.length,
    });
  // What was read from each uploaded package, for its item's editor.
  const packageIds = course.doc.modules.flatMap((m) =>
    m.items.flatMap((it) => (it.kind === "scorm" && it.packageId ? [it.packageId] : [])),
  );
  const packageRows = await packagesById(services.db, packageIds);
  const packages: Record<
    string,
    {
      state: string;
      version: string;
      title: string;
      files: number;
      bytes: number;
      masteryScore: number | null;
    }
  > = {};
  for (const [id, row] of packageRows) {
    const info = row.info as { title?: string; masteryScore?: number | null } | null;
    packages[id] = {
      state: row.state,
      version: row.version,
      title: info?.title ?? "",
      files: row.fileCount,
      bytes: Number(row.totalBytes),
      masteryScore: info?.masteryScore ?? null,
    };
  }
  const latest = allRounds[0] ?? null;
  // Each reviewer of the latest round with their decision; their notes once the round has closed.
  const latestReviewers = latest ? await reviewersOf(services.db, latest.id) : [];
  const canManage = user.permissions.includes("courses.manage");
  const rule = settings.courseReview.rule;
  return {
    course: {
      ...courseOf(course),
      ...(await gateOf(services, course, rule)),
      doc: course.doc,
      rev: course.draftRev,
    },
    /**
     * The Review stage (decision 0075): the site's rule, and the reviewers' feedback round by round, as the Design
     * screen's Feedback tab reads it too (review-feedback.server.ts).
     */
    reviewRule: rule,
    feedback: course.isTemplate ? null : await reviewFeedback(services.db, course.id, user.id, course.doc),
    siteName: services.siteName,
    me: { id: user.id, name: user.name || user.email },
    groups: groupRows,
    catalogue: settings.catalogue,
    /** The colour schemes saved for every course (decision 0089), offered in Course look. */
    schemes: settings.courseLooks.schemes,
    otherIcons,
    fields: activeFields(settings.profileFields.fields).filter((f) => !f.personal),
    banks,
    reviewers,
    review: {
      nextRound: (latest?.number ?? 0) + 1,
      lastOutcome: latest?.outcome ?? null,
      openComments: comments.filter((c) => !c.resolved).length,
      /**
       * Every comment of every round as a thread (decision 0074, the Feedback tab): who wrote it, where, its words, the
       * replies under it and whether it is done. Read only: the review page is where they are answered.
       */
      threads: comments.slice(0, 100).map((c) => ({
        id: c.id,
        n: c.n,
        round: c.round,
        author: c.author,
        where: anchorLabel(c.anchor, course.doc),
        itemId: "itemId" in c.anchor ? c.anchor.itemId : null,
        // The block, the area of a picture and the words it is on: Go to it shows them (decision 0093).
        ...anchorSpot(c.anchor),
        text: c.text,
        mustFix: c.severity === "must",
        done: c.resolved,
        /** Whether you wrote it: shown as "You", as Review's cards show your own replies. */
        mine: c.authorId === user.id,
        replies: c.replies
          .slice(0, 20)
          .map((r) => ({ id: r.id, author: r.author, text: r.text, mine: r.authorId === user.id })),
      })),
      rounds: allRounds.map((r) => ({ number: r.number, open: r.closedAt === null, outcome: r.outcome })),
      round: latest
        ? {
            number: latest.number,
            outcome: latest.outcome,
            open: latest.closedAt === null,
            note: latest.note,
            dueAt: latest.dueAt.toISOString(),
            sentAt: latest.sentAt.toISOString(),
            reviewers: latestReviewers.map((r) => ({
              name: r.name ?? "Someone",
              decision: r.decision,
              note: latest.closedAt ? r.note : "",
              comments: comments.filter((c) => c.round === latest.number && c.authorId === r.id).length,
            })),
          }
        : null,
      comments: comments
        .filter((c) => !c.resolved)
        .slice(0, 50)
        .map((c) => {
          const a = c.anchor;
          const quote = a.kind === "item" ? a.quote : "";
          const files = c.attachments.filter((x) => x.kind === "file" || x.kind === "picture").length;
          const links = c.attachments.filter((x) => x.kind === "link").length;
          // What else the comment carries, in words, for the author to open it on the review page.
          const carries = [
            c.attachments.some((x) => x.kind === "recording") ? "a spoken comment" : "",
            files ? `${files} ${files === 1 ? "file" : "files"}` : "",
            links ? `${links} ${links === 1 ? "link" : "links"}` : "",
          ].filter(Boolean);
          return {
            id: c.id,
            n: c.n,
            author: c.author,
            where: anchorLabel(a, course.doc),
            itemId: "itemId" in a ? a.itemId : null,
            text: c.text,
            round: c.round,
            replies: c.replies.length,
            mustFix: c.severity === "must",
            label: c.label,
            suggestion: c.suggestion,
            // The words a suggestion replaces: those quoted, or the block's own for a whole block.
            was: c.suggestion === null ? "" : quote || wordsOfBlock(a, course.doc),
            quote: c.suggestion === null ? quote : "",
            carries: carries.length ? `With ${carries.join(", ").replace(/, ([^,]*)$/, " and $1")}` : "",
          };
        }),
    },
    packages,
    // What holds the course back from being sent, as the send step finds it: Checks and Ready to send list the same.
    packageHolds: await packageHolds(services.db, course.doc, services.siteName),
    sourceCount: sources.length,
    adjustments: adjustments.map((a) => ({ ...a, grantedAt: a.grantedAt.toISOString() })),
    versions,
    /** The live version's content, which Compare sets the draft against; null before the first is published. */
    live: live && course.publishedVersion !== null ? { version: course.publishedVersion, doc: live } : null,
    /** The answers to each feedback form in the course, counted, by the form's id (decision 0074). */
    forms,
    /** The course's media library: pictures, videos and documents uploaded for it. */
    media,
    /** The name each file uploaded for the course was uploaded with, captions included, by its key. */
    fileNames,
    /** The course's sources, as the library lists them. */
    sources: sources.map((s) => ({ id: s.id, title: s.title, fileName: s.fileName, version: s.version })),
    canManage,
    canReview: user.permissions.includes("courses.review"),
    /** Whether they are the final approver named for the latest round: the role menu then lists Final approver. */
    isApprover: Boolean(user.id) && latest?.approverId === user.id,
    /** Whether they may change the site's rule for reviews, which the Review stage's pop-up links to. */
    canSettings: user.permissions.includes("settings.manage"),
    // On the visitor demo every course can be edited on screen, as nothing is saved (decision 0030).
    canEdit: canManage && (course.isTemplate || course.state === "draft" || Boolean(services.demoVisitors)),
    claude,
    ...wayOf(request, course.id),
    // Course purchases (decision 42, point 5): the Price card in Publish, or null while the package is off.
    price: await priceCard(
      services,
      { id: course.id, title: course.doc.details.title || course.title, isTemplate: course.isTemplate },
      canManage,
    ),
    /** The course's stored files against what the hosting plan includes, for the storage bar (decision 0085). */
    storage: {
      ...(await courseStorage(services.db, course.id)),
      includedGb: settings.fileStorage.includedGb,
    },
  };
}
export type BuilderData = Awaited<ReturnType<typeof builderData>>;
export type BuilderFrameData = Awaited<ReturnType<typeof builderFrame>>;
