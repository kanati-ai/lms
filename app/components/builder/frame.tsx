import "~/builder.css";
import {
  cloneElement,
  createContext,
  isValidElement,
  type MouseEvent,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Link, useLocation } from "react-router";
import { CourseIcon } from "~/components/course-art";
import { HelpProvider, useHelpPanel } from "~/components/help-panel";
import { type CourseRole, RoleMenu } from "~/components/role-menu";
import { useVisitorDemo } from "~/components/visitor-demo";
import { type BuilderWay, WAY_COOKIE, wayFor, withWay } from "~/config/builder-way";
import type { CourseIconData } from "~/config/course-icon";
import type { CourseState } from "~/config/course-model";
import { stateLabel } from "~/config/course-model";
import {
  isStage,
  publishLocked,
  STATUS_WORDS,
  type StageKey,
  type StageStatus,
  TOP_STAGES,
  type TopStage,
  topStageLabel,
  topStageOf,
  topStatuses,
} from "~/config/course-stages";
import { NOT_SAVED_WORDS } from "~/config/demo-visitors";
import { type NumberRule, numberProblem, readNumber } from "~/config/number-field";
import { builderStageTitle } from "~/lib/page-titles";
import { BIcon, type BIconName } from "./icons";
import { Toolbar, type ToolGroup, type ViewWidth } from "./toolbar";
import { useBarStatus } from "./use-course-doc";

/**
 * The frame every page of the course builder shares (docs/features/course-builder.md, section 16; decision 0068).
 * The builder is a workspace of its own that fills the window: a top bar with the course, its seven stages (the only
 * way between them) and Next; a toolbar under it, like a word processor's; then three panes that meet edge to edge.
 * The left pane holds the parts of the course or its library, the middle one the work, and the right one what goes
 * with the way of working chosen at its head: the settings of what is selected, the coach, or Claude. Below a
 * laptop's width it is one column that scrolls as a page, with the side panes as sheets opened from a bar at the
 * foot of the window, so it can be used at any width, zoomed in and on a touch screen.
 */

export type { BuilderWay } from "~/config/builder-way";
export type BuilderMode = "manual" | "ai";
export type FrameCourse = {
  id: string;
  title: string;
  isTemplate: boolean;
  state: CourseState;
  publishedVersion: number | null;
  archived: boolean;
  icon?: CourseIconData | null;
  /** Whether the site's rule lets it be published now, and the words for the lock (decision 0075). */
  publishOpen?: boolean;
  lockWords?: string;
};
export const builderUrl = (courseId: string, stage?: StageKey | TopStage, item?: string | null) =>
  `/admin/courses/${courseId}${stage ? `?stage=${stage}${item ? `&item=${item}` : ""}` : ""}`;
/** The stage a top stage opens in the builder: Design is the Outline's place (decision 0072). */
const stageOfTop = (s: TopStage): StageKey => (s === "design" ? "outline" : s);
export const previewUrl = (courseId: string, size?: "phone" | "tablet") =>
  `/learn/${courseId}/about?preview=draft${size ? `&size=${size}` : ""}`;

/** The way of working the browser holds for a course, newer than the page if it changed while loading. */
function savedWay(courseId: string): BuilderWay | null {
  const m = new RegExp(`(?:^|; )${WAY_COOKIE}=([0-9a-z.]*)`).exec(document.cookie);
  return m ? wayFor(m[1] ?? "", courseId) : null;
}

/**
 * How the person builds this course: Yourself, Coach or Claude (app/config/builder-way.ts). Kept for each course in a
 * cookie, so the next page arrives the same way round, and as the person's last way for courses not yet chosen for.
 */
export function useBuilderWay(courseId: string, initial: BuilderWay) {
  const [way, setWayState] = useState<BuilderWay>(initial);
  // A page drawn before the choice was made (pressed while it loaded) takes the browser's newer choice.
  useEffect(() => {
    const saved = savedWay(courseId);
    if (saved) setWayState(saved);
  }, [courseId]);
  const setWay = useCallback(
    (next: BuilderWay) => {
      setWayState(next);
      const now = new RegExp(`(?:^|; )${WAY_COOKIE}=([0-9a-z.]*)`).exec(document.cookie)?.[1] ?? "";
      // biome-ignore lint/suspicious/noDocumentCookie: one small preference, read by the server on the next page.
      document.cookie = `${WAY_COOKIE}=${withWay(now, courseId, next)}; path=/; max-age=31536000; samesite=lax`;
      // biome-ignore lint/suspicious/noDocumentCookie: the way a course not yet chosen for opens.
      document.cookie = `kanati-builder-mode=${next === "claude" ? "ai" : "manual"}; path=/; max-age=31536000; samesite=lax`;
    },
    [courseId],
  );
  return [way, setWay] as const;
}

/** Beside the course's name in the top bar: the course's state, and whether everything is saved. */
export function BarLine({ state, saves = true }: { state: string; saves?: boolean }) {
  const status = useBarStatus();
  // On the visitor demo the changes show on screen and are lost on leaving (decision 0030).
  const visitors = useVisitorDemo();
  return (
    <span className="b-state" data-builder-bar="">
      {state}
      {saves && (
        <>
          {" · "}
          <span data-save-state={status.kind} {...(visitors ? { "data-demo-not-saved": "" } : {})}>
            {visitors
              ? NOT_SAVED_WORDS
              : status.kind === "saved"
                ? "Saved"
                : status.kind === "saving"
                  ? "Saving…"
                  : "Not saved"}
          </span>
        </>
      )}
    </span>
  );
}

export const stateWords = (c: Pick<FrameCourse, "isTemplate" | "archived" | "state">) =>
  c.isTemplate ? "Template" : c.archived ? "Archived" : stateLabel[c.state];

/**
 * Below a laptop's width (and so on a laptop zoomed to 200 per cent) the builder is one column that scrolls as a
 * page, and each side pane is a sheet that opens over it (app/builder.css, "one column"). The same width as there.
 */
export const NARROW = "(max-width: 1099px)";
function useNarrow() {
  // Read at once when the builder is drawn in the browser (moving to it from another page), so a press that soon
  // after already opens a sheet; drawn on the server, and while the page first comes to life, it is wide.
  return useSyncExternalStore(
    (changed) => {
      const query = window.matchMedia(NARROW);
      query.addEventListener("change", changed);
      return () => query.removeEventListener("change", changed);
    },
    () => window.matchMedia(NARROW).matches,
    () => false,
  );
}

/** What the frame shares with the panes inside it: the way of working, the sheets in one column, and the toolbar. */
type Frame = {
  way: BuilderWay;
  onWay: (w: BuilderWay) => void;
  draftsWaiting: number;
  /** In one column: whether the builder is that narrow, and which side pane is open over the page, if either. */
  narrow: boolean;
  sheet: Side | null;
  openSheet: (side: Side) => void;
  /** Closes the open sheet; `back` returns focus to the button that opens it. */
  closeSheet: (back: boolean) => void;
  /** What each side pane is called, for its button in one column and the head of its sheet. */
  names: Record<Side, string>;
  /** The coach, when this page has one: what it counts and what it shows. */
  coach: { count: number; panel: ReactNode } | null;
  /** Undo and Redo, on a page that edits the course. */
  history: ToolbarHistory | null;
  /** What the builder has to say about the whole course, under the toolbar. */
  notes: ReactNode;
};
type Side = "left" | "right";
type ToolbarHistory = { undo: () => void; redo: () => void; canUndo: boolean; canRedo: boolean };
const FrameContext = createContext<Frame | null>(null);
/** The builder's frame, for a pane that needs the way of working or a sheet. */
export const useBuilderFrame = () => useContext(FrameContext);

/**
 * The menus in the builder open without scripts (a disclosure). The site's own frame closes such menus; the builder
 * draws its own frame, so it closes them here: on Escape (focus goes back to the button), on a choice outside one,
 * and when focus leaves it.
 */
function usePopMenus() {
  useEffect(() => {
    const open = () => [...document.querySelectorAll<HTMLDetailsElement>("details[data-k-pop][open]")];
    // A menu closes on a choice outside it: a press and its release both outside, so a press that starts outside
    // and is let go inside, or a press alone, closes nothing (WCAG 2.5.2).
    let pressed: Node | null = null;
    let down = false;
    const onDown = (e: PointerEvent) => {
      pressed = e.target as Node | null;
      down = true;
    };
    const onUp = (e: PointerEvent) => {
      const t = e.target as Node | null;
      const from = pressed;
      pressed = null;
      down = false;
      for (const d of open()) if ((!t || !d.contains(t)) && (!from || !d.contains(from))) d.open = false;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const menus = open();
      if (menus.length === 0) return;
      e.preventDefault();
      for (const d of menus) {
        d.open = false;
        d.querySelector<HTMLElement>("summary")?.focus();
      }
    };
    // Focus moved elsewhere by the keyboard closes it too; a press is left to its release.
    const onFocusOut = (e: FocusEvent) => {
      const to = e.relatedTarget as Node | null;
      if (!to || down) return;
      for (const d of open()) if (!d.contains(to)) d.open = false;
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("pointerup", onUp);
    document.addEventListener("keydown", onKey);
    document.addEventListener("focusout", onFocusOut);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("pointerup", onUp);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("focusout", onFocusOut);
    };
  }, []);
}

// The right pane by what it holds: Checks, Comments and Claude; or the Coach, or Claude alone.
const WAY_NAMES: Record<BuilderWay, string> = {
  self: "Checks and feedback",
  coach: "Coach",
  claude: "Claude",
};
const WAY_ICON: Record<BuilderWay, BIconName> = { self: "person", coach: "bulb", claude: "spark" };

export function BuilderFrame({
  course,
  current,
  state,
  saves = false,
  statuses,
  way,
  onWay,
  draftsWaiting,
  panelCount,
  sides = { left: true, right: true },
  leftName = "Library",
  guides = [],
  next,
  onStage,
  more,
  coach = null,
  history = null,
  notes = null,
  compare = null,
  versions,
  main = null,
  roles = null,
  barHelp = false,
  children,
}: {
  course: FrameCourse;
  current: StageKey | "sources" | "build";
  /** Beside the course's name: its state, and on Sources or Build with Claude, which of those this is. */
  state?: string;
  /** Whether this page saves the course as it is worked on, so the bar says "Saved". */
  saves?: boolean;
  statuses: Record<StageKey, StageStatus>;
  way: BuilderWay;
  onWay: (w: BuilderWay) => void;
  /** Drafts from Claude waiting for this person on this course. */
  draftsWaiting: number;
  /** What the right pane's button carries in one column; drafts waiting when left out. */
  panelCount?: { n: number; words: string };
  /** Which side panes this page has. */
  sides?: { left: boolean; right: boolean };
  /** What the left pane is called: Parts, or the Library. */
  leftName?: string;
  /** The guides for this screen, by reference: Help opens on them. */
  guides?: readonly string[];
  next?: { label: string; to: string; stage?: StageKey } | null;
  /** On the builder itself: changes stage at once, without loading a page. Elsewhere the stages are plain links. */
  onStage?: (stage: StageKey) => void;
  /** The "More" menu's contents. */
  more?: ReactNode;
  /** The coach, one of the three ways of working, on the builder itself. */
  coach?: { count: number; panel: ReactNode } | null;
  /** Undo and Redo, first in the toolbar, on a page that edits the course. */
  history?: ToolbarHistory | null;
  /** What the builder has to say about the whole course: shown under the toolbar. */
  notes?: ReactNode;
  /** Compare in the top bar, once a version is live. */
  compare?: { on: boolean; onToggle: () => void } | null;
  /** The versions, opened from "Version n is live" beside the course's state. */
  versions?: ReactNode;
  /** The stage's own main button, at the right of the top bar (Send for review, Publish version n); none on Design. */
  main?: ReactNode;
  /**
   * For someone with more than one role on the course: "You're the designer" or the reviewer, a menu that switches
   * between the designer's screens and the review screen.
   */
  roles?: readonly CourseRole[] | null;
  /** Help in the top bar, for a screen without the toolbar (Design). */
  barHelp?: boolean;
  children: ReactNode;
}) {
  const { pathname } = useLocation();
  usePopMenus();
  // A plain click changes stage in place; a click with a key held, or the middle button, opens the link as usual.
  const inPlace = (stage: StageKey | undefined) => (e: MouseEvent<HTMLAnchorElement>) => {
    if (!onStage || !stage || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onStage(stage);
  };

  // In one column the side panes are sheets over the page, one at a time, opened from the bar at the foot.
  const narrow = useNarrow();
  const [sheet, setSheet] = useState<Side | null>(null);
  const openSheet = useCallback((side: Side) => setSheet(side), []);
  const closeSheet = useCallback((back: boolean) => {
    setSheet((now) => {
      if (now && back) window.setTimeout(() => document.getElementById(`toggle-${now}`)?.focus(), 0);
      return null;
    });
  }, []);
  useEffect(() => {
    if (!narrow) setSheet(null);
  }, [narrow]);
  const deskRef = useRef<HTMLDivElement>(null);
  // An open sheet is the only thing that can be used: the page behind it is out of reach (inert) until it closes,
  // focus goes into it, and Escape closes it again with focus back on its button.
  useEffect(() => {
    const desk = deskRef.current;
    if (!narrow || !sheet || !desk) return;
    const open = desk.querySelector<HTMLElement>(`#builder-${sheet}`);
    if (!open) return;
    const behind = [...desk.querySelectorAll<HTMLElement>(":scope > *, :scope > .b-work > *")].filter(
      (el) => el !== open && !el.contains(open) && !el.classList.contains("b-scrim"),
    );
    for (const el of behind) el.inert = true;
    const first = window.setTimeout(() => {
      if (!open.contains(document.activeElement))
        open.querySelector<HTMLElement>("button:not(:disabled), a[href], input, select, textarea")?.focus();
    }, 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector("dialog[open]")) return;
      e.preventDefault();
      closeSheet(true);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(first);
      document.removeEventListener("keydown", onKey);
      for (const el of behind) el.inert = false;
    };
  }, [narrow, sheet, closeSheet]);
  const shownWay = way === "coach" && !coach ? "self" : way;
  const names = useMemo(() => ({ left: leftName, right: WAY_NAMES[shownWay] }), [leftName, shownWay]);
  const frame = useMemo(
    () => ({
      way: shownWay,
      onWay,
      draftsWaiting,
      coach,
      narrow,
      sheet,
      openSheet,
      closeSheet,
      names,
      history,
      notes,
    }),
    [shownWay, onWay, draftsWaiting, coach, narrow, sheet, openSheet, closeSheet, names, history, notes],
  );

  const count =
    panelCount ??
    (draftsWaiting > 0
      ? {
          n: draftsWaiting,
          words: draftsWaiting === 1 ? "draft from Claude waiting" : "drafts from Claude waiting",
        }
      : null);
  const pageHelp = {
    place: "" as const,
    where: { path: pathname, label: "Course builder", courseId: null, itemId: null },
    backLabel: "the course builder",
    screenGuides: guides,
  };
  const title = course.title;
  // The tab's title names the stage, then the course as it is now named (WCAG 2.4.2): a stage changes in place,
  // and the name can change as it is typed, without the page being loaded again. The route's own title knows only
  // the name the course had when it loaded, so whenever it is written again this one is put back.
  const top = isStage(current) ? topStageOf(current) : null;
  useEffect(() => {
    if (!top) return;
    const want = builderStageTitle(title, topStageLabel(top));
    const keep = () => {
      if (document.title !== want) document.title = want;
    };
    keep();
    const watch = new MutationObserver(keep);
    watch.observe(document.head, { subtree: true, childList: true, characterData: true });
    return () => watch.disconnect();
  }, [title, top]);
  const at = TOP_STAGES.findIndex((s) => s.key === top);
  const tops = topStatuses(statuses);
  // A version just published shows Publish as done; until the next is approved it shows the lock.
  const locked = publishLocked(course) && tops.publish !== "done";
  // A stage's mark: a lock on Publish while it is locked, otherwise a tick when done, "!" when it needs attention,
  // or its number.
  const mark = (key: TopStage, i: number) =>
    key === "publish" && locked ? (
      <BIcon name="lock" size={16} />
    ) : tops[key] === "done" ? (
      <BIcon name="tick" size={16} />
    ) : tops[key] === "warn" ? (
      "!"
    ) : (
      i + 1
    );
  const statusWords = (key: TopStage) =>
    key === "publish" && locked
      ? course.isTemplate
        ? "a template is not published"
        : (course.lockWords ?? "locked until the reviewers approve this version")
      : STATUS_WORDS[tops[key]];

  return (
    <HelpProvider page={pageHelp}>
      <FrameContext.Provider value={frame}>
        <div className="b-root">
          <div
            className="b-desk"
            id="builder"
            ref={deskRef}
            data-builder-way={shownWay}
            data-left={sides.left ? "open" : "none"}
            data-right={sides.right ? "open" : "none"}
            data-sheet={narrow && sheet ? sheet : undefined}
          >
            <header className="b-top" id="builder-bar">
              <div className="b-crs">
                <Link
                  className="b-ib"
                  id="builder-back"
                  to="/admin/courses"
                  aria-label="Back to Courses"
                  title="Back to Courses"
                >
                  <BIcon name="left" size={20} />
                </Link>
                <CourseIcon icon={course.icon ?? null} courseId={course.id} size={24} className="b-cmark" />
                {/* The name and its state: side by side with room, the state under the name with less. */}
                <div className="b-cname">
                  <h1
                    className="b-ctitle"
                    id="builder-title"
                    data-builder-title=""
                    data-shortened=""
                    title={title || undefined}
                  >
                    {title || "Untitled course"}
                  </h1>
                  {/* Under the name, one quiet line: the state, whether it is saved, and the live version. */}
                  <div className="b-cline">
                    <BarLine state={state ?? stateWords(course)} saves={saves} />
                    {!course.isTemplate && course.publishedVersion !== null && (
                      <span className="b-csep" aria-hidden="true">
                        ·
                      </span>
                    )}
                    {!course.isTemplate && course.publishedVersion !== null && versions}
                    {!course.isTemplate && course.publishedVersion !== null && !versions && (
                      <Link
                        className="b-vbtn"
                        id="builder-versions"
                        to={`${builderUrl(course.id, "publish")}#publish-versions`}
                        title="Published versions"
                        onClick={(e) => {
                          if (!onStage || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
                            return;
                          e.preventDefault();
                          onStage("publish");
                          // Once Publish has been drawn.
                          window.setTimeout(
                            () =>
                              document.getElementById("publish-versions")?.scrollIntoView({ block: "start" }),
                            60,
                          );
                        }}
                      >
                        Version {course.publishedVersion} is live
                        <span className="sr-only">: published versions</span>
                      </Link>
                    )}
                  </div>
                </div>
              </div>
              {/* The three stages are the only way between them: Design, Review and Publish; a menu on a phone. */}
              <nav className="b-steps" id="stages" aria-label="Stages of the course">
                {TOP_STAGES.map((s, i) => {
                  const status = tops[s.key];
                  const on = top === s.key;
                  const shut = s.key === "publish" && locked;
                  return (
                    <Link
                      key={s.key}
                      className={`b-step${on ? " on" : ""}${shut ? " locked" : status === "done" ? " done" : status === "warn" ? " warn" : ""}`}
                      id={`stage-${s.key}`}
                      to={builderUrl(course.id, s.key)}
                      aria-current={on ? "step" : undefined}
                      data-stage-status={shut ? "locked" : status}
                      title={`${s.label}: ${statusWords(s.key)}`}
                      onClick={inPlace(stageOfTop(s.key))}
                    >
                      <span className="b-n" aria-hidden="true">
                        {mark(s.key, i)}
                      </span>
                      {/* The name shows where there is room; a screen reader always has it. */}
                      <span className="b-sl" aria-hidden="true">
                        {s.label}
                      </span>
                      <span className="sr-only">
                        {s.label} ({statusWords(s.key)})
                      </span>
                    </Link>
                  );
                })}
              </nav>
              <details className="b-menuwrap b-stagemenu" data-k-pop>
                <summary className="b-stagebtn" id="stage-menu">
                  <span>
                    {at > -1
                      ? `${TOP_STAGES[at]?.label} · ${at + 1} of ${TOP_STAGES.length}`
                      : current === "sources"
                        ? "Sources"
                        : "Build with Claude"}
                  </span>
                  <span className="sr-only">: stages of the course</span>
                  <BIcon name="down" size={16} />
                </summary>
                {/* biome-ignore lint/a11y/noStaticElementInteractions: closes the menu after a choice; the choices are links. */}
                {/* biome-ignore lint/a11y/useKeyWithClickEvents: a key press on a link arrives here as a click. */}
                <div
                  className="b-menu"
                  onClick={(e) => {
                    const menu = e.currentTarget.parentElement;
                    if ((e.target as HTMLElement).closest("a") && menu instanceof HTMLDetailsElement)
                      menu.open = false;
                  }}
                >
                  {TOP_STAGES.map((s, i) => (
                    <Link
                      key={s.key}
                      to={builderUrl(course.id, s.key)}
                      aria-current={top === s.key ? "step" : undefined}
                      onClick={inPlace(stageOfTop(s.key))}
                    >
                      <span className="b-n" aria-hidden="true">
                        {mark(s.key, i)}
                      </span>
                      {s.label}
                      <span className="sr-only"> ({statusWords(s.key)})</span>
                    </Link>
                  ))}
                </div>
              </details>
              <div className="b-tools">
                {roles && <RoleMenu courseId={course.id} current="designer" roles={roles} />}
                {barHelp && <HelpButton inBar />}
                {compare && (
                  <button
                    type="button"
                    className={`b-cmpb${compare.on ? " on" : ""}`}
                    id="compare"
                    aria-pressed={compare.on}
                    title="Compare the draft with the live version"
                    aria-label="Compare the draft with the live version"
                    onClick={compare.onToggle}
                  >
                    {/* Below 1440 pixels the icon alone, with its name in the tip and for a screen reader. */}
                    <BIcon name="swap" size={16} />
                    <span className="b-cmpl">Compare</span>
                  </button>
                )}
                {more && (
                  <Menu label="More for this course" className="b-ib">
                    {more}
                  </Menu>
                )}
                {main}
                {next && !main && (
                  <Link
                    className="b-next"
                    id="next-stage"
                    to={next.to}
                    aria-label={next.label}
                    onClick={inPlace(next.stage)}
                  >
                    {/* With little room only "Next" shows; a screen reader always hears where it leads. */}
                    {next.label.includes(": ") ? (
                      <span>
                        {next.label.split(": ")[0]}
                        <span className="b-nextto">: {next.label.split(": ").slice(1).join(": ")}</span>
                      </span>
                    ) : (
                      next.label
                    )}
                    <BIcon name="right" size={16} />
                  </Link>
                )}
              </div>
            </header>
            {children}
            {/* In one column, the side panes open as sheets from a bar at the foot of the window. */}
            {(sides.left || sides.right) && (
              <div className="b-bbar">
                {sides.left && (
                  <button
                    type="button"
                    id="toggle-left"
                    aria-expanded={narrow && sheet === "left"}
                    aria-controls="builder-left"
                    onClick={() => (sheet === "left" ? closeSheet(false) : openSheet("left"))}
                  >
                    <BIcon name={leftName === "Modules" ? "list" : "folder"} size={16} />
                    {names.left}
                  </button>
                )}
                {sides.right && (
                  <button
                    type="button"
                    id="toggle-right"
                    aria-expanded={narrow && sheet === "right"}
                    aria-controls="builder-right"
                    onClick={() => (sheet === "right" ? closeSheet(false) : openSheet("right"))}
                  >
                    <BIcon name={WAY_ICON[shownWay]} size={16} />
                    {names.right}
                    {count && count.n > 0 && (
                      <span className="b-badge" data-panel-count="">
                        {count.n}
                        <span className="sr-only"> {count.words}</span>
                      </span>
                    )}
                  </button>
                )}
              </div>
            )}
            {/* In one column, the page behind an open sheet dims; a press on it closes the sheet. */}
            <div className="b-scrim" aria-hidden="true" onClick={() => closeSheet(true)} />
          </div>
        </div>
      </FrameContext.Provider>
    </HelpProvider>
  );
}

/** Help for the screen: the Help panel, opening on the guides the page names. At the right of the toolbar. */
function HelpButton({ inBar = false }: { inBar?: boolean }) {
  const help = useHelpPanel();
  const button = useRef<HTMLButtonElement>(null);
  return (
    <button
      ref={button}
      type="button"
      className={inBar ? "b-ib b-thelp" : "b-tool b-thelp"}
      id="builder-help"
      aria-expanded={help?.openFrom === "top"}
      aria-label="Help for this page"
      title="Help for this page"
      onClick={() => help?.open("top", button.current)}
    >
      <BIcon name="help" size={16} />
    </button>
  );
}

/**
 * A menu that drops from a three-dot button. It opens without scripts (a disclosure); the frame closes it on
 * Escape, on a choice outside it, or when focus leaves, and it closes itself once something in it is chosen.
 */
export function Menu({
  label,
  className = "b-dots",
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <details className="b-menuwrap" data-k-pop>
      <summary className={className} aria-label={label} title={label}>
        <BIcon name="dots" />
      </summary>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: closes the menu after a choice; the choices themselves are buttons and links. */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: a key press on a button or link arrives here as a click. */}
      <div
        className="b-menu"
        onClick={(e) => {
          const chosen = (e.target as HTMLElement).closest("button, a");
          const menu = e.currentTarget.parentElement;
          if (chosen && menu instanceof HTMLDetailsElement) menu.open = false;
        }}
      >
        {children}
      </div>
    </details>
  );
}

/**
 * The toolbar, then the three panes under it: the parts of the course or its library, the work, and the right panel
 * for the way of working. The work is a form or a list in one column; `board` hands the middle pane to a stage that
 * lays it out itself (the page editor's pasteboard).
 */
export function Work({
  rail,
  railLabel,
  children,
  panel,
  board = false,
  railAside = false,
  tools = [],
  view = null,
  toolbar = true,
  wide = false,
}: {
  /** Whether the toolbar is drawn: the Design screen has its own bar of things to add, and no toolbar. */
  toolbar?: boolean;
  /** The work takes the middle pane's whole width (the Design screen's grid of modules), not one column. */
  wide?: boolean;
  rail?: ReactNode;
  railLabel?: string;
  /** The left pane holds things to bring in or choose between (the library, the parts): a region, not navigation. */
  railAside?: boolean;
  children: ReactNode;
  panel?: ReactNode;
  board?: boolean;
  /** The stage's own tools, in the toolbar after Undo and Redo. */
  tools?: ToolGroup[];
  /** How the page in the middle is shown: Computer, Tablet or Phone. Only where the middle shows a page. */
  view?: { value: ViewWidth; onChange: (w: ViewWidth) => void } | null;
}) {
  const frame = useBuilderFrame();
  const railRef = useRef<HTMLElement>(null);
  const paneRef = useRef<HTMLDivElement>(null);
  // Where you are in the stage: the left pane marks the section at the top of the middle pane as it scrolls.
  useEffect(() => {
    const nav = railRef.current;
    const pane = paneRef.current;
    if (!nav || !pane) return;
    const mark = () => {
      const links = [...nav.querySelectorAll<HTMLAnchorElement>('a.b-ri[href^="#"]')];
      const placed = links
        .map((a) => ({ a, el: document.getElementById(decodeURIComponent(a.hash.slice(1))) }))
        .filter((x): x is { a: HTMLAnchorElement; el: HTMLElement } => x.el !== null);
      if (placed.length === 0) return;
      const top = pane.getBoundingClientRect().top;
      const atEnd = pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 4;
      let here = placed[0];
      for (const x of placed) if (x.el.getBoundingClientRect().top - top < pane.clientHeight * 0.35) here = x;
      if (atEnd && pane.scrollTop > 0) here = placed[placed.length - 1];
      // At the very top the first section is the one in view, however short it is.
      if (pane.scrollTop < 4) here = placed[0];
      for (const x of placed) {
        if (x === here) {
          x.a.dataset.here = "";
          x.a.setAttribute("aria-current", "location");
        } else {
          delete x.a.dataset.here;
          x.a.removeAttribute("aria-current");
        }
      }
    };
    mark();
    pane.addEventListener("scroll", mark, { passive: true });
    window.addEventListener("resize", mark);
    return () => {
      pane.removeEventListener("scroll", mark);
      window.removeEventListener("resize", mark);
    };
  });
  // In one column, choosing a place or a page in the left sheet closes it, so what was chosen is in view, and the
  // keyboard carries on from the work. Buttons that open or switch something stay in the sheet.
  const picked = (e: MouseEvent<HTMLDivElement>) => {
    if (!frame?.narrow || frame.sheet !== "left") return;
    const chosen = (e.target as HTMLElement).closest<HTMLElement>("a[href], button");
    if (!chosen || chosen.closest(".b-shd, details, [aria-expanded], [aria-pressed], [data-keep-sheet]"))
      return;
    frame.closeSheet(false);
    window.setTimeout(() => document.getElementById("content")?.focus({ preventScroll: true }), 0);
  };
  return (
    <>
      {toolbar && (
        <Toolbar history={frame?.history ?? null} groups={tools} view={view} help={<HelpButton />} />
      )}
      {frame?.notes}
      <div className="b-work">
        {rail && (
          // biome-ignore lint/a11y/noStaticElementInteractions: listens for a choice made with the links and buttons inside.
          // biome-ignore lint/a11y/useKeyWithClickEvents: a key press on a link or button arrives here as a click.
          <div className="b-left" id="builder-left" onClick={picked}>
            <SheetHead side="left" />
            {railAside ? (
              // biome-ignore lint/a11y/noNoninteractiveTabindex: a panel taller than the window scrolls, so the keyboard must reach it even when nothing in it can be pressed (a course in review)
              <aside className="b-rail" aria-label={railLabel ?? "This stage"} tabIndex={0}>
                {rail}
              </aside>
            ) : (
              <nav ref={railRef} className="b-rail" aria-label={railLabel ?? "This stage"}>
                {rail}
              </nav>
            )}
          </div>
        )}
        {board ? (
          <div className="b-stage" id="content" tabIndex={-1}>
            {children}
          </div>
        ) : (
          <div className="b-pane" id="content" tabIndex={-1} ref={paneRef}>
            <div className={wide ? "b-dwide" : "b-wcol b-canvas"}>{children}</div>
          </div>
        )}
        {panel && (
          <div className="b-right" id="builder-right">
            <div className="b-right-in">
              <SheetHead side="right" />
              {panel}
            </div>
          </div>
        )}
      </div>
    </>
  );
}

/** In one column, the head of a side pane's sheet: its name and the way to close it. Not shown beside the page. */
function SheetHead({ side }: { side: Side }) {
  const frame = useBuilderFrame();
  if (!frame) return null;
  const name = frame.names[side];
  return (
    <div className="b-shd">
      <h2 id={`builder-${side}-name`}>{name}</h2>
      <button
        type="button"
        className="b-ib"
        aria-label={`Close ${name}`}
        title={`Close ${name}`}
        onClick={() => frame.closeSheet(true)}
      >
        <BIcon name="x" size={20} />
      </button>
    </div>
  );
}

/** The Manual side's panel: an inspector for what is selected. */
export function Inspector({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <aside
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a panel taller than the window scrolls, so the keyboard must reach it
      tabIndex={0}
      className="b-panel"
      aria-label={`${title}${sub ? `: ${sub}` : ""}`}
      data-inspector=""
    >
      <div className="b-ph">
        <b>{title}</b>
        {sub && <span className="b-sub">{sub}</span>}
      </div>
      {children}
    </aside>
  );
}

/** A section of the middle pane: a heading over a fine line, then its fields or its list. */
export function Sec({
  id,
  title,
  lead,
  help,
  children,
  flush = false,
}: {
  id?: string;
  title?: string;
  lead?: ReactNode;
  /** A help hint for the section (`<HelpHint>`), beside its heading. */
  help?: ReactNode;
  children: ReactNode;
  flush?: boolean;
}) {
  const heading = id ? `${id}-h` : undefined;
  return (
    <section
      className={`b-grp ${flush ? "b-flush" : "b-sec"}`}
      id={id}
      aria-labelledby={title ? heading : undefined}
    >
      {title && (
        <div className={flush ? "b-sech" : "b-sechead"}>
          {help ? (
            <div className="flex items-center gap-1">
              <h2 className="b-h" id={heading}>
                {title}
              </h2>
              {help}
            </div>
          ) : (
            <h2 className="b-h" id={heading}>
              {title}
            </h2>
          )}
          {lead && <p className="b-p">{lead}</p>}
        </div>
      )}
      {children}
    </section>
  );
}

/** A labelled field, with a count, a hint and any advice under it. */
export function Field({
  id,
  label,
  count,
  hint,
  advice,
  children,
}: {
  id: string;
  label: string;
  count?: string;
  hint?: ReactNode;
  advice?: { text: string; fix: string }[];
  children: ReactNode;
}) {
  // A count such as "80 of 70" is over its limit: said in the error colour, with what to do, and read with the field.
  const m = count ? /^(\d+) of (\d+)$/.exec(count) : null;
  const over = m ? Number(m[1]) - Number(m[2]) : 0;
  const field =
    over > 0 && isValidElement<{ "aria-describedby"?: string; "aria-invalid"?: boolean }>(children)
      ? cloneElement(children, {
          "aria-describedby": [children.props["aria-describedby"], `${id}-over`].filter(Boolean).join(" "),
          "aria-invalid": true,
        })
      : children;
  return (
    <div className="b-f">
      <div className="b-lrow">
        <label className="b-l" htmlFor={id}>
          {label}
        </label>
        {count && <span className={over > 0 ? "b-lc b-lc-over" : "b-lc"}>{count}</span>}
      </div>
      {field}
      {over > 0 && (
        <p className="b-fbad" id={`${id}-over`} data-over-limit="">
          {over === 1 ? "1 character" : `${over} characters`} too long: keep it to {m?.[2]}.
        </p>
      )}
      {hint && <p className="b-hint">{hint}</p>}
      {advice?.map((a) => (
        <p key={a.text} className="b-advice">
          <strong>Advice:</strong> {a.text} {a.fix}
        </p>
      ))}
    </div>
  );
}

/**
 * A number box (decision 0084): what is typed is kept while it is allowed; anything else is said in words under the
 * box, read with it, and the setting keeps its last allowed value, never changed silently to the nearest one.
 */
export function NumberInput({
  id,
  value,
  rule,
  onValue,
  disabled,
  placeholder,
  className = "k-field",
  describedBy,
  after,
}: {
  id: string;
  value: number | null;
  rule: NumberRule;
  onValue: (value: number | null) => void;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
  /** The hint under the box, read with it, and with what is wrong while something is. */
  describedBy?: string;
  /** Shown just after the box, before what is wrong (a unit, such as "%"). */
  after?: ReactNode;
}) {
  const [typed, setTyped] = useState(value === null ? "" : String(value));
  // A value changed elsewhere (Undo) is shown, unless what is typed here is still being put right.
  const [was, setWas] = useState(value);
  if (value !== was) {
    setWas(value);
    if (readNumber(typed, rule).ok) setTyped(value === null ? "" : String(value));
  }
  const problem = numberProblem(typed, rule, value);
  return (
    <>
      <input
        id={id}
        type="number"
        inputMode={rule.step === 0.5 ? "decimal" : "numeric"}
        className={className}
        min={rule.min}
        max={rule.max}
        step={rule.step ?? 1}
        value={typed}
        placeholder={placeholder}
        disabled={disabled}
        aria-invalid={problem ? true : undefined}
        aria-describedby={
          [problem ? `${id}-problem` : "", describedBy ?? ""].filter(Boolean).join(" ") || undefined
        }
        onChange={(e) => {
          setTyped(e.target.value);
          const read = readNumber(e.target.value, rule);
          if (read.ok && read.value !== value) onValue(read.value);
        }}
      />
      {after}
      {problem && (
        <p className="b-fbad" id={`${id}-problem`} role="alert" data-number-problem="">
          {problem}
        </p>
      )}
    </>
  );
}

/** A setting in a list: its name and a line about it on the left, its control on the right. */
export function SetRow({
  id,
  label,
  note,
  children,
}: {
  id: string;
  label: string;
  note?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="b-set">
      <div className="b-t">
        <label htmlFor={id}>
          <b>{label}</b>
        </label>
        {note && <span className="b-d">{note}</span>}
      </div>
      <span className="b-val">{children}</span>
    </div>
  );
}

export function Message({ text, error }: { text: string; error?: boolean }) {
  return (
    <p role={error ? "alert" : "status"} className={error ? "b-msg-bad" : "b-msg-ok"}>
      {text}
    </p>
  );
}
