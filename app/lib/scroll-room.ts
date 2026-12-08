import { useEffect } from "react";

/**
 * Room kept clear of the frame's bars when the keyboard moves focus or a page scrolls to something (WCAG 2.2
 * 2.4.11, focus not obscured). The bars that stay put while the page scrolls under them vary: the top bar can
 * take two lines, a list's tools row wraps, the phone has its menu bar at the foot (and above it a list page's main
 * action), and the selection and save bars come and go. Their real heights are measured and kept as `--k-room-top`
 * and `--k-room-bottom` on the page, which the styles use as the scroll room of whatever scrolls (the pane, or the
 * page itself on a phone).
 */

/** The bars at the top and foot of the frame that stay in place while the page scrolls beneath them. */
export const TOP_BARS = ".k-bar, .k-ptop, .k-ltools";
export const FOOT_BARS = ".k-tabs, .k-lsel, .st-bar, .k-blive, .k-demo-toast-wrap, .k-pfoot";

export type BarBox = { position: string; offset: number; height: number; shown: boolean };

/** How far from the edge the bars reach: the furthest of each bar's offset from the edge plus its height. */
export function roomFor(bars: BarBox[]): number {
  let room = 0;
  for (const b of bars) {
    if (!b.shown || b.height <= 0 || (b.position !== "sticky" && b.position !== "fixed")) continue;
    room = Math.max(room, Math.max(0, b.offset) + b.height);
  }
  return Math.round(room);
}

function boxes(selector: string, edge: "top" | "bottom"): BarBox[] {
  return [...document.querySelectorAll<HTMLElement>(selector)].map((el) => {
    const cs = getComputedStyle(el);
    const offset = Number.parseFloat(edge === "top" ? cs.top : cs.bottom);
    return {
      position: cs.position,
      offset: Number.isFinite(offset) ? offset : 0,
      height: el.offsetHeight,
      shown: cs.display !== "none" && cs.visibility !== "hidden" && el.getClientRects().length > 0,
    };
  });
}

/** Measures the bars now and whenever the page, its size or its bars change. */
export function useScrollRoom() {
  useEffect(() => {
    const root = document.documentElement;
    let frame = 0;
    let lastTop = "";
    let lastFoot = "";
    let watched: Element[] = [];
    const sizes = new ResizeObserver(() => soon());
    // Watch each bar's size; only when the bars themselves change, as watching one reports its size at once.
    const watchBars = () => {
      const bars = [...document.querySelectorAll(`${TOP_BARS}, ${FOOT_BARS}`)];
      if (bars.length === watched.length && bars.every((b, i) => b === watched[i])) return;
      sizes.disconnect();
      sizes.observe(root);
      for (const el of bars) sizes.observe(el);
      watched = bars;
    };
    const measure = () => {
      frame = 0;
      watchBars();
      const top = `${roomFor(boxes(TOP_BARS, "top"))}px`;
      const foot = `${roomFor(boxes(FOOT_BARS, "bottom"))}px`;
      if (top !== lastTop) {
        lastTop = top;
        root.style.setProperty("--k-room-top", top);
      }
      if (foot !== lastFoot) {
        lastFoot = foot;
        root.style.setProperty("--k-room-bottom", foot);
      }
    };
    function soon() {
      if (!frame) frame = requestAnimationFrame(measure);
    }
    measure();
    // Bars appear with a new page, a ticked row or unsaved changes: watch the page for them.
    const changes = new MutationObserver(soon);
    changes.observe(document.body, { childList: true, subtree: true });
    changes.observe(root, { attributes: true, attributeFilter: ["data-k-panel", "data-k-menu", "class"] });
    window.addEventListener("resize", soon);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      sizes.disconnect();
      changes.disconnect();
      window.removeEventListener("resize", soon);
    };
  }, []);
}
