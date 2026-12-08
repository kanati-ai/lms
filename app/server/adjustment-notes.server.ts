import { and, eq, ne, notLike, sql } from "drizzle-orm";
import { examAdjustments } from "~/db/schema";
import { decryptText, encryptText } from "~/server/crypto.server";
import type { Database } from "~/server/db";

/**
 * The reason noted for a person's exam adjustment (extra time, no time limit, another attempt) is often about their
 * health or a disability, so it is kept encrypted where it is stored, with its own key (ASVS 6.1.2). Notes written
 * before this was so are encrypted by the site's hourly jobs (`encryptPlainNotes`) and read as they are until then.
 */

const PURPOSE = "exam-adjustment-note" as const;

/** True when a stored note is in the site's encrypted form. */
export const isSealed = (stored: string) => stored.startsWith("v2:") || stored.startsWith("v1:");

/** The note as stored: encrypted, or empty when there is none. */
export const sealNote = async (secret: string, note: string) =>
  note ? await encryptText(secret, note, PURPOSE) : "";

/** The note as written. One the site cannot read (its secret changed without the previous one) shows as such. */
export async function readNote(secret: string, stored: string): Promise<string> {
  if (!stored || !isSealed(stored)) return stored;
  return (await decryptText(secret, stored, PURPOSE)) ?? "(This note could not be read.)";
}

type Db = Pick<Database, "select" | "update">;

/** Encrypts every note still stored as written; returns how many. Run by the hourly jobs. */
export async function encryptPlainNotes(db: Db, secret: string): Promise<number> {
  const plain = await db
    .select({ id: examAdjustments.id, note: examAdjustments.note })
    .from(examAdjustments)
    .where(
      and(
        ne(examAdjustments.note, ""),
        notLike(examAdjustments.note, "v2:%"),
        notLike(examAdjustments.note, "v1:%"),
      ),
    );
  let done = 0;
  for (const row of plain) {
    const changed = await db
      .update(examAdjustments)
      .set({ note: await sealNote(secret, row.note) })
      .where(and(eq(examAdjustments.id, row.id), eq(examAdjustments.note, row.note)))
      .returning({ id: examAdjustments.id });
    done += changed.length;
  }
  return done;
}

/**
 * Applies `scrub` (which replaces a deleted person's names and email addresses) inside every encrypted note, and
 * writes back the ones it changed, still encrypted. Notes still stored as written are scrubbed with the rest of
 * the site's text (personal-data.server.ts, MENTIONS).
 */
export async function scrubSealedNotes(db: Db, secret: string, scrub: (text: string) => string) {
  const rows = await db
    .select({ id: examAdjustments.id, note: examAdjustments.note })
    .from(examAdjustments)
    .where(sql`${examAdjustments.note} like 'v2:%' or ${examAdjustments.note} like 'v1:%'`);
  for (const row of rows) {
    const note = await decryptText(secret, row.note, PURPOSE);
    if (note === null) continue;
    const after = scrub(note);
    if (after !== note)
      await db
        .update(examAdjustments)
        .set({ note: await sealNote(secret, after) })
        .where(eq(examAdjustments.id, row.id));
  }
}
