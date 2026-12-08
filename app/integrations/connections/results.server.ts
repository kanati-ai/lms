import { and, asc, desc, eq, inArray, isNull, or, type SQL, sql } from "drizzle-orm";
import { certificateExpired } from "~/config/certificate-expiry";
import type { Course } from "~/config/course-model";
import { certificates, courses, enrolments, examAttempts, user } from "~/db/schema";
import type { Database } from "~/server/db";
import { certificateByNumber, enrolmentProgress, mapFew, versionDoc } from "~/server/learning.server";
import { emailIs, refHashesOf } from "~/server/people-store.server";
import { type Cursor, encodeCursor, type ResultsFilters } from "./results";
import { type integrationConnections, integrationPeople } from "./schema";

/**
 * What the Read results permission shows (decision 46): one result per person per course, for people enrolled on
 * the connection's courses, read the way the reports read them (`enrolmentProgress`), and certificates checked by
 * number with the facts the public check page shows. Exam questions and answers, notes and anything else about a
 * person are never read here. Deleted people are left out, as if they had never been enrolled.
 */

type Connection = typeof integrationConnections.$inferSelect;

export type ResultBody = {
  person: { id: string; email: string; externalRef: string | null };
  course: { id: string; title: string };
  state: "not-started" | "in-progress" | "completed";
  progressPercent: number;
  finalExam: {
    outcome: "passed" | "failed" | "not-taken";
    score: number | null;
    attemptsUsed: number;
  } | null;
  completedAt: string | null;
  certificate: { number: string; issuedAt: string; expiresAt: string | null } | null;
  cpdHours: number | null;
  updatedAt: string;
};

export type CertificateCheck = {
  number: string;
  awardedTo: string;
  courseTitle: string;
  organisation: string | null;
  cpdHours: number | null;
  completedAt: string;
  expiresAt: string | null;
  expired: boolean;
  /** When and why it was withdrawn, as its public check says (decision 0081); null while it stands. */
  withdrawn: { at: string; reason: string } | null;
};

const iso = (d: Date | null) => (d ? d.toISOString() : null);

/**
 * The enrolments a connection may see: on a course of this site (not a template) within its chosen courses, still
 * enrolled or completed (not left or taken off), and of a person who has not been deleted. Archived courses are in:
 * the results on them still stand.
 */
function visible(c: Connection): SQL[] {
  const conds: SQL[] = [
    eq(courses.isTemplate, false),
    inArray(enrolments.status, ["active", "completed"]),
    sql`${user.email} not like '%@deleted.invalid'`,
  ];
  if (c.courseIds) conds.push(c.courseIds.length ? inArray(enrolments.courseId, c.courseIds) : sql`false`);
  return conds;
}

/**
 * When a result last changed: enrolled, started, an item done, an exam started, handed in or its result changed, a
 * SCORM package saving, completed, reset, the certificate issued, or the connection's reference for the person.
 */
const changedAt = sql`greatest(
  ${enrolments.enrolledAt}, ${enrolments.startedAt}, ${enrolments.completedAt}, ${enrolments.resetAt},
  ${enrolments.endedAt}, ${integrationPeople.updatedAt},
  (select max(p.done_at) from item_progress p where p.enrolment_id = ${enrolments.id}),
  (select max(greatest(a.started_at, a.submitted_at)) from exam_attempts a
    where a.course_id = ${enrolments.courseId} and a.user_id = ${enrolments.userId}),
  (select max(x.changed_at) from exam_result_changes x join exam_attempts xa on xa.id = x.attempt_id
    where xa.course_id = ${enrolments.courseId} and xa.user_id = ${enrolments.userId}),
  (select max(s.updated_at) from scorm_attempts s
    where s.course_id = ${enrolments.courseId} and s.user_id = ${enrolments.userId}),
  (select max(ct.issued_at) from certificates ct where ct.enrolment_id = ${enrolments.id}))`;

/** The change time to the microsecond, in UTC, as the cursor carries it. */
const changedText = sql<string>`to_char(${changedAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

/** One page of results, oldest change first, and the cursor for the next page (null on the last). */
export async function readResults(
  db: Database,
  c: Connection,
  f: ResultsFilters,
  page: { limit: number; after: Cursor | null; fingerprint: string },
  now = new Date(),
): Promise<{ data: ResultBody[]; nextCursor: string | null }> {
  const conds = visible(c);
  if (f.courseId) conds.push(eq(enrolments.courseId, f.courseId));
  if (f.personId) conds.push(eq(enrolments.userId, f.personId));
  if (f.externalRef)
    conds.push(
      or(
        inArray(integrationPeople.refHash, await refHashesOf(f.externalRef)),
        // A reference stored before hashes were kept, until the hourly jobs have encrypted it.
        sql`(${integrationPeople.refHash} is null and ${integrationPeople.externalRef} = ${f.externalRef})`,
      ) as SQL,
    );
  if (f.email) conds.push(await emailIs(f.email));
  if (f.updatedSince) conds.push(sql`${changedAt} >= ${f.updatedSince.toISOString()}::timestamptz`);
  if (page.after)
    conds.push(
      sql`(${changedAt}, ${enrolments.id}) > (${page.after.after}::timestamptz, ${page.after.id}::uuid)`,
    );
  const rows = await db
    .select({
      e: enrolments,
      email: user.email,
      title: courses.title,
      externalRef: integrationPeople.externalRef,
      changed: changedText,
    })
    .from(enrolments)
    .innerJoin(courses, eq(courses.id, enrolments.courseId))
    .innerJoin(user, eq(user.id, enrolments.userId))
    .leftJoin(
      integrationPeople,
      and(eq(integrationPeople.connectionId, c.id), eq(integrationPeople.userId, enrolments.userId)),
    )
    .where(and(...conds))
    .orderBy(asc(changedAt), asc(enrolments.id))
    .limit(page.limit + 1);
  const more = rows.length > page.limit;
  const kept = rows.slice(0, page.limit);
  const data = await asResults(db, kept, now);
  const last = kept.at(-1);
  return {
    data,
    nextCursor:
      more && last ? encodeCursor({ query: page.fingerprint, after: last.changed, id: last.e.id }) : null,
  };
}

type Row = {
  e: typeof enrolments.$inferSelect;
  email: string;
  title: string;
  externalRef: string | null;
  changed: string;
};

/** Each enrolment as a result: progress as the reports work it out, the final exam, the certificate and CPD hours. */
async function asResults(db: Database, rows: Row[], now: Date): Promise<ResultBody[]> {
  if (rows.length === 0) return [];
  const docs = new Map<string, Course | null>();
  for (const r of rows) {
    const key = `${r.e.courseId}:${r.e.courseVersion}`;
    if (!docs.has(key))
      docs.set(key, await versionDoc(db, r.e.courseId, r.e.courseVersion).catch(() => null));
  }
  const progress = await mapFew(rows, (r) => enrolmentProgress(db, r.e, now, docs));
  // Only what a result shows of an attempt: never its questions or answers.
  const attempts = await db
    .select({
      courseId: examAttempts.courseId,
      userId: examAttempts.userId,
      itemId: examAttempts.itemId,
      startedAt: examAttempts.startedAt,
      submittedAt: examAttempts.submittedAt,
      passed: examAttempts.passed,
      percent: examAttempts.percent,
    })
    .from(examAttempts)
    .where(
      and(
        inArray(examAttempts.userId, [...new Set(rows.map((r) => r.e.userId))]),
        inArray(examAttempts.courseId, [...new Set(rows.map((r) => r.e.courseId))]),
      ),
    );
  const certs = await db
    .select({
      enrolmentId: certificates.enrolmentId,
      number: certificates.number,
      issuedAt: certificates.issuedAt,
      expiresAt: certificates.expiresAt,
      cpdHours: certificates.cpdHours,
    })
    .from(certificates)
    .where(
      and(
        inArray(
          certificates.enrolmentId,
          rows.map((r) => r.e.id),
        ),
        isNull(certificates.withdrawnAt),
      ),
    )
    .orderBy(desc(certificates.issuedAt));
  return rows.map((r, i) => {
    const p = progress[i] as Awaited<ReturnType<typeof enrolmentProgress>>;
    const exams = (p.doc?.modules ?? []).flatMap((m) => m.items.filter((it) => it.kind === "exam"));
    // The final exam is the course version's last exam, as its completion rule reads it.
    const finalId = exams.at(-1)?.id ?? null;
    const mine = finalId
      ? attempts.filter(
          (a) =>
            a.courseId === r.e.courseId &&
            a.userId === r.e.userId &&
            a.itemId === finalId &&
            (!r.e.resetAt || a.startedAt >= r.e.resetAt),
        )
      : [];
    const marked = mine.filter((a) => a.submittedAt && a.passed !== null);
    const best = marked.reduce<number | null>(
      (top, a) => (a.percent !== null && (top === null || a.percent > top) ? a.percent : top),
      null,
    );
    const completed = r.e.status === "completed";
    const cert = certs.find((x) => x.enrolmentId === r.e.id) ?? null;
    return {
      person: { id: r.e.userId, email: r.email, externalRef: r.externalRef ?? null },
      course: { id: r.e.courseId, title: r.title },
      state: completed
        ? "completed"
        : r.e.startedAt || p.percent > 0 || mine.length > 0
          ? "in-progress"
          : "not-started",
      progressPercent: p.percent,
      finalExam: finalId
        ? {
            outcome: marked.some((a) => a.passed) ? "passed" : marked.length ? "failed" : "not-taken",
            score: best === null ? null : Math.round(best * 10) / 10,
            attemptsUsed: mine.length,
          }
        : null,
      completedAt: completed ? iso(r.e.completedAt) : null,
      certificate: cert
        ? { number: cert.number, issuedAt: cert.issuedAt.toISOString(), expiresAt: iso(cert.expiresAt) }
        : null,
      cpdHours: cert ? cert.cpdHours : completed ? (p.doc?.details.cpdHours ?? null) : null,
      // Shown to the millisecond; the cursor keeps the microsecond.
      updatedAt: new Date(r.changed).toISOString(),
    };
  });
}

/** True when the person has at least one result this connection may see. */
export async function personVisible(db: Database, c: Connection, personId: string): Promise<boolean> {
  const [r] = await db
    .select({ id: enrolments.id })
    .from(enrolments)
    .innerJoin(courses, eq(courses.id, enrolments.courseId))
    .innerJoin(user, eq(user.id, enrolments.userId))
    .where(and(...visible(c), eq(enrolments.userId, personId)))
    .limit(1);
  return Boolean(r);
}

/**
 * A certificate by its number, forgiving case, spaces and missing dashes as the public check page does, when it is
 * for one of the connection's courses and its holder has not been deleted (a deleted person's certificates are
 * removed anyway).
 */
export async function checkCertificate(
  db: Database,
  c: Connection,
  number: string,
  now = new Date(),
): Promise<CertificateCheck | null> {
  const cert = await certificateByNumber(db, number);
  if (!cert?.courseId) return null;
  if (c.courseIds && !c.courseIds.includes(cert.courseId)) return null;
  const [ok] = await db
    .select({ id: courses.id })
    .from(courses)
    .innerJoin(user, eq(user.id, cert.userId))
    .where(
      and(
        eq(courses.id, cert.courseId),
        eq(courses.isTemplate, false),
        sql`${user.email} not like '%@deleted.invalid'`,
      ),
    )
    .limit(1);
  if (!ok) return null;
  return {
    number: cert.number,
    awardedTo: cert.learnerName,
    courseTitle: cert.courseTitle,
    organisation: cert.organisation || null,
    cpdHours: cert.cpdHours,
    completedAt: cert.completedAt.toISOString(),
    expiresAt: iso(cert.expiresAt),
    expired: certificateExpired(cert.expiresAt, now),
    withdrawn: cert.withdrawnAt
      ? { at: cert.withdrawnAt.toISOString(), reason: cert.withdrawnReason ?? "" }
      : null,
  };
}
