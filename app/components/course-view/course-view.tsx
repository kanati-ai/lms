import {
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Form, Link, useLocation, useSearchParams } from "react-router";
import { useIconFor } from "~/components/brand-context";
import { CourseIcon } from "~/components/course-art";
import type { HelpWhere } from "~/components/help-panel";
import { HelpDialog } from "~/components/help-panel";
import { useScreenTour } from "~/components/screen-tour";
import { ThemeSwitch } from "~/components/shell";
import { backgroundFor, backgroundProps, lookProps, shownLogo } from "~/config/course-look";
import { type Course, type Item, moduleHeading, ownTitle } from "~/config/course-model";
import {
  aboutTime,
  canNow,
  goLine,
  goOverPage,
  isLesson,
  itemTimes,
  moduleMinutes,
  nextPage,
  pageWord,
  revisitPages,
  timeLeft,
  type ViewPage,
  type ViewPart,
  viewParts,
  waitingPage,
} from "~/config/course-view";
import {
  evidenceDoneWhen,
  isOptional,
  moduleDone,
  shownDone,
  type Waiting,
  waitWords,
} from "~/config/done-rule";
import { lessonCalledDone } from "~/config/lesson-done";
import { drawPractice, markPractice, type PracticeQuestion } from "~/config/practice";
import { counts, type ItemStatus } from "~/config/progress";
import { COURSE_TOUR } from "~/config/role-tours";
import { keepTabInside } from "~/lib/keep-focus";
import type { CheckQuestions } from "../check-view";
import type { ExamPools, PreviewExams } from "../exam-view";
import { seeded } from "../question-view";
import type { PreviewAttempts, ScormContext } from "../scorm-player";
import { fileUrl, QuickMarking } from "./blocks";
import { CheckFlow, type PracticeResult, type PracticeSource } from "./check";
import { CvIcon, type CvIconName } from "./icons";
import { ItemView, type LearnerHooks } from "./items";
import { drawCheck, markCheckAnswer, markQuickQuestion } from "./practice-api";

/**
 * The course as an app round a document (docs/features/course-view.md, section 4; decisions 0022 and 0051). The
 * frame fills the window and stays still: Contents on the left, the page in the middle, Help on the right. Only
 * the page's pane scrolls, under a glass bar at its top (the page's title and the path through the course) and
 * another at its foot (Back, the place and Next). Learners, administrators viewing as a learner and the builder's
 * Preview all use this one component. The page shown is in the address (`?at=`), so links and the browser's Back
 * work.
 */

export type ViewMode = "learn" | "preview" | "view-as";

export interface CourseViewProps {
  course: Course;
  courseId: string;
  mode: ViewMode;
  /** Each item's state for an enrolled learner; empty in a preview, where everything is open. */
  statuses: Record<string, ItemStatus>;
  /** True once the learner has finished the course. */
  completed: boolean;
  /** Where to open when the address names no page. */
  defaultAt: string;
  /** The course home, to leave by. */
  aboutHref: string;
  scorm?: ScormContext | null;
  /** A preview's knowledge-check questions, in full: drawn and marked in the browser. */
  checks?: CheckQuestions;
  /**
   * A learner's knowledge-check questions for this go, as shown and without their answers: the server marks each
   * answer and draws each fresh set (security review M4).
   */
  practice?: Record<string, PracticeQuestion[]>;
  /** A preview's exam questions. */
  exams?: ExamPools;
  /** A learner's attempts at each exam. */
  examSummaries?: LearnerHooks["exams"];
  learner?: Omit<LearnerHooks, "exams">;
  /** Told each page as it opens: saves the place, and tells the page around it (for Help). */
  onOpen?: (item: Item) => void;
  /** Shown at the top of the page, under the bar: the preview banner. */
  banner?: ReactNode;
  /** The screen for `?at=done` (slice 4) and `?at=resume` (slice 3), drawn by the page around this one. */
  screens?: { done?: ReactNode; resume?: ReactNode };
  canLeave?: boolean;
  /**
   * When the learner's plan finishes at their pace, as a sentence ("At this pace you finish by 22 December."), once they
   * have a plan (`finishWords`, decision 0081).
   */
  planFinish?: string | null;
  /** Days in a row the learner has learnt something, for the Lesson done screen (the agreed learner design). */
  streak?: number;
  /**
   * Each item's minutes as every screen gives them (`itemTimes`), worked out by the server from the full course; a
   * preview, which has the full course, works them out itself.
   */
  times?: Record<string, number>;
  /** Modules the needs check showed the learner knows: their practice checks were not gone through. */
  known?: readonly string[];
  /**
   * Items not done that wait on someone (decision 0081): evidence to be marked or sent back for more, a session's
   * attendance, another date after Did not attend.
   */
  waiting?: Readonly<Record<string, Waiting>>;
  /** The course was already finished when the page opened; one finished on this visit is not a look back. */
  finishedAtOpen?: boolean;
}

type Screen =
  | { kind: "page"; page: ViewPage; index: number }
  | { kind: "end"; part: ViewPart }
  | { kind: "lesson-done"; page: ViewPage; index: number }
  | { kind: "done" }
  | { kind: "resume" };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What a required item at the end of a module still needs, in the learner's words (decision 0081). */
export function stillWords(item: Item, waiting?: Waiting): string {
  if (waiting === "marking") return "handed in, and done once it is accepted";
  if (waiting === "attendance" || waiting === "go") return "booked, and done once your attendance is marked";
  if (waiting === "date") return "marked as not attended; ask for help to be offered another date";
  if (waiting === "more") return "it needs more; add what is asked and hand it in again";
  if (item.kind === "evidence")
    return evidenceDoneWhen(item) === "handed-in" ? "hand it in" : "hand it in; it is done once accepted";
  if (item.kind === "live") return "book a place; it is done once you have attended";
  if (item.kind === "exam") return "pass it";
  if (item.kind === "page" && item.doneWhen === "marked")
    return "go back to it and press Mark as done to finish it";
  return "not done yet";
}

/**
 * What kind of page each item is, in the learner's words, with its minutes as every screen gives them, and "optional"
 * for an item the course does not need (decision 0081).
 */
export function kindLine(item: Item, minutes: number | null): string {
  const words = kindWords(item, minutes);
  return isOptional(item) && !words.endsWith("optional") ? `${words} · optional` : words;
}

function kindWords(item: Item, minutes: number | null): string {
  const time = minutes ? ` · ${minutes} min` : "";
  switch (item.kind) {
    case "page":
      return `Page${time}`;
    case "video":
      return `Video${time}${item.captionsKey ? " · captions" : ""}`;
    case "document":
      return `Document to read${item.required ? "" : " · optional"}`;
    case "scorm":
      return `Course package${time}`;
    case "check": {
      const n = item.mode === "chosen" ? item.questionIds.length : item.drawCount;
      return `Practice check${n ? ` · ${plural(n, "question")}` : ""}`;
    }
    case "exam": {
      const n = item.plan.reduce((s, p) => s + p.count, 0);
      return `${n ? plural(n, "question") : "Exam"}${time}${item.passMark ? ` · pass mark ${item.passMark}%` : ""}`;
    }
    case "scenario":
      return `Scenario${time}`;
    case "example":
      return `Worked example${time}`;
    case "slides":
      return `Slides${time}`;
    case "audio":
      return `Audio${time}${item.transcript ? " · transcript" : ""}`;
    case "evidence":
      return `Evidence task${item.required ? "" : " · optional"}`;
    case "live":
      return `Live session${time}`;
    case "form":
      return `Feedback form${item.required ? "" : " · optional"}`;
  }
}

/** Calls `onSeen` once the end of a page has been scrolled into view. */
function EndOfItem({ onSeen }: { onSeen: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: watches once per page.
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        onSeen();
        io.disconnect();
      }
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return <div ref={ref} aria-hidden="true" className="h-px" />;
}

/** Progress marks worked out elsewhere (the course home): one for each page, parts kept apart, the test last. */
export function StripMarks({
  groups,
  label,
  id,
}: {
  groups: { key: string; test: boolean; marks: ("d" | "h" | "t")[] }[];
  label: string;
  id?: string;
}) {
  return (
    <span className="cv-strip" id={id} role="img" aria-label={label} data-progress-strip="">
      {groups.map((g) => (
        <span
          key={g.key}
          className={`cv-grp${g.test ? " cv-tgrp" : ""}`}
          style={{ flex: g.test ? 1.4 : g.marks.length }}
        >
          {g.marks.map((m, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: one mark for each page, in order.
            <i key={i} className={`cv-seg${g.test ? " cv-tseg" : ""} ${m}`} />
          ))}
        </span>
      ))}
    </span>
  );
}

/** The progress in words, part by part, for the strip and the path. */
function progressWords(
  parts: ViewPart[],
  state: (p: ViewPage) => "d" | "h" | "t",
  done: (p: ViewPage) => boolean,
): string {
  const words = parts
    .map((p) => {
      const name = p.test ? "Exam" : `Module ${p.number}`;
      // Done by the one rule (`moduleDone`), as Contents and the end of a module say it: a module skipped by the
      // needs check, or with only an optional item left, is done; on one of its pages, it says which.
      const byItem = new Map(p.pages.map((pg) => [pg.item.id, pg]));
      const here = p.pages.findIndex((pg) => state(pg) === "h");
      if (
        moduleDone(
          p.pages.map((pg) => pg.item),
          (it) => done(byItem.get(it.id) as ViewPage),
        )
      )
        return here > -1 ? `${name} done, page ${here + 1} of ${p.pages.length}` : `${name} done`;
      if (here > -1) return `${name} in progress, page ${here + 1} of ${p.pages.length}`;
      if (p.pages.some(done)) return `${name} in progress`;
      return `${name} not started`;
    })
    .join(". ");
  return `Your progress. ${words}.`;
}

/** The progress by parts and pages: one mark for each page, parts kept apart, the exam last. */
export function ProgressStrip({
  parts,
  state,
  done,
  id,
}: {
  parts: ViewPart[];
  state: (p: ViewPage) => "d" | "h" | "t";
  /** Whether a page is done, for the words (the page shown stands out whether or not it is done). */
  done: (p: ViewPage) => boolean;
  id?: string;
}) {
  return (
    <span
      className="cv-strip"
      id={id}
      role="img"
      aria-label={progressWords(parts, state, done)}
      data-progress-strip=""
    >
      {parts.map((p) => (
        <span
          key={p.module.id}
          className={`cv-grp${p.test ? " cv-tgrp" : ""}`}
          style={{ flex: p.test ? 1.4 : p.pages.length }}
        >
          {p.pages.map((pg) => (
            <i key={pg.item.id} className={`cv-seg${p.test ? " cv-tseg" : ""} ${state(pg)}`} />
          ))}
        </span>
      ))}
    </span>
  );
}

/**
 * The path through the course, in the top bar: one short mark for each page, grouped by part, the exam last
 * as a dot. Done is dark, the page shown is longer and in the accent, to come is pale; the whole is one picture
 * with its meaning in words.
 */
function CoursePath({
  parts,
  state,
  done,
}: {
  parts: ViewPart[];
  state: (p: ViewPage) => "d" | "h" | "t";
  done: (p: ViewPage) => boolean;
}) {
  return (
    <span
      className="cv-path"
      id="play-progress"
      role="img"
      aria-label={progressWords(parts, state, done)}
      data-progress-strip=""
    >
      {parts.map((p) => (
        <span key={p.module.id} className={`cv-pg${p.test ? " cv-pt" : ""}`}>
          {p.pages.map((pg) => (
            <i key={pg.item.id} className={`cv-pm ${state(pg)}`} />
          ))}
        </span>
      ))}
    </span>
  );
}

/** ", 20 questions, about 10 minutes": the exam's length, or "" when it has none. */
function testLength(part: ViewPart, minutesOf: (pages: readonly ViewPage[]) => number): string {
  const it = part.pages[0]?.item;
  const n = it?.kind === "exam" ? it.plan.reduce((sum, r) => sum + r.count, 0) : 0;
  const m = minutesOf(part.pages);
  return `${n ? `, ${plural(n, "question")}` : ""}${m ? `, ${aboutTime(m)}` : ""}`;
}

/**
 * Back, where you are, and Next: a glass bar at the foot of the pane, the same place on every page. It is drawn
 * inside the page it belongs to, after its content, so a keyboard meets it in the order it is seen. `solo` is the
 * bar of a screen with no Back and Next of its own (finished, carry on): on a phone it holds the Contents button.
 */
function Nav({
  children,
  two = false,
  solo = false,
  label = "Pages",
}: {
  children: ReactNode;
  two?: boolean;
  solo?: boolean;
  label?: string;
}) {
  if (solo) return <div className="cv-nav solo">{children}</div>;
  return (
    <>
      {/* Room between the page's content and the bar; it also keeps the bar at the foot of a short page. */}
      <div className="cv-gap" aria-hidden="true" />
      <nav className={`cv-nav${two ? " two" : ""}`} aria-label={label}>
        {children}
      </nav>
    </>
  );
}

/** The icon for each kind of page, in Contents. */
const KIND_ICON: Record<Item["kind"], CvIconName> = {
  page: "page",
  video: "video",
  document: "doc",
  scorm: "pack",
  check: "practice",
  exam: "test",
  scenario: "branch",
  example: "practice",
  slides: "doc",
  audio: "sound",
  evidence: "photo",
  live: "date",
  form: "page",
};

/** Where a computer's choice to fold Contents is kept, on the device. */
const CONTENTS_KEY = "oslms.course.contents";
/** On a computer the panels sit beside the page; under this width they lie over it. */
const isWide = () => window.innerWidth >= 1024;

export function CourseView(props: CourseViewProps) {
  const { course, courseId, mode, statuses, completed } = props;
  const parts = useMemo(() => viewParts(course), [course]);
  const pages = useMemo(() => parts.flatMap((p) => p.pages), [parts]);
  const lessons = parts.filter((p) => !p.test);
  const [params] = useSearchParams();
  const location = useLocation();
  const at = params.get("at") ?? props.defaultAt;
  const screen: Screen = (() => {
    if (at === "done" && props.screens?.done) return { kind: "done" };
    if (at === "resume" && props.screens?.resume) return { kind: "resume" };
    if (at.startsWith("end-")) {
      const part = parts.find((p) => p.module.id === at.slice(4));
      if (part) return { kind: "end", part };
    }
    // After a lesson, before the next one (the agreed learner design): what the learner now knows and what is next.
    if (at.startsWith("ld-")) {
      const index = pages.findIndex((p) => p.item.id === at.slice(3));
      const page = pages[index];
      if (page) return { kind: "lesson-done", page, index };
    }
    const index = Math.max(
      0,
      pages.findIndex((p) => p.item.id === at),
    );
    const page = pages[index];
    return page ? { kind: "page", page, index } : { kind: "done" };
  })();

  // Practice and optional pages behind the learner count as gone through; in a preview, everything behind does.
  const here =
    screen.kind === "page" || screen.kind === "lesson-done"
      ? screen.index
      : screen.kind === "end"
        ? pages.findIndex((p) => p.item.id === screen.part.pages.at(-1)?.item.id) + 0.5
        : screen.kind === "done"
          ? pages.length
          : -1;
  // Done by the one rule every screen reads (done-rule.ts, decision 0081): what the server says is done, and a
  // practice check once the learner is past it. A preview has nothing recorded, so everything behind counts there.
  const pageDone = (pg: ViewPage): boolean => {
    const i = pages.indexOf(pg);
    if (mode === "preview") return statuses[pg.item.id]?.state === "done" || i < here;
    return shownDone(pg, {
      done: statuses[pg.item.id]?.state === "done" ? { [pg.item.id]: true } : {},
      behind: i < here,
      known: props.known,
      finished: completed,
    });
  };
  const pageState = (pg: ViewPage): "d" | "h" | "t" =>
    pages.indexOf(pg) === here ? "h" : pageDone(pg) ? "d" : "t";
  // One time for each item, and for the course, as every other screen gives them (docs/features/course-view.md,
  // section 14).
  const times = useMemo(() => props.times ?? Object.fromEntries(itemTimes(course)), [props.times, course]);
  const timeOfItem = (it: Item): number | null => times[it.id] ?? null;
  const timesMap = useMemo(() => new Map(Object.entries(times)), [times]);
  /** A module's time (`moduleMinutes`): optional items left out, so the modules add up to the course's time. */
  const pagesTime = (list: readonly ViewPage[]) =>
    moduleMinutes(
      timesMap,
      list.map((p) => p.item),
    );
  /** The time left (`timeLeft`), as the course home, Learning and Home give it. */
  const leftNow = timeLeft(timesMap, parts, (p) => !pageDone(p), props.known);
  // A module is done when its required items are (done-rule.ts, moduleDone), as on every screen.
  const partDone = (p: ViewPart) => {
    const byItem = new Map(p.pages.map((pg) => [pg.item.id, pg]));
    return moduleDone(
      p.pages.map((pg) => pg.item),
      (it) => pageDone(byItem.get(it.id) as ViewPage),
    );
  };
  const lessonPages = pages.filter((p) => isLesson(p.item));
  // Progress is counted in lessons, as on Home, Learning, the course home and the plan; practice checks are pages
  // to go through but not lessons (docs/features/course-view.md, section 14; decision 0081).
  const doneCount = lessonPages.filter(pageDone).length;
  const summary =
    lessonPages.length > 0 && doneCount >= lessonPages.length
      ? `All ${plural(lessonPages.length, "lesson")} done`
      : `${doneCount} of ${plural(lessonPages.length, "lesson")} done${leftNow ? ` · ${aboutTime(leftNow)} left` : ""}`;

  /** The address of a screen, keeping the rest of the address (a preview's version and width). */
  const to = (key: string) => {
    const p = new URLSearchParams(location.search);
    p.set("at", key);
    p.delete("item");
    p.delete("again");
    return { pathname: location.pathname, search: `?${p.toString()}` };
  };

  // The place is saved and Help is told whenever a page opens.
  const openId = screen.kind === "page" ? screen.page.item.id : null;
  const onOpen = props.onOpen;
  // biome-ignore lint/correctness/useExhaustiveDependencies: tells once for each page opened.
  useEffect(() => {
    if (screen.kind === "page" && onOpen) onOpen(screen.page.item);
  }, [openId]);

  // Moving to another screen starts at its top, with focus on it, as a new page would.
  const card = useRef<HTMLElement>(null);
  const screenKey =
    screen.kind === "page"
      ? screen.page.item.id
      : screen.kind === "end" || screen.kind === "lesson-done"
        ? at
        : screen.kind;
  // The screen the course opened on is left as the browser has it: the skip link is still the first thing met.
  const shownScreen = useRef(screenKey);
  useEffect(() => {
    if (shownScreen.current === screenKey) return;
    shownScreen.current = screenKey;
    pane.current?.scrollTo({ top: 0 });
    card.current?.focus({ preventScroll: true });
  }, [screenKey]);

  // This visit's practice answers, for the end of each part: right first time, and right by the end.
  const [practice, setPractice] = useState<
    Record<string, Record<string, PracticeResult & { topic: string }>>
  >({});
  const memory = useRef<PreviewAttempts>(new Map());
  // How many fresh sets of each check a preview has drawn, so each is new.
  const rounds = useRef<Record<string, number>>({});
  const examMemory = useRef<PreviewExams>(new Map());

  // Contents and Help. Until scripts run Contents is as the style sheet has it ("auto": open on a computer unless
  // it was folded last time, folded on a tablet or a phone); then it is open or closed, and a computer remembers.
  const [contents, setContentsState] = useState<"auto" | "open" | "closed">("auto");
  /** A tablet or a phone: the panels lie over the page, which cannot be reached while one is open. */
  const [over, setOver] = useState(false);
  const [help, setHelp] = useState<"closed" | "open" | "closing">("closed");
  // A learner's tour of the course view (decision 0102): offered once, and from Help at any time.
  const courseTour = useScreenTour(mode === "learn" ? COURSE_TOUR : null);
  const frame = useRef<HTMLDivElement>(null);
  const toc = useRef<HTMLDivElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  const helpButton = useRef<HTMLButtonElement>(null);
  const tocOpener = useRef<HTMLElement | null>(null);
  const focusContents = useRef(false);
  const contentsOpen = contents === "open";
  useEffect(() => {
    const settle = () => {
      const wide = isWide();
      let folded = false;
      try {
        folded = window.localStorage.getItem(CONTENTS_KEY) === "closed";
      } catch {
        // Storage unavailable: open, as a first visit.
      }
      setOver(!wide);
      setContentsState(wide && !folded ? "open" : "closed");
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
  const closeHelp = useCallback((focusBack = true) => {
    setHelp((h) => (h === "open" ? "closing" : h));
    if (focusBack) helpButton.current?.focus({ preventScroll: true });
  }, []);
  // The panel stays drawn while it slides away, then goes.
  useEffect(() => {
    if (help !== "closing") return;
    const t = window.setTimeout(() => setHelp("closed"), 320);
    return () => window.clearTimeout(t);
  }, [help]);
  const setContents = useCallback((open: boolean) => {
    setContentsState(open ? "open" : "closed");
    if (!isWide()) return;
    try {
      window.localStorage.setItem(CONTENTS_KEY, open ? "open" : "closed");
      document.documentElement.dataset.cvContents = open ? "open" : "closed";
    } catch {
      // Not remembered, which is fine.
    }
  }, []);
  const openContents = (opener: HTMLElement | null) => {
    tocOpener.current = opener;
    focusContents.current = true;
    setContents(true);
    // Over the page there is room for one panel.
    if (over) closeHelp(false);
  };
  const closeContents = useCallback(
    (focusBack = true) => {
      setContents(false);
      if (!focusBack) return;
      const shown = (el: HTMLElement | null | undefined) => Boolean(el && el.getClientRects().length > 0);
      const opener = shown(tocOpener.current)
        ? tocOpener.current
        : [...(frame.current?.querySelectorAll<HTMLElement>('button[aria-controls="contents"]') ?? [])].find(
            shown,
          );
      opener?.focus({ preventScroll: true });
    },
    [setContents],
  );
  const toggleContents = (opener: HTMLElement | null) =>
    contentsOpen ? closeContents() : openContents(opener);
  // Opened with its button, focus moves into Contents: to the page you are on, brought into view.
  useEffect(() => {
    if (contents !== "open" || !focusContents.current) return;
    focusContents.current = false;
    const list = toc.current?.querySelector<HTMLElement>("[data-contents]");
    const here =
      toc.current?.querySelector<HTMLElement>('[aria-current="step"]') ??
      toc.current?.querySelector<HTMLElement>("a[href]");
    if (list && here) list.scrollTop = Math.max(0, here.offsetTop - list.clientHeight / 2);
    here?.focus({ preventScroll: true });
  }, [contents]);
  // Escape closes a panel: one lying over the page from anywhere, Contents beside the page while focus is in it.
  // (Help beside the page closes itself on Escape while focus is in it.)
  useEffect(() => {
    if (contents !== "open" && help !== "open") return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (help === "open" && over) {
        e.preventDefault();
        closeHelp();
      } else if (contents === "open" && (over || toc.current?.contains(document.activeElement))) {
        e.preventDefault();
        closeContents();
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [contents, help, over, closeHelp, closeContents]);
  // The course's own colour, for small marks only: the first of its icon's two colours.
  const iconOf = useIconFor();
  const courseColour = iconOf(course.details.icon, courseId).from;
  // The course's own look (decision 0089): its scheme's shades, which the page's colours then follow.
  const look = useMemo(() => lookProps(course.theme), [course.theme]);
  const logo = shownLogo(course.theme);
  // The background of the screen shown: a page takes its own module's and page's; the screen after a module takes
  // the module's; a screen of no module (the end of the course) only a whole-course one.
  const ground = backgroundProps(
    backgroundFor(
      course.theme,
      screen.kind === "page" || screen.kind === "lesson-done"
        ? { moduleId: screen.page.module.id, itemId: screen.page.item.id }
        : screen.kind === "end"
          ? { moduleId: screen.part.module.id }
          : null,
    ),
  );
  // The course's own words are marked with its language when it has one (WCAG 3.1.2); the site's stay as they are.
  const lang = course.details.language || undefined;
  /** The Contents button of the bottom bar, shown on a phone: a list icon and, on a page, the place in its part. */
  const tocButton = (words: string, name = words) => (
    <button
      type="button"
      className="k-btn k-btn-alt cv-fm"
      aria-label={name ? `Contents, ${name}` : "Contents"}
      aria-expanded={contentsOpen}
      aria-controls="contents"
      onClick={(e) => toggleContents(e.currentTarget)}
    >
      <CvIcon name="toc" size={16} />
      {words && <span className="tabular-nums">{words}</span>}
    </button>
  );

  const sub =
    screen.kind === "page"
      ? screen.page.test
        ? "Exam"
        : `Module ${screen.page.part} of ${lessons.length} · page ${screen.page.n} of ${screen.page.of}`
      : screen.kind === "end"
        ? `End of Module ${screen.part.number} of ${lessons.length}`
        : screen.kind === "lesson-done"
          ? `Module ${screen.page.part} of ${lessons.length} · ${
              lessonCalledDone(screen.page.item, statuses[screen.page.item.id]?.state)
                ? "lesson done"
                : "not done yet"
            }`
          : screen.kind === "done"
            ? "Finished"
            : "Welcome back";

  const learnerHooks: LearnerHooks | undefined = props.learner
    ? { ...props.learner, exams: props.examSummaries ?? {} }
    : undefined;
  /** The pages to go over for a topic of the exam's result, as links within the course. */
  const revisit = (topic: string) =>
    revisitPages(course, topic).map((p) => ({
      to: to(p.item.id),
      title: p.item.title,
      where: p.test
        ? "Exam"
        : `Module ${p.part}, page ${p.n}${timeOfItem(p.item) ? ` · ${plural(timeOfItem(p.item) ?? 0, "minute")}` : ""}`,
    }));

  const helpWhere: HelpWhere = {
    path: `/learn/${courseId}`,
    label:
      screen.kind === "page" ? `${course.details.title}: ${screen.page.item.title}` : course.details.title,
    courseId,
    itemId: screen.kind === "page" ? screen.page.item.id : null,
  };
  const helpKind = screen.kind === "page" ? screen.page.item.kind : "";

  let body: ReactNode;
  if (screen.kind === "page") body = pageScreen();
  else if (screen.kind === "end") body = endScreen(screen.part);
  else if (screen.kind === "lesson-done") body = lessonDoneScreen(screen.page, screen.index);
  else if (screen.kind === "done") body = props.screens?.done ?? null;
  else body = props.screens?.resume ?? null;

  /**
   * Where a knowledge check's questions come from: for a learner, the server, which marks each answer; in a
   * preview, the full questions given to it, drawn and marked here by the same rules.
   */
  function practiceFor(it: Extract<Item, { kind: "check" }>): PracticeSource {
    if (props.learner)
      return {
        questions: props.practice?.[it.id],
        mark: (q, response, attempt) => markCheckAnswer(courseId, it.id, q, response, attempt),
        again: () => drawCheck(courseId, it.id),
      };
    const pool = props.checks?.[it.id] ?? [];
    return {
      questions: drawPractice(it, pool, seeded(`${it.id}-0`)),
      mark: async (q, response, attempt) => {
        const full = pool.find((x) => x.id === q.id);
        return full ? markPractice(full.content, response, attempt) : null;
      },
      again: async () => {
        rounds.current[it.id] = (rounds.current[it.id] ?? 0) + 1;
        return drawPractice(it, pool, seeded(`${it.id}-${rounds.current[it.id]}`));
      },
    };
  }

  // These draw the screens; they are plain functions, not components, so what a page holds keeps its state.
  function pageScreen(): ReactNode {
    if (screen.kind !== "page") return null;
    const { page, index } = screen;
    const it = page.item;
    const status = statuses[it.id];
    const locked = status?.state === "locked";
    const prev = pages[index - 1];
    const next = pages[index + 1];
    const lastInPart = !next || next.module.id !== page.module.id;
    const autoDone =
      props.learner &&
      !locked &&
      status?.state !== "done" &&
      ((it.kind === "page" && it.doneWhen === "end") || it.kind === "document" || it.kind === "slides");
    let nextLink: ReactNode = <span className="cv-spacer" />;
    if (!lastInPart && next)
      nextLink = (
        <Link
          to={to(mode === "learn" && props.learner && isLesson(it) ? `ld-${it.id}` : next.item.id)}
          className="k-btn k-btn-pri"
          aria-label={`Next: ${next.item.title}`}
        >
          Next
          <CvIcon name="next" size={16} />
        </Link>
      );
    else if (!page.test)
      nextLink = (
        <Link to={to(`end-${page.module.id}`)} className="k-btn k-btn-pri">
          Finish Module {page.part}
          <CvIcon name="next" size={16} />
        </Link>
      );
    else if (completed || mode === "preview")
      nextLink = (
        <Link to={to("done")} className="k-btn k-btn-pri">
          Finish
          <CvIcon name="next" size={16} />
        </Link>
      );
    const backLink = prev ? (
      <Link to={to(prev.item.id)} className="k-btn k-btn-alt cv-bk" aria-label={`Back: ${prev.item.title}`}>
        <CvIcon name="back" size={16} />
        <span className="cv-lbl">Back</span>
      </Link>
    ) : (
      <Link to={props.aboutHref} className="k-btn k-btn-alt cv-bk" aria-label="Back: the course home">
        <CvIcon name="back" size={16} />
        <span className="cv-lbl">Back</span>
      </Link>
    );
    const isCheck = it.kind === "check" && !locked;
    return (
      <article
        className="cv-card"
        id="content"
        tabIndex={-1}
        ref={card}
        aria-labelledby="page-title"
        data-course-page-item={it.id}
      >
        <p className="cv-kick" data-page-part="">
          {page.test ? "Exam" : moduleHeading(page.part, page.module.title)}
        </p>
        <h1 className="cv-h1" id="page-title" lang={lang}>
          {it.title}
        </h1>
        {!locked && it.kind === "check" ? (
          <CheckFlow
            key={it.id}
            item={it}
            practice={practiceFor(it)}
            goOver={(topic) => {
              const g = goOverPage(course, it.id, topic);
              return g ? { to: to(g.item.id), label: g.item.title } : null;
            }}
            onResult={(q, r) =>
              setPractice((all) => ({
                ...all,
                [it.id]: { ...(all[it.id] ?? {}), [q.id]: { ...r, topic: q.topic } },
              }))
            }
            after={nextLink}
            renderNav={(primary, note) => (
              <Nav>
                {backLink}
                <p className="cv-pos" data-page-position="">
                  {`Page ${page.n} of ${page.of} in this module`}
                  {note ? ` · ${note}` : null}
                </p>
                {tocButton(`${page.n} of ${page.of}`, `page ${page.n} of ${page.of}`)}
                {primary}
              </Nav>
            )}
          />
        ) : locked ? (
          <>
            <p className="cv-missing" style={{ marginTop: 24 }} data-locked="">
              <CvIcon name="lock" size={20} className="mr-2 inline align-[-3px]" />
              {status?.reason ?? "This is not open yet."}
            </p>
            {it.kind === "live" && (
              // A session not open yet still says when it is and whether it has places, so a full one says so.
              <div className="cv-body">
                <ItemView key={it.id} item={it} locked learner={learnerHooks} />
              </div>
            )}
          </>
        ) : it.kind === "page" ? (
          <QuickMarking.Provider
            value={
              props.learner
                ? (blockId, optionId) => markQuickQuestion(courseId, it.id, blockId, optionId)
                : null
            }
          >
            <div lang={lang} data-course-words="">
              <ItemView item={it} />
            </div>
          </QuickMarking.Provider>
        ) : (
          <div className="cv-body">
            <ItemView
              key={it.id}
              item={it}
              done={status?.state === "done"}
              scorm={props.scorm ?? null}
              memory={memory.current}
              checks={props.checks}
              exams={props.exams}
              examMemory={examMemory.current}
              learner={learnerHooks}
              revisit={revisit}
              certificate={
                completed || mode === "preview" ? (
                  <Link to={to("done")} className="k-btn k-btn-pri">
                    Get your certificate
                    <CvIcon name="next" size={16} />
                  </Link>
                ) : null
              }
            />
          </div>
        )}
        {autoDone && <EndOfItem key={`end-${it.id}`} onSeen={() => props.learner?.onDone(it.id, "seen")} />}
        {props.learner && !locked && it.kind === "page" && it.doneWhen === "marked" && (
          <div className="cv-cact">
            {status?.state === "done" ? (
              <p className="cv-tag" data-marked-done="">
                <CvIcon name="tick" size={16} />
                Done
              </p>
            ) : (
              <button
                type="button"
                className="k-btn k-btn-alt"
                onClick={() => props.learner?.onDone(it.id, "marked")}
              >
                Mark as done
              </button>
            )}
          </div>
        )}
        {!isCheck && (
          <Nav>
            {backLink}
            <p className="cv-pos" data-page-position="">
              {page.test ? "Exam" : `Page ${page.n} of ${page.of} in this module`}
            </p>
            {page.test
              ? tocButton("Contents", "")
              : tocButton(`${page.n} of ${page.of}`, `page ${page.n} of ${page.of}`)}
            {nextLink}
          </Nav>
        )}
      </article>
    );
  }

  /** The screen after a lesson (the agreed learner design): done, what it taught, how the learner is doing, next. */
  function lessonDoneScreen(page: ViewPage, index: number): ReactNode {
    const it = page.item;
    const next = pages[index + 1];
    const point = it.kind === "page" ? (it.lead ?? "").trim() : "";
    const mins = next ? pagesTime([next]) : 0;
    // A page to mark as done and left unmarked, evidence staff must accept, or a session not yet attended, is not
    // done on leaving it (rule C23): the screen says what it waits on instead of calling it done.
    const still = !lessonCalledDone(it, statuses[it.id]?.state);
    return (
      <div className="cv-ld" data-lesson-done="" data-lesson-still={still ? "" : undefined}>
        <span className={`cv-ldtick${still ? " cv-ldwait" : ""}`} aria-hidden="true">
          <CvIcon
            name={still ? (it.kind === "live" ? "date" : it.kind === "evidence" ? "photo" : "page") : "tick"}
            size={32}
          />
        </span>
        <h1 className="cv-h1" id="page-title" tabIndex={-1}>
          {still ? "Not done yet" : "Lesson done"}
        </h1>
        <p className="cv-ldp">
          {still ? `${it.title}: ${stillWords(it, props.waiting?.[it.id])}.` : point || it.title}
        </p>
        <dl className="cv-ldst">
          <div>
            <dt>Lessons</dt>
            <dd className="tabular-nums">
              {doneCount}/{lessonPages.length}
            </dd>
          </div>
          {(props.streak ?? 0) > 0 && (
            <div>
              <dt>Day streak</dt>
              <dd className="tabular-nums">{props.streak}</dd>
            </div>
          )}
          {props.planFinish && (
            <div>
              <dt>On track</dt>
              {/* "for 22 December", as the design has it; the whole sentence where it gives no date. */}
              <dd className="cv-ldsm">
                {/ by (\d+ \w+)\.?$/.exec(props.planFinish)?.[1]
                  ? `for ${/ by (\d+ \w+)\.?$/.exec(props.planFinish)?.[1]}`
                  : props.planFinish}
              </dd>
            </div>
          )}
        </dl>
        <div className="cv-ldgo">
          {next ? (
            // Going on takes this screen's place in the browser's history, so Back from the next lesson is the lesson
            // just left, not this screen again.
            <Link to={to(next.item.id)} replace className="k-btn k-btn-pri" data-lesson-next="">
              {`Next: ${next.item.title}${mins ? ` · ${mins} min` : ""}`}
              <CvIcon name="next" size={16} />
            </Link>
          ) : null}
          <Link to="/home" className="k-btn k-btn-alt" data-done-for-today="">
            Done for today
          </Link>
        </div>
      </div>
    );
  }

  function endScreen(part: ViewPart): ReactNode {
    // What is next is decided as it is everywhere (`nextPage`): the first page after this module not yet done, so a
    // module skipped as known, or already done, is passed over.
    const next = nextPage(course, {
      done: Object.fromEntries(pages.filter(pageDone).map((p) => [p.item.id, true])),
      known: props.known,
      placeId: null,
      after: part.pages.at(-1)?.item.id ?? "",
      locked: (id) => statuses[id]?.state === "locked",
      waiting: props.waiting,
    });
    // With nothing next while something waits on staff, the end says what it waits on and offers no next lesson.
    const waits =
      next || mode !== "learn"
        ? null
        : waitingPage(course, {
            done: Object.fromEntries(pages.filter(pageDone).map((p) => [p.item.id, true])),
            known: props.known,
            waiting: props.waiting,
          });
    const nextPart = next
      ? (parts.find((p) => p.pages.some((pg) => pg.item.id === next.item.id)) ?? null)
      : null;
    const lines = canNow(course, part.module);
    // A course already finished: the end of a module is a look back, not a place to stop for the day (fault 14).
    const finishedHere = completed && mode !== "preview";
    // The module is done only by the one rule: what it still needs is said, never a tick it has not earned.
    const thisDone = partDone(part);
    const stillToDo = part.pages.filter((pg) => counts(pg.item) && !pageDone(pg));
    const testPart = parts.find((p) => p.test);
    const lastModule = lessons.at(-1);
    return (
      <article
        className="cv-card cv-tight"
        id="content"
        tabIndex={-1}
        ref={card}
        aria-labelledby="end-title"
        data-part-end={part.module.id}
      >
        <p className="cv-kick">{moduleHeading(part.number, part.module.title)}</p>
        <h1 className="cv-h1" id="end-title">
          {thisDone ? `You have finished Module ${part.number}` : `The end of Module ${part.number}`}
        </h1>
        {!thisDone && stillToDo.length > 0 && (
          <div className="cv-box cv-still" data-module-still="">
            <p className="cv-p">
              {`Module ${part.number} is done once ${stillToDo.length === 1 ? "this is" : "these are"} done:`}
            </p>
            <ul className="cv-can">
              {stillToDo.map((pg) => (
                <li key={pg.item.id}>
                  {/* One run of text, so the colon follows the name with no gap (the list lays out its items). */}
                  <span data-still-item="">
                    <Link to={to(pg.item.id)} className="k-lnk">
                      {pg.item.title}
                    </Link>
                    {`: ${stillWords(pg.item, props.waiting?.[pg.item.id])}`}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <p className="cv-lead" data-end-lead="">
          {mode === "preview"
            ? "In a preview nothing is saved. A learner is told here that their place is saved, so they can stop and pick up again on any device."
            : finishedHere
              ? props.finishedAtOpen === false
                ? "You have finished this course."
                : "You have finished this course, so this is a look back: any page can be gone over again."
              : "Your place is saved, so you can stop here and pick up again on any device."}
          {props.planFinish && mode === "learn" ? (
            <span data-on-track="">{` ${props.planFinish}`}</span>
          ) : null}
        </p>
        {waits && (
          // Nothing the learner can do moves the course on: what it waits on, rather than a next lesson.
          <p className="cv-box cv-p" data-end-wait={waits.waits}>
            {waitWords(waits.waits, waits.page.item.title)}
          </p>
        )}
        {mode === "learn" && goLine(next, props.waiting, new Date()) && (
          // A booked session still to come is the next step: when to go to it, as Home says it.
          <p className="cv-box cv-p" data-end-go="">
            {goLine(next, props.waiting, new Date())}
          </p>
        )}
        <ol className="cv-steps" aria-label="The modules of the course">
          {parts.map((p) => {
            const done = partDone(p);
            const isNext = p === nextPart;
            return (
              <li key={p.module.id} className={`cv-step ${done ? "d" : isNext ? "n" : ""}`}>
                <div className="cv-sk">
                  {done && <CvIcon name="tick" size={16} />}
                  {!done && isNext && <CvIcon name="next" size={16} />}
                  {p.test && !done && !isNext
                    ? "Then"
                    : `${p.test ? "Exam" : `Module ${p.number}`} · ${done ? "Done" : isNext ? "Next" : "Then"}`}
                </div>
                {(p.test ? p.pages[0]?.item.title : ownTitle(p.module.title)) && (
                  <div className="cv-sn">{p.test ? p.pages[0]?.item.title : ownTitle(p.module.title)}</div>
                )}
              </li>
            );
          })}
        </ol>
        {lines.length > 0 && (
          <section className="cv-sec" aria-labelledby="end-can-title">
            <h2 id="end-can-title">You can now</h2>
            <ul className="cv-can">
              {lines.map((l) => (
                <li key={l}>
                  <span className="cv-tick" aria-hidden="true">
                    <CvIcon name="tick" size={16} />
                  </span>
                  <span>{l}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {(() => {
          const results = part.pages.flatMap((pg) => Object.values(practice[pg.item.id] ?? {}));
          if (results.length === 0) return null;
          const first = results.filter((r) => r.firstTry).length;
          const end = results.filter((r) => r.right).length;
          const missed = part.pages
            .flatMap((pg) =>
              Object.values(practice[pg.item.id] ?? {})
                .filter((r) => !r.firstTry)
                .map((r) => goOverPage(course, pg.item.id, r.topic)),
            )
            .find((g) => g !== null);
          return (
            <section className="cv-sec" aria-labelledby="end-check-title">
              <h2 id="end-check-title">Your practice check</h2>
              <div className="cv-box">
                <p className="cv-p" data-practice-result="">
                  {first} of {results.length} right first time, and {end} of {results.length} by the end.
                  Practice answers don't count towards your result.
                </p>
                {missed && (
                  <Link to={to(missed.item.id)} className="cv-go">
                    <CvIcon name="back" size={16} />
                    Worth another look: {missed.item.title}
                  </Link>
                )}
              </div>
            </section>
          );
        })()}
        {nextPart && (
          <section className="cv-sec" aria-labelledby="end-next-title">
            <h2 id="end-next-title">Next</h2>
            <div className="cv-box cv-next">
              <span className="cv-nn" aria-hidden="true">
                {nextPart.test ? <CvIcon name="test" size={24} /> : nextPart.number}
              </span>
              <div className="min-w-0">
                <h3>
                  {nextPart.test
                    ? (nextPart.pages[0]?.item.title ?? "Exam")
                    : moduleHeading(nextPart.number, nextPart.module.title)}
                </h3>
                <p className="cv-small" data-next-module-line="">
                  {(() => {
                    // What the module needs, and its time, as the course's time counts them: optional items are
                    // named in the list, marked optional, and left out of both (decision 0081).
                    const needed = nextPart.pages.filter((p) => !isOptional(p.item));
                    const optional = nextPart.pages.length - needed.length;
                    return [
                      nextPart.test ? "" : plural(needed.length, pageWord(needed.map((p) => p.item.kind))),
                      pagesTime(nextPart.pages) ? aboutTime(pagesTime(nextPart.pages)) : "",
                      !nextPart.test && optional ? `and ${optional} optional` : "",
                    ]
                      .filter(Boolean)
                      .join(" · ");
                  })()}
                </p>
                {!nextPart.test && (
                  <ol>
                    {nextPart.pages.map((p) => (
                      <li key={p.item.id}>
                        <span>{p.n}</span>
                        {isOptional(p.item) ? `${p.item.title} (optional)` : p.item.title}
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </div>
            {testPart && lastModule && testPart !== nextPart && !nextPart.test && (
              // The exam comes after the last module, whichever module is next.
              <p className="cv-small" style={{ marginTop: 10 }} data-then-test="">
                {`After Module ${lastModule.number}: the exam${testLength(testPart, pagesTime)}.`}
              </p>
            )}
          </section>
        )}
        <Nav two label="What to do now">
          {/* Never a dead end (decision 0073): the next lesson is the main button; stopping is the quieter one. */}
          {finishedHere ? (
            <Link to="/home" className="k-btn k-btn-alt" data-end-home="">
              Home
            </Link>
          ) : (
            <Link
              to={mode === "learn" ? "/home" : props.aboutHref}
              className="k-btn k-btn-alt"
              data-done-for-today=""
            >
              Done for today
            </Link>
          )}
          <p className="cv-pos cv-endpos" data-modules-done="">
            {summary}
          </p>
          {tocButton("")}
          {next && nextPart ? (
            <Link to={to(next.item.id)} className="k-btn k-btn-pri" data-next-lesson={next.item.id}>
              {nextPart.test ? (
                "Continue to the exam"
              ) : (
                // The Next card above names the module; the button stays one line on a phone. One run of text, so
                // the button's gap does not come before the minutes.
                <span data-next-words="">
                  {isLesson(next.item) ? "Next lesson" : "Next page"}
                  {timeOfItem(next.item) ? (
                    <span className="cv-nmin">{` · ${timeOfItem(next.item)} min`}</span>
                  ) : null}
                </span>
              )}
              <CvIcon name="next" size={16} />
            </Link>
          ) : finishedHere ? (
            <Link to={to("done")} className="k-btn k-btn-pri" data-end-finished="">
              {course.rules.certificate === "standard" ? "See your certificate" : "See what you finished"}
              <CvIcon name="next" size={16} />
            </Link>
          ) : waits?.waits === "date" ? (
            <a
              href={`/help?course=${courseId}&item=${waits.page.item.id}#help-ask`}
              className="k-btn k-btn-pri"
              data-end-ask=""
            >
              Ask for help
            </a>
          ) : completed || mode === "preview" ? (
            <Link to={to("done")} className="k-btn k-btn-pri">
              Finish the course
              <CvIcon name="next" size={16} />
            </Link>
          ) : (
            <Link to={props.aboutHref} className="k-btn k-btn-pri">
              Back to the course home
            </Link>
          )}
        </Nav>
      </article>
    );
  }

  const bare = screen.kind === "done" || screen.kind === "resume";
  return (
    <div
      ref={frame}
      className={`cv-frame${look.className ? ` ${look.className}` : ""}`}
      id="course-frame"
      data-contents={contents}
      data-help={help === "open" ? "open" : "closed"}
      data-course-look={look.className ? "own" : undefined}
      style={
        {
          // Small marks take the icon's colour, unless the course has a scheme of its own.
          ...(!look.className && /^#[0-9a-f]{6}$/i.test(courseColour) ? { "--cv-course": courseColour } : {}),
          ...look.style,
        } as CSSProperties
      }
    >
      <Contents
        panel={toc}
        over={over}
        onClose={closeContents}
        parts={parts}
        state={pageState}
        done={pageDone}
        statuses={statuses}
        to={to}
        hereId={screen.kind === "page" ? screen.page.item.id : null}
        aboutHref={props.aboutHref}
        canLeave={props.canLeave ?? false}
        courseId={courseId}
        course={course}
        summary={summary}
        minutesOf={timeOfItem}
        percent={lessonPages.length ? Math.round((doneCount / lessonPages.length) * 100) : 0}
      />
      <div
        className={`cv-main${ground.className ? ` ${ground.className}` : ""}`}
        id="cv-main"
        ref={pane}
        data-course-background={
          ground.className ? (ground.className === "cv-bgp" ? "picture" : "colour") : undefined
        }
        style={ground.style as CSSProperties}
      >
        <header className="cv-bar" id="play-bar">
          <button
            type="button"
            className="cv-ib cv-btoc"
            id="play-contents"
            aria-label="Contents"
            title="Contents"
            aria-expanded={contents !== "closed"}
            aria-controls="contents"
            onClick={(e) => toggleContents(e.currentTarget)}
          >
            <CvIcon name="side" size={20} />
          </button>
          {logo && (
            <img className="cv-logo" src={fileUrl(logo.imageKey)} alt={logo.alt} data-course-logo="" />
          )}
          {/* The title is shortened to one line when it is long; the whole of it is the page's heading beneath. */}
          <div className="cv-where" data-shortened="">
            <p className="cv-wt" aria-hidden="true" lang={lang}>
              {screen.kind === "page" ? screen.page.item.title : course.details.title}
            </p>
            <span className="cv-sub" data-place="">
              {sub}
            </span>
          </div>
          <CoursePath parts={parts} state={pageState} done={pageDone} />
          <button
            ref={helpButton}
            type="button"
            className="cv-ib"
            aria-label="Help for this page"
            title="Help for this page"
            aria-expanded={help === "open"}
            onClick={() => {
              if (help === "open") return closeHelp();
              setHelp("open");
              if (over) setContents(false);
            }}
          >
            <CvIcon name="help" size={20} />
          </button>
        </header>
        <div className="cv-page">
          {props.banner}
          {body}
          {bare && <Nav solo>{tocButton("Contents", "")}</Nav>}
        </div>
      </div>
      {courseTour.node}
      <div className="cv-help">
        <div className="cv-help-in">
          {help !== "closed" && (
            <HelpDialog
              dock
              modal={over}
              page={{
                place: helpKind === "exam" ? "exams" : helpKind === "scorm" ? "scorm" : "courses",
                where: helpWhere,
                backLabel: helpKind === "exam" ? "the exam" : "the course",
                inExam: helpKind === "exam",
                tour:
                  courseTour.available && helpKind !== "exam"
                    ? { name: courseTour.name, start: courseTour.start }
                    : undefined,
              }}
              onClose={closeHelp}
            />
          )}
        </div>
      </div>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the dimmed page is a mouse shortcut; Escape and each panel's own button do the same. */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: as above. */}
      <div
        className="cv-scrim"
        onClick={() => {
          if (help === "open") closeHelp();
          if (contentsOpen) closeContents();
        }}
      />
    </div>
  );
}

/**
 * Contents: every part and page, each done, here or not started in words as well as marks. Beside the page it is a
 * navigation landmark; lying over the page (a tablet or a phone) it is a dialog that keeps focus.
 */
function Contents({
  panel,
  over,
  onClose,
  parts,
  state,
  done,
  statuses,
  to,
  hereId,
  aboutHref,
  canLeave,
  courseId,
  course,
  summary,
  percent,
  minutesOf,
}: {
  panel: RefObject<HTMLDivElement | null>;
  over: boolean;
  onClose: (focusBack?: boolean) => void;
  parts: ViewPart[];
  state: (p: ViewPage) => "d" | "h" | "t";
  done: (p: ViewPage) => boolean;
  statuses: Record<string, ItemStatus>;
  to: (key: string) => { pathname: string; search: string };
  hereId: string | null;
  aboutHref: string;
  canLeave: boolean;
  courseId: string;
  course: Course;
  /** How far through the course, in words. */
  summary: string;
  percent: number;
  /** An item's minutes, as every screen gives them. */
  minutesOf: (item: Item) => number | null;
}) {
  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: a navigation landmark beside the page, a dialog (which takes aria-modal) when it lies over it.
    // biome-ignore lint/a11y/noStaticElementInteractions: as a dialog it keeps Tab inside itself.
    <div
      ref={panel}
      className="cv-toc"
      id="contents"
      role={over ? "dialog" : "navigation"}
      aria-modal={over ? "true" : undefined}
      aria-label="Contents"
      tabIndex={-1}
      onKeyDown={(e) => {
        if (over) keepTabInside(e, panel.current);
      }}
    >
      <div className="cv-toc-in">
        <div className="cv-thead">
          <Link to={aboutHref} className="cv-out" aria-label="Back to the course home">
            <CvIcon name="back" size={16} />
            <span aria-hidden="true">Course home</span>
          </Link>
          <button
            type="button"
            className="cv-ib cv-tclose"
            id="contents-close"
            aria-label="Close contents"
            onClick={() => onClose()}
          >
            <CvIcon name="x" size={16} />
          </button>
        </div>
        <div className="cv-cinfo">
          <p className="cv-cname">
            <span aria-hidden="true">
              <CourseIcon icon={course.details.icon} courseId={courseId} size={24} />
            </span>
            <span data-course-name="" lang={course.details.language || undefined}>
              {course.details.title}
            </span>
          </p>
          <div className="cv-cbar" aria-hidden="true">
            <i style={{ width: `${percent}%` }} />
          </div>
          <p className="cv-csum" data-course-progress="">
            {summary}
          </p>
        </div>
        <div className="cv-tlist" data-contents="">
          {parts.map((p) => (
            <section key={p.module.id} className="cv-tp" aria-labelledby={`contents-${p.module.id}`}>
              <h2 className="cv-th" id={`contents-${p.module.id}`}>
                {p.test ? (
                  <span>
                    <b>Exam</b>
                  </span>
                ) : (
                  <span>
                    {p.module.colour && (
                      <i className="k-sw cv-tsw" data-c={p.module.colour} aria-hidden="true" />
                    )}
                    Module {p.number}
                    {ownTitle(p.module.title) && (
                      <>
                        <span className="sr-only"> · </span>
                        <b>{ownTitle(p.module.title)}</b>
                      </>
                    )}
                  </span>
                )}
                {!p.test &&
                  (() => {
                    // Counted in lessons, as on every screen (decision 0081); a module of practice alone, in pages.
                    const lessonsIn = p.pages.filter((x) => isLesson(x.item));
                    const counted = lessonsIn.length ? lessonsIn : p.pages;
                    const word = lessonsIn.length ? "lesson" : pageWord(p.pages.map((x) => x.item.kind));
                    return (
                      <span className="cv-tn tabular-nums" data-module-count="">
                        {counted.filter(done).length} of {counted.length}
                        <span className="sr-only">{` ${counted.length === 1 ? word : `${word}s`} done`}</span>
                      </span>
                    );
                  })()}
              </h2>
              <ol>
                {p.pages.map((pg) => {
                  const st = state(pg);
                  const locked = statuses[pg.item.id]?.state === "locked" && st !== "d";
                  const minutes = minutesOf(pg.item);
                  return (
                    <li key={pg.item.id}>
                      <Link
                        to={to(pg.item.id)}
                        className={`cv-ti ${st}`}
                        aria-current={pg.item.id === hereId ? "step" : undefined}
                        // Beside the page Contents stays open; lying over it, choosing a page closes it.
                        onClick={() => (over ? onClose(false) : undefined)}
                        data-contents-page={pg.item.id}
                      >
                        <CvIcon name={locked ? "lock" : KIND_ICON[pg.item.kind]} size={20} />
                        <span className="cv-tt">
                          <span className="sr-only">
                            {st === "d"
                              ? "Done: "
                              : st === "h"
                                ? "You are here: "
                                : locked
                                  ? "Not open yet: "
                                  : // The site keeps no record of a page opened and left, so it never says "Not started".
                                    "Not done yet: "}
                          </span>
                          {pg.item.title}
                          {locked ? (
                            <span className="cv-twhy">{statuses[pg.item.id]?.reason ?? "Not open yet"}</span>
                          ) : (
                            <span className="sr-only"> ({kindLine(pg.item, minutes)})</span>
                          )}
                          {isOptional(pg.item) && (
                            // Said where it is seen, not only to a screen reader (decision 0081).
                            <span className="cv-twhy" aria-hidden={!locked} data-contents-optional="">
                              Optional
                            </span>
                          )}
                        </span>
                        <span className="cv-te tabular-nums" aria-hidden="true">
                          {st === "d" ? (
                            <CvIcon name="tick" size={16} />
                          ) : st === "h" ? (
                            "Here"
                          ) : minutes ? (
                            `${minutes} min`
                          ) : null}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
        </div>
        <div className="cv-tfoot">
          <ThemeSwitch words />
          {canLeave && (
            // Left straight away; Learning then says so with Undo, which puts them back as they were (decision 61).
            <Form method="post" action={`/learn/${courseId}`}>
              <input type="hidden" name="intent" value="leave" />
              <button type="submit" className="cv-leave">
                Leave this course
              </button>
            </Form>
          )}
        </div>
      </div>
    </div>
  );
}
