import { createContext, type ReactNode, useContext } from "react";
import type { PageTrail } from "./trail";

/**
 * What a page can tell the page frame through its route `handle` (docs/features/kanati-style.md, "The top bar").
 *
 *   export const handle: FrameHandle = {
 *     title: "People",
 *     frame: { title: "heading", sub: (d) => `${d.total} people`, actions: (d) => <a ...>Add person</a> },
 *   };
 *
 * `title` names the page in the top bar. With `frame.title`:
 *  - "heading": the bar's title is the page's main heading on tablets and computers. The page then shows no
 *    heading of its own there, and gives phones one in a `k-phead` block (the bar is not shown on phones).
 *  - "label": the bar names the page, and the page keeps a different main heading of its own (a greeting, say).
 *  - left out: the page keeps its own main heading, and the bar names the page only once that heading has
 *    scrolled away. This is how every page behaves until it is moved to the Kanati style.
 * `sub` is the one line under the title and `actions` the page's main action buttons at the right of the bar;
 * each is given the page's own loader data.
 * `name` replaces `title` in the bar with words from the page's loader data (an add-on's own name, say); `title`
 * is still needed, as the name the frame falls back on before the data is there. Words from `name` are shown as
 * they are: they are not put through the organisation's Labels.
 * `focus: true` asks for no frame at all: no side menu, top bar or phone tab bar, for a page that draws its own (the
 * course view, decision 0022). The page is still inside the signed-in layout, so its checks still come first.
 * `trail` adds to the trail under the top bar (app/lib/trail.ts) what the menus cannot know: the page's own name
 * (a person's), the steps between its menu page and it (a question's bank), the part of the page being shown (a
 * tab), or the menu page it sits under when its address does not say. It is given the page's loader data, the
 * address's search part and `t`, which puts fixed words through the organisation's Labels; words from the data
 * (a name) are shown as they are. Most pages need no trail of their own.
 * `panel` fills the right panel beside the main pane (docs/features/next-gen-look.md): its name, the count its
 * button in the top bar carries while it is folded away, and what it holds, from the page's loader data. It is
 * drawn with the page on the server. What is selected in it belongs in the page's address, so it survives a reload
 * and works before scripts load. A page with no `panel` has no right panel and no button for one. `panel` is
 * given the address's search part as well, as `trail` is, so its count can follow what the address says is chosen.
 * `panelStarts: "folded"` is for a panel that is only wanted now and then (the changes waiting on a settings page):
 * it is folded away whenever the page opens, on every width of screen, whatever was last left on other pages, and
 * what is done to it there is not remembered. The page opens it when it is wanted (`useFramePanel`). A page with
 * two views, only one of them a settings form, gives a function of its loader data instead, so the panel starts
 * folded only on the view that asks (Notifications: its emails, not its email log).
 */
/** The right panel a page fills: its name, its count and what it holds. */
export type FramePanel = {
  label: string;
  count?: number;
  /**
   * False when the count means nothing beside the heading, as for a list's panel that counts 1 while a row is
   * chosen: it then shows only on the panel's button while the panel is folded away.
   */
  countInHeading?: boolean;
  /** What a screen reader hears after the count, such as "things to do"; "inside" when not given. */
  countWords?: (count: number) => string;
  content: ReactNode;
  /**
   * For a panel that shows what is chosen in a list (docs/features/next-gen-look.md, "The list pattern"). On a
   * phone such a panel is a sheet that comes up from the bottom, not a part of the page's column: "open" shows it,
   * "ready" keeps it down until the page asks for it (`openFramePanel`), and "none" means nothing is chosen, so
   * there is nothing to show. `closeTo` is where the sheet's Close goes: the address with nothing chosen.
   */
  sheet?: { state: "none" | "ready" | "open"; closeTo: string };
};

const PANEL_EVENT = "k:panel";
/**
 * Asks the frame to open the right panel (on a phone, to bring its sheet up) without changing what it remembers.
 * It opens once the click that asked has finished: on a tablet a click outside an open panel closes it, and the
 * click on the button that asks would otherwise count as one.
 */
export const openFramePanel = () =>
  setTimeout(() => document.dispatchEvent(new CustomEvent(PANEL_EVENT, { detail: "open" })), 0);
/** Asks the frame to put the right panel away where it lies over the page (a tablet, a phone's sheet). */
export const closeFramePanel = () =>
  document.dispatchEvent(new CustomEvent(PANEL_EVENT, { detail: "close" }));
/** Listens for those two; the frame's own use. */
export function onFramePanel(heard: (what: "open" | "close") => void) {
  const on = (e: Event) => heard((e as CustomEvent<"open" | "close">).detail);
  document.addEventListener(PANEL_EVENT, on);
  return () => document.removeEventListener(PANEL_EVENT, on);
}

/**
 * What a page may ask of the right panel it fills, once the page is running in the browser: whether it is showing,
 * to show it or fold it away, and to give it a count that changes as the page is used (the changes not saved yet
 * on a settings page). `setCount(undefined)` gives the count back to the page's handle. Drawn on the server the
 * panel always has the handle's own count. What the page does to the panel is never remembered: only the person's
 * own use of its button is. Null outside the page frame.
 */
export type FramePanelControl = {
  showing: boolean;
  /** Opens the panel if it is folded away; on a phone, where it follows the page, brings it into view. */
  show: () => void;
  /** Folds the panel away; on a phone, where it follows the page, nothing changes. */
  hide: () => void;
  setCount: (count: number | undefined) => void;
};
export const FramePanelContext = createContext<FramePanelControl | null>(null);
export const useFramePanel = () => useContext(FramePanelContext);

/** What a page's `frame.trail` is given beside its loader data. */
export type TrailContext = { search: URLSearchParams; t: (text: string) => string };

export type FrameHandle<Data = unknown> = {
  title?: string;
  /**
   * The guides for this screen, by reference (app/guides). The top bar's Help button then opens the Help panel
   * beside the page, on these guides first, rather than going to Help. `npm run docs:check` holds each screen's
   * list to the documentation map (docs/map), so a screen without one is a known gap.
   */
  guides?: readonly string[];
  frame?: {
    /**
     * Or a function of the page's loader data, for a page whose address can show either of two things: the guides
     * list with a quick answer open over it ("heading"), or one guide as a page of its own ("label").
     */
    title?: "heading" | "label" | ((data: Data) => "heading" | "label");
    name?: (data: Data) => ReactNode;
    sub?: (data: Data) => ReactNode;
    actions?: (data: Data) => ReactNode;
    focus?: boolean;
    trail?: (data: Data, at: TrailContext) => PageTrail | undefined;
    panel?: (data: Data, at: TrailContext) => FramePanel | undefined;
    panelStarts?: "folded" | ((data: Data) => "folded" | undefined);
  };
};

/** "folded" when this page, with this loader data, asks for its right panel to start folded away. */
export function panelStartsFor(handle: unknown, data: unknown): "folded" | undefined {
  const asked = (handle as FrameHandle | undefined)?.frame?.panelStarts;
  return (typeof asked === "function" ? asked(data) : asked) === "folded" ? "folded" : undefined;
}

/** True when the page shown asks for no frame (`frame.focus`). */
export const wantsFocus = (handle: unknown) => (handle as FrameHandle | undefined)?.frame?.focus === true;

/**
 * Opens the right panel if it is folded away, as its button in the top bar would (so the choice is remembered and,
 * on a tablet, focus moves into the panel). For a page whose own controls show something in the panel. On a phone
 * the panel follows the page and is always open, and before scripts load nothing is folded away.
 */
export function openPanel() {
  document
    .querySelector<HTMLButtonElement>('button[aria-controls="side-panel"][aria-expanded="false"]')
    ?.click();
}
/** True when the page shown asks for its right panel to start folded away (`frame.panelStarts`). */
export const wantsFoldedPanel = (matches: { handle: unknown; loaderData: unknown }[]) =>
  matches.some((m) => panelStartsFor(m.handle, m.loaderData) === "folded");
