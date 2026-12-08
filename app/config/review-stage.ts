import type { Anchor } from "./review-model";

/**
 * The Review stage's rules that need no database (decision 0075): when a designer's change answers a comment, and
 * how far each reviewer has got. Shared by the server and the Review stage, and tested on their own.
 */

/** What one save changed, as `changedParts` (review-model.ts) reports it. */
export type Changed = { ids: Set<string>; details: boolean; rules: boolean };

/**
 * Whether a change touches the place a comment is about, so the comment is marked done: the block it is pinned to,
 * the item (any of its blocks, its settings, a package's screen), the course's details for the brief, an outcome or
 * the details, and the rules for the rules. A comment on a source is never answered by a change to the course.
 */
export function actedOn(anchor: Anchor, changed: Changed, blocksOf: (itemId: string) => string[]): boolean {
  switch (anchor.kind) {
    case "item":
      if (anchor.blockId) return changed.ids.has(anchor.blockId);
      return changed.ids.has(anchor.itemId) || blocksOf(anchor.itemId).some((b) => changed.ids.has(b));
    case "settings":
    case "screen":
      return changed.ids.has(anchor.itemId);
    case "details":
    case "brief":
    case "outcome":
      return changed.details;
    case "rules":
      return changed.rules;
    default:
      return false;
  }
}

/**
 * A reviewer's standing on the round, in words and as a share for their progress bar. A reviewer who has commented
 * has started, whether or not they have ticked a page as checked.
 */
export function reviewerStanding(r: {
  decision: string | null;
  checked: number;
  pages: number;
  comments?: number;
}): {
  words: string;
  tone: "ok" | "warn" | "wip";
  percent: number;
} {
  if (r.decision === "approve") return { words: "Approved", tone: "ok", percent: 100 };
  if (r.decision === "changes") return { words: "Changes asked", tone: "warn", percent: 100 };
  const percent = r.pages === 0 ? 0 : Math.min(99, Math.round((r.checked / r.pages) * 100));
  const started = r.checked > 0 || (r.comments ?? 0) > 0;
  return { words: started ? "Reviewing" : "Not started", tone: "wip", percent };
}

/** How far a reviewer has got through the pages, in words, as shown beside their progress bar. */
export const checkedWords = (checked: number, pages: number) =>
  `${Math.min(checked, pages)} of ${pages} ${pages === 1 ? "page" : "pages"} checked`;

/** The questions a designer sends a reviewer, one to a line, each with the comment it is about. */
export function questionsInWords(list: { n: number; where: string; text: string }[]): string {
  return list.map((q) => `Comment ${q.n} (${q.where}): ${q.text}`).join("\n");
}

/**
 * Where the reviewer answers the designer's questions: the review, opened at the first comment asked about (its page
 * and its card), or, for questions sent before the comment was named, with every comment waiting for them listed.
 */
export const questionsPath = (courseId: string, commentId = "") =>
  `/admin/courses/${courseId}/review?${commentId ? `comment=${encodeURIComponent(commentId)}` : "comments=all"}`;

/** A round summary or approver brief as kept: plain lines, each short, at most 12. */
export function cleanLines(lines: unknown, max = 12, each = 400): string[] {
  if (!Array.isArray(lines)) return [];
  return lines
    .filter((l): l is string => typeof l === "string")
    .map((l) => l.replace(/\s+/g, " ").trim().slice(0, each))
    .filter(Boolean)
    .slice(0, max);
}

/** The most an approver's brief may run to. */
export const APPROVER_BRIEF_CHARS = 3_000;

/**
 * What comes after the latest round, as it now stands (the Rounds list's "Then"): while it is open, another round
 * or what follows approval; once changes were asked for, or it was taken out of review, the next round, once it is
 * sent again; once approved, the final sign-off where the site asks for one, or publishing.
 */
export function thenWords(
  latest: { number: number; open: boolean; outcome: string | null; signoff?: string | null } | null,
  signoff: boolean,
): string {
  if (!latest) return "Round 1, once it is sent";
  const next = `Round ${latest.number + 1}`;
  if (latest.open)
    return `${next} if changes are asked for, or ${signoff ? "the final sign-off" : "publishing"}`;
  if (latest.outcome === "approved" && latest.signoff !== "returned")
    return signoff && latest.signoff !== "signed" ? "The final sign-off" : "Publishing";
  return `${next}, once you send it again`;
}

/** Who a reply answers, for its box's name: the last other person in the thread, never the one replying. */
export function replyTo(
  thread: {
    n: number;
    author: string;
    authorId: string | null;
    replies: { author: string; authorId: string | null }[];
  },
  meId: string,
): string {
  const other = [...thread.replies].reverse().find((r) => r.authorId !== meId);
  if (other) return `Reply to ${other.author}`;
  return thread.authorId === meId ? `Reply on comment ${thread.n}` : `Reply to ${thread.author}`;
}
