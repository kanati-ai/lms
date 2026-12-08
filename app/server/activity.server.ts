import { and, eq, lt, sql } from "drizzle-orm";
import { loadSettings } from "~/config/store.server";
import { courseClaudeDrafts, learningTime, signInEvents } from "~/db/schema";
import { encryptPlainNotes } from "~/server/adjustment-notes.server";
import { encryptPlainCopies } from "~/server/copies-store.server";
import { siteSecretIfSet } from "~/server/crypto.server";
import type { Database } from "~/server/db";
import { pruneSessions } from "~/server/devices.server";
import { encryptPlainPeople } from "~/server/people-store.server";
import { pruneLimits } from "~/server/rate-limit.server";
import { encryptPlainResults } from "~/server/results-store.server";
import { clearOut } from "~/server/retention.server";
import { noteSecret } from "~/server/secret-age.server";
import { dateSigningKeys } from "~/server/signing-keys.server";
import { dateConnectionSecrets } from "~/server/xapi/admin.server";

/** How long sign-ins and learning time are kept unless Sign-in and sessions says otherwise. */
export const KEEP_DAYS = 730;
/** A gap longer than this starts a new learning session. */
const SESSION_GAP_MINUTES = 30;

/** Adds active time on a course page: at most a minute per report, so a page cannot claim more than it had. */
export async function recordTime(
  db: Database,
  userId: string,
  courseId: string,
  seconds: number,
  now = new Date(),
) {
  const add = Math.max(0, Math.min(60, Math.round(seconds)));
  if (add === 0) return;
  const day = now.toISOString().slice(0, 10);
  const gap = new Date(now.getTime() - SESSION_GAP_MINUTES * 60_000);
  // A new session when this is the first time today, or the last report was a while ago (on any day).
  const [recent] = await db
    .select({ at: sql<Date>`max(${learningTime.lastAt})` })
    .from(learningTime)
    .where(and(eq(learningTime.userId, userId), eq(learningTime.courseId, courseId)));
  const newSession = !recent?.at || new Date(recent.at).getTime() < gap.getTime();
  await db
    .insert(learningTime)
    .values({ userId, courseId, day, seconds: add, sessions: 1, lastAt: now })
    .onConflictDoUpdate({
      target: [learningTime.userId, learningTime.courseId, learningTime.day],
      set: {
        seconds: sql`${learningTime.seconds} + ${add}`,
        sessions: newSession ? sql`${learningTime.sessions} + 1` : learningTime.sessions,
        lastAt: now,
      },
    });
}

/**
 * Deletes sign-ins and learning time older than the keeping period (set on Sign-in and sessions), old email log
 * entries, and sessions and sign-in links that can no longer be used. Given the site's secret, it also encrypts
 * any exam adjustment note still stored as written (ASVS 6.1.2), and takes deleted accounts' names out of the
 * encrypted ones.
 *
 * Catching up on records stored before they were encrypted shares one time allowance (`catchUpMs`), so a large
 * backlog is worked through over several hourly runs and every run finishes well inside the 15 minutes a
 * scheduled run may take on Cloudflare (stress test at 10,000 learners, test DG2).
 */
export const CATCH_UP_MS = 3 * 60_000;

export async function pruneActivity(
  db: Database,
  now = new Date(),
  secret?: string,
  { catchUpMs = CATCH_UP_MS }: { catchUpMs?: number } = {},
) {
  const until = Date.now() + catchUpMs;
  const settings = await loadSettings(db);
  const keep = settings.sessions.keepDays ?? KEEP_DAYS;
  const cutoff = new Date(now.getTime() - keep * 86_400_000);
  await db.delete(signInEvents).where(lt(signInEvents.at, cutoff));
  // Request counts older than a day (security review M11).
  await pruneLimits(db);
  // Sessions that can no longer be used, and expired sign-in links and codes (security review M12).
  await pruneSessions(db, settings.sessions, now);
  await db.delete(learningTime).where(lt(learningTime.day, cutoff.toISOString().slice(0, 10)));
  // Everything else with a retention period, including the email log (docs/features/admin-completion.md, section 7).
  await clearOut(db, settings.retention, now, secret);
  // Drafts from an AI discarded before discarding deleted them at once (decision 0071).
  await db.delete(courseClaudeDrafts).where(eq(courseClaudeDrafts.status, "discarded"));
  if (secret) await encryptPlainNotes(db, secret);
  // The day the site's secret came into use, for the yearly reminder to change it.
  await noteSecret(db, now);
  // Names and email addresses stored before they were encrypted (ASVS 6.1.1, decision 0059), with the secret the
  // database layer opens them with.
  if (siteSecretIfSet()) await encryptPlainPeople(db, undefined, undefined, until);
  // And results (scores, passes, answers) stored before they were encrypted.
  if (siteSecretIfSet()) await encryptPlainResults(db, undefined, until);
  // And the copies of names and addresses other records keep (the audit log, the email log, help, reviews).
  if (siteSecretIfSet()) await encryptPlainCopies(db, undefined, undefined, until);
  // Signing keys made before they were given an end date get one, so the sign-in library replaces them in time.
  await dateSigningKeys(db);
  // And the record store's connection secrets, likewise.
  await dateConnectionSecrets(db);
  // Self sign-ups not completed within 7 days are removed (docs/features/sign-in-and-sessions.md). An account made
  // for someone who already has a course (a buyer, decision 42) is kept until they sign in, however long it takes.
  await db.execute(sql`
    delete from "user" u using self_signups s
    where s.user_id = u.id and s.completed_at is null
      and s.created_at < ${new Date(now.getTime() - 7 * 86_400_000)}
      and not exists (select 1 from enrolments e where e.user_id = u.id)`);
}
