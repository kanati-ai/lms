import { sql } from "drizzle-orm";
import { questionsPath } from "~/config/review-stage";
import { ROLE_TOURS } from "~/config/role-tours";
import { withTourSeen } from "~/config/tour-offer";
import type { Database } from "~/server/db";

/**
 * Notifications inside the site (docs/features/learner-completion.md, section 1): the same news as a
 * person's emails, read from the email queue and log, so a notification exists exactly when its email
 * would be sent. A person who turned an email off still sees it here (its log row says "turned off").
 */

const KINDS = [
  "enrolled",
  "dueSoon",
  "overdue",
  "stalled",
  "evidenceHandedIn",
  "evidenceMarked",
  "sessionReminder",
  "attendanceMarked",
  "examResult",
  "certificate",
  "certificateExpiring",
  "reviewRequest",
  "reviewChanges",
  "reviewApproved",
  "reviewReminder",
  "reviewWithdrawn",
  "reviewQuestions",
  "reviewVerdict",
  "reviewSignoff",
  "mention",
  "helpRequest",
  "helpReply",
] as const;
const DAYS = 90;

export type Notice = {
  id: string;
  kind: string;
  title: string;
  detail: string;
  at: string;
  link: string;
  action: string;
  unread: boolean;
};

type Raw = { id: string; kind: string; data: Record<string, unknown> | null; created_at: Date | string };

async function rows<T>(db: Database, query: ReturnType<typeof sql>): Promise<T[]> {
  return ((await db.execute(query)) as unknown as { rows: T[] }).rows;
}

const longDate = (v: unknown) =>
  v
    ? new Date(String(v)).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        timeZone: "Europe/London",
      })
    : "";

function noticeFor(r: Raw): Omit<Notice, "id" | "at" | "unread" | "kind"> {
  const d = r.data ?? {};
  const s = (k: string) => (d[k] === undefined || d[k] === null ? "" : String(d[k]));
  const course = s("course") || "a course";
  const learn = s("courseId") ? `/learn/${s("courseId")}` : "/learning";
  switch (r.kind) {
    case "enrolled":
      return {
        title: `New course for you: ${course}`,
        detail: s("dueAt") ? `Due by ${longDate(s("dueAt"))}` : "No due date",
        link: learn,
        action: "Open",
      };
    case "dueSoon":
      return {
        title: `${course} is due on ${longDate(s("dueAt"))}`,
        detail: "Carry on where you left off",
        link: learn,
        action: "Carry on",
      };
    case "overdue":
      return {
        title: `${course} is overdue`,
        detail: `It was due on ${longDate(s("dueAt"))}`,
        link: learn,
        action: "Carry on",
      };
    case "stalled":
      return {
        title: `Pick up where you left off: ${course}`,
        detail: "You started this course",
        link: learn,
        action: "Carry on",
      };
    case "evidenceHandedIn":
      return {
        title: `Evidence to mark: ${s("task") || "an evidence task"}`,
        detail: `${s("sender") || "A learner"}, ${course}`,
        link: s("submissionId") ? `/admin/evidence/${s("submissionId")}` : "/admin/evidence",
        action: "Mark it",
      };
    case "evidenceMarked":
      return {
        title: `Your evidence for ${s("task") || "a task"}: ${s("verdict") || "marked"}`,
        // What it means for finishing the course, as the attendance notification says it (decision 0081).
        detail: s("detail") || course,
        link: s("itemId") ? `${learn}?at=${encodeURIComponent(s("itemId"))}` : learn,
        action: "See it",
      };
    case "sessionReminder":
      return {
        title: `Coming up: ${s("session") || "a live session"}`,
        detail: s("when") || course,
        link: s("itemId") ? `${learn}?at=${encodeURIComponent(s("itemId"))}` : learn,
        action: "See the session",
      };
    case "attendanceMarked":
      return {
        title: `Your attendance at ${s("session") || "a live session"}: ${s("verdict") || "marked"}`,
        detail: s("detail") || course,
        link: s("itemId") ? `${learn}?at=${encodeURIComponent(s("itemId"))}` : learn,
        action: "See the session",
      };
    case "examResult":
      return { title: `Your exam result is ready`, detail: course, link: learn, action: "See results" };
    case "certificate":
      return {
        title: `Your certificate for ${course}`,
        detail: s("certificateNumber") ? `Number ${s("certificateNumber")}` : "Ready to download",
        link: s("certificateId") ? `/certificates/${s("certificateId")}` : "/record",
        action: "Download",
      };
    case "certificateExpiring":
      return {
        title: `Your ${course} certificate expires on ${longDate(s("expiresAt"))}`,
        detail: "Take the course again to renew it",
        link: learn,
        action: "Renew",
      };
    case "reviewRequest":
      return {
        title: `Please review ${course}`,
        detail: s("sender") ? `Sent by ${s("sender")}` : "A draft is waiting for you",
        link: s("courseId") ? `/admin/courses/${s("courseId")}/review` : "/admin/reviews",
        action: "Open the review",
      };
    case "reviewChanges":
      return {
        title: `Changes asked for: ${course}`,
        detail: s("round") ? `Round ${s("round")} of review` : "The course is back in draft",
        link: s("courseId") ? `/admin/courses/${s("courseId")}/review` : "/admin/reviews",
        action: "Read the comments",
      };
    case "reviewApproved":
      return {
        title: `Approved, ready to publish: ${course}`,
        detail: s("round")
          ? `Every reviewer approved it in round ${s("round")}`
          : "Every reviewer approved it",
        link: s("courseId") ? `/admin/courses/${s("courseId")}?stage=publish` : "/admin/courses",
        action: "Publish it",
      };
    case "reviewReminder":
      return {
        title: `Reminder: please review ${course}`,
        detail: s("round")
          ? `Round ${s("round")}, by ${longDate(s("reviewBy"))}`
          : "A course is waiting for you",
        link: s("courseId") ? `/admin/courses/${s("courseId")}/review` : "/admin/reviews",
        action: "Open the review",
      };
    case "reviewWithdrawn":
      return {
        title: `Review no longer needed: ${course}`,
        detail: s("sender") ? `${s("sender")} took you off the review` : "Your comments are kept",
        link: "/admin/reviews",
        action: "See reviews",
      };
    case "reviewQuestions":
      return {
        title: `Questions about your comments: ${course}`,
        detail: s("sender") ? `From ${s("sender")}` : "Answer beside each comment",
        link: s("courseId") ? questionsPath(s("courseId"), s("commentId")) : "/admin/reviews",
        action: "Answer",
      };
    case "reviewVerdict":
      return {
        title: `${s("reviewer") || "A reviewer"} has finished: ${course}`,
        detail: s("verdict") || "See the review",
        link: s("courseId") ? `/admin/courses/${s("courseId")}?stage=review` : "/admin/courses",
        action: "See the review",
      };
    case "reviewSignoff":
      return {
        title: `Ready for your sign-off: ${course}`,
        detail: s("round") ? `Every reviewer approved round ${s("round")}` : "Every reviewer approved it",
        link: s("courseId") ? `/admin/courses/${s("courseId")}/sign-off` : "/admin/reviews",
        action: "Sign off",
      };
    case "helpRequest":
      return {
        title: `${s("sender") || "Someone"} asked for help`,
        detail: s("place") || "Help request",
        link: `/help-requests/${s("requestId")}`,
        action: "Reply",
      };
    case "helpReply":
      return {
        title: `${s("sender") || "Someone"} replied to your question`,
        detail: s("place") || "Help request",
        link: `/help/requests/${s("requestId")}`,
        action: "Read the reply",
      };
    default:
      return {
        title: `${s("sender") || "Someone"} mentioned you`,
        detail: course,
        link: s("courseId")
          ? `/admin/courses/${s("courseId")}/review?comment=${s("commentId")}`
          : "/admin/reviews",
        action: "Open the comment",
      };
  }
}

const where = (userId: string, now: Date) => sql`s.user_id = ${userId}
  and s.kind in (${sql.join(
    KINDS.map((k) => sql`${k}`),
    sql`, `,
  )})
  and s.created_at >= ${new Date(now.getTime() - DAYS * 86_400_000)}
  and coalesce(s.data->>'test', '') <> 'true'
  and (s.status <> 'skipped' or s.last_error = 'Turned off by them.')`;

async function readAt(db: Database, userId: string): Promise<Date | null> {
  const [r] = await rows<{ at: Date | string | null }>(
    db,
    sql`select notifications_read_at as at from learner_state where user_id = ${userId}`,
  );
  return r?.at ? new Date(r.at) : null;
}

/** A person's notifications, newest first, at most 200. */
export async function notificationsFor(db: Database, userId: string, now = new Date()): Promise<Notice[]> {
  const seen = await readAt(db, userId);
  const list = await rows<Raw>(
    db,
    sql`select s.id, s.kind, s.data, s.created_at from email_sends s where ${where(userId, now)}
        order by s.created_at desc limit 200`,
  );
  return list.map((r) => {
    const at = new Date(r.created_at);
    return { id: r.id, kind: r.kind, at: at.toISOString(), unread: !seen || at > seen, ...noticeFor(r) };
  });
}

/** How many notifications are new, for the menu. */
export async function unreadCount(db: Database, userId: string, now = new Date()): Promise<number> {
  const seen = await readAt(db, userId);
  const [r] = await rows<{ n: number }>(
    db,
    sql`select count(*)::int as n from email_sends s where ${where(userId, now)}
        ${seen ? sql`and s.created_at > ${seen}` : sql``}`,
  );
  return Number(r?.n ?? 0);
}

export async function markAllRead(db: Database, userId: string, now = new Date()) {
  await db.execute(
    sql`insert into learner_state (user_id, notifications_read_at) values (${userId}, ${now})
        on conflict (user_id) do update set notifications_read_at = ${now}`,
  );
}

/**
 * The screen tours this person has finished, skipped or said no to (rule B52), kept on the server so none is offered
 * again on any device. The first-visit tour of earlier versions counts as Your Home's.
 */
export async function toursSeen(db: Database, userId: string): Promise<string[]> {
  const [r] = await rows<{ seen: unknown; done: Date | null }>(
    db,
    sql`select tours_seen as seen, tour_done_at as done from learner_state where user_id = ${userId}`,
  );
  const seen = Array.isArray(r?.seen) ? r.seen.filter((x): x is string => typeof x === "string") : [];
  return r?.done ? withTourSeen(seen, "home") : seen;
}

/** Records a screen tour as finished, skipped or declined by this person; only tours the site has are kept. */
export async function markTourSeen(db: Database, userId: string, tourId: string) {
  if (!ROLE_TOURS.some((t) => t.id === tourId)) return false;
  const seen = withTourSeen(await toursSeen(db, userId), tourId);
  await db.execute(
    sql`insert into learner_state (user_id, tours_seen) values (${userId}, ${JSON.stringify(seen)}::jsonb)
        on conflict (user_id) do update set tours_seen = ${JSON.stringify(seen)}::jsonb`,
  );
  return true;
}
