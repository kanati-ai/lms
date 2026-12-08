import type { Anchor } from "~/config/review-model";
import type { listComments } from "~/server/reviews.server";

/**
 * Where a review comment sits on the review screen (docs/features/course-reviews.md, "The review screen"): the
 * step of the line of travel it belongs to, and its place on that step's page.
 */

export type ReviewComment = Awaited<ReturnType<typeof listComments>>[number];
/** A comment with its number: its place in the order comments were made on the course, from 1. */
export type Numbered = ReviewComment & { n: number };

export const OVERVIEW = "overview";
export const DECISION = "decision";

/** The step a comment belongs to: the Overview for the course's details and rules, else its page. */
export const stepOf = (a: Anchor) => ("itemId" in a ? a.itemId : OVERVIEW);

/** The place a comment is pinned to, as the page marks it (`data-place`). */
export function placeKey(a: Anchor): string {
  switch (a.kind) {
    case "details":
      return "details";
    case "rules":
      return "rules";
    case "settings":
      return `settings:${a.itemId}`;
    case "screen":
      return `screen:${a.itemId}`;
    case "item":
      return a.blockId ? `block:${a.itemId}:${a.blockId}` : `item:${a.itemId}`;
    case "brief":
      return `brief:${a.field}`;
    case "outcome":
      return `outcome:${a.index}`;
    case "source":
      return `source:${a.sourceId}`;
  }
}

/** Whether a comment is marked on a picture or at a moment of a video, rather than with a pin beside its place. */
export const markedOn = (a: Anchor) => Boolean(a.kind === "item" && (a.area || a.time !== undefined));

const HIGHLIGHT = "rv-quote";

/** The words of `quote` inside `el` as a range, comparing letters only, so line breaks and spacing do not matter. */
function findWords(el: HTMLElement, quote: string): Range | null {
  const wanted = quote.replace(/\s+/g, "");
  if (!wanted) return null;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const at: { node: Text; offset: number }[] = [];
  let letters = "";
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.nodeValue ?? "";
    for (let i = 0; i < text.length; i++) {
      if (/\s/.test(text[i] as string)) continue;
      letters += text[i];
      at.push({ node: node as Text, offset: i });
    }
  }
  const start = letters.indexOf(wanted);
  const first = at[start];
  const last = at[start + wanted.length - 1];
  if (start < 0 || !first || !last) return null;
  const range = document.createRange();
  range.setStart(first.node, first.offset);
  range.setEnd(last.node, last.offset + 1);
  return range;
}

/**
 * Marks the words open comments quote, on the page shown, with the CSS Custom Highlight API: nothing in the page's
 * structure changes, so the page stays the one a learner sees. A browser without it marks nothing; the pin beside
 * the block and the quote on the comment's card still say which words. Returns how to take the marks away.
 */
export function markQuotes(root: HTMLElement, quotes: { place: string; quote: string }[]): () => void {
  const registry = typeof CSS !== "undefined" ? CSS.highlights : undefined;
  if (!registry || typeof Highlight === "undefined") return () => {};
  const ranges = quotes.flatMap((q) => {
    const block = [...root.querySelectorAll<HTMLElement>("[data-place]")].find(
      (el) => el.dataset.place === q.place,
    );
    const words = block?.querySelector<HTMLElement>("[data-quotable]");
    const range = words ? findWords(words, q.quote) : null;
    return range ? [range] : [];
  });
  if (ranges.length === 0) {
    registry.delete(HIGHLIGHT);
    return () => {};
  }
  registry.set(HIGHLIGHT, new Highlight(...ranges));
  return () => registry.delete(HIGHLIGHT);
}
