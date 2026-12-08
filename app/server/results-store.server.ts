import { eq, or, type SQL, sql } from "drizzle-orm";
import {
  certificates,
  examAttempts,
  examResultChanges,
  questionResponses,
  scormAttempts,
  xapiStatements,
} from "~/db/schema";
import { sealPersonalJson, siteSecret } from "./crypto.server";
import type { Database } from "./db";

/**
 * Results stored before they were encrypted (ASVS 6.1.1, decision 0059): each row is read, opened as the site
 * reads it, and written again, which seals every result column (app/db/sealed.ts). Run by the hourly jobs in
 * batches; running it again changes nothing once every row is done. Returns how many rows it encrypted.
 */

/** A text column holding a value not yet sealed. */
const plainText = (column: SQL | object) => sql`(${column} is not null and ${column} not like 'pdj:%')`;
/** A JSON column holding a value not yet sealed (a sealed one is a JSON string). */
const plainJson = (column: SQL | object) =>
  sql`(${column} is not null and jsonb_typeof(${column}) <> 'string')`;

export async function encryptPlainResults(db: Database, batch = 500, until?: number): Promise<number> {
  let done = 0;
  const late = () => until !== undefined && Date.now() >= until;
  const each = async <R extends { id: string }>(
    find: () => Promise<R[]>,
    write: (r: R) => Promise<unknown>,
  ): Promise<void> => {
    const seen = new Set<string>();
    for (;;) {
      if (late()) return;
      const rows = (await find()).filter((r) => !seen.has(r.id));
      if (rows.length === 0) return;
      for (const r of rows) {
        if (late()) return;
        seen.add(r.id);
        await write(r);
        done++;
      }
      if (rows.length < batch) return;
    }
  };
  await each(
    () =>
      db
        .select({
          id: examAttempts.id,
          answers: examAttempts.answers,
          score: examAttempts.score,
          maxScore: examAttempts.maxScore,
          percent: examAttempts.percent,
          passed: examAttempts.passed,
          results: examAttempts.results,
        })
        .from(examAttempts)
        .where(
          or(
            plainJson(examAttempts.answers),
            plainText(examAttempts.score),
            plainText(examAttempts.maxScore),
            plainText(examAttempts.percent),
            plainText(examAttempts.passed),
            plainJson(examAttempts.results),
          ),
        )
        .limit(batch),
    ({ id, ...r }) => db.update(examAttempts).set(r).where(eq(examAttempts.id, id)),
  );
  await each(
    () =>
      db
        .select({
          id: questionResponses.id,
          response: questionResponses.response,
          correct: questionResponses.correct,
          score: questionResponses.score,
        })
        .from(questionResponses)
        .where(
          or(
            plainJson(questionResponses.response),
            plainText(questionResponses.correct),
            plainText(questionResponses.score),
          ),
        )
        .limit(batch),
    ({ id, ...r }) => db.update(questionResponses).set(r).where(eq(questionResponses.id, id)),
  );
  await each(
    () =>
      db
        .select({ id: scormAttempts.id, data: scormAttempts.data, scorePercent: scormAttempts.scorePercent })
        .from(scormAttempts)
        .where(or(plainJson(scormAttempts.data), plainText(scormAttempts.scorePercent)))
        .limit(batch),
    ({ id, ...r }) => db.update(scormAttempts).set(r).where(eq(scormAttempts.id, id)),
  );
  await each(
    () =>
      db
        .select({
          id: examResultChanges.id,
          before: examResultChanges.before,
          after: examResultChanges.after,
        })
        .from(examResultChanges)
        .where(or(plainJson(examResultChanges.before), plainJson(examResultChanges.after)))
        .limit(batch),
    ({ id, ...r }) => db.update(examResultChanges).set(r).where(eq(examResultChanges.id, id)),
  );
  // The name printed on each certificate.
  await each(
    () =>
      db
        .select({ id: certificates.id, learnerName: certificates.learnerName })
        .from(certificates)
        .where(sql`${certificates.learnerName} not like 'pdj:%'`)
        .limit(batch),
    ({ id, learnerName }) => db.update(certificates).set({ learnerName }).where(eq(certificates.id, id)),
  );
  // A learning record's result, inside the statement (decision 0059).
  await each(
    () =>
      db
        .select({ id: xapiStatements.id, statement: xapiStatements.statement })
        .from(xapiStatements)
        .where(sql`jsonb_typeof(${xapiStatements.statement}->'result') = 'object'`)
        .limit(batch),
    async ({ id, statement }) => {
      const s = statement as Record<string, unknown>;
      await db
        .update(xapiStatements)
        .set({ statement: { ...s, result: await sealPersonalJson(siteSecret(), s.result) } })
        .where(eq(xapiStatements.id, id));
    },
  );
  return done;
}
