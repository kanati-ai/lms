/**
 * Tab titles for pages that share an address but show different things (WCAG 2.2 2.4.2, page titled): each names
 * what is on screen first, then where it sits, so two pages of a course or two questions in a bank never share one.
 */

/** The first words of a text, for a title: whole words up to `most` characters, without markup. */
export function firstWords(text: string, most = 60): string {
  const plain = text
    .replace(/<[^>]*>/g, " ")
    .replace(/[*_`#>[\]()]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (plain.length <= most) return plain;
  const cut = plain.slice(0, most + 1);
  const end = cut.lastIndexOf(" ");
  return `${(end > most / 2 ? cut.slice(0, end) : plain.slice(0, most)).replace(/[,;:.\s]+$/, "")}…`;
}

/** A page of a course: the page's title, then the course's. */
export function coursePageTitle(course: string, page?: string | null): string {
  const p = page?.trim();
  return p && p !== course ? `${p} | ${course}` : course;
}

/** A question in a bank: its first words, then its bank. */
export function questionTitle(text: string, bank: string): string {
  return `${firstWords(text) || "New question"} | ${bank} | Question banks | Administration`;
}

/**
 * A stage of the course builder: the stage first, then the course, so each stage's tab says where it is, even as
 * the stages change in place without a new page.
 */
export function builderStageTitle(course: string, stage: string): string {
  return `${stage} | ${course.trim() || "Untitled course"} | Course builder | Administration`;
}
