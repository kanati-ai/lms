import { sql } from "drizzle-orm";
import { type LogFilters, PAGE_SIZE, PERIODS, STATUSES, type Status } from "~/config/email-log";
import { type LogKind, logLabels } from "~/config/notifications";
import type { Actor } from "~/config/store.server";
import { auditEvents } from "~/db/schema";
import type { Database } from "~/server/db";
import { toCsv } from "~/server/people-admin.server";
import { emailHashesOf, peopleMatching } from "~/server/people-store.server";

/** The email log (docs/features/notifications-and-email-log.md): totals, the list, one email, resending. */

const DAY = 86_400_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function rows<T>(db: Database, query: ReturnType<typeof sql>): Promise<T[]> {
  return ((await db.execute(query)) as unknown as { rows: T[] }).rows;
}

/** A list of values for "in (...)"; never empty (callers check first). */
const inList = (values: readonly string[]) =>
  sql`(${sql.join(
    values.map((v) => sql`${v}`),
    sql`, `,
  )})`;

export function filtersFrom(params: URLSearchParams): LogFilters {
  const status = params.get("status") ?? "";
  const days = Number(params.get("days") ?? 30);
  const kind = params.get("kind") ?? "";
  const group = params.get("group") ?? "";
  return {
    q: (params.get("q") ?? "").trim().slice(0, 100),
    status: status in STATUSES ? (status as Status) : "",
    kind: kind in logLabels ? kind : "",
    group: UUID.test(group) ? group : "",
    days: (PERIODS as readonly number[]).includes(days) ? days : 30,
    page: Math.max(1, Math.floor(Number(params.get("page") ?? 1)) || 1),
  };
}

async function where(f: LogFilters, now: Date) {
  const parts = [sql`s.created_at >= ${new Date(now.getTime() - f.days * DAY)}`];
  if (f.status) parts.push(sql`s.status = ${f.status}`);
  if (f.kind) parts.push(sql`s.kind = ${f.kind}`);
  if (f.group)
    parts.push(
      sql`exists (select 1 from group_members m where m.user_id = s.user_id and m.group_id = ${f.group}::uuid)`,
    );
  if (f.q) {
    // Names and addresses are stored encrypted, so a person is found by whole words of their name or their whole
    // address, and an email by the hash of the whole address it went to (decision 0059).
    const hashes = await emailHashesOf(f.q);
    parts.push(
      sql`(s.to_hash in (${sql.join(
        hashes.map((h) => sql`${h}`),
        sql`, `,
      )}) or ${await peopleMatching(f.q, sql`s.user_id`)})`,
    );
  }
  return sql.join(parts, sql` and `);
}

export type LogRow = {
  id: string;
  at: string;
  to: string;
  name: string | null;
  userId: string | null;
  kind: string;
  label: string;
  about: string;
  status: Status;
  reason: string | null;
  attempts: number;
  nextTry: string | null;
  by: string;
};

const aboutOf = (kind: string, data: Record<string, unknown> | null, subject: string | null) => {
  const course = data?.course ? String(data.course) : "";
  if (course) return `${logLabels[kind as LogKind] ?? kind}: ${course}`;
  return subject && kind !== "signIn" ? subject : (logLabels[kind as LogKind] ?? kind);
};

function byOf(r: { actor_name: string | null; actor_id: string | null; kind: string; data: unknown }) {
  const d = (r.data ?? {}) as { test?: boolean; by?: string };
  if (d.test) return `Test, by ${r.actor_name ?? "an administrator"}`;
  if (r.kind === "signIn") return "Asked by them";
  if (r.actor_id)
    return d.by === "hand"
      ? `${r.actor_name ?? "An administrator"}, Remind them`
      : (r.actor_name ?? "An administrator");
  return "Automatic";
}

type Raw = {
  id: string;
  created_at: Date;
  to_email: string;
  name: string | null;
  user_id: string | null;
  kind: string;
  status: Status;
  last_error: string | null;
  attempts: number;
  next_attempt_at: Date;
  actor_id: string | null;
  actor_name: string | null;
  data: Record<string, unknown> | null;
  subject: string | null;
};

const toRow = (r: Raw): LogRow => ({
  id: r.id,
  at: new Date(r.created_at).toISOString(),
  to: r.to_email,
  name: r.name,
  userId: r.user_id,
  kind: r.kind,
  label: logLabels[r.kind as LogKind] ?? r.kind,
  about: aboutOf(r.kind, r.data, r.subject),
  status: r.status,
  reason: r.last_error,
  attempts: Number(r.attempts),
  nextTry: r.status === "queued" ? new Date(r.next_attempt_at).toISOString() : null,
  by: byOf(r),
});

const SELECT = sql`select s.id, s.created_at, s.to_email, u.name, s.user_id, s.kind, s.status, s.last_error,
    s.attempts, s.next_attempt_at, s.actor_id, a.name as actor_name, s.data, s.subject
  from email_sends s left join "user" u on u.id = s.user_id left join "user" a on a.id = s.actor_id`;

export async function listLog(db: Database, f: LogFilters, now = new Date()) {
  const w = await where(f, now);
  const [total] = await rows<{ n: number }>(
    db,
    sql`select count(*)::int as n from email_sends s left join "user" u on u.id = s.user_id where ${w}`,
  );
  const list = await rows<Raw>(
    db,
    sql`${SELECT} where ${w} order by s.created_at desc, s.id limit ${PAGE_SIZE} offset ${(f.page - 1) * PAGE_SIZE}`,
  );
  return { total: Number(total?.n ?? 0), rows: list.map(toRow) };
}

/**
 * Where the emails the other filters leave stand, for the strip above the log: how many of them were sent, are
 * waiting, failed or were not sent. The status filter itself is left out, so every part can still be chosen.
 */
export async function logStanding(db: Database, f: LogFilters, now = new Date()) {
  const w = await where({ ...f, status: "" }, now);
  const list = await rows<{ status: Status; n: number }>(
    db,
    sql`select s.status, count(*)::int as n from email_sends s left join "user" u on u.id = s.user_id
        where ${w} group by s.status`,
  );
  const out: Record<Status, number> = { sent: 0, queued: 0, failed: 0, skipped: 0 };
  for (const r of list) if (r.status in out) out[r.status] = Number(r.n);
  return out;
}

/** The emails that match the filters, on every page, newest first: what "Select all" sends again. */
export async function logIds(db: Database, f: LogFilters, now = new Date(), limit = 500) {
  const list = await rows<{ id: string }>(
    db,
    sql`select s.id from email_sends s left join "user" u on u.id = s.user_id
        where ${await where(f, now)} order by s.created_at desc, s.id limit ${limit}`,
  );
  return list.map((r) => r.id);
}

export async function logStats(db: Database, now = new Date()) {
  const [r] = await rows<{ sent: number; waiting: number; failed: number }>(
    db,
    sql`select count(*) filter (where status = 'sent' and created_at >= ${new Date(now.getTime() - 30 * DAY)})::int as sent,
          count(*) filter (where status = 'queued')::int as waiting,
          count(*) filter (where status = 'failed')::int as failed
        from email_sends`,
  );
  return { sent: Number(r?.sent ?? 0), waiting: Number(r?.waiting ?? 0), failed: Number(r?.failed ?? 0) };
}

/** Recent sends of one kind of email, grouped as they went out. */
export async function recentBatches(db: Database, kind: string, limit = 5) {
  const list = await rows<{
    batch_id: string;
    at: Date;
    n: number;
    sent: number;
    failed: number;
    waiting: number;
    actor_name: string | null;
    by_hand: boolean;
    test: boolean;
  }>(
    db,
    sql`select s.batch_id, min(s.created_at) as at, count(*)::int as n,
          count(*) filter (where s.status = 'sent')::int as sent,
          count(*) filter (where s.status = 'failed')::int as failed,
          count(*) filter (where s.status = 'queued')::int as waiting,
          max(a.name) as actor_name, bool_or(s.data->>'by' = 'hand') as by_hand,
          bool_or(coalesce((s.data->>'test')::boolean, false)) as test
        from email_sends s left join "user" a on a.id = s.actor_id
        where s.kind = ${kind}
        group by s.batch_id order by min(s.created_at) desc limit ${limit}`,
  );
  return list.map((b) => ({
    at: new Date(b.at).toISOString(),
    people: Number(b.n),
    sent: Number(b.sent),
    failed: Number(b.failed),
    waiting: Number(b.waiting),
    by: b.test
      ? `Test, by ${b.actor_name ?? "an administrator"}`
      : b.actor_name
        ? `${b.by_hand ? "Remind them, " : ""}by ${b.actor_name}`
        : "Automatic",
  }));
}

/** One email in full: each try, the likely cause, its batch and what was sent. */
export async function logEntry(db: Database, id: string) {
  if (!UUID.test(id)) return null;
  const [r] = await rows<
    Raw & {
      tries: { at: string; error: string }[];
      body: string | null;
      batch_id: string;
      sent_at: Date | null;
    }
  >(
    db,
    sql`select s.id, s.created_at, s.to_email, u.name, s.user_id, s.kind, s.status, s.last_error, s.attempts,
          s.next_attempt_at, s.actor_id, a.name as actor_name, s.data, s.subject, s.tries, s.body, s.batch_id, s.sent_at
        from email_sends s left join "user" u on u.id = s.user_id left join "user" a on a.id = s.actor_id
        where s.id = ${id}`,
  );
  if (!r) return null;
  const [batch] = await rows<{ n: number; sent: number }>(
    db,
    sql`select count(*)::int as n, count(*) filter (where status = 'sent')::int as sent
        from email_sends where batch_id = ${r.batch_id}`,
  );
  return {
    ...toRow(r),
    subject: r.subject,
    body: r.body,
    sentAt: r.sent_at ? new Date(r.sent_at).toISOString() : null,
    tries: (r.tries ?? []).map((t) => ({ at: t.at, error: t.error })),
    cause: likelyCause(r.status, r.last_error, r.to_email),
    batch: { people: Number(batch?.n ?? 1), sent: Number(batch?.sent ?? 0) },
    canResend: r.kind !== "signIn" && r.user_id !== null,
  };
}

const TYPOS: Record<string, string> = {
  exmaple: "example",
  gmial: "gmail",
  gamil: "gmail",
  gmai: "gmail",
  hotmial: "hotmail",
  hotmal: "hotmail",
  outlok: "outlook",
  yaho: "yahoo",
};

/** Why an email probably did not arrive, in plain words. */
export function likelyCause(status: string, error: string | null, email: string): string | null {
  if (status === "sent") return null;
  if (status === "skipped") return error;
  const domain = email.split("@")[1]?.toLowerCase() ?? "";
  const typo = Object.keys(TYPOS).find((t) => domain.split(".").includes(t));
  if (typo)
    return `The address looks mistyped: "${typo}" is probably "${TYPOS[typo]}". Correct it on the person's page, then send it again.`;
  const e = (error ?? "").toLowerCase();
  if (/recipient|not exist|no such|unknown user|invalid|mailbox|address/.test(e))
    return "The address may be wrong or no longer in use. Check it on the person's page, then send it again.";
  if (/limit|quota|rate|too many/.test(e))
    return "The email service's sending limit was reached. It is tried again automatically.";
  if (/sender|not verified|domain/.test(e))
    return "The site's sending address is not set up with the email service. Ask whoever runs the site.";
  if (status === "queued") return "It is tried again automatically, with longer waits between tries.";
  return error ? `The email service refused it: ${error}` : null;
}

/** Sends these emails again: failed or not-sent ones are retried as they are; sent ones are sent as a new copy. */
export async function resend(db: Database, actor: Actor, ids: string[]) {
  const list = ids.filter((id) => UUID.test(id));
  if (list.length === 0) return { ok: false as const, message: "Tick at least one email." };
  const again = (
    await rows<{ id: string }>(
      db,
      sql`update email_sends set status = 'queued', attempts = 0, next_attempt_at = now(), last_error = null
          where id in ${inList(list)} and status in ('failed', 'skipped') and kind <> 'signIn' and user_id is not null
          returning id`,
    )
  ).length;
  const copied = (
    await rows<{ id: string }>(
      db,
      sql`insert into email_sends (batch_id, kind, user_id, group_id, to_email, to_hash, actor_id, data)
          select gen_random_uuid(), s.kind, s.user_id, s.group_id, coalesce(u.email, s.to_email),
            coalesce(u.email_hash, s.to_hash), ${actor.id}, s.data
          from email_sends s join "user" u on u.id = s.user_id
          where s.id in ${inList(list)} and s.status = 'sent' and s.kind <> 'signIn'
          returning id`,
    )
  ).length;
  // Retried emails go to the person's current address, in case it was corrected.
  await db.execute(
    sql`update email_sends s set to_email = u.email, to_hash = u.email_hash from "user" u
        where u.id = s.user_id and s.id in ${inList(list)} and s.status = 'queued'`,
  );
  const n = again + copied;
  if (n === 0)
    return { ok: false as const, message: "Those emails cannot be sent again (sign-in links expire)." };
  await db.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: actor.kind,
    action: "email.resend",
    target: `${n} ${n === 1 ? "email" : "emails"}`,
    details: { ids: list },
  });
  return { ok: true as const, message: `${n} ${n === 1 ? "email is" : "emails are"} being sent again.` };
}

export async function retryAllFailed(db: Database, actor: Actor) {
  const ids = (
    await rows<{ id: string }>(
      db,
      sql`select id from email_sends where status = 'failed' and kind <> 'signIn'`,
    )
  ).map((r) => r.id);
  if (ids.length === 0) return { ok: false as const, message: "No failed emails to try again." };
  return resend(db, actor, ids);
}

/** The filtered log as a spreadsheet (CSV), up to 10,000 rows. */
export async function logCsv(db: Database, f: LogFilters, now = new Date()) {
  const list = await rows<Raw>(
    db,
    sql`${SELECT} where ${await where(f, now)} order by s.created_at desc limit 10000`,
  );
  const header = ["When", "To", "Name", "Email", "Status", "Reason", "Tries", "Sent by"];
  return toCsv([
    header,
    ...list
      .map(toRow)
      .map((r) => [
        r.at,
        r.to,
        r.name ?? "",
        r.about,
        STATUSES[r.status] ?? r.status,
        r.reason ?? "",
        String(r.attempts),
        r.by,
      ]),
  ]);
}

/** A person's emails, newest first, and those they have turned off. */
export async function personEmails(db: Database, userId: string) {
  const list = await rows<Raw>(
    db,
    sql`${SELECT} where s.user_id = ${userId} order by s.created_at desc limit 50`,
  );
  const [pref] = await rows<{ off: string[] }>(
    db,
    sql`select off from email_preferences where user_id = ${userId}`,
  );
  return {
    rows: list.map(toRow),
    off: (pref?.off ?? []).map((k) => logLabels[k as LogKind] ?? k),
  };
}

export { type LogFilters, PAGE_SIZE, PERIODS, STATUSES, type Status };
