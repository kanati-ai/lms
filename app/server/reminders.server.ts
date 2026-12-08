import { sql } from "drizzle-orm";
import { type Actor, loadSettings } from "~/config/store.server";
import { auditEvents, emailSends } from "~/db/schema";
import type { Database } from "~/server/db";
import { queuedNote } from "~/server/email-pace.server";
import { addressHash, sentToday } from "~/server/email-queue.server";
import { byName } from "~/server/people-store.server";

/**
 * Reminding people before a deadline, from the dashboard (docs/features/dashboard.md, "Reminding people before a
 * deadline"). An administrator chooses a deadline on the time line and reminds the people due on it who have not
 * started, or everyone still to finish. It sends the site's "Due soon" email now, under the administrator's name,
 * through the one email queue (decision 0009), so the site's daily email limit and each person's own choices hold.
 */

/**
 * How long someone is left alone after a reminder about a course, by hand or automatic, so that pressing Remind
 * twice, or two administrators reminding the same people, does not remind anyone twice.
 */
export const REMIND_GAP_HOURS = 24;

export type DueWho = "waiting" | "all";
/** A deadline on the time line: the course, the UK day it is due and who on it to remind. */
export type DueChoice = { courseId: string; day: string; who: DueWho };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The deadline a form names, or null when it names none properly. */
export function dueChoiceFrom(form: FormData): DueChoice | null {
  const courseId = String(form.get("courseId") ?? "");
  const day = String(form.get("day") ?? "");
  const who = String(form.get("who") ?? "");
  if (!UUID.test(courseId) || !DAY.test(day) || (who !== "waiting" && who !== "all")) return null;
  return { courseId, day, who };
}

/** The day in the UK, as YYYY-MM-DD. */
function ukDate(now: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(now);
}

type Candidate = {
  id: string;
  user_id: string;
  email: string;
  name: string;
  course_id: string;
  course: string;
  due_at: Date;
  /** Reminded about this course in the last REMIND_GAP_HOURS. */
  recent: boolean;
  /** Has turned "Due soon" emails off for themselves. */
  off: boolean;
};

/**
 * The people a deadline's reminder is for: on the course, due on that UK day and not yet past it, still to finish
 * (and, for "waiting", not started), not deactivated. The same people the time line counts.
 */
async function candidates(db: Database, choice: DueChoice, now: Date): Promise<Candidate[]> {
  const since = new Date(now.getTime() - REMIND_GAP_HOURS * 3_600_000);
  const r = await db.execute(
    sql`select e.id, e.user_id, u.email, u.name, e.course_id, c.title as course, e.due_at,
          exists (select 1 from email_sends x where x.user_id = e.user_id and x.kind in ('dueSoon', 'overdue')
            and x.data->>'enrolmentId' = e.id::text and x.status in ('queued', 'sent')
            and x.created_at > ${since}) as recent,
          coalesce(p.off, '{}') @> array['dueSoon']::text[] as off
        from enrolments e join "user" u on u.id = e.user_id join courses c on c.id = e.course_id
        left join email_preferences p on p.user_id = e.user_id
        where e.course_id = ${choice.courseId} and e.status = 'active' and e.completed_at is null
          and e.due_at >= ${now} and to_char(e.due_at at time zone 'Europe/London', 'YYYY-MM-DD') = ${choice.day}
          and c.is_template = false and coalesce(u.banned, false) = false
          and (${choice.who}::text = 'all' or e.started_at is null)
        order by e.id`,
  );
  // In name order, as the reminders' summary lists them; names are stored encrypted (decision 0059).
  return byName((r as unknown as { rows: Candidate[] }).rows, (c) => c.name);
}

const people = (n: number) => `${n.toLocaleString("en-GB")} ${n === 1 ? "person" : "people"}`;

/**
 * Of these places on courses, those whose person was reminded about the course in the last REMIND_GAP_HOURS, by
 * hand or automatically, before a deadline or once overdue. The one rule both reminders on the dashboard follow.
 */
export async function remindedRecently(db: Database, enrolmentIds: readonly string[], now = new Date()) {
  const ids = enrolmentIds.filter((i) => UUID.test(i));
  if (ids.length === 0) return new Set<string>();
  const since = new Date(now.getTime() - REMIND_GAP_HOURS * 3_600_000);
  const r = await db.execute(
    sql`select distinct x.data->>'enrolmentId' as id from email_sends x
        where x.kind in ('dueSoon', 'overdue') and x.status in ('queued', 'sent') and x.created_at > ${since}
          and x.data->>'enrolmentId' in (${sql.join(
            ids.map((i) => sql`${i}`),
            sql`, `,
          )})`,
  );
  return new Set((r as unknown as { rows: { id: string }[] }).rows.map((x) => x.id));
}

/** Who a reminder leaves out for having been reminded in the last day, by name when there are a few. */
export function leftOutWords(names: readonly string[]): string {
  if (names.length === 0) return "";
  if (names.length > 3) return `${people(names.length)} reminded about it in the last day are left out.`;
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `${list} ${names.length === 1 ? "was" : "were"} reminded about it in the last day, so ${
    names.length === 1 ? "is" : "are"
  } left out.`;
}

/** Who a reminder would reach and who it leaves out, in words. */
function split(found: Candidate[], optOut: boolean) {
  const recent = found.filter((c) => c.recent);
  const fresh = found.filter((c) => !c.recent);
  const off = optOut ? fresh.filter((c) => c.off) : [];
  const send = fresh.filter((c) => !(optOut && c.off));
  const notes: string[] = [];
  if (recent.length)
    notes.push(
      `${people(recent.length)} reminded about it in the last day ${recent.length === 1 ? "is" : "are"} left out.`,
    );
  if (off.length)
    notes.push(
      `${people(off.length)} ${off.length === 1 ? "has" : "have"} turned these emails off, so ${off.length === 1 ? "is" : "are"} left out.`,
    );
  return { recent, off, send, note: notes.join(" ") };
}

/** What a reminder about a place on a course carries, so the email fills in that person's own details. */
function reminderData(c: Candidate) {
  return { enrolmentId: c.id, courseId: c.course_id, course: c.course, dueAt: c.due_at, by: "hand" };
}

/**
 * "Remind": who the reminder will go to, before anything is sent, and the first of them, whose own email is shown
 * as the example.
 */
export async function dueReminderCheck(db: Database, choice: DueChoice, siteName?: string, now = new Date()) {
  const s = (await loadSettings(db, siteName)).notifications.dueSoon;
  const found = await candidates(db, choice, now);
  if (found.length === 0)
    return { ok: false as const, message: "Nobody on that deadline is left to remind." };
  const { send, note } = split(found, s.optOut);
  const [c] = send;
  if (!c) return { ok: false as const, message: `Nobody was reminded. ${note}`.trim() };
  return {
    ok: true as const,
    count: send.length,
    note,
    first: { userId: c.user_id, email: c.email, name: c.name, data: reminderData(c) },
  };
}

/**
 * Sends the "Due soon" email now to the people a deadline's reminder is for, leaving out anyone reminded about the
 * course in the last day. People who turned the email off are logged as not sent. Each reminder is in the email log
 * under the administrator's name, and the whole is one entry in the audit log. Each person can be reminded by hand
 * once a day only, however many times it is pressed at once.
 */
export async function remindDue(
  db: Database,
  actor: Actor,
  choice: DueChoice,
  siteName?: string,
  now = new Date(),
) {
  const settings = await loadSettings(db, siteName);
  const found = await candidates(db, choice, now);
  if (found.length === 0)
    return { ok: false as const, message: "Nobody on that deadline is left to remind." };
  const { send, off, recent, note } = split(found, settings.notifications.dueSoon.optOut);
  const batchId = crypto.randomUUID();
  const today = ukDate(now);
  const rows = [...send, ...off];
  const added = rows.length
    ? await db
        .insert(emailSends)
        .values(
          await Promise.all(
            rows.map(async (c) => {
              const turnedOff = off.includes(c);
              return {
                batchId,
                kind: "dueSoon",
                userId: c.user_id,
                toEmail: c.email,
                toHash: await addressHash(c.email),
                actorId: actor.id,
                // One reminder by hand a day for each place on a course: a second press at the same moment adds none.
                ref: `hand:${c.id}:${today}`,
                data: reminderData(c),
                status: turnedOff ? "skipped" : "queued",
                lastError: turnedOff ? "Turned off by them." : null,
              };
            }),
          ),
        )
        .onConflictDoNothing()
        .returning({ id: emailSends.id, status: emailSends.status, userId: emailSends.userId })
    : [];
  const queued = added.filter((a) => a.status === "queued");
  if (queued.length === 0)
    return { ok: false as const, message: `Nobody was reminded. ${note}`.trim() || "Nobody was reminded." };
  await db.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: actor.kind,
    action: "email.remind-due",
    target: people(queued.length),
    details: {
      batchId,
      courseId: choice.courseId,
      day: choice.day,
      who: choice.who,
      enrolments: send.filter((c) => queued.some((q) => q.userId === c.user_id)).map((c) => c.id),
      leftOut: { recent: recent.length, turnedOff: off.length },
      at: now.toISOString(),
    },
  });
  // Past the site's daily limit the emails wait in the queue for tomorrow; say so rather than leave it unsaid.
  const sent = await sentToday(db);
  const room = settings.emailLimit.perDay - sent;
  const later =
    room < queued.length ? " Some will go tomorrow: the site has reached its email limit for today." : "";
  // A big send, or one behind many others, says how many are waiting and roughly when they will have gone
  // (decision 0063); one that goes within the hour reads as sent.
  const waiting = await queuedNote(
    db,
    { perDay: settings.emailLimit.perDay, sentToday: sent },
    queued.length,
    now,
  );
  return {
    ok: true as const,
    batchId,
    count: queued.length,
    message: `Reminder ${waiting ? "queued for" : "sent to"} ${people(queued.length)}.${note ? ` ${note}` : ""}${later}${waiting ? ` ${waiting}` : ""} It shows in the email log under your name.`,
  };
}
