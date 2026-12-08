import type { Frame } from "@playwright/test";
import type { Page } from "./ready";

/**
 * Layout checks run inside a page (docs/testing/layout-review.md): what a person would see as broken at this
 * size. Each finding names the element by its text, so it can be found on the page.
 */

export type Finding = { kind: Kind; what: string; detail: string };
export type Kind = "sideways" | "spills" | "clipped" | "overlap" | "small-target" | "squeezed";

export async function layoutFindings(page: Page | Frame): Promise<Finding[]> {
  return page.evaluate(() => {
    const out: { kind: string; what: string; detail: string }[] = [];
    const vw = document.documentElement.clientWidth;

    const hiddenForScreenReaders = (el: Element) => {
      for (let e: Element | null = el; e; e = e.parentElement) {
        if (e.classList.contains("sr-only")) return true;
        const s = getComputedStyle(e);
        // The same, written in a style sheet for one width (Back's words on a tablet held upright).
        if (s.position === "absolute" && s.clipPath === "inset(50%)") return true;
        if (s.display === "none" || s.visibility === "hidden") return true;
      }
      return false;
    };
    /** Inside a closed disclosure (a menu or a "More" list), so not on screen. */
    const inClosedDetails = (el: Element) => {
      for (let e: Element | null = el; e; e = e.parentElement) {
        const d = e.parentElement;
        if (d instanceof HTMLDetailsElement && !d.open && e.tagName !== "SUMMARY") return true;
      }
      return false;
    };
    const shown = (el: Element) => {
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0 || hiddenForScreenReaders(el) || inClosedDetails(el)) return false;
      const check = (el as Element & { checkVisibility?: (o: object) => boolean }).checkVisibility;
      return check ? check.call(el, { checkOpacity: true, checkVisibilityCSS: true }) : true;
    };
    const name = (el: Element) => {
      const label =
        el.getAttribute("aria-label") ||
        (el as HTMLInputElement).labels?.[0]?.textContent ||
        el.getAttribute("name") ||
        el.textContent ||
        "";
      const text = label.replace(/\s+/g, " ").trim().slice(0, 60);
      return `${el.tagName.toLowerCase()}${text ? ` "${text}"` : ""}`;
    };
    /** True when an ancestor scrolls or clips sideways, so overflowing it is by design. */
    const insideScroller = (el: Element) => {
      // The frame's main pane scrolls inside itself (docs/features/next-gen-look.md): it is the page, so the
      // search stops there as it does at the body.
      for (
        let e = el.parentElement;
        e && e !== document.body && !e.classList.contains("k-main");
        e = e.parentElement
      ) {
        const o = getComputedStyle(e).overflowX;
        if (o === "auto" || o === "scroll") return true;
      }
      return false;
    };

    // 1. The page scrolls sideways.
    // The frame's main pane scrolls inside itself on tablets and computers, so content too wide for it shows
    // there, not on the window (docs/features/next-gen-look.md). So does a course's own pane, at every size
    // (docs/features/course-view.md, section 4), and the course builder's middle pane (course-builder.md, section 16).
    const pane = document.querySelector(".k-main, .cv-main, .b-pane, .b-board");
    const paneOver = pane ? pane.scrollWidth - pane.clientWidth : 0;
    if (document.documentElement.scrollWidth > vw + 1 || paneOver > 1) {
      const wide = [...document.querySelectorAll("body *")]
        .filter((e) => shown(e) && e.getBoundingClientRect().right > vw + 1 && !insideScroller(e))
        .filter((e) => !(e.parentElement && e.parentElement.getBoundingClientRect().right > vw + 1));
      out.push({
        kind: "sideways",
        what: wide.slice(0, 3).map(name).join("; ") || "the page",
        detail: `${Math.max(document.documentElement.scrollWidth - vw, paneOver)}px wider than the screen`,
      });
    }

    const controls = [
      ...document.querySelectorAll(
        'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="switch"], [role="tab"]',
      ),
    ].filter(shown);

    // 2. A box, button or field sticks out of the space it sits in.
    for (const el of controls) {
      const parent = el.parentElement;
      // A control placed over an edge on purpose (the menu's open and close button) says so.
      if (!parent || insideScroller(el) || el.closest("[data-overhang]")) continue;
      const p = parent.getBoundingClientRect();
      const s = getComputedStyle(parent);
      const right = p.right - Number.parseFloat(s.borderRightWidth);
      const r = el.getBoundingClientRect();
      if (r.right > right + 2 && getComputedStyle(parent).overflowX === "visible")
        out.push({
          kind: "spills",
          what: name(el),
          detail: `${Math.round(r.right - right)}px past its space`,
        });
    }

    // 3. Text cut off by its box.
    for (const el of document.querySelectorAll("body *")) {
      if (!shown(el)) continue;
      // A name shortened on purpose (a long course title under its icon, kept to two lines) says so; the whole
      // name is one step away, in the course's details.
      if (el.closest("[data-shortened]")) continue;
      // A drawing hidden from screen readers (the small previews on Site and branding) is a picture, not text to read.
      if (el.closest('[aria-hidden="true"]')) continue;
      const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? "").trim());
      if (!hasText) continue;
      const s = getComputedStyle(el);
      const clipsX = s.overflowX === "hidden" || s.overflowX === "clip" || s.textOverflow === "ellipsis";
      const clipsY = s.overflowY === "hidden" || s.overflowY === "clip";
      if (clipsX && el.scrollWidth > el.clientWidth + 1)
        out.push({ kind: "clipped", what: name(el), detail: "text cut off at the side" });
      else if (clipsY && el.scrollHeight > el.clientHeight + 2)
        out.push({ kind: "clipped", what: name(el), detail: "text cut off at the bottom" });
    }

    // 4. Boxes, buttons or fields on top of each other.
    // Bars fixed to the screen (the phone's bottom menu) or stuck to its top once scrolled (the phone's top
    // row) are left out: content scrolls under them by design.
    const fixed = (el: Element) => {
      for (let e: Element | null = el; e; e = e.parentElement) {
        const p = getComputedStyle(e).position;
        if (p === "fixed" || p === "sticky") return true;
      }
      return false;
    };
    // A link that wraps onto two lines has a box per line; compare those, not the box round both.
    const boxes = controls
      .filter((el) => !fixed(el))
      .map((el) => {
        // Only the part that can be seen: a scrolling box hides what lies beyond its edges.
        let clip = new DOMRect(-1e6, -1e6, 2e6, 2e6);
        for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) {
          const s = getComputedStyle(e);
          if (s.overflowX !== "visible" || s.overflowY !== "visible") {
            const c = e.getBoundingClientRect();
            const left = Math.max(clip.left, c.left);
            const top = Math.max(clip.top, c.top);
            clip = new DOMRect(
              left,
              top,
              Math.min(clip.right, c.right) - left,
              Math.min(clip.bottom, c.bottom) - top,
            );
          }
        }
        const rs = [...el.getClientRects()]
          .map((r) => {
            const left = Math.max(r.left, clip.left);
            const top = Math.max(r.top, clip.top);
            return new DOMRect(
              left,
              top,
              Math.min(r.right, clip.right) - left,
              Math.min(r.bottom, clip.bottom) - top,
            );
          })
          .filter((r) => r.width > 0 && r.height > 0);
        return { el, rs };
      });
    const hit = (a: DOMRect, b: DOMRect) => {
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      return w > 2 && h > 2 ? [w, h] : null;
    };
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!;
        const b = boxes[j]!;
        if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
        // A checkbox or radio inside a label is meant to sit within it.
        if (a.el.closest("label") && a.el.closest("label") === b.el.closest("label")) continue;
        let found: number[] | null = null;
        for (const ra of a.rs) for (const rb of b.rs) found ??= hit(ra, rb);
        if (found)
          out.push({
            kind: "overlap",
            what: `${name(a.el)} and ${name(b.el)}`,
            detail: `overlap by ${Math.round(found[0] ?? 0)} × ${Math.round(found[1] ?? 0)}px`,
          });
      }

    // 5. Targets too small to tap (WCAG 2.2: at least 24 by 24 pixels, unless a link in a sentence).
    for (const el of controls) {
      const r = el.getBoundingClientRect();
      if (r.width >= 24 && r.height >= 24) continue;
      // Inside an inert preview (a sample email drawn on the page), nothing can be pressed, so it is not a target.
      if (el.closest("[inert]")) continue;
      const s = getComputedStyle(el);
      if (
        s.display === "inline" ||
        el.closest("p, li, td, dd, label, figcaption")?.textContent?.trim() !== el.textContent?.trim()
      )
        continue;
      if ((el as HTMLInputElement).type === "checkbox" || (el as HTMLInputElement).type === "radio")
        if (el.closest("label")) continue;
      out.push({
        kind: "small-target",
        what: name(el),
        detail: `${Math.round(r.width)} × ${Math.round(r.height)}px`,
      });
    }
    // 6. Text squeezed into a box narrower than one of its words, so the word breaks letter by letter (a course
    // title squeezed beside its icon, 12 November 2026). Ordinary words only: long addresses may wrap on purpose.
    const ruler = document.createElement("canvas").getContext("2d");
    for (const el of document.querySelectorAll("body *")) {
      if (!ruler || !shown(el) || insideScroller(el) || el.closest('[aria-hidden="true"]')) continue;
      const text = [...el.childNodes]
        .filter((n) => n.nodeType === 3)
        .map((n) => n.textContent ?? "")
        .join(" ");
      const shownText = getComputedStyle(el).textTransform === "uppercase" ? text.toUpperCase() : text;
      const words = shownText.match(/\p{L}{4,20}/gu);
      if (!words) continue;
      const s = getComputedStyle(el);
      ruler.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
      const room = el.clientWidth - Number.parseFloat(s.paddingLeft) - Number.parseFloat(s.paddingRight);
      if (room <= 0 && s.display === "inline") continue;
      const longest = words.reduce((a, w) =>
        ruler.measureText(w).width > ruler.measureText(a).width ? w : a,
      );
      const need =
        ruler.measureText(longest).width + (Number.parseFloat(s.letterSpacing) || 0) * longest.length;
      if (need > room + 2)
        out.push({
          kind: "squeezed",
          what: name(el),
          detail: `"${longest}" needs ${Math.round(need)}px but has ${Math.round(room)}px`,
        });
    }

    // One line per problem: the same finding can come from nested elements.
    const seen = new Set<string>();
    return out.filter((f) => {
      const k = `${f.kind}|${f.what}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }) as Promise<Finding[]>;
}
