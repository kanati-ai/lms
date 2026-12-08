/**
 * The developer's side of Review notes (decision 65): list the notes, reply to one and mark one done. Used by
 * scripts/review-notes.ts from the command line, with any connection to the site's database (a pg Pool or Client),
 * and by the browser tests. It imports nothing from the site, so it runs on its own.
 */

/** What these functions need from a database connection: what pg's Pool and Client both offer. */
export interface Queryable {
  query(text: string, params?: unknown[]): Promise<{ rows: unknown[]; rowCount: number | null }>;
}

export type DeskNote = {
  id: number;
  createdAt: Date;
  path: string;
  title: string;
  elementText: string;
  viewport: number;
  scheme: string;
  text: string;
  status: string;
  reply: string | null;
};

/** The longest reply kept, as for a note. */
export const REPLY_LIMIT = 4000;

/** Notes open, done or all, oldest first, so they are worked through in the order they were left. */
export async function deskNotes(
  db: Queryable,
  status: "open" | "done" | "all" = "open",
): Promise<DeskNote[]> {
  const { rows } = await db.query(
    `select id, created_at as "createdAt", path, title, element_text as "elementText", viewport, scheme, text,
            status, reply
       from review_notes
      where $1 = 'all' or status = $1
      order by created_at, id`,
    [status],
  );
  return rows as DeskNote[];
}

/**
 * Replies to a note, replacing any earlier reply; with `done`, marks it done as well. False when there is no such
 * note or the reply is empty or too long.
 */
export async function replyToNote(
  db: Queryable,
  id: number,
  reply: string,
  options: { done?: boolean } = {},
): Promise<boolean> {
  const text = reply.trim();
  if (!Number.isSafeInteger(id) || !text || text.length > REPLY_LIMIT) return false;
  const { rowCount } = await db.query(
    `update review_notes
        set reply = $2, replied_at = now(), updated_at = now(),
            status = case when $3 then 'done' else status end
      where id = $1`,
    [id, text, options.done === true],
  );
  return (rowCount ?? 0) > 0;
}

/** Marks a note done; it keeps any reply. False when there is no such note. */
export async function markDone(db: Queryable, id: number): Promise<boolean> {
  if (!Number.isSafeInteger(id)) return false;
  const { rowCount } = await db.query(
    `update review_notes set status = 'done', updated_at = now() where id = $1`,
    [id],
  );
  return (rowCount ?? 0) > 0;
}

/** Text a person wrote, safe to print in a terminal: no control characters, so it cannot move the cursor or recolour. */
function printable(text: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: removing them is the point
  return text.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, "");
}

/** The notes as a readable list: number, page, the part of the page, the note and when it was left. */
export function formatNotes(notes: DeskNote[]): string {
  if (!notes.length) return "No notes.";
  return notes
    .map((n) => {
      const when = n.createdAt.toISOString().slice(0, 16).replace("T", " ");
      const lines = [
        `#${n.id}  ${printable(n.title || n.path)}  (${printable(n.path)})`,
        `    On: ${n.elementText ? `"${printable(n.elementText)}"` : "the page"}  at ${n.viewport}px, ${n.scheme}`,
        ...printable(n.text)
          .split("\n")
          .map((l) => `    ${l}`),
        `    ${when} UTC, ${n.status}`,
      ];
      if (n.reply) lines.push(`    Reply: ${printable(n.reply).replace(/\n/g, "\n           ")}`);
      return lines.join("\n");
    })
    .join("\n\n");
}
