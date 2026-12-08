/**
 * What scrolls the page being shown. On a computer or a tablet the window stays still and the frame's main pane
 * scrolls inside itself (docs/features/next-gen-look.md); a course scrolls its own pane at every size
 * (docs/features/course-view.md, section 4); on a phone, and on a page with no frame, the window scrolls. Anything
 * that reads or moves the page's scrolling asks here, so it is right in each of the three.
 */

const PANES = ".cv-main, .k-main";

/** True when this pane scrolls inside itself (on a phone the frame's pane is not a box at all). */
export function scrollsItself(pane: Element): boolean {
  const style = getComputedStyle(pane);
  return style.display !== "contents" && style.display !== "none" && /auto|scroll/.test(style.overflowY);
}

/** The element that scrolls the page: the course's pane, the frame's main pane, or the document itself. */
export function pageScroller(): HTMLElement {
  for (const pane of document.querySelectorAll<HTMLElement>(PANES)) if (scrollsItself(pane)) return pane;
  return (document.scrollingElement ?? document.documentElement) as HTMLElement;
}

/**
 * Where the page shows in the window: the top and bottom edges of what scrolls, in the window's own coordinates
 * (the ones `getBoundingClientRect` gives).
 */
export function pageView(scroller: HTMLElement = pageScroller()): {
  top: number;
  bottom: number;
  height: number;
} {
  if (scroller === (document.scrollingElement ?? document.documentElement))
    return { top: 0, bottom: window.innerHeight, height: window.innerHeight };
  const r = scroller.getBoundingClientRect();
  return { top: r.top, bottom: r.bottom, height: r.height };
}

/** True when the page has been scrolled to its end, or is too short to scroll at all. */
export function atPageEnd(scroller: HTMLElement = pageScroller()): boolean {
  return scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4;
}
