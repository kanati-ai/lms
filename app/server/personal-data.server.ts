import { and, eq, inArray, isNull, or, type SQL, sql } from "drizzle-orm";
import {
  account,
  addonRecords,
  auditEvents,
  certificates,
  claudeArrivals,
  claudeProposals,
  courseClaudeDrafts,
  courseClaudeJobs,
  courses,
  deletionRequests,
  emailPreferences,
  emailSends,
  enrolments,
  evidenceFiles,
  evidenceSubmissions,
  examAdjustments,
  examAttemptEvents,
  examIntegrityFlags,
  examResultChanges,
  feedbackReports,
  groupManagers,
  groupMembers,
  groups,
  helpRequestMessages,
  helpRequests,
  knownDevices,
  learnerState,
  liveBookings,
  oauthAccessToken,
  oauthClient,
  oauthConsent,
  oauthRefreshToken,
  passkeys,
  personActivity,
  personFields,
  personNotes,
  policyAcceptances,
  requestLimits,
  reviewAttachments,
  reviewChecks,
  reviewComments,
  reviewDrafts,
  reviewNotes,
  reviewReviewers,
  reviewRounds,
  scormAttempts,
  selfSignups,
  session,
  signInChecks,
  signInEvents,
  verification,
  viewingAs,
  xapiDocuments,
  xapiSessions,
  xapiStatements,
} from "~/db/schema";
import { Seal } from "~/db/sealed";
import { integrationsErase } from "~/integrations/registry.server";
import { readNote, scrubSealedNotes } from "~/server/adjustment-notes.server";
import { arrivalsOf } from "~/server/claude-arrivals.server";
import type { Database } from "~/server/db";
import { emailHashesOf } from "~/server/people-store.server";
import { limitKey } from "~/server/rate-limit.server";
import { queueDeletion } from "~/server/review-tools.server";

/**
 * A person's rights over their data (docs/features/person-page.md, "Seeing and deleting a person's data";
 * security review M8).
 *
 * Erasing: their account row is kept under a placeholder name so their learning records still count in reports;
 * everything else that names them, reaches them or was theirs alone is deleted, and every mention of their name or
 * email address in other people's records is replaced by the placeholder.
 *
 * Access: `heldAbout` gathers what the person's export holds beyond their learning records, without secrets
 * (tokens, keys, codes), anyone else's name or email address, or answer keys.
 */

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** The name a deleted person is shown by from then on: no part of their name or email address. */
export const deletedLabel = (userId: string) => `Deleted person ${userId.slice(0, 8)}`;

/** Where a deleted person's name or email address may appear in other people's records: table, key, columns. */
type Mention = {
  table: string;
  key: string[];
  text?: string[];
  json?: string[];
  where?: string;
  /**
   * The text and JSON columns named are stored encrypted (decision 0059: `sealedText`, and `sealedLeaves` for JSON),
   * so SQL cannot search them: every row is opened and read, and a changed one is stored encrypted again.
   */
  sealed?: { text?: string[]; json?: string[] };
};

const MENTIONS: Mention[] = [
  {
    table: "audit_events",
    key: ["id"],
    text: ["target"],
    json: ["details"],
    sealed: { text: ["target"], json: ["details"] },
  },
  {
    table: "email_sends",
    key: ["id"],
    text: ["subject", "body", "last_error"],
    json: ["data"],
    sealed: { text: ["subject", "body", "last_error"], json: ["data"] },
  },
  { table: "help_request_messages", key: ["id"], text: ["body"], sealed: { text: ["body"] } },
  // A marker's comment on someone else's evidence may name them (decision 0077).
  {
    table: "evidence_submissions",
    key: ["id"],
    text: ["note", "comment"],
    sealed: { text: ["note", "comment"] },
  },
  { table: "help_requests", key: ["id"], text: ["place_label"], sealed: { text: ["place_label"] } },
  {
    table: "review_comments",
    key: ["id"],
    text: ["text", "suggestion"],
    sealed: { text: ["text", "suggestion"] },
  },
  {
    table: "review_attachments",
    key: ["id"],
    text: ["name", "description"],
    sealed: { text: ["name", "description"] },
  },
  { table: "review_reviewers", key: ["round_id", "user_id"], text: ["note"], sealed: { text: ["note"] } },
  { table: "review_rounds", key: ["id"], text: ["note"], sealed: { text: ["note"] } },
  { table: "exam_result_changes", key: ["id"], text: ["reason"], sealed: { text: ["reason"] } },
  {
    table: "exam_integrity_flags",
    key: ["attempt_id"],
    text: ["note"],
    json: ["reasons"],
    sealed: { text: ["note"], json: ["reasons"] },
  },
  {
    table: "setting_changes",
    key: ["id"],
    json: ["before", "after"],
    sealed: { json: ["before", "after"] },
  },
  // Encrypted notes (ASVS 6.1.2) are scrubbed by scrubSealedNotes; only notes still stored as written are here.
  {
    table: "exam_adjustments",
    key: ["id"],
    text: ["note"],
    where: "note not like 'v2:%' and note not like 'v1:%'",
  },
  { table: "deletion_requests", key: ["id"], text: ["note"], sealed: { text: ["note"] } },
  { table: "person_notes", key: ["id"], text: ["text"], sealed: { text: ["text"] } },
  { table: "scorm_packages", key: ["id"], json: ["checks_accepted"], sealed: { json: ["checks_accepted"] } },
  { table: "addon_records", key: ["addon_id", "key"], json: ["value"] },
];

const escapeLike = (s: string) => `%${s.replace(/[\\%_]/g, "\\$&")}%`;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Replaces the person's names and email addresses with the placeholder, in text and in any JSON value. Names
 * match as whole words only, so a name inside another word is left alone; names under three letters are not
 * searched for, as they would match ordinary words.
 */
export function scrubber(names: string[], emails: string[], label: string) {
  const patterns = [
    ...emails.filter(Boolean).map((e) => new RegExp(escapeRe(e), "gi")),
    ...names
      .map((n) => n.trim())
      .filter((n) => n.length >= 3)
      .sort((a, b) => b.length - a.length)
      .map((n) => new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(n)}(?![\\p{L}\\p{N}])`, "giu")),
  ];
  const text = (s: string) => patterns.reduce((out, re) => out.replace(re, label), s);
  const json = (v: unknown): unknown => {
    if (typeof v === "string") return text(v);
    if (Array.isArray(v)) return v.map(json);
    if (v && typeof v === "object")
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, json(x)]));
    return v;
  };
  const searched = [...emails.filter(Boolean), ...names.map((n) => n.trim()).filter((n) => n.length >= 3)];
  return { text, json, searched };
}

/** Every name and email address the person has had here: now, in earlier edits, and emails sent to them. */
async function namesAndEmails(tx: Tx, userId: string, now: { name: string; email: string }) {
  const names = new Set([now.name]);
  const emails = new Set([now.email.toLowerCase()]);
  const edits = await tx
    .select({ details: auditEvents.details })
    .from(auditEvents)
    .where(sql`${auditEvents.details}->>'userId' = ${userId}`);
  for (const { details } of edits) {
    const d = (details ?? {}) as Record<string, unknown>;
    for (const side of [d.before, d.after]) {
      if (!side || typeof side !== "object") continue;
      const s = side as Record<string, unknown>;
      if (typeof s.name === "string" && s.name.trim()) names.add(s.name.trim());
      if (typeof s.email === "string" && s.email.includes("@")) emails.add(s.email.toLowerCase());
    }
  }
  const sent = await tx
    .selectDistinct({ to: emailSends.toEmail })
    .from(emailSends)
    .where(eq(emailSends.userId, userId));
  for (const s of sent) if (s.to.includes("@")) emails.add(s.to.toLowerCase());
  return { names: [...names], emails: [...emails] };
}

/** The xAPI keys the person may be known by through their email addresses (the site's own account for them is matched by id). */
async function emailAgentKeys(emails: string[]) {
  const keys: string[] = [];
  for (const e of emails) {
    keys.push(`mbox:mailto:${e}`);
    const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(`mailto:${e}`));
    keys.push(`sha1:${[...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("")}`);
  }
  return keys;
}

/**
 * Removes everything that identifies the person, inside the caller's transaction. Their account row is renamed
 * by the caller; this does the rest.
 */
export async function eraseIdentity(
  tx: Tx,
  u: { id: string; name: string; email: string },
  actorId: string | null,
  /** The site's secret, to take their name out of encrypted exam adjustment notes too. */
  secret?: string,
) {
  const userId = u.id;
  const label = deletedLabel(userId);
  const { names, emails } = await namesAndEmails(tx, userId, u);

  // Signing in: sessions (with their second-check state and any viewing-as), accounts, sign-in links,
  // the authenticator key, connected apps and the sign-in request counters, which hash the email address.
  await tx.delete(viewingAs).where(eq(viewingAs.userId, userId));
  await tx.delete(session).where(eq(session.userId, userId));
  await tx.delete(account).where(eq(account.userId, userId));
  const linkConds: SQL[] = [eq(verification.identifier, userId)];
  for (const e of emails) linkConds.push(sql`lower(${verification.identifier}) = ${e}`);
  // A link's record is stored encrypted (decision 0059): the few kept (an hour's worth) are opened and read here.
  const links = await tx.select({ id: verification.id, value: verification.value }).from(verification);
  const theirLinks = links
    .filter((l) => {
      const v = String(l.value).toLowerCase();
      return v.includes(userId.toLowerCase()) || emails.some((e) => v.includes(e));
    })
    .map((l) => l.id);
  if (theirLinks.length) linkConds.push(inArray(verification.id, theirLinks));
  await tx.delete(verification).where(or(...linkConds));
  await tx.delete(signInChecks).where(eq(signInChecks.userId, userId));
  await tx.delete(passkeys).where(eq(passkeys.userId, userId));
  await tx.delete(knownDevices).where(eq(knownDevices.userId, userId));
  await tx.delete(oauthAccessToken).where(eq(oauthAccessToken.userId, userId));
  await tx.delete(oauthRefreshToken).where(eq(oauthRefreshToken.userId, userId));
  await tx.delete(oauthConsent).where(eq(oauthConsent.userId, userId));
  await tx.delete(oauthClient).where(eq(oauthClient.userId, userId));
  const hashes = await Promise.all(emails.map(async (e) => (await limitKey("", e)).slice(1)));
  if (hashes.length)
    await tx.delete(requestLimits).where(or(...hashes.map((h) => sql`${requestLimits.key} like ${`%${h}`}`)));

  // What was about them alone: activity, settings for themselves, profile, notes, memberships, requests for
  // help, prepared changes, feedback, exam arrangements and integrity reviews, accepted terms, emails.
  await tx.delete(signInEvents).where(eq(signInEvents.userId, userId));
  await tx.delete(personActivity).where(eq(personActivity.userId, userId));
  await tx.delete(emailPreferences).where(eq(emailPreferences.userId, userId));
  await tx.delete(learnerState).where(eq(learnerState.userId, userId));
  await tx.delete(selfSignups).where(eq(selfSignups.userId, userId));
  await tx.delete(personFields).where(eq(personFields.userId, userId));
  await tx.delete(personNotes).where(eq(personNotes.userId, userId));
  await tx.delete(groupMembers).where(eq(groupMembers.userId, userId));
  await tx.delete(groupManagers).where(eq(groupManagers.userId, userId));
  await tx.update(groups).set({ leadUserId: null }).where(eq(groups.leadUserId, userId));
  await tx.delete(helpRequests).where(eq(helpRequests.userId, userId));
  await tx.delete(claudeProposals).where(eq(claudeProposals.userId, userId));
  await tx.delete(courseClaudeDrafts).where(eq(courseClaudeDrafts.userId, userId));
  await tx.delete(courseClaudeJobs).where(eq(courseClaudeJobs.userId, userId));
  await tx.delete(claudeArrivals).where(eq(claudeArrivals.userId, userId));
  await tx.delete(feedbackReports).where(eq(feedbackReports.userId, userId));
  await tx.delete(reviewNotes).where(eq(reviewNotes.userId, userId));
  await tx.delete(examAdjustments).where(eq(examAdjustments.userId, userId));
  await tx.delete(examIntegrityFlags).where(eq(examIntegrityFlags.userId, userId));
  await tx.delete(policyAcceptances).where(eq(policyAcceptances.userId, userId));
  // Emails to any of their addresses, found by the address's hash as the addresses are stored encrypted, and any
  // kept from before encryption, by the address itself.
  const sentTo = (await Promise.all(emails.map((e) => emailHashesOf(e)))).flat();
  await tx
    .delete(emailSends)
    .where(
      or(
        eq(emailSends.userId, userId),
        sentTo.length ? inArray(emailSends.toHash, sentTo) : undefined,
        inArray(sql`lower(${emailSends.toEmail})`, emails),
      ),
    );
  // A certificate proves a named person's achievement; without the name it proves nothing, and its number,
  // printed on copies the person gave out, would lead back to them. The completion itself stays on the enrolment.
  await tx.delete(certificates).where(eq(certificates.userId, userId));

  // xAPI: statements, documents and launches about them, by the site's account for them or their email address.
  // The results the site took from them are kept in their SCORM and cmi5 attempts.
  const keys = await emailAgentKeys(emails);
  const theirs = or(
    eq(xapiStatements.userId, userId),
    sql`${xapiStatements.actorKey} like ${`account:%|${userId}`}`,
    inArray(xapiStatements.actorKey, keys),
  );
  await tx.delete(xapiStatements).where(theirs);
  await tx
    .delete(xapiDocuments)
    .where(
      or(sql`${xapiDocuments.agentKey} like ${`account:%|${userId}`}`, inArray(xapiDocuments.agentKey, keys)),
    );
  await tx.delete(xapiSessions).where(eq(xapiSessions.userId, userId));
  // An add-on's records kept for them, by their id or email address in the record's key.
  await tx
    .delete(addonRecords)
    .where(or(...[userId, ...emails].map((v) => sql`${addonRecords.key} ilike ${escapeLike(v)}`)));

  // Their learning records stay under their id. A SCORM package may have saved the name it was given; what it
  // saved is stored encrypted, so each attempt is opened, the name taken out and the rest sealed again.
  for (const a of await tx
    .select({ id: scormAttempts.id, data: scormAttempts.data })
    .from(scormAttempts)
    .where(eq(scormAttempts.userId, userId))) {
    const data = (a.data ?? {}) as Record<string, unknown>;
    if (!("cmi.learner_name" in data) && !("cmi.core.student_name" in data)) continue;
    const { "cmi.learner_name": _n, "cmi.core.student_name": _s, ...rest } = data;
    await tx.update(scormAttempts).set({ data: rest }).where(eq(scormAttempts.id, a.id));
  }
  // Being @mentioned in a review comment is not kept.
  await tx.execute(sql`
    update review_comments set mentions = mentions - ${userId}::text where mentions ? ${userId}::text`);
  // Their spoken review comments are their voice, so the recordings go (the written words stay with the comment,
  // under the placeholder), and the pages they ticked off as checked (decision 0057). The files are deleted from
  // storage by the hourly job, or straight after this by the person's page.
  const voice = await tx
    .select({ key: reviewAttachments.fileKey })
    .from(reviewAttachments)
    .where(and(eq(reviewAttachments.ownerId, userId), eq(reviewAttachments.kind, "recording")));
  await queueDeletion(
    tx,
    voice.map((v) => v.key),
  );
  await tx
    .delete(reviewAttachments)
    .where(and(eq(reviewAttachments.ownerId, userId), eq(reviewAttachments.kind, "recording")));
  await tx.delete(reviewChecks).where(eq(reviewChecks.userId, userId));
  // Their evidence for evidence tasks (decision 0077) is their own work, often photos of them or their workplace: the
  // files go (each queued for deletion from storage as its row goes, by the database itself) and the note and the
  // marker's comment are emptied. Whether it was accepted stays with their learning record. Where they marked
  // someone else's evidence or attendance, who marked it is no longer kept.
  const evidence = (
    await tx
      .select({ id: evidenceSubmissions.id })
      .from(evidenceSubmissions)
      .innerJoin(enrolments, eq(enrolments.id, evidenceSubmissions.enrolmentId))
      .where(eq(enrolments.userId, userId))
  ).map((r) => r.id);
  if (evidence.length) {
    await tx.delete(evidenceFiles).where(inArray(evidenceFiles.submissionId, evidence));
    await tx
      .update(evidenceSubmissions)
      .set({ note: "", comment: "" })
      .where(inArray(evidenceSubmissions.id, evidence));
  }
  await tx
    .update(evidenceSubmissions)
    .set({ decidedBy: null })
    .where(eq(evidenceSubmissions.decidedBy, userId));
  await tx.update(liveBookings).set({ markedBy: null }).where(eq(liveBookings.markedBy, userId));
  // What their own Claude drafted for them and they never kept was only ever theirs (decision 0075).
  await tx.delete(reviewDrafts).where(eq(reviewDrafts.authorId, userId));
  // An open request to delete the account is closed by deleting it; the record that it was asked for and done stays.
  await tx
    .update(deletionRequests)
    .set({ closedAt: new Date(), closedBy: actorId, note: "Account deleted" })
    .where(and(eq(deletionRequests.userId, userId), isNull(deletionRequests.closedAt)));

  // What the Integrations package holds about them (decision 42): each integration keeps what the organisation
  // must keep (a purchase's amount and date, say) without their name or email address.
  await integrationsErase(tx, userId);

  // Their name and email address wherever else they are mentioned.
  const scrub = scrubber(names, emails, label);
  for (const m of MENTIONS) await scrubTable(tx, m, scrub);
  if (secret && scrub.searched.length) await scrubSealedNotes(tx as unknown as Database, secret, scrub.text);
  return label;
}

/** Rows read at a time from a table whose text is encrypted, so a large log is never held in memory at once. */
const SCRUB_BATCH = 1000;

async function scrubTable(tx: Tx, m: Mention, scrub: ReturnType<typeof scrubber>) {
  if (scrub.searched.length === 0) return;
  const cols = [...(m.text ?? []), ...(m.json ?? [])];
  const id = (c: string) => sql.identifier(c);
  const picked = sql.join(
    [...m.key, ...cols].map((c) => id(c)),
    sql`, `,
  );
  const own = m.where ? sql.raw(` and ${m.where}`) : sql``;
  const fix = async (row: Record<string, unknown>) => {
    const sets: SQL[] = [];
    for (const c of m.text ?? []) {
      const before = row[c];
      if (typeof before !== "string") continue;
      const after = scrub.text(before);
      if (after === before) continue;
      // Stored encrypted again, as the column's other values are (the database layer encrypts a Seal).
      sets.push(
        m.sealed?.text?.includes(c) ? sql`${id(c)} = ${new Seal(after, false)}` : sql`${id(c)} = ${after}`,
      );
    }
    for (const c of m.json ?? []) {
      const before = row[c];
      if (before === null || before === undefined) continue;
      const scrubbed = scrub.json(before);
      if (JSON.stringify(scrubbed) === JSON.stringify(before)) continue;
      sets.push(
        m.sealed?.json?.includes(c)
          ? sql`${id(c)} = ${new Seal(scrubbed, true, true)}::jsonb`
          : sql`${id(c)} = ${JSON.stringify(scrubbed)}::jsonb`,
      );
    }
    if (sets.length === 0) return;
    const match = sql.join(
      m.key.map((k) => sql`${id(k)}::text = ${String(row[k])}`),
      sql` and `,
    );
    await tx.execute(sql`update ${id(m.table)} set ${sql.join(sets, sql`, `)} where ${match}`);
  };
  if (!m.sealed) {
    const where = sql.join(
      cols.flatMap((c) => scrub.searched.map((s) => sql`${id(c)}::text ilike ${escapeLike(s)}`)),
      sql` or `,
    );
    const found = await tx.execute<Record<string, unknown>>(
      sql`select ${picked} from ${id(m.table)} where (${where})${own}`,
    );
    for (const row of found.rows) await fix(row);
    return;
  }
  // Encrypted text cannot be searched in SQL: every row is read (the database layer opens it) and checked here.
  const order = sql.join(
    m.key.map((k) => id(k)),
    sql`, `,
  );
  for (let offset = 0; ; offset += SCRUB_BATCH) {
    const found = await tx.execute<Record<string, unknown>>(
      sql`select ${picked} from ${id(m.table)} where true${own} order by ${order} limit ${SCRUB_BATCH} offset ${offset}`,
    );
    for (const row of found.rows) await fix(row);
    if (found.rows.length < SCRUB_BATCH) return;
  }
}

/** An integrity reason as the person may see it: another candidate is never named. */
function ownReason(r: unknown) {
  const x = (r ?? {}) as { kind?: string; text?: string };
  const text =
    x.kind === "shared"
      ? (x.text ?? "").replace(/ the same as .*$/, " the same as another candidate")
      : x.text;
  return { kind: x.kind, text };
}

/**
 * A course's record of a learner's answers without the right answers it may carry alongside them: SCORM's
 * `correct_responses` elements and xAPI's `correctResponsesPattern`. The person's own answers stay.
 */
export function withoutAnswerKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(withoutAnswerKeys);
  if (!v || typeof v !== "object") return v;
  return Object.fromEntries(
    Object.entries(v)
      .filter(([k]) => !/correct_responses|correctResponsesPattern/i.test(k))
      .map(([k, x]) => [k, withoutAnswerKeys(x)]),
  );
}

/**
 * Everything held about the person beyond their account, learning records and the lists the person's page
 * already exports: sign-in methods and sessions, their own settings, help requests, review work, exam
 * arrangements and integrity records, xAPI data, connected apps, prepared changes, feedback and the audit log.
 */
export async function heldAbout(
  db: Database,
  userId: string,
  email: string,
  attemptIds: string[],
  /** The site's secret, to show their exam adjustment notes as written. */
  secret?: string,
) {
  const forAttempts = <T>(run: () => Promise<T[]>) =>
    attemptIds.length ? run() : Promise.resolve([] as T[]);
  const keys = await emailAgentKeys([email.toLowerCase()]);
  const asAgent = (col: typeof xapiStatements.actorKey | typeof xapiDocuments.agentKey) =>
    or(
      sql`${col} like ${`account:%|${userId}`}`,
      sql`${col} in (${sql.join(
        keys.map((k) => sql`${k}`),
        sql`, `,
      )})`,
    );
  const [
    methods,
    sessions,
    prefs,
    state,
    signup,
    check,
    managing,
    leading,
    asked,
    comments,
    decisions,
    adjustments,
    changes,
    events,
    flags,
    statements,
    documents,
    launches,
    consents,
    clients,
    proposals,
    jobs,
    drafts,
    arrivals,
    feedback,
    notesLeft,
    audit,
  ] = await Promise.all([
    db
      .select({ provider: account.providerId, created: account.createdAt })
      .from(account)
      .where(eq(account.userId, userId)),
    db
      .select({
        started: session.createdAt,
        expires: session.expiresAt,
        address: session.ipAddress,
        browser: session.userAgent,
      })
      .from(session)
      .where(eq(session.userId, userId)),
    db.select().from(emailPreferences).where(eq(emailPreferences.userId, userId)),
    db.select().from(learnerState).where(eq(learnerState.userId, userId)),
    db.select().from(selfSignups).where(eq(selfSignups.userId, userId)),
    db
      .select({
        created: signInChecks.createdAt,
        confirmed: signInChecks.confirmedAt,
        codes: signInChecks.backupCodes,
      })
      .from(signInChecks)
      .where(eq(signInChecks.userId, userId)),
    db
      .select({ group: groups.name, since: groupManagers.addedAt })
      .from(groupManagers)
      .innerJoin(groups, eq(groups.id, groupManagers.groupId))
      .where(eq(groupManagers.userId, userId)),
    db.select({ group: groups.name }).from(groups).where(eq(groups.leadUserId, userId)),
    db.select().from(helpRequests).where(eq(helpRequests.userId, userId)),
    db
      .select({
        course: courses.title,
        text: reviewComments.text,
        label: reviewComments.label,
        severity: reviewComments.severity,
        suggestedWording: reviewComments.suggestion,
        pinnedTo: reviewComments.anchor,
        written: reviewComments.createdAt,
        resolved: reviewComments.resolvedAt,
      })
      .from(reviewComments)
      .innerJoin(courses, eq(courses.id, reviewComments.courseId))
      .where(eq(reviewComments.authorId, userId)),
    db
      .select({
        course: courses.title,
        round: reviewRounds.number,
        decision: reviewReviewers.decision,
        note: reviewReviewers.note,
        decided: reviewReviewers.decidedAt,
      })
      .from(reviewReviewers)
      .innerJoin(reviewRounds, eq(reviewRounds.id, reviewReviewers.roundId))
      .innerJoin(courses, eq(courses.id, reviewRounds.courseId))
      .where(eq(reviewReviewers.userId, userId)),
    db
      .select({
        courseId: examAdjustments.courseId,
        itemId: examAdjustments.itemId,
        extraPercent: examAdjustments.extraPercent,
        noLimit: examAdjustments.noLimit,
        extraAttempts: examAdjustments.extraAttempts,
        note: examAdjustments.note,
        granted: examAdjustments.grantedAt,
      })
      .from(examAdjustments)
      .where(eq(examAdjustments.userId, userId)),
    forAttempts(() =>
      db
        .select({
          attemptId: examResultChanges.attemptId,
          before: examResultChanges.before,
          after: examResultChanges.after,
          reason: examResultChanges.reason,
          changed: examResultChanges.changedAt,
        })
        .from(examResultChanges)
        .where(inArray(examResultChanges.attemptId, attemptIds)),
    ),
    forAttempts(() =>
      db
        .select({
          attemptId: examAttemptEvents.attemptId,
          kind: examAttemptEvents.kind,
          at: examAttemptEvents.at,
          questionId: examAttemptEvents.questionId,
          seconds: examAttemptEvents.seconds,
        })
        .from(examAttemptEvents)
        .where(inArray(examAttemptEvents.attemptId, attemptIds)),
    ),
    db.select().from(examIntegrityFlags).where(eq(examIntegrityFlags.userId, userId)),
    db
      .select({
        stored: xapiStatements.stored,
        statement: xapiStatements.statement,
        voided: xapiStatements.voided,
      })
      .from(xapiStatements)
      .where(or(eq(xapiStatements.userId, userId), asAgent(xapiStatements.actorKey))),
    db
      .select({
        kind: xapiDocuments.kind,
        activityId: xapiDocuments.activityId,
        docId: xapiDocuments.docId,
        contentType: xapiDocuments.contentType,
        body: xapiDocuments.body,
        updated: xapiDocuments.updatedAt,
      })
      .from(xapiDocuments)
      .where(asAgent(xapiDocuments.agentKey)),
    db
      .select({
        kind: xapiSessions.kind,
        activityId: xapiSessions.activityId,
        launched: xapiSessions.launchedAt,
        last: xapiSessions.lastAt,
        terminated: xapiSessions.terminatedAt,
        reported: xapiSessions.data,
        statements: xapiSessions.statements,
      })
      .from(xapiSessions)
      .where(eq(xapiSessions.userId, userId)),
    db
      .select({ app: oauthClient.name, scopes: oauthConsent.scopes, given: oauthConsent.createdAt })
      .from(oauthConsent)
      .leftJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
      .where(eq(oauthConsent.userId, userId)),
    db
      .select({ app: oauthClient.name, registered: oauthClient.createdAt })
      .from(oauthClient)
      .where(eq(oauthClient.userId, userId)),
    db
      .select({
        kind: claudeProposals.kind,
        title: claudeProposals.title,
        status: claudeProposals.status,
        prepared: claudeProposals.createdAt,
        decided: claudeProposals.decidedAt,
      })
      .from(claudeProposals)
      .where(eq(claudeProposals.userId, userId)),
    db
      .select({
        courseId: courseClaudeJobs.courseId,
        action: courseClaudeJobs.action,
        where: courseClaudeJobs.whereLabel,
        detail: courseClaudeJobs.detail,
        status: courseClaudeJobs.status,
        added: courseClaudeJobs.createdAt,
      })
      .from(courseClaudeJobs)
      .where(eq(courseClaudeJobs.userId, userId)),
    db
      .select({
        courseId: courseClaudeDrafts.courseId,
        kind: courseClaudeDrafts.kind,
        title: courseClaudeDrafts.title,
        note: courseClaudeDrafts.note,
        status: courseClaudeDrafts.status,
        sent: courseClaudeDrafts.createdAt,
      })
      .from(courseClaudeDrafts)
      .where(eq(courseClaudeDrafts.userId, userId)),
    // Their own record of what their AI sent (decision 0071).
    arrivalsOf(db, [userId]),
    db
      .select({
        reference: feedbackReports.reference,
        kind: feedbackReports.kind,
        message: feedbackReports.message,
        page: feedbackReports.page,
        status: feedbackReports.status,
        note: feedbackReports.note,
        sent: feedbackReports.createdAt,
      })
      .from(feedbackReports)
      .where(eq(feedbackReports.userId, userId)),
    // Review notes they left on a test site (decision 65), with the developer's reply.
    db
      .select({
        page: reviewNotes.path,
        title: reviewNotes.title,
        on: reviewNotes.elementText,
        text: reviewNotes.text,
        status: reviewNotes.status,
        reply: reviewNotes.reply,
        left: reviewNotes.createdAt,
      })
      .from(reviewNotes)
      .where(eq(reviewNotes.userId, userId)),
    db
      .select({
        action: auditEvents.action,
        at: auditEvents.occurredAt,
        actorId: auditEvents.actorId,
        actorKind: auditEvents.actorKind,
      })
      .from(auditEvents)
      .where(or(eq(auditEvents.actorId, userId), sql`${auditEvents.details}->>'userId' = ${userId}`)),
  ]);
  // Passkeys by name and when, never the keys; browsers signed in on, by make and when, never their tokens.
  const signInKeys = await db
    .select({ name: passkeys.name, added: passkeys.createdAt, lastUsed: passkeys.lastUsedAt })
    .from(passkeys)
    .where(eq(passkeys.userId, userId));
  const browsers = await db
    .select({ device: knownDevices.device, first: knownDevices.createdAt, last: knownDevices.lastSeenAt })
    .from(knownDevices)
    .where(eq(knownDevices.userId, userId));
  const attached = await db
    .select({
      course: courses.title,
      kind: reviewAttachments.kind,
      name: reviewAttachments.name,
      description: reviewAttachments.description,
      url: reviewAttachments.url,
      commentId: reviewAttachments.commentId,
      added: reviewAttachments.createdAt,
    })
    .from(reviewAttachments)
    .innerJoin(courses, eq(courses.id, reviewAttachments.courseId))
    .where(eq(reviewAttachments.ownerId, userId));
  const ticked = await db
    .select({
      course: courses.title,
      round: reviewRounds.number,
      page: reviewChecks.itemId,
      at: reviewChecks.checkedAt,
    })
    .from(reviewChecks)
    .innerJoin(reviewRounds, eq(reviewRounds.id, reviewChecks.roundId))
    .innerJoin(courses, eq(courses.id, reviewRounds.courseId))
    .where(eq(reviewChecks.userId, userId));
  // Comments their own Claude drafted for them, waiting to be kept or discarded (decision 0075).
  const drafted = await db
    .select({
      course: courses.title,
      text: reviewDrafts.text,
      pinnedTo: reviewDrafts.anchor,
      at: reviewDrafts.createdAt,
    })
    .from(reviewDrafts)
    .innerJoin(courses, eq(courses.id, reviewDrafts.courseId))
    .where(eq(reviewDrafts.authorId, userId));
  const messages = asked.length
    ? await db
        .select()
        .from(helpRequestMessages)
        .where(
          inArray(
            helpRequestMessages.requestId,
            asked.map((r) => r.id),
          ),
        )
    : [];
  return {
    signInMethods: methods,
    sessions,
    emailsTurnedOff: prefs.flatMap((p) => p.off),
    learnerSettings: state.map((s) => ({
      notificationsRead: s.notificationsReadAt,
      tourDone: s.tourDoneAt,
      helpHints: s.helpHints,
    })),
    signedThemselvesUp: signup.map((s) => ({ at: s.createdAt, completed: s.completedAt })),
    // Whether it is set up and how many backup codes are left; never the key or the codes.
    secondSignInCheck: check.map((c) => ({
      setUp: c.created,
      confirmed: c.confirmed,
      backupCodesLeft: c.codes.length,
    })),
    passkeys: signInKeys,
    browsersSignedInOn: browsers,
    groupsManaged: [
      ...managing.map((m) => ({ group: m.group, since: m.since, lead: false })),
      ...leading.map((l) => ({ group: l.group, since: null, lead: true })),
    ],
    helpRequests: asked.map((r) => ({
      askedFrom: r.path,
      about: r.placeLabel,
      status: r.status,
      asked: r.createdAt,
      closed: r.closedAt,
      // Replies are given without who wrote them: that is the other person's data, not this person's.
      messages: messages
        .filter((m) => m.requestId === r.id)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .map((m) => ({ fromYou: m.authorId === userId, text: m.body, at: m.createdAt })),
    })),
    reviewComments: comments,
    // What they attached to comments and gave as references (a spoken comment is listed; its sound is not in the
    // file), and the pages they ticked off as checked (decision 0057).
    reviewAttachments: attached.map((a) => ({
      course: a.course,
      kind: a.kind,
      name: a.name,
      description: a.description,
      link: a.url,
      reference: !a.commentId,
      added: a.added,
    })),
    reviewPagesChecked: ticked,
    reviewDraftsFromClaude: drafted,
    reviewDecisions: decisions,
    examArrangements: secret
      ? await Promise.all(adjustments.map(async (a) => ({ ...a, note: await readNote(secret, a.note) })))
      : adjustments,
    examResultChanges: changes,
    examActivity: events,
    // A reviewer's note is left out: it can name other candidates.
    examIntegrityReviews: flags.map((f) => ({
      courseId: f.courseId,
      itemId: f.itemId,
      reasons: ((f.reasons as unknown[] | null) ?? []).map(ownReason),
      status: f.status,
      reviewed: f.reviewedAt,
      flagged: f.createdAt,
    })),
    xapiStatements: statements.map((s) => ({ ...s, statement: withoutAnswerKeys(s.statement) })),
    xapiDocuments: documents,
    xapiLaunches: launches,
    connectedApps: [
      ...consents.map((c) => ({
        app: c.app ?? "",
        scopes: c.scopes,
        since: c.given,
        registeredByYou: false,
      })),
      ...clients.map((c) => ({ app: c.app ?? "", scopes: [], since: c.registered, registeredByYou: true })),
    ],
    changesPreparedByClaude: proposals,
    courseBuilderJobs: jobs,
    courseBuilderDrafts: drafts,
    sentByYourClaude: arrivals,
    feedbackSent: feedback,
    reviewNotes: notesLeft,
    // What was done and when; who else was involved, and the details, can name other people.
    auditLog: audit.map((a) => ({
      action: a.action,
      at: a.at,
      by: a.actorId === userId ? "you" : a.actorKind,
    })),
  };
}
