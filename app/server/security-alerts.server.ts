import { eq, inArray, sql } from "drizzle-orm";
import { userTypeOf } from "~/config/permissions";
import { ALERT_INFO, type AlertKind } from "~/config/security-alerts";
import { loadSettings } from "~/config/store.server";
import { auditEvents, user } from "~/db/schema";
import type { Database } from "~/server/db";
import { queueSecurityNotice } from "~/server/email-queue.server";
import { logError, logWarning, safePath } from "~/server/log";
import { alertFor, type SecurityEvent, securityEventFor, sourceTag } from "~/server/security-events";

/**
 * Security records and alerts (docs/it/logs-and-alerts.md). Every security event is written to the log in the one
 * format, with who, what and when, and counted for its alert: when the count in the hour passes the number set in
 * Security alerts, the named administrators get an email with fixed wording and the audit log records the alert.
 */

/** A security event as it is recorded. */
export type SecurityRecord = SecurityEvent & {
  method?: string;
  /** The page or address, its path only. */
  path?: string;
  status?: number;
  /** The signed-in person's id, if anyone was signed in; never their name or email. */
  person?: string | null;
  /** A tag for the address the request came from (security-events.ts, sourceTag); never the address. */
  source?: string | null;
};

type Options = {
  /** The site's name from the hosting, for the settings' defaults. */
  siteName?: string;
  /** False on the visitor demo, which keeps nothing and sends no email. */
  count?: boolean;
};

/** Writes a security event to the log and counts it towards its alert. Never throws: a record must not break a page. */
export async function recordSecurityEvent(db: Database, record: SecurityRecord, options: Options) {
  logWarning(record.kind, {
    reason: record.reason,
    ...(record.method ? { method: record.method } : {}),
    ...(record.path ? { path: safePath(record.path) } : {}),
    ...(record.status ? { status: record.status } : {}),
    person: record.person ?? null,
    source: record.source ?? null,
  });
  if (options.count === false) return;
  await countTowardsAlert(db, alertFor(record.kind), options.siteName).catch((error) =>
    logError("security.alert", error, { failed: true }),
  );
}

/**
 * Counts `amount` things towards one kind of alert, in a window of an hour, and raises the alert once, as the count
 * passes the number set for it. A single statement, so requests at the same moment cannot both raise it or both
 * miss it. Returns the count, or null when that kind raises no alert.
 */
export async function countTowardsAlert(
  db: Database,
  kind: AlertKind,
  siteName?: string,
  amount = 1,
): Promise<number | null> {
  const settings = await loadSettings(db, siteName);
  const threshold = settings.securityAlerts[kind];
  if (!threshold || amount < 1) return null;
  const result = await db.execute<{ count: number }>(sql`
    insert into request_limits (key, window_start, count) values (${`security-alert:${kind}`}, now(), ${amount})
    on conflict (key) do update set
      count = case when request_limits.window_start < now() - interval '1 hour'
                   then ${amount} else request_limits.count + ${amount} end,
      window_start = case when request_limits.window_start < now() - interval '1 hour'
                   then now() else request_limits.window_start end
    returning count`);
  const count = Number(result.rows[0]?.count ?? 0);
  if (count >= threshold && count - amount < threshold)
    await raiseAlert(db, settings, kind, count, threshold);
  return count;
}

type LoadedSettings = Awaited<ReturnType<typeof loadSettings>>;

/**
 * Who is told: the people named in Security alerts who can see the audit log and are not deactivated; with nobody
 * named, or nobody named still able to, every administrator.
 */
export async function alertRecipients(db: Database, settings: LoadedSettings) {
  const custom = settings.userTypes.custom;
  const able = (r: { role: string | null; banned: boolean | null }) =>
    !r.banned && r.role !== "demo-admin" && userTypeOf(r.role, custom).permissions.includes("audit.view");
  const fields = { id: user.id, email: user.email, role: user.role, banned: user.banned };
  const named = settings.securityAlerts.people;
  if (named.length > 0) {
    const rows = (await db.select(fields).from(user).where(inArray(user.id, named))).filter(able);
    if (rows.length > 0) return rows;
  }
  return (await db.select(fields).from(user).where(eq(user.role, "admin"))).filter(able);
}

const UK_TIME = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

async function raiseAlert(
  db: Database,
  settings: LoadedSettings,
  kind: AlertKind,
  count: number,
  threshold: number,
) {
  const told = await alertRecipients(db, settings);
  const what = ALERT_INFO[kind].what;
  await db.insert(auditEvents).values({
    actorId: null,
    actorKind: "system",
    action: "security.alert",
    target: kind,
    details: { what, count, threshold, told: told.length },
  });
  for (const person of told)
    await queueSecurityNotice(db, null, {
      notice: "securityAlert",
      userId: person.id,
      toEmail: person.email,
      details: { count: String(count), what, time: UK_TIME.format(new Date()) },
    });
  logWarning("security.alert", { alert: kind, count, threshold, told: told.length });
}

/** What the host's entry point knows about a request once it is answered. */
export type Answered = {
  method: string;
  url: string;
  headers: Headers;
  /** The address it came from, as the host reports it (cf-connecting-ip). */
  address: string | null;
  status: number;
  location: string | null;
};

type SessionLookup = {
  api: { getSession(input: { headers: Headers }): Promise<{ user: { id: string } } | null> };
};

/**
 * Records the security event an answer shows, if any (security-events.ts): called by each host's entry point after
 * every answer, so every page, action and sign-in is covered. The person is looked up only for these answers.
 */
export async function noteAnswer(
  services: { db: Database; auth: SessionLookup; secret: string; siteName: string; demoVisitors?: boolean },
  answered: Answered,
) {
  const event = securityEventFor({
    method: answered.method,
    pathname: new URL(answered.url, "http://site.invalid").pathname,
    status: answered.status,
    location: answered.location,
  });
  if (!event) return;
  const person = await services.auth.api
    .getSession({ headers: answered.headers })
    .then((s) => s?.user.id ?? null)
    .catch(() => null);
  await recordSecurityEvent(
    services.db,
    {
      ...event,
      method: answered.method,
      path: answered.url,
      status: answered.status,
      person,
      source: await sourceTag(answered.address, services.secret),
    },
    { siteName: services.siteName, count: !services.demoVisitors },
  );
}

/** A sign-in refused where the answer alone does not show it (single sign-on's own checks, for one). */
export async function refusedSignIn(
  services: { db: Database; siteName: string; demoVisitors?: boolean },
  reason: string,
) {
  await recordSecurityEvent(
    services.db,
    { kind: "sign-in.refused", reason },
    { siteName: services.siteName, count: !services.demoVisitors },
  );
}

/**
 * A refusal the site answers as "not found", so as not to say what exists (a course the person may not see, a file
 * asked for while signed out): the answer alone looks like any missing page, so the refusal is recorded here, as a
 * refused access with who, what and when (ASVS 7.2.2, 7.1.3), and the answer to throw is returned.
 */
export async function refusedAsNotFound(
  services: {
    db: Database;
    secret: string;
    siteName: string;
    demoVisitors?: boolean;
    auth?: { api: { getSession(input: { headers: Headers }): Promise<{ user: { id: string } } | null> } };
  },
  request: Request,
  reason: string,
  message = "Not found",
): Promise<Response> {
  const person = services.auth
    ? await services.auth.api
        .getSession({ headers: request.headers })
        .then((s) => s?.user.id ?? null)
        .catch(() => null)
    : null;
  await recordSecurityEvent(
    services.db,
    {
      kind: "access.refused",
      reason,
      method: request.method,
      path: request.url,
      status: 404,
      person,
      source: await sourceTag(request.headers.get("cf-connecting-ip"), services.secret),
    },
    { siteName: services.siteName, count: !services.demoVisitors },
  ).catch((error) => logError("security.record", error));
  return new Response(message, { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
