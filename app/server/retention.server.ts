import { sql } from "drizzle-orm";
import { RETENTION_INFO, RETENTION_KEYS, type Retention, type RetentionKey } from "~/config/retention";
import { auditEvents } from "~/db/schema";
import { integrationsClearOut } from "~/integrations/registry.server";
import { endClaudeConnections } from "~/server/claude-connect.server";
import type { Database } from "~/server/db";
import { eraseIdentity } from "~/server/personal-data.server";

/**
 * The clear-out (docs/features/admin-completion.md, section 7): each kind of record past its time is
 * deleted. The same conditions give the page's preview, so what it says is what the clear-out does.
 */

const MONTH = 30.44 * 86_400_000;
const cutoff = (now: Date, months: number) => new Date(now.getTime() - months * MONTH);

/** An enrolment's last activity: enrolling, starting, finishing, any item done, any exam attempt. */
const lastActivity = sql`greatest(
  e.enrolled_at, e.started_at, e.completed_at,
  (select max(p.done_at) from item_progress p where p.enrolment_id = e.id),
  (select max(coalesce(a.submitted_at, a.started_at)) from exam_attempts a where a.user_id = e.user_id and a.course_id = e.course_id)
)`;

function conditions(r: Retention, now: Date): Partial<Record<RetentionKey, ReturnType<typeof sql>>> {
  const out: Partial<Record<RetentionKey, ReturnType<typeof sql>>> = {};
  if (r.learning !== null) out.learning = sql`${lastActivity} < ${cutoff(now, r.learning)}`;
  if (r.unusedAccounts !== null) {
    const before = cutoff(now, r.unusedAccounts);
    out.unusedAccounts = sql`coalesce(u.banned, false) = true and u.updated_at < ${before}
      and not exists (select 1 from sign_in_events s where s.user_id = u.id and s.at >= ${before})
      and not exists (select 1 from session x where x.user_id = u.id and x.updated_at >= ${before})`;
  }
  if (r.emailLog !== null) out.emailLog = sql`x.created_at < ${cutoff(now, r.emailLog)}`;
  if (r.examAnswers !== null)
    out.examAnswers = sql`a.submitted_at is not null and a.submitted_at < ${cutoff(now, r.examAnswers)}
      and a.questions <> '[]'::jsonb`;
  if (r.reviewComments !== null)
    out.reviewComments = sql`exists (select 1 from review_rounds rr where rr.id = c.round_id
      and rr.closed_at is not null and rr.closed_at < ${cutoff(now, r.reviewComments)})`;
  if (r.audit !== null) out.audit = sql`ev.occurred_at < ${cutoff(now, r.audit)}`;
  return out;
}

const FROM: Record<RetentionKey, ReturnType<typeof sql>> = {
  learning: sql`enrolments e`,
  unusedAccounts: sql`"user" u`,
  emailLog: sql`email_sends x`,
  examAnswers: sql`exam_attempts a`,
  reviewComments: sql`review_comments c`,
  audit: sql`audit_events ev`,
};

async function rows<T>(db: Database, query: ReturnType<typeof sql>): Promise<T[]> {
  return ((await db.execute(query)) as unknown as { rows: T[] }).rows;
}

/** How many records the clear-out would delete now, for each kind. */
export async function retentionPreview(db: Database, r: Retention, now = new Date()) {
  const where = conditions(r, now);
  const out = {} as Record<RetentionKey, number | null>;
  for (const k of RETENTION_KEYS) {
    const w = where[k];
    out[k] = w
      ? Number(
          (await rows<{ n: number }>(db, sql`select count(*)::int as n from ${FROM[k]} where ${w}`))[0]?.n ??
            0,
        )
      : null;
  }
  return out;
}

/** Up to 50 of the records that would go, described, for the page's "See what will go". */
export async function retentionSample(db: Database, r: Retention, now = new Date()) {
  const where = conditions(r, now);
  const lines: { kind: string; text: string }[] = [];
  // Names are stored encrypted, so each line is put together here from the opened parts (decision 0059).
  const add = async (
    k: RetentionKey,
    query: ReturnType<typeof sql>,
    text?: (x: Record<string, string>) => string,
  ) => {
    for (const x of await rows<Record<string, string>>(db, query))
      lines.push({ kind: RETENTION_INFO[k].label, text: text ? text(x) : String(x.text) });
  };
  if (where.learning)
    await add(
      "learning",
      sql`select u.name, c.title from enrolments e join "user" u on u.id = e.user_id
          join courses c on c.id = e.course_id where ${where.learning} limit 20`,
      (x) => `${x.name}: ${x.title}`,
    );
  if (where.unusedAccounts)
    await add(
      "unusedAccounts",
      sql`select u.name, u.email from "user" u where ${where.unusedAccounts} limit 20`,
      (x) => `${x.name} (${x.email})`,
    );
  return lines;
}

/**
 * An unused account goes with everything held about it, through the same erasure as deleting a person
 * (docs/features/person-page.md, "Deleting"): their Claude connections end first, so each is recorded; then
 * their name and email address go from everywhere, including other people's records. Unlike deleting a person,
 * the account row and the learning records kept under it go too, so only "who did it" on other people's records
 * and in the audit log keeps their id.
 */
async function removeAccount(db: Database, p: { id: string; name: string; email: string }, secret?: string) {
  await db.transaction(async (tx) => {
    await endClaudeConnections(tx, null, { userIds: [p.id] }, "deleted");
    await eraseIdentity(tx, p, null, secret);
    // Exam attempts take what was recorded during them, result changes and integrity checks with them.
    await tx.execute(sql`delete from exam_attempts where user_id = ${p.id}`);
    await tx.execute(sql`delete from scorm_attempts where user_id = ${p.id}`);
    await tx.execute(sql`delete from question_responses where user_id = ${p.id}`);
    // Enrolments (with their progress), time learning and requests to delete go with the account itself.
    await tx.execute(sql`delete from "user" where id = ${p.id}`);
  });
}

/**
 * Deletes every record past its time and records how many in the audit log (only when something went).
 * Learning records go with their progress, exam attempts and certificates; exam answers are cleared but the
 * result stays; unused accounts go with everything held about them.
 */
export async function clearOut(db: Database, r: Retention, now = new Date(), secret?: string) {
  const where = conditions(r, now);
  const done: Partial<Record<RetentionKey, number>> = {};
  const count = (res: unknown) => (res as { rowCount?: number | null }).rowCount ?? 0;
  if (where.learning) {
    const old = await rows<{ id: string; user_id: string; course_id: string }>(
      db,
      sql`select e.id, e.user_id, e.course_id from enrolments e where ${where.learning} limit 5000`,
    );
    for (const e of old) {
      await db.execute(
        sql`delete from exam_attempts where user_id = ${e.user_id} and course_id = ${e.course_id}`,
      );
      await db.execute(
        sql`delete from certificates where user_id = ${e.user_id} and course_id = ${e.course_id}`,
      );
      await db.execute(sql`delete from enrolments where id = ${e.id}`);
    }
    if (old.length) done.learning = old.length;
  }
  if (where.unusedAccounts) {
    const people = await rows<{ id: string; name: string; email: string }>(
      db,
      sql`select u.id, u.name, u.email from "user" u where ${where.unusedAccounts} limit 5000`,
    );
    for (const p of people) await removeAccount(db, p, secret);
    if (people.length) done.unusedAccounts = people.length;
  }
  if (where.emailLog) {
    const n = count(await db.execute(sql`delete from email_sends x where ${where.emailLog}`));
    if (n) done.emailLog = n;
  }
  if (where.examAnswers) {
    const ids = (
      await rows<{ id: string }>(
        db,
        sql`select a.id from exam_attempts a where ${where.examAnswers} limit 5000`,
      )
    ).map((x) => x.id);
    if (ids.length) {
      const list = sql.join(
        ids.map((id) => sql`${id}::uuid`),
        sql`, `,
      );
      await db.execute(sql`delete from exam_attempt_events where attempt_id in (${list})`);
      await db.execute(
        sql`update exam_attempts set questions = '[]'::jsonb, answers = '{}'::jsonb where id in (${list})`,
      );
      done.examAnswers = ids.length;
    }
    // Each answer as kept for question statistics goes too, by the same date.
    await db.execute(
      sql`delete from question_responses where context = 'exam' and answered_at < ${cutoff(now, r.examAnswers ?? 0)}`,
    );
  }
  if (where.reviewComments) {
    // What reviewers attached goes with the comments, and their references with the round (decision 0057): the
    // files are queued, and deleted from storage by the hourly job, which holds the storage.
    const ended = sql`select rr.id from review_rounds rr
      where rr.closed_at is not null and rr.closed_at < ${cutoff(now, r.reviewComments ?? 0)}`;
    await db.execute(sql`insert into storage_deletions (key)
      select a.file_key from review_attachments a
      where a.file_key is not null
        and (a.comment_id in (select c.id from review_comments c where ${where.reviewComments})
          or (a.comment_id is null and a.round_id in (${ended})))
      on conflict do nothing`);
    await db.execute(
      sql`delete from review_attachments a where a.comment_id is null and a.round_id in (${ended})`,
    );
    const n = count(await db.execute(sql`delete from review_comments c where ${where.reviewComments}`));
    if (n) done.reviewComments = n;
  }
  if (where.audit) {
    const n = count(await db.execute(sql`delete from audit_events ev where ${where.audit}`));
    if (n) done.audit = n;
  }
  // Records the Integrations package keeps (decision 42), by their own keeping periods.
  for (const [k, n] of Object.entries(await integrationsClearOut(db, r, now)))
    if (n) done[k as RetentionKey] = n;
  if (Object.keys(done).length > 0)
    await db.insert(auditEvents).values({
      actorKind: "system",
      action: "retention.clear-out",
      target: Object.entries(done)
        .map(([k, n]) => `${RETENTION_INFO[k as RetentionKey]?.label ?? k}: ${n}`)
        .join("; "),
      details: done,
    });
  return done;
}
