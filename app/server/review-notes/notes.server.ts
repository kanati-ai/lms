import { and, desc, eq } from "drizzle-orm";
import { reviewNotes } from "~/db/schema";
import { clip, NOTE_LIMITS, safeAddress } from "~/lib/review-notes";
import type { Database } from "~/server/db";

/**
 * Review notes as the site keeps them (decision 65): an administrator adds a note on part of a page, and may change
 * or delete it while it is open; the developer replies and marks it done with scripts/review-notes.ts.
 */

export type NoteStatus = "open" | "done";

/** A note as the page shows it: who left it only as whether it was this person. */
export type ShownNote = {
  id: number;
  path: string;
  title: string;
  selector: string;
  elementText: string;
  viewport: number;
  scheme: "light" | "dark";
  text: string;
  status: NoteStatus;
  reply: string | null;
  repliedAt: string | null;
  createdAt: string;
  updatedAt: string;
  mine: boolean;
};

export type NewNote = {
  path: string;
  title: string;
  selector: string;
  elementText: string;
  viewport: number;
  scheme: "light" | "dark";
  text: string;
};

export type NoteResult = { ok: true; id: number } | { ok: false; status: 400 | 404 | 409; message: string };

/** The note's words as kept: trimmed, and refused when empty or longer than 4,000 characters. */
function noteText(text: string): string | null {
  const t = text.trim();
  return t && t.length <= NOTE_LIMITS.text ? t : null;
}

const TOO_LONG = `Write the note in ${NOTE_LIMITS.text.toLocaleString("en-GB")} characters or fewer.`;

/** Adds a note. The address is cleaned again here, whatever the page sent. */
export async function addNote(db: Database, userId: string, note: NewNote): Promise<NoteResult> {
  const text = noteText(note.text);
  if (!text)
    return { ok: false, status: 400, message: note.text.trim() ? TOO_LONG : "Write the note first." };
  const url = new URL(note.path.startsWith("/") ? note.path : "/", "http://site.invalid");
  const [row] = await db
    .insert(reviewNotes)
    .values({
      userId,
      path: safeAddress(url.pathname, url.search),
      title: clip(note.title, NOTE_LIMITS.title),
      selector: note.selector.slice(0, NOTE_LIMITS.selector),
      elementText: clip(note.elementText, NOTE_LIMITS.elementText),
      viewport: Math.max(0, Math.min(100_000, Math.round(note.viewport))),
      scheme: note.scheme === "dark" ? "dark" : "light",
      text,
    })
    .returning({ id: reviewNotes.id });
  if (!row) return { ok: false, status: 400, message: "The note could not be saved." };
  return { ok: true, id: row.id };
}

/** Changes the words of one of the person's own notes, while it is open. */
export async function editNote(db: Database, userId: string, id: number, text: string): Promise<NoteResult> {
  const t = noteText(text);
  if (!t) return { ok: false, status: 400, message: text.trim() ? TOO_LONG : "Write the note first." };
  const changed = await db
    .update(reviewNotes)
    .set({ text: t, updatedAt: new Date() })
    .where(and(eq(reviewNotes.id, id), eq(reviewNotes.userId, userId), eq(reviewNotes.status, "open")))
    .returning({ id: reviewNotes.id });
  if (changed.length) return { ok: true, id };
  return refusal(db, userId, id);
}

/** Deletes one of the person's own notes, while it is open. */
export async function deleteNote(db: Database, userId: string, id: number): Promise<NoteResult> {
  const gone = await db
    .delete(reviewNotes)
    .where(and(eq(reviewNotes.id, id), eq(reviewNotes.userId, userId), eq(reviewNotes.status, "open")))
    .returning({ id: reviewNotes.id });
  if (gone.length) return { ok: true, id };
  return refusal(db, userId, id);
}

/** Why a change to a note was refused: it is not there or not the person's (not found alike), or it is done. */
async function refusal(db: Database, userId: string, id: number): Promise<NoteResult> {
  const [row] = await db
    .select({ userId: reviewNotes.userId, status: reviewNotes.status })
    .from(reviewNotes)
    .where(eq(reviewNotes.id, id));
  if (!row || row.userId !== userId) return { ok: false, status: 404, message: "That note isn't there." };
  return { ok: false, status: 409, message: "That note is done, so it can no longer be changed." };
}

/** Every note, or those open or done, newest first; at most 500. */
export async function listNotes(
  db: Database,
  userId: string,
  status: NoteStatus | "all" = "all",
): Promise<ShownNote[]> {
  const rows = await db
    .select()
    .from(reviewNotes)
    .where(status === "all" ? undefined : eq(reviewNotes.status, status))
    .orderBy(desc(reviewNotes.createdAt), desc(reviewNotes.id))
    .limit(500);
  return rows.map((r) => ({
    id: r.id,
    path: r.path,
    title: r.title,
    selector: r.selector,
    elementText: r.elementText,
    viewport: r.viewport,
    scheme: r.scheme === "dark" ? "dark" : "light",
    text: r.text,
    status: r.status === "done" ? "done" : "open",
    reply: r.reply,
    repliedAt: r.repliedAt?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    mine: r.userId === userId,
  }));
}
