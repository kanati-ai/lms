import { useEffect } from "react";

/**
 * On a phone a list table is laid out as a list (app/app.css, "A table becomes a list"), and some browsers then stop
 * treating it as a table, so a screen reader loses its rows and headings (WCAG 1.3.1). Each part of every such
 * table is given its table role outright, which the layout does not take away.
 */
export const TABLES = "table.k-table";

export function roleFor(el: Element): string | null {
  switch (el.tagName) {
    case "TABLE":
      return "table";
    case "THEAD":
    case "TBODY":
    case "TFOOT":
      return "rowgroup";
    case "TR":
      return "row";
    case "TH":
      return el.getAttribute("scope") === "col" || el.closest("thead") ? "columnheader" : "rowheader";
    case "TD":
      return "cell";
    default:
      return null;
  }
}

export function markTable(table: Element) {
  for (const el of [table, ...table.querySelectorAll("thead, tbody, tfoot, tr, th, td")]) {
    if (el !== table && el.closest("table") !== table) continue;
    const role = roleFor(el);
    if (role && el.getAttribute("role") !== role) el.setAttribute("role", role);
  }
}

/** Marks every list table now and as pages change. */
export function useTableRoles() {
  useEffect(() => {
    let frame = 0;
    const markAll = () => {
      frame = 0;
      for (const t of document.querySelectorAll(TABLES)) markTable(t);
    };
    markAll();
    const changes = new MutationObserver(() => {
      if (!frame) frame = requestAnimationFrame(markAll);
    });
    changes.observe(document.body, { childList: true, subtree: true });
    return () => {
      if (frame) cancelAnimationFrame(frame);
      changes.disconnect();
    };
  }, []);
}
