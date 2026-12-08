import { and, asc, count, eq, inArray, isNull, lte, sql } from "drizzle-orm";
import type { Settings } from "~/config/model";
import {
  alwaysSent,
  isEmailKey,
  type LogKind,
  type SecurityNotice,
  securityNotices,
} from "~/config/notifications";
import { DEMO_ADMIN } from "~/config/permissions";
import { questionsPath } from "~/config/review-stage";
import { loadSettings } from "~/config/store.server";
import { auditEvents, certificates, emailSends, enrolments, examAttempts, groups, user } from "~/db/schema";
import { CHUNK, type HostPace, nextPerRun, type RunStop } from "~/lib/email-pace";
import { certificatePdf, certificateSiteFor, checkUrlFor } from "~/server/certificates.server";
import { isSealedPersonal } from "~/server/crypto.server";
import type { Database } from "~/server/db";
import { emailBrandFor } from "~/server/email/brand";
import { providerLimit } from "~/server/email/limits";
import { sendFromSite } from "~/server/email/send";
import { emailBody, emailFooter, fillPlaceholders, templatedEmail } from "~/server/email/templates";
import type { EmailAttachment, EmailSender } from "~/server/email/types";
import { pausedNow, readPace, recordProviderLimit, writePace } from "~/server/email-pace.server";
import { enrolmentProgress, versionDoc } from "~/server/learning.server";
import { logWarning } from "~/server/log";
import { emailHashOf, emailIs } from "~/server/people-store.server";
import type { Storage } from "~/server/storage/types";

/**
 * Every email except the sign-in link goes out through this queue (decision 0009): queued, sent in
 * batches, retried with growing waits if the provider refuses for a while, never sent twice, and logged.
 */
export type EmailKind = LogKind;
export type QueueItem = {
  kind: EmailKind;
  userId: string;
  toEmail: string;
  groupId?: string | null;
  /** What the email is about, for emails that must go only once. */
  ref?: string | null;
  data?: Record<string, unknown> | null;
};

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

/**
 * The hash an email is found by in the log (`email_sends.to_hash`): the address's, as accounts keep it. An address
 * already encrypted (copied from an account) has no hash here; the account's own is copied with it in SQL.
 */
export const addressHash = async (address: string) =>
  isSealedPersonal(address) ? null : emailHashOf(address);

export async function queueEmails(db: Database | Tx, actorId: string | null, items: QueueItem[]) {
  const batchId = crypto.randomUUID();
  for (let i = 0; i < items.length; i += 500) {
    const part = items.slice(i, i + 500);
    if (part.length)
      await db
        .insert(emailSends)
        .values(
          await Promise.all(
            part.map(async (m) => ({
              batchId,
              kind: m.kind,
              userId: m.userId,
              groupId: m.groupId ?? null,
              toEmail: m.toEmail,
              toHash: await addressHash(m.toEmail),
              actorId,
              ref: m.ref ?? null,
              data: m.data ?? null,
            })),
          ),
        )
        .onConflictDoNothing();
  }
  return batchId;
}

/**
 * Queues a security notice (app/config/notifications.ts): fixed wording, sent even with every automatic email
 * switched off, and logged like any other email.
 */
export async function queueSecurityNotice(
  db: Database | Tx,
  actorId: string | null,
  input: { notice: SecurityNotice; userId: string; toEmail: string; details?: Record<string, string> },
) {
  return queueEmails(db, actorId, [
    {
      kind: "security",
      userId: input.userId,
      toEmail: input.toEmail,
      data: { ...input.details, notice: input.notice, at: new Date().toISOString() },
    },
  ]);
}

// Waits after each failed try: 1 minute, 5 minutes, 30 minutes, 2 hours, then every 6 hours, up to 10 tries.
const WAITS = [60, 300, 1800, 7200];
const MAX_ATTEMPTS = 10;

export type QueueServices = {
  db: Database;
  email: EmailSender;
  baseURL: string;
  siteName: string;
  /** For attaching certificates; without it certificate emails go with their link only. */
  storage?: Storage;
  /** The visitor demo (decision 0030), which sends nothing. */
  demoVisitors?: boolean;
};

/** A date as people read it in the UK: 3 November 2026. */
export function longDate(value: unknown): string {
  if (!value) return "";
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/London",
  });
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

type Row = {
  id: string;
  kind: string;
  userId: string | null;
  toEmail: string;
  actorId: string | null;
  data: unknown;
  name: string;
  groupName: string | null;
};

/** The subject and text an email in the queue would have now, with any attachment. */
export async function renderQueued(
  services: QueueServices,
  settings: Settings,
  row: Row,
): Promise<{
  template: { subject: string; body: string };
  values: Record<string, string>;
  cc: string[];
  attachments: EmailAttachment[];
}> {
  const base = services.baseURL.replace(/\/$/, "");
  const data = (row.data ?? {}) as Record<string, unknown>;
  const str = (k: string) => (data[k] === undefined || data[k] === null ? "" : String(data[k]));
  const values: Record<string, string> = {
    name: row.name,
    firstName: firstName(row.name),
    site: settings.site.name,
    signInLink: `${base}/`,
    group: row.groupName ?? "",
    contact: settings.site.supportEmail || `the people who run ${settings.site.name}`,
  };
  // Stored details become placeholders as they are: text, and lists one to a line. An add-on's email fills in
  // only what every email can.
  for (const [k, v] of row.kind === "addon" ? [] : Object.entries(data))
    if (typeof v === "string" || typeof v === "number") values[k] = String(v);
    else if (Array.isArray(v) && v.every((x) => typeof x === "string")) values[k] = v.join("\n");
  // One of the emails an add-on lists in Notifications also fills in its own details, given when it was queued.
  if (row.kind === "addon" && data.values && typeof data.values === "object")
    for (const [k, v] of Object.entries(data.values as Record<string, unknown>))
      if (typeof v === "string" && !(k in values)) values[k] = v;
  if (str("courseId")) values.courseLink = `${base}/learn/${str("courseId")}`;
  if ("dueAt" in data) values.dueDate = longDate(data.dueAt) || "none";
  if ("expiresAt" in data) values.expiryDate = longDate(data.expiresAt);
  if ("reviewBy" in data) values.reviewBy = longDate(data.reviewBy);
  if (str("certificateId")) values.certificateLink = `${base}/certificates/${str("certificateId")}`;
  if (row.kind === "groupSummary") values.manageLink = `${base}/manage`;
  if (row.kind === "followUp") values.followUpLink = `${base}/learn/${str("courseId")}/follow-up`;
  if (row.kind === "evidenceHandedIn") values.evidenceLink = `${base}/admin/evidence/${str("submissionId")}`;
  if (
    (row.kind === "evidenceMarked" || row.kind === "sessionReminder" || row.kind === "attendanceMarked") &&
    str("itemId")
  )
    values.taskLink = `${base}/learn/${str("courseId")}?at=${encodeURIComponent(str("itemId"))}`;
  if (row.kind === "adminSummary") values.dashboardLink = `${base}/admin`;
  if (
    row.kind === "reviewRequest" ||
    row.kind === "reviewChanges" ||
    row.kind === "reviewApproved" ||
    row.kind === "reviewReminder"
  )
    values.reviewLink = `${base}/admin/courses/${str("courseId")}/review`;
  // The questions open the review at the first comment asked about.
  if (row.kind === "reviewQuestions")
    values.reviewLink = `${base}${questionsPath(str("courseId"), str("commentId"))}`;
  // The designer reads a verdict on the course builder's Review stage (decision 0075).
  if (row.kind === "reviewVerdict")
    values.reviewLink = `${base}/admin/courses/${str("courseId")}?stage=review`;
  if (row.kind === "reviewSignoff") values.signoffLink = `${base}/admin/courses/${str("courseId")}/sign-off`;
  if (row.kind === "reviewApproved")
    values.publishLink = `${base}/admin/courses/${str("courseId")}?stage=publish`;
  if (row.kind === "helpRequest") values.requestLink = `${base}/help-requests/${str("requestId")}`;
  if (row.kind === "helpReply") values.requestLink = `${base}/help/requests/${str("requestId")}`;
  if (row.kind === "mention")
    values.commentLink = `${base}/admin/courses/${str("courseId")}/review?comment=${str("commentId")}`;
  if (row.kind === "overdue" || row.kind === "dueSoon" || row.kind === "stalled") {
    const p = await progressOf(services.db, str("enrolmentId"));
    values.progress = p.percent;
    // Someone who has not started is told so, and to start: not "0%" and "carry on".
    values.progressLine = p.started
      ? `You have done ${p.percent} of it so far.`
      : "You have not started it yet.";
    values.goLine = p.started ? "Carry on where you left off:" : "Start it here:";
  }
  if (row.kind === "examResult" && str("attemptId"))
    Object.assign(values, await examValues(services.db, str("attemptId")));
  if (row.kind === "security") values.when = longDate(data.at);
  if (row.kind === "security" && str("notice") === "securityAlert") values.auditLink = `${base}/admin/audit`;
  const notice = str("notice");
  const template =
    row.kind === "welcome"
      ? settings.welcomeEmail
      : row.kind === "lead-welcome"
        ? settings.leadWelcomeEmail
        : row.kind === "security" && notice in securityNotices
          ? securityNotices[notice as SecurityNotice]
          : isEmailKey(row.kind) && row.kind !== "signIn"
            ? settings.notifications[row.kind]
            : row.kind === "addon"
              ? // An add-on's own email (access `email.send`): its wording was fixed when it was queued.
                { subject: str("subject"), body: str("body") }
              : { subject: "", body: "" };
  const attachments: EmailAttachment[] = [];
  if (row.kind === "certificate" && services.storage && str("certificateId")) {
    const [cert] = await services.db
      .select()
      .from(certificates)
      .where(and(eq(certificates.id, str("certificateId")), isNull(certificates.withdrawnAt)))
      .limit(1);
    if (cert)
      attachments.push({
        filename: `certificate-${cert.number}.pdf`,
        type: "application/pdf",
        content: await certificatePdf(
          cert,
          certificateSiteFor(settings),
          services.storage,
          checkUrlFor(services.baseURL, cert.number),
        ),
      });
  }
  const cc = Array.isArray(data.cc) ? (data.cc as string[]).filter((x) => x !== row.toEmail) : [];
  return { template, values, cc, attachments };
}

/** An exam attempt's title, result and topics, as much as the exam shows its learners. */
async function examValues(db: Database, attemptId: string): Promise<Record<string, string>> {
  if (!/^[0-9a-f-]{36}$/.test(attemptId)) return {};
  const [a] = await db.select().from(examAttempts).where(eq(examAttempts.id, attemptId)).limit(1);
  if (!a) return {};
  const doc = await versionDoc(db, a.courseId, a.courseVersion);
  const item = doc?.modules.flatMap((m) => m.items).find((i) => i.id === a.itemId);
  const feedback = item && item.kind === "exam" ? item.feedback : "topics";
  const percent = a.percent === null ? null : Math.round(a.percent);
  const result =
    feedback === "result" || percent === null
      ? a.passed
        ? "passed"
        : "not passed"
      : `${a.passed ? "passed" : "not passed"}, with ${percent}%`;
  const topics =
    feedback === "result"
      ? ""
      : ((a.results as { topics?: { name: string; right: number; total: number }[] } | null)?.topics ?? [])
          .map((t) => `${t.name}: ${t.right} of ${t.total} right`)
          .join("\n");
  return { exam: item?.title ?? "the exam", result, topics };
}

async function progressOf(db: Database, enrolmentId: string): Promise<{ percent: string; started: boolean }> {
  if (!/^[0-9a-f-]{36}$/.test(enrolmentId)) return { percent: "none", started: true };
  const [e] = await db.select().from(enrolments).where(eq(enrolments.id, enrolmentId)).limit(1);
  if (!e) return { percent: "none", started: true };
  const { percent } = await enrolmentProgress(db, e);
  return { percent: `${percent}%`, started: e.startedAt !== null || percent > 0 };
}

/**
 * An email as one person will get it, before it is queued: its subject and text filled with their own details, the
 * same way the queue fills them when it sends. For showing a reminder before it is sent.
 */
export async function previewFor(
  services: QueueServices,
  input: { kind: string; userId: string; toEmail: string; name: string; data: Record<string, unknown> },
): Promise<{ subject: string; text: string }> {
  const settings = await loadSettings(services.db, services.siteName);
  const r = await renderQueued(services, settings, {
    id: "",
    kind: input.kind,
    userId: input.userId,
    toEmail: input.toEmail,
    actorId: null,
    // As it would be read back from the queue.
    data: JSON.parse(JSON.stringify(input.data)),
    name: input.name,
    groupName: null,
  });
  return {
    subject: fillPlaceholders(r.template.subject, r.values),
    text: emailBody(r.template.body, r.values).text,
  };
}

/**
 * Automatic emails sent so far today (UTC), counted against the daily limit. Sign-in links are not counted and
 * never held back: people must always be able to sign in.
 */
export async function sentToday(db: Database): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(emailSends)
    .where(
      and(
        eq(emailSends.status, "sent"),
        sql`${emailSends.kind} <> 'signIn'`,
        sql`${emailSends.sentAt} >= date_trunc('day', now())`,
      ),
    );
  return row?.n ?? 0;
}

/** What a pass over the queue did, and why it stopped early, if it did (decision 0063). */
export type QueuePass = {
  sent: number;
  failed: number;
  stopped?: "empty" | "limit" | "rate" | "daily" | "paused" | "time";
};

/** A time a pass stops at, between two emails, putting back the rest it claimed (a timed run's allowance). */
export type PassDeadline = { at: number; clock: () => number };

/**
 * Sends up to `limit` due emails. Safe to run from several places at once: each email is claimed first. Stops early,
 * and says why, when nothing is due, the site's daily limit is reached, or the email service says it is sending too
 * fast or its daily quota is used; the emails it had claimed but not sent are put back to go on the next run, with no
 * try counted against them.
 */
export async function processEmailQueue(
  services: QueueServices,
  limit = 25,
  deadline?: PassDeadline,
): Promise<QueuePass> {
  const { db } = services;
  // The visitor demo sends no email at all (decision 0030).
  if (services.demoVisitors) return { sent: 0, failed: 0 };
  // The email service said today's quota is used: nothing is tried until tomorrow (decision 0063).
  if (pausedNow(await readPace(db))) return { sent: 0, failed: 0, stopped: "paused" };
  // Past the day's limit, emails wait in the queue until tomorrow rather than being sent or dropped.
  const room = (await loadSettings(db, services.siteName)).emailLimit.perDay - (await sentToday(db));
  if (room <= 0) return { sent: 0, failed: 0, stopped: "limit" };
  limit = Math.min(limit, room);
  // Times come from the database clock only: the server's own clock can differ from it, and a row queued
  // a fraction of a millisecond ago must count as due.
  const claimed = await db.transaction(async (tx) => {
    const due = await tx
      .select({ id: emailSends.id })
      .from(emailSends)
      .where(and(eq(emailSends.status, "queued"), lte(emailSends.nextAttemptAt, sql`now()`)))
      .orderBy(asc(emailSends.createdAt))
      .limit(limit)
      .for("update", { skipLocked: true });
    if (due.length === 0) return [];
    const ids = due.map((d) => d.id);
    // Push them back a little while they are being sent, so another run does not pick them up too.
    await tx
      .update(emailSends)
      .set({ nextAttemptAt: sql`now() + interval '2 minutes'` })
      .where(inArray(emailSends.id, ids));
    return ids;
  });
  if (claimed.length === 0) return { sent: 0, failed: 0, stopped: "empty" };

  const rows = await db
    .select({
      id: emailSends.id,
      kind: emailSends.kind,
      userId: emailSends.userId,
      toEmail: emailSends.toEmail,
      attempts: emailSends.attempts,
      actorId: emailSends.actorId,
      data: emailSends.data,
      tries: emailSends.tries,
      name: user.name,
      banned: user.banned,
      groupName: groups.name,
    })
    .from(emailSends)
    .leftJoin(user, eq(user.id, emailSends.userId))
    .leftJoin(groups, eq(groups.id, emailSends.groupId))
    .where(inArray(emailSends.id, claimed))
    .orderBy(asc(emailSends.createdAt));
  const settings = await loadSettings(db, services.siteName);
  // On a demonstration site, only emails a member of staff starts go out: none that a demo administrator starts,
  // and no automatic ones (docs/features/demo-site.md).
  const actorIds = [...new Set(rows.map((r) => r.actorId).filter((id): id is string => Boolean(id)))];
  const demoActors = new Set(
    settings.demo.on && actorIds.length
      ? (
          await db
            .select({ id: user.id })
            .from(user)
            .where(and(inArray(user.id, actorIds), eq(user.role, DEMO_ADMIN)))
        ).map((u) => u.id)
      : [],
  );
  let sent = 0;
  let failed = 0;
  // The emails this pass claimed from `from` on go back in the queue as they were, due at once, with no try counted.
  const putBack = async (from: number) => {
    const rest = rows.slice(from).map((r) => r.id);
    if (rest.length)
      await db
        .update(emailSends)
        .set({ nextAttemptAt: sql`now()` })
        .where(and(inArray(emailSends.id, rest), eq(emailSends.status, "queued")));
    return rest.length;
  };
  for (const [index, row] of rows.entries()) {
    // A timed run's allowance is used: the rest wait for the next run.
    if (deadline && deadline.clock() >= deadline.at) {
      await putBack(index);
      return { sent, failed, stopped: "time" };
    }
    const skip = async (reason: string) =>
      db.update(emailSends).set({ status: "skipped", lastError: reason }).where(eq(emailSends.id, row.id));
    if (row.banned || row.name === null) {
      await skip("Deactivated or removed before sending.");
      continue;
    }
    if (settings.demo.on && (row.actorId === null || demoActors.has(row.actorId))) {
      await skip(
        row.actorId === null
          ? "Not sent: this is a demonstration site, which sends no automatic emails."
          : "Not sent: started by a demo administrator on a demonstration site.",
      );
      continue;
    }
    const isTest = Boolean((row.data as { test?: boolean } | null)?.test);
    // Automatic emails switched off after they were queued are not sent.
    if (
      isEmailKey(row.kind) &&
      row.kind !== "signIn" &&
      !alwaysSent(row.kind) &&
      row.actorId === null &&
      !settings.notifications[row.kind].on
    ) {
      await skip("Switched off before sending.");
      continue;
    }
    let subject = "";
    let text = "";
    try {
      const r = await renderQueued(services, settings, { ...row, name: row.name });
      const message = templatedEmail({
        to: row.toEmail,
        template: r.template,
        values: r.values,
        colours: { background: settings.branding.primaryColour, text: settings.branding.primaryTextColour },
        brand: emailBrandFor(settings, services.baseURL),
        footer: emailFooter({
          kind: row.kind,
          optOut: isEmailKey(row.kind) && row.kind !== "signIn" && settings.notifications[row.kind].optOut,
          site: settings.site.name,
          baseURL: services.baseURL,
        }),
      });
      if (isTest) message.subject = `[Test] ${message.subject}`;
      subject = message.subject;
      text = message.text;
      await sendFromSite(
        services.email,
        {
          ...message,
          ...(r.cc.length ? { cc: r.cc } : {}),
          ...(settings.site.supportEmail ? { replyTo: settings.site.supportEmail } : {}),
          ...(r.attachments.length ? { attachments: r.attachments } : {}),
        },
        settings.emailLook,
        settings.site.name,
      );
      await db
        .update(emailSends)
        .set({ status: "sent", sentAt: new Date(), lastError: null, subject, body: text })
        .where(eq(emailSends.id, row.id));
      if (row.kind === "welcome" || row.kind === "lead-welcome")
        await db.insert(auditEvents).values({
          actorId: row.actorId,
          actorKind: "person",
          action: row.kind === "lead-welcome" ? "email.lead-welcome" : "email.welcome",
          target: row.toEmail,
          details: { emailId: row.id },
        });
      sent++;
    } catch (error) {
      // An address no email can reach is not tried again (app/config/undeliverable.ts).
      if ((error as Error | null)?.name === "UndeliverableAddressError") {
        await skip((error as Error).message);
        continue;
      }
      // The service is sending too fast, or has used its daily quota (decision 0063): this email and the rest this
      // pass claimed go back in the queue as they were, due at once, and are sent on a later run. Nothing about the
      // email was wrong, so no try is counted.
      const reached = providerLimit(error);
      if (reached) {
        const back = await putBack(index);
        await recordProviderLimit(db, reached);
        logWarning("email.provider-limit", { limit: reached, sent, putBack: back });
        return { sent, failed, stopped: reached };
      }
      const attempts = row.attempts + 1;
      const wait = WAITS[Math.min(attempts - 1, WAITS.length - 1)] ?? 21600;
      const giveUp = attempts >= MAX_ATTEMPTS;
      const reason = String((error as Error)?.message ?? error).slice(0, 500);
      const tries = [...((row.tries as unknown[]) ?? []), { at: new Date().toISOString(), error: reason }];
      await db
        .update(emailSends)
        .set({
          attempts,
          status: giveUp ? "failed" : "queued",
          nextAttemptAt: sql`now() + make_interval(secs => ${attempts > WAITS.length ? 21600 : wait})`,
          lastError: reason,
          tries,
          ...(subject ? { subject, body: text } : {}),
        })
        .where(eq(emailSends.id, row.id));
      if (giveUp) failed++;
    }
  }
  return { sent, failed };
}

/**
 * A timed run of the queue (decision 0063): sends as many due emails as it can, a few at a time, until nothing more
 * is due, the run's time allowance is used, it has sent its most for now, the site's daily limit is reached, or the
 * email service says it is sending too fast or its daily quota is used. The pace is kept for the next run: halved
 * after "too fast", built back up after runs that go well. `clock` is for tests.
 */
export async function runEmailQueue(
  services: QueueServices,
  host: HostPace & { runsPerHour: number },
  clock: () => number = Date.now,
): Promise<{ sent: number; failed: number; stopped: RunStop }> {
  if (services.demoVisitors) return { sent: 0, failed: 0, stopped: "empty" };
  const started = clock();
  const pace = await readPace(services.db);
  const most = Math.min(host.maxPerRun, pace.perRun ?? host.maxPerRun);
  let sent = 0;
  let failed = 0;
  let stopped: RunStop = "cap";
  for (;;) {
    if (sent >= most) {
      stopped = "cap";
      break;
    }
    if (clock() - started >= host.budgetMs) {
      stopped = "time";
      break;
    }
    const pass = await processEmailQueue(services, Math.min(CHUNK, most - sent), {
      at: started + host.budgetMs,
      clock,
    });
    sent += pass.sent;
    failed += pass.failed;
    if (pass.stopped) {
      stopped = pass.stopped;
      break;
    }
  }
  // Read again: a "too fast" or "quota used" answer during the run has been recorded since.
  const now = await readPace(services.db);
  await writePace(services.db, {
    ...now,
    perRun: nextPerRun(pace.perRun, host.maxPerRun, { stopped, sent }),
    lastRun: {
      at: new Date(clock()).toISOString(),
      sent,
      stopped,
      maxPerRun: host.maxPerRun,
      runsPerHour: host.runsPerHour,
    },
  });
  return { sent, failed, stopped };
}

/**
 * Records a sign-in email, sent straight away, without its link: the plain sign-in email, or one that carries the
 * link in its place (`kind`, such as a purchase's "Course bought").
 */
export async function logSignIn(
  db: Database,
  input: { email: string; subject: string; text: string; link: string; error?: string; kind?: LogKind },
) {
  const [person] = await db
    .select({ id: user.id })
    .from(user)
    .where(await emailIs(input.email))
    .limit(1);
  const body = input.text.split(input.link).join("[sign-in link removed]");
  await db.insert(emailSends).values({
    batchId: crypto.randomUUID(),
    kind: input.kind ?? "signIn",
    userId: person?.id ?? null,
    toEmail: input.email,
    toHash: await addressHash(input.email),
    status: input.error ? "failed" : "sent",
    attempts: 1,
    sentAt: input.error ? null : new Date(),
    lastError: input.error ?? null,
    tries: input.error ? [{ at: new Date().toISOString(), error: input.error }] : [],
    subject: input.subject,
    body,
  });
}

export async function batchProgress(db: Database, batchId: string) {
  if (!/^[0-9a-f-]{36}$/.test(batchId)) return null;
  const rows = await db
    .select({ status: emailSends.status, n: count() })
    .from(emailSends)
    .where(eq(emailSends.batchId, batchId))
    .groupBy(emailSends.status);
  const by = Object.fromEntries(rows.map((r) => [r.status, r.n]));
  const total = rows.reduce((t, r) => t + r.n, 0);
  return {
    total,
    sent: by.sent ?? 0,
    queued: by.queued ?? 0,
    failed: by.failed ?? 0,
    skipped: by.skipped ?? 0,
  };
}
