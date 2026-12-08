import { detectSource } from "./file-kind";

/**
 * What evidence can be (decision 0077; docs/features/course-view.md, section 13): its limits, the kinds of file in
 * the words the learner reads both before choosing and when a file is refused, and the check of one chosen file. The
 * browser checks each file as it is chosen, so a learner hears at once; the server checks every file again.
 */

/** Limits on what one learner hands in for one task. */
export const EVIDENCE = {
  /** Each file: 20 MB, enough for a phone's photo or a scanned document. */
  fileBytes: 20 * 1024 * 1024,
  /** Files at once, and on one task in all. */
  perHandIn: 5,
  perTask: 10,
  noteLetters: 2_000,
  commentLetters: 2_000,
} as const;

/** The kinds of file evidence can be, by their contents: pictures, PDFs and office documents; no video. */
export const EVIDENCE_KINDS = new Set([
  "pdf",
  "doc",
  "docx",
  "ppt",
  "pptx",
  "xls",
  "xlsx",
  "csv",
  "txt",
  "png",
  "jpg",
  "webp",
  "gif",
]);

/** The same kinds in words: the hint before choosing and every refusal say this. */
export const EVIDENCE_KINDS_WORDS =
  "a photo or picture, a PDF, or a Word, PowerPoint, Excel, CSV or text file";

/** What the file picker offers, matching the kinds above. */
export const EVIDENCE_ACCEPT =
  "image/png,image/jpeg,image/webp,image/gif,application/pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.csv,.txt";

/** "20 MB": the limit on one file in words. */
export const EVIDENCE_SIZE_WORDS = `${EVIDENCE.fileBytes / 1024 / 1024} MB`;

/** The hint under Add files: what can be added and how much. */
export const EVIDENCE_HINT = `Each file can be ${EVIDENCE_KINDS_WORDS}: up to ${EVIDENCE.perHandIn} at a time, ${EVIDENCE.perTask} on a task and ${EVIDENCE_SIZE_WORDS} each.`;

/** "1,994 of 2,000 characters left": the room left in an evidence note, shown under it as it is written. */
export const noteLeftWords = (used: number) =>
  `${Math.max(0, EVIDENCE.noteLetters - used).toLocaleString("en-GB")} of ${EVIDENCE.noteLetters.toLocaleString("en-GB")} characters left`;

/**
 * Why a chosen file cannot be evidence, or null when it can: too large, or not one of the kinds by its first bytes
 * (a renamed file is caught, whatever its name says).
 */
export function evidenceFileProblem(file: { name: string; size: number }, head: Uint8Array): string | null {
  if (file.size > EVIDENCE.fileBytes) return `${file.name} is larger than ${EVIDENCE_SIZE_WORDS}.`;
  const type = detectSource(file.name, head);
  if (!type || !EVIDENCE_KINDS.has(type.extension))
    return `${file.name} is not a file evidence can be: ${EVIDENCE_KINDS_WORDS}.`;
  return null;
}
