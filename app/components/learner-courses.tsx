import { type RefObject, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { CourseIcon } from "~/components/course-art";
import { KIcon } from "~/components/kanati";
import { ThinBar } from "~/components/learner-tiles";
import { dueLine, type LearningCourse, openWord, partsDoneWords, progressLine } from "~/config/learner-pages";

/**
 * A learner's courses as cards, and the details that open from one (docs/features/learner-design.md, sections 5
 * and 9). A card is a tile: the course's icon, its title, a thin bar and one line saying where it stands. On phones
 * and tablets the details are a drawer that slides up from the bottom; on a wide screen with a mouse they are a
 * small panel beside the card. Either way: the icon, title, due date, progress in words, one button and "About
 * this course"; Escape, Close or choosing outside closes it, and focus goes back to the card.
 */

export type ToDoCourse = LearningCourse & {
  /** Where Start or Continue goes: the course itself. */
  href: string;
  /** The course's own page, or null when it has none (example content). */
  about: string | null;
};

/** Overdue in the red used across the site, always with the word. */
export const overdueText = "k-late";

/** The due date in plain words; red and bold when overdue. */
export function DueLine({
  course,
  now,
  className = "k-dd",
}: {
  course: Pick<LearningCourse, "status" | "due">;
  now: Date;
  className?: string;
}) {
  const due = dueLine(course, now);
  return (
    <p data-due="" className={`${className} ${due.overdue ? overdueText : ""}`}>
      {due.text}
    </p>
  );
}

/** The bar and, under it, the same progress in words: "2 of 5 parts done · about 20 min left". */
export function ProgressWords({
  course,
  className = "",
}: {
  course: Pick<
    LearningCourse,
    | "title"
    | "percent"
    | "requiredDone"
    | "partsDone"
    | "partsTotal"
    | "partsUnit"
    | "started"
    | "minutesLeft"
  >;
  className?: string;
}) {
  return (
    <div className={className}>
      <div
        className="k-dbar"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={course.percent}
        aria-label={`${course.title}: ${course.percent}% complete`}
      >
        <i style={{ width: `${course.percent}%` }} />
      </div>
      <p data-progress-words="" className="k-dm">
        {progressLine(course)}
      </p>
    </div>
  );
}

/**
 * A card's one line: how far through, then when it is due. A course not yet opened says "Not started"; one with
 * no due date says nothing about one.
 */
export function stateLine(
  course: Pick<
    LearningCourse,
    "status" | "due" | "started" | "requiredDone" | "partsDone" | "partsTotal" | "partsUnit"
  >,
  now: Date,
): { text: string; overdue: boolean } {
  const fresh = !course.started && course.requiredDone === 0 && course.partsDone === 0;
  const done = fresh ? "Not started" : partsDoneWords(course.partsDone, course.partsTotal, course.partsUnit);
  const due = dueLine(course, now);
  return { text: course.due ? `${done} · ${due.text}` : done, overdue: due.overdue };
}

/** A wide screen with a mouse: the details open beside the card rather than as a drawer. */
const WIDE_WITH_MOUSE = "(min-width: 1024px) and (hover: hover) and (pointer: fine)";

type Open = { id: string; mode: "drawer" | "panel" };

export function CourseCards({
  courses,
  now,
  label,
}: {
  courses: ToDoCourse[];
  now: Date;
  /** A name for the list, when the section around it has none. */
  label?: string;
}) {
  const [open, setOpen] = useState<Open | null>(null);
  const holder = useRef<HTMLDivElement>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const chosen = open ? courses.find((c) => c.courseId === open.id) : undefined;

  // Focus goes back to the card once the details have gone: while a drawer is open the page behind cannot take it.
  const returnTo = useRef<string | null>(null);
  const close = (refocus = true) => {
    if (refocus && open) returnTo.current = open.id;
    setOpen(null);
  };
  useEffect(() => {
    if (open || !returnTo.current) return;
    buttons.current.get(returnTo.current)?.focus();
    returnTo.current = null;
  }, [open]);
  const choose = (id: string) => {
    if (open?.id === id) return close();
    setOpen({ id, mode: window.matchMedia(WIDE_WITH_MOUSE).matches ? "panel" : "drawer" });
  };

  return (
    <div ref={holder} className="k-lcardsbox">
      <ul className="k-lcards" aria-label={label} data-course-cards="">
        {courses.map((c) => {
          const isOpen = open?.id === c.courseId;
          const state = stateLine(c, now);
          return (
            <li key={c.courseId}>
              <button
                type="button"
                ref={(el) => {
                  if (el) buttons.current.set(c.courseId, el);
                  else buttons.current.delete(c.courseId);
                }}
                data-course={c.courseId}
                aria-haspopup="dialog"
                aria-expanded={isOpen}
                onClick={() => choose(c.courseId)}
                className="k-dtile k-lcard"
              >
                <CourseIcon icon={c.icon} courseId={c.courseId} size={40} />
                <b className="k-lcard-t">{c.shortName || c.title}</b>
                {/* The line under the bar says the same progress in words. */}
                <ThinBar percent={c.percent} />
                <span className={`k-lcard-s ${state.overdue ? overdueText : ""}`} data-card-state="">
                  {state.text}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {chosen && open?.mode === "drawer" && <Drawer course={chosen} now={now} onClose={() => close()} />}
      {chosen && open?.mode === "panel" && (
        <Panel
          key={chosen.courseId}
          course={chosen}
          now={now}
          holder={holder}
          anchor={buttons.current.get(chosen.courseId) ?? null}
          onClose={close}
        />
      )}
    </div>
  );
}

function Details({
  course,
  now,
  titleId,
  onClose,
  primary,
}: {
  course: ToDoCourse;
  now: Date;
  titleId: string;
  onClose: () => void;
  primary: RefObject<HTMLAnchorElement | null>;
}) {
  return (
    <>
      <button type="button" onClick={onClose} aria-label="Close" title="Close" className="k-dx">
        <KIcon name="x" size={16} />
      </button>
      <div className="k-dh">
        <CourseIcon icon={course.icon} courseId={course.courseId} size={44} />
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className="k-dt">
            {course.title}
          </h2>
          <DueLine course={course} now={now} />
        </div>
      </div>
      <ProgressWords course={course} />
      <a ref={primary} href={course.href} className="k-dgo">
        {openWord(course)}
      </a>
      {course.about && (
        <a href={course.about} className="k-dl">
          Course home
        </a>
      )}
    </>
  );
}

/**
 * The drawer: a modal dialog at the bottom of the screen. The browser keeps focus inside it and the page behind
 * out of reach; the page behind is also stopped from scrolling. The slide is left out when motion is reduced.
 */
function Drawer({ course, now, onClose }: { course: ToDoCourse; now: Date; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const primary = useRef<HTMLAnchorElement>(null);
  const titleId = useId();
  // A layout effect, so the dialog is closed properly before it leaves the page.
  useLayoutEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (!d.open) d.showModal();
    primary.current?.focus();
    const root = document.documentElement;
    const before = { overflow: root.style.overflow, paddingRight: root.style.paddingRight };
    const scrollbar = window.innerWidth - root.clientWidth;
    root.style.overflow = "hidden";
    if (scrollbar > 0) root.style.paddingRight = `${scrollbar}px`;
    return () => {
      root.style.overflow = before.overflow;
      root.style.paddingRight = before.paddingRight;
      if (d.open) d.close();
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      data-course-details="drawer"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onKeyDown={(e) => {
        // Tab goes round the drawer's own controls and nowhere else.
        if (e.key !== "Tab") return;
        const stops = [...e.currentTarget.querySelectorAll<HTMLElement>("a[href], button:not([disabled])")];
        const first = stops[0];
        const last = stops.at(-1);
        const at = document.activeElement;
        if (e.shiftKey ? at === first || !e.currentTarget.contains(at) : at === last) {
          e.preventDefault();
          (e.shiftKey ? last : first)?.focus();
        }
      }}
      onClick={(e) => {
        // Everything inside the drawer sits in the box below, so a click on the dialog itself is on the page behind.
        if (e.target === e.currentTarget) onClose();
      }}
      className="course-drawer k-drawer"
    >
      <div className="relative">
        <div aria-hidden="true" className="k-grab" />
        <Details course={course} now={now} titleId={titleId} onClose={onClose} primary={primary} />
      </div>
    </dialog>
  );
}

const PANEL_WIDTH = 300;
/** Things a person can choose or tab to. */
const STOPS = 'a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"])';

/**
 * The panel on a wide screen with a mouse: a small panel just under the card. Not modal: the page stays
 * in reach, and moving on with Tab or choosing anything outside closes it.
 */
function Panel({
  course,
  now,
  holder,
  anchor,
  onClose,
}: {
  course: ToDoCourse;
  now: Date;
  holder: RefObject<HTMLDivElement | null>;
  anchor: HTMLButtonElement | null;
  onClose: (refocus?: boolean) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const primary = useRef<HTMLAnchorElement>(null);
  const titleId = useId();
  const [place, setPlace] = useState<{ top: number; left: number; origin: number } | null>(null);

  useLayoutEffect(() => {
    const measure = () => {
      const h = holder.current?.getBoundingClientRect();
      const a = anchor?.getBoundingClientRect();
      if (!h || !a) return;
      const width = Math.min(PANEL_WIDTH, h.width);
      const left = Math.max(0, Math.min(a.left - h.left, h.width - width));
      setPlace({
        top: a.bottom - h.top + 6,
        left,
        origin: Math.round(a.left + a.width / 2 - h.left - left),
      });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [holder, anchor]);

  const placed = place !== null;
  useEffect(() => {
    if (!placed) return;
    primary.current?.focus({ preventScroll: true });
    box.current?.scrollIntoView({ block: "nearest" });
  }, [placed]);

  // Choosing anything outside closes the panel. Focus goes back to the card unless something else was chosen.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const t = e.target as Element | null;
      if (!t || box.current?.contains(t) || t.closest("[data-course]")) return;
      closeRef.current(!t.closest(STOPS));
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  return (
    <div
      ref={box}
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      data-course-details="panel"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onClose();
        }
      }}
      onBlur={(e) => {
        // Tabbing on past the panel closes it and leaves focus where it went. (A click on the page itself is
        // dealt with above, once the click has finished.)
        const to = e.relatedTarget;
        if (
          to instanceof Element &&
          !box.current?.contains(to) &&
          !to.closest("[data-course]") &&
          to.matches(STOPS)
        )
          onClose(false);
      }}
      style={{
        top: place?.top ?? 0,
        left: place?.left ?? 0,
        width: PANEL_WIDTH,
        transformOrigin: `${place?.origin ?? 50}px 0`,
        visibility: placed ? "visible" : "hidden",
      }}
      className="k-cpanel"
    >
      <Details course={course} now={now} titleId={titleId} onClose={() => onClose()} primary={primary} />
    </div>
  );
}
