import { useCallback, useEffect, useState } from "react";

/**
 * The review screen's two panels (docs/features/course-reviews.md, "One line of travel" and "Comments"): the list
 * of pages on the left and the comments on the right. Until scripts run each is as the style sheet has it
 * ("auto": open on a computer, folded on a tablet or a phone); then it is open or closed. A computer remembers the
 * choice for each: the list shares the one kept for Contents in a course, as it is the same panel there.
 */

export type PanelState = "auto" | "open" | "closed";
export type PanelName = "list" | "comments";

const KEYS: Record<PanelName, string> = {
  list: "oslms.course.contents",
  comments: "oslms.review.comments",
};
/** On a computer the panels sit beside the page; under this width they lie over it. */
const isWide = () => window.innerWidth >= 1024;

const folded = (key: string) => {
  try {
    return window.localStorage.getItem(key) === "closed";
  } catch {
    // Storage unavailable: open, as a first visit.
    return false;
  }
};

export function useReviewPanels() {
  const [list, setList] = useState<PanelState>("auto");
  const [comments, setComments] = useState<PanelState>("auto");
  /** A tablet or a phone: the panels lie over the page, which cannot be reached while one is open. */
  const [over, setOver] = useState(false);
  useEffect(() => {
    const settle = () => {
      const wide = isWide();
      setOver(!wide);
      setList(wide && !folded(KEYS.list) ? "open" : "closed");
      setComments(wide && !folded(KEYS.comments) ? "open" : "closed");
    };
    settle();
    let was = isWide();
    const onResize = () => {
      if (isWide() === was) return;
      was = isWide();
      settle();
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const show = useCallback((panel: PanelName, open: boolean) => {
    (panel === "list" ? setList : setComments)(open ? "open" : "closed");
    if (!isWide()) {
      // Over the page there is room for one panel.
      if (open) (panel === "list" ? setComments : setList)("closed");
      return;
    }
    try {
      window.localStorage.setItem(KEYS[panel], open ? "open" : "closed");
      if (panel === "list") document.documentElement.dataset.cvContents = open ? "open" : "closed";
    } catch {
      // Not remembered, which is fine.
    }
  }, []);
  return { list, comments, over, show };
}
