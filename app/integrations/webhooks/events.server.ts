import { and, desc, eq, sql } from "drizzle-orm";
import type { EventDetails } from "~/config/addon-interface";
import type { AddonEvent } from "~/config/addons";
import { loadSettings } from "~/config/store.server";
import { certificates, courses, courseVersions, enrolments, examAttempts, user } from "~/db/schema";
import type { Database } from "~/server/db";
import { logError } from "~/server/log";
import { EVENT_VERSION, type EventType, TEST_EVENT, type Webhook } from "./config";
import { noteQueued, webhooksOn } from "./host";
import { webhookMessages } from "./schema";

/**
 * Turning what happens on the site into webhook messages (decision 45). Each event is queued, one message for each
 * webhook that is on and asks for it, in a table of its own; nothing is sent while the person's request is being
 * answered. A message names the person by their id and email address, and the course by its id and title, and
 * carries nothing else about them: no answers, scores, names or profile details. Queueing never throws and never
 * changes the result of what raised the event.
 */

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Db = Database | Tx;

export type PersonRef = { id: string; email: string };
export type CourseRef = { id: string; title: string };

/** A new message id: msg_ and 32 hexadecimal characters, the same on every try. */
export const messageId = () => `msg_${crypto.randomUUID().replace(/-/g, "")}`;

/** The body every message carries: the Standard Webhooks shape, with the event's version. */
export function messageBody(type: string, at: Date, data: Record<string, unknown>): string {
  return JSON.stringify({ type, timestamp: at.toISOString(), version: EVENT_VERSION, data });
}

/**
 * Queues an event for every webhook that is on and has chosen it. `once` stops it being queued twice for the same
 * webhook (a certificate's expiry). Inside a transaction it goes with it, in a savepoint of its own, so a fault here
 * never undoes the change that raised it. The number of messages queued.
 */
export async function queueEvent(
  db: Db,
  type: EventType,
  data: Record<string, unknown>,
  o: { userId: string | null; once?: string; at?: Date },
): Promise<number> {
  if (!webhooksOn()) return 0;
  try {
    const { webhooks } = (await loadSettings(db as Database)).webhooks;
    const targets = webhooks.filter((w) => w.on && w.events.includes(type));
    if (targets.length === 0) return 0;
    const now = new Date();
    const body = messageBody(type, o.at ?? now, data);
    const rows = await db.transaction((t) =>
      t
        .insert(webhookMessages)
        .values(
          targets.map((w) => ({
            id: messageId(),
            webhookId: w.id,
            event: type,
            body,
            userId: o.userId,
            once: o.once ?? null,
            nextAt: now,
          })),
        )
        .onConflictDoNothing()
        .returning({ id: webhookMessages.id }),
    );
    if (rows.length) noteQueued();
    return rows.length;
  } catch (error) {
    logError("webhooks.event", error, { event: type });
    return 0;
  }
}

/** The test event for one webhook, sent at once by Send a test event and never tried again. */
export async function queueTest(db: Db, webhook: Webhook, siteName: string): Promise<string> {
  const id = messageId();
  await db.insert(webhookMessages).values({
    id,
    webhookId: webhook.id,
    event: TEST_EVENT,
    body: messageBody(TEST_EVENT, new Date(), {
      webhook: { id: webhook.id, name: webhook.name },
      message: `A test event from ${siteName}. It names nobody and needs nothing doing.`,
    }),
    userId: null,
    test: true,
    status: "sending",
  });
  return id;
}

/** A person by id and email address, or null for someone not on the site. */
export async function personRef(db: Db, userId: string): Promise<PersonRef | null> {
  const [u] = await db
    .select({ id: user.id, email: user.email })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1);
  return u ?? null;
}

/** A course by id and title, or null. */
export async function courseRef(db: Db, courseId: string): Promise<CourseRef | null> {
  const [c] = await db
    .select({ id: courses.id, title: courses.title })
    .from(courses)
    .where(eq(courses.id, courseId))
    .limit(1);
  return c ?? null;
}

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

/** The id of a course version's final exam: its last exam, as the course's completion rule reads it. */
function finalExamOf(content: unknown): string | null {
  const modules = (content as { modules?: { items?: { id?: string; kind?: string }[] }[] } | null)?.modules;
  const exams = (Array.isArray(modules) ? modules : []).flatMap((m) =>
    (Array.isArray(m.items) ? m.items : []).filter((i) => i.kind === "exam"),
  );
  return exams.at(-1)?.id ?? null;
}

/**
 * The site's own events, as add-ons are told of them (app/server/addons/events.server.ts), turned into webhook
 * events: someone enrolled, a course completed, a certificate issued, an account made, and an exam handed in, which
 * is a course passed or failed when it is the course's final exam. Each is read once it is saved.
 */
export async function queueSiteEvent<E extends AddonEvent>(
  db: Database,
  event: E,
  list: readonly EventDetails[E][],
): Promise<void> {
  if (!webhooksOn()) return;
  for (const raw of list) {
    try {
      const d = raw as Partial<EventDetails["exam.submitted"] & EventDetails["certificate.issued"]>;
      const person = d.userId ? await personRef(db, d.userId) : null;
      if (!person) continue;
      if (event === "person.added") {
        await queueEvent(db, "person.created", { person }, { userId: person.id });
        continue;
      }
      const course = d.courseId ? await courseRef(db, d.courseId) : null;
      if (!course) continue;
      if (event === "enrolment.created" || event === "course.completed") {
        const [e] = await db
          .select({
            id: enrolments.id,
            enrolledAt: enrolments.enrolledAt,
            completedAt: enrolments.completedAt,
          })
          .from(enrolments)
          .where(and(eq(enrolments.userId, person.id), eq(enrolments.courseId, course.id)))
          .limit(1);
        if (!e) continue;
        if (event === "enrolment.created")
          await queueEvent(
            db,
            "enrolment.created",
            { person, course, enrolment: { id: e.id, enrolledAt: iso(e.enrolledAt) } },
            { userId: person.id },
          );
        else
          await queueEvent(
            db,
            "course.completed",
            { person, course, completedAt: iso(e.completedAt) },
            { userId: person.id, ...(e.completedAt ? { at: e.completedAt } : {}) },
          );
      } else if (event === "certificate.issued" && d.certificateId) {
        const [c] = await db.select().from(certificates).where(eq(certificates.id, d.certificateId)).limit(1);
        if (!c) continue;
        await queueEvent(
          db,
          "certificate.issued",
          { person, course, certificate: certificateRef(c) },
          { userId: person.id, at: c.issuedAt },
        );
      } else if (event === "exam.submitted" && d.attemptId && d.itemId) {
        const [a] = await db
          .select({
            number: examAttempts.number,
            passed: examAttempts.passed,
            submittedAt: examAttempts.submittedAt,
            version: examAttempts.courseVersion,
          })
          .from(examAttempts)
          .where(eq(examAttempts.id, d.attemptId))
          .limit(1);
        if (!a?.submittedAt || a.passed === null) continue;
        const [v] = await db
          .select({ content: courseVersions.content })
          .from(courseVersions)
          .where(and(eq(courseVersions.courseId, course.id), eq(courseVersions.version, a.version)))
          .orderBy(desc(courseVersions.version))
          .limit(1);
        if (finalExamOf(v?.content) !== d.itemId) continue;
        await queueEvent(
          db,
          a.passed ? "course.passed" : "course.failed",
          { person, course, exam: { attempt: a.number, handedInAt: iso(a.submittedAt) } },
          { userId: person.id, at: a.submittedAt },
        );
      }
    } catch (error) {
      logError("webhooks.event", error, { event });
    }
  }
}

/** A certificate as a message names it: its id and number, and when it was issued and runs out. */
export const certificateRef = (c: {
  id: string;
  number: string;
  issuedAt: Date;
  expiresAt: Date | null;
}) => ({ id: c.id, number: c.number, issuedAt: iso(c.issuedAt), expiresAt: iso(c.expiresAt) });

/**
 * certificate.expiring: once for each certificate, when it comes within the days the site's "Certificate expiring"
 * email uses (Notifications), whether or not that email is on. A certificate replaced by a newer one for the same
 * course is left out, as the email does. Looked for every hour; a certificate that came within the days in the
 * last two days is still caught after a missed hour.
 */
export async function queueExpiring(db: Database, now = new Date()): Promise<number> {
  if (!webhooksOn()) return 0;
  const settings = await loadSettings(db);
  if (!settings.webhooks.webhooks.some((w) => w.on && w.events.includes("certificate.expiring"))) return 0;
  const days = settings.notifications.certificateExpiring.days;
  const from = new Date(now.getTime() + (days - 2) * 86_400_000);
  const to = new Date(now.getTime() + days * 86_400_000);
  const due = await db
    .select({
      id: certificates.id,
      number: certificates.number,
      issuedAt: certificates.issuedAt,
      expiresAt: certificates.expiresAt,
      userId: certificates.userId,
      courseId: certificates.courseId,
      title: certificates.courseTitle,
      email: user.email,
    })
    .from(certificates)
    .innerJoin(user, eq(user.id, certificates.userId))
    .where(
      sql`${certificates.expiresAt} > ${now} and ${certificates.expiresAt} > ${from} and ${certificates.expiresAt} <= ${to}
        and ${certificates.withdrawnAt} is null
        and not exists (select 1 from certificates n where n.user_id = ${certificates.userId}
          and n.course_id is not distinct from ${certificates.courseId} and n.issued_at > ${certificates.issuedAt})`,
    );
  let n = 0;
  for (const c of due)
    n += await queueEvent(
      db,
      "certificate.expiring",
      {
        person: { id: c.userId, email: c.email },
        course: { id: c.courseId, title: c.title },
        certificate: certificateRef(c),
      },
      { userId: c.userId, once: `certificate-expiring:${c.id}` },
    );
  return n;
}
