import {
  type CSSProperties,
  createContext,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useLocation, useNavigate, useNavigation } from "react-router";
import {
  SEEN_STORE,
  seenKey,
  stepsFor,
  type Tour,
  type TourPlaces,
  type TourStep,
  tourById,
  tourPeople,
  toursFor,
  usualSteps,
} from "~/config/demo-tours";
import { LOCKED_WORDS, type VisitorKind } from "~/config/demo-visitors";
import { pageScroller } from "~/lib/page-scroll";

/**
 * The visitor demo's tours (app/config/demo-tours.ts, decision 0031). "Take a tour" in the demo's banner lists them,
 * those for the page first; a tour shows one pop-up at a time beside the real thing it describes, with the rest of
 * the page dimmed. The tours a visitor has seen are remembered in their own browser only. Nothing here runs on any
 * other site: the layout adds it only on the visitor demo.
 */

type Ctx = { openList: (from?: HTMLElement | null) => void; listOpen: boolean };
const ToursContext = createContext<Ctx | null>(null);
/** The tours, on the visitor demo; null on every other site. */
export const useDemoTours = () => useContext(ToursContext);

/** Things a person can tab to inside a pop-up. */
const STOPS = 'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

/** The first of a step's things that shows on the screen, or null. */
export function findTarget(selector: string): HTMLElement | null {
  let found: NodeListOf<HTMLElement>;
  try {
    found = document.querySelectorAll<HTMLElement>(selector);
  } catch {
    return null;
  }
  for (const el of found) {
    if (el.closest("[hidden], [inert], dialog:not([open]), [data-demo-tour]")) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || r.right <= 0 || r.left >= window.innerWidth) continue;
    const style = getComputedStyle(el);
    if (style.visibility === "hidden" || style.display === "none") continue;
    // A sheet waiting off the top or bottom of the screen (a phone's list of pages) is not showing: it stays where
    // it is however the page scrolls. Something further down a page that scrolls is, and is scrolled to.
    if ((r.top >= window.innerHeight || r.bottom <= 0) && staysPut(el)) continue;
    return el;
  }
  return null;
}

function readSeen(): Set<string> {
  try {
    const kept = JSON.parse(window.localStorage.getItem(SEEN_STORE) ?? "[]");
    return new Set(Array.isArray(kept) ? kept.filter((k) => typeof k === "string") : []);
  } catch {
    return new Set();
  }
}

const PENDING_STORE = "oslms.tour.pending";

/** Notes in the tab which tour is waiting for its page, for a page that loads afresh. */
function holdPendingTour(id: string) {
  try {
    window.sessionStorage.setItem(PENDING_STORE, JSON.stringify({ id, at: Date.now() }));
  } catch {
    // Storage blocked: the tour still starts when the page opens in place.
  }
}

/** The tour waiting for its page, if one was noted in the last ten seconds; the note is cleared. */
function takePendingTour(): string | null {
  try {
    const raw = window.sessionStorage.getItem(PENDING_STORE);
    window.sessionStorage.removeItem(PENDING_STORE);
    const held = raw ? (JSON.parse(raw) as { id?: unknown; at?: unknown }) : null;
    return held && typeof held.id === "string" && typeof held.at === "number" && Date.now() - held.at < 10_000
      ? held.id
      : null;
  } catch {
    return null;
  }
}

function writeSeen(seen: Set<string>) {
  try {
    window.localStorage.setItem(SEEN_STORE, JSON.stringify([...seen]));
  } catch {
    // The browser keeps nothing (a private window): the ticks last for this visit only.
  }
}

const LockIcon = () => (
  <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true" focusable="false" className="k-demo-ic">
    <rect
      x="5.5"
      y="10.5"
      width="13"
      height="9.5"
      rx="2.2"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    />
    <path fill="none" stroke="currentColor" strokeWidth="2" d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
  </svg>
);

const CloseIcon = () => (
  <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false">
    <path
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      d="M6 6l12 12M18 6 6 18"
    />
  </svg>
);

/** Keeps Tab going round a pop-up's own controls. */
function holdTab(e: KeyboardEvent<HTMLElement>) {
  if (e.key !== "Tab") return;
  const stops = [...e.currentTarget.querySelectorAll<HTMLElement>(STOPS)];
  const first = stops[0];
  const last = stops.at(-1);
  const at = document.activeElement;
  if (!first || !last) return;
  if (e.shiftKey ? at === first || !e.currentTarget.contains(at) || at === e.currentTarget : at === last) {
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
  }
}

/** A tour under way. The pop-up needs only the tour's id and name, so a tour of another kind can use it too. */
export type Running = {
  tour: Pick<Tour, "id" | "name">;
  steps: TourStep[];
  i: number;
  from: HTMLElement | null;
};
type DemoRunning = Running & { tour: Tour };

export function DemoTours({
  who,
  places,
  children,
}: {
  who: VisitorKind;
  places: TourPlaces;
  children: ReactNode;
}) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const busy = useNavigation().state !== "idle";
  const [seen, setSeen] = useState<Set<string>>(() => new Set());
  const [list, setList] = useState<{ from: HTMLElement | null; note: string } | null>(null);
  const [run, setRun] = useState<DemoRunning | null>(null);
  const [pending, setPending] = useState<{ id: string; from: HTMLElement | null } | null>(null);
  const welcomed = useRef(false);
  const waiting = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => setSeen(readSeen()), []);
  // A tour waiting to start on another page survives that page loading afresh, as the review page does when
  // the page before it allowed no microphone: it is held in the tab for a few seconds and taken up here.
  useEffect(() => {
    const held = takePendingTour();
    if (held) setPending({ id: held, from: null });
  }, []);
  useEffect(
    () => () => {
      if (waiting.current) clearInterval(waiting.current);
    },
    [],
  );

  const markSeen = useCallback(
    (id: string) =>
      setSeen((before) => {
        const next = new Set([...readSeen(), ...before, seenKey(id, who)]);
        writeSeen(next);
        return next;
      }),
    [who],
  );

  // A tour starts once its page has drawn: the steps whose things show are kept, the rest left out.
  const startWhenReady = useCallback(
    (tour: Tour, from: HTMLElement | null) => {
      if (waiting.current) clearInterval(waiting.current);
      const all = stepsFor(tour, who);
      let tries = 0;
      let lastCount = -1;
      let steady = 0;
      waiting.current = setInterval(() => {
        tries += 1;
        const showing = all.filter((s) => findTarget(s.target));
        steady = showing.length === lastCount ? steady + 1 : 0;
        lastCount = showing.length;
        // Every step's thing showing, or the page settled for half a second with some showing.
        const ready = showing.length === all.length || (showing.length > 0 && steady >= 4 && tries >= 5);
        if (!ready && tries < 40) return;
        if (waiting.current) clearInterval(waiting.current);
        waiting.current = null;
        if (showing.length === 0) {
          setList({ from, note: `${tour.name} has nothing to show on this page just now.` });
          return;
        }
        setRun({ tour, steps: showing, i: 0, from });
      }, 100);
    },
    [who],
  );

  const openList = useCallback((from?: HTMLElement | null) => {
    setRun(null);
    setList({ from: from ?? null, note: "" });
  }, []);

  const start = useCallback(
    (id: string, from: HTMLElement | null) => {
      const tour = tourById(id);
      setList(null);
      if (!tour) return;
      if (tour.here(pathname, who)) {
        startWhenReady(tour, from);
        return;
      }
      const page = tour.page(who, places);
      if (!page) return;
      setPending({ id, from });
      holdPendingTour(id);
      navigate(page);
    },
    [pathname, who, places, navigate, startWhenReady],
  );

  // Starting a tour on another page: once that page has opened.
  useEffect(() => {
    if (!pending || busy) return;
    const tour = tourById(pending.id);
    if (!tour?.here(pathname, who)) return;
    setPending(null);
    takePendingTour();
    startWhenReady(tour, pending.from);
  }, [pending, busy, pathname, who, startWhenReady]);

  // A tour ends if its page is left (the browser's own Back button).
  useEffect(() => {
    setRun((r) => (r && !r.tour.here(pathname, who) ? null : r));
  }, [pathname, who]);

  // The welcome starts by itself the first time a visitor arrives as each person.
  useEffect(() => {
    const welcome = tourById("welcome");
    // It waits for the page by itself (startWhenReady), so it starts as soon as the visitor lands.
    if (welcomed.current || !welcome?.here(pathname, who)) return;
    welcomed.current = true;
    if (readSeen().has(seenKey("welcome", who))) return;
    startWhenReady(welcome, null);
    // If the page's effects are run again before it has shown (React may do so while the page settles), the wait
    // stops here and the welcome tries again.
    return () => {
      if (!waiting.current) return;
      clearInterval(waiting.current);
      waiting.current = null;
      welcomed.current = false;
    };
  }, [pathname, who, startWhenReady]);

  const finish = useCallback(() => {
    if (!run) return;
    markSeen(run.tour.id);
    const back =
      run.from?.isConnected && run.from.offsetParent !== null
        ? run.from
        : document.querySelector<HTMLElement>("[data-demo-tours-open]");
    setRun(null);
    // Back to where the visitor was, once the pop-up has gone.
    requestAnimationFrame(() => back?.focus());
  }, [run, markSeen]);

  const closeList = useCallback(() => {
    const from = list?.from;
    setList(null);
    if (from?.isConnected) requestAnimationFrame(() => from.focus());
  }, [list]);

  return (
    <ToursContext.Provider value={{ openList, listOpen: list !== null }}>
      {children}
      {list && (
        <TourList
          who={who}
          pathname={pathname}
          seen={seen}
          note={list.note}
          from={list.from}
          addons={places.addons === true}
          canStart={(t) => t.here(pathname, who) || t.page(who, places) !== null}
          onStart={(id) => start(id, list.from)}
          onClose={closeList}
        />
      )}
      {run && (
        <TourPop
          key={run.tour.id}
          run={run}
          onMove={(i) => setRun((r) => (r ? { ...r, i } : r))}
          onClose={finish}
        />
      )}
    </ToursContext.Provider>
  );
}

/** "Take a tour": the tours for this page first, then the others, ticked once seen. */
function TourList({
  who,
  pathname,
  seen,
  note,
  from,
  addons,
  canStart,
  onStart,
  onClose,
}: {
  who: VisitorKind;
  pathname: string;
  seen: Set<string>;
  note: string;
  from: HTMLElement | null;
  /** Whether the hosting has add-ons and skins on (decision 64): their tour is listed only then. */
  addons: boolean;
  canStart: (t: Tour) => boolean;
  onStart: (id: string) => void;
  onClose: () => void;
}) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<CSSProperties>({ visibility: "hidden" });
  const { here, others, elsewhere } = toursFor(who, pathname, addons);

  useLayoutEffect(() => {
    const place = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const width = Math.min(360, vw - 32);
      const r = from?.isConnected ? from.getBoundingClientRect() : null;
      const below = r && r.bottom > 0 && r.bottom < vh - 200 ? r.bottom + 8 : 16;
      const left = r ? Math.min(Math.max(16, r.right - width), vw - width - 16) : (vw - width) / 2;
      setPos({ top: below, left, width, maxHeight: vh - below - 16 });
    };
    place();
    // Once it shows (it is placed first): onto the first tour's Start.
    const focusing = requestAnimationFrame(() =>
      (
        box.current?.querySelector<HTMLElement>("[data-tour-row] button") ??
        box.current?.querySelector<HTMLElement>("button")
      )?.focus(),
    );
    window.addEventListener("resize", place);
    return () => {
      cancelAnimationFrame(focusing);
      window.removeEventListener("resize", place);
    };
  }, [from]);

  // A press outside closes the list once it is let go, and only if it is let go outside too: pressing outside and
  // moving back onto the list before letting go leaves it open (WCAG 2.2 2.5.2).
  useEffect(() => {
    const away = (e: PointerEvent) => {
      const t = e.target as Node | null;
      return Boolean(t && !box.current?.contains(t) && !from?.contains(t));
    };
    let pressedAway = false;
    const down = (e: PointerEvent) => {
      pressedAway = away(e);
    };
    const up = (e: PointerEvent) => {
      if (pressedAway && away(e)) onClose();
      pressedAway = false;
    };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("pointerup", up, true);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("pointerup", up, true);
    };
  }, [from, onClose]);

  const row = (t: Tour, mark: "here" | "plain") => {
    const done = seen.has(seenKey(t.id, who));
    // On this page, the steps whose things show; elsewhere, how many it usually has at this width.
    const n =
      mark === "here"
        ? stepsFor(t, who).filter((s) => findTarget(s.target)).length
        : usualSteps(t, who, window.innerWidth);
    return (
      <li key={t.id} className={`k-tours-row ${mark === "here" ? "is-here" : ""}`} data-tour-row={t.id}>
        <span className="k-tours-name">
          <b>{t.name}</b>
          <span className="k-tours-sub">
            {done ? (
              <span className="k-tours-seen">
                <span aria-hidden="true">✓</span> Seen
              </span>
            ) : (
              `${n} steps`
            )}
          </span>
        </span>
        {canStart(t) && (
          <button
            type="button"
            className={`k-btn k-btn-sm ${mark === "here" ? "k-btn-pri" : "k-btn-alt"}`}
            aria-label={`${done ? "Take again" : "Start"}: ${t.name}`}
            onClick={() => onStart(t.id)}
          >
            {done ? "Again" : "Start"}
          </button>
        )}
      </li>
    );
  };

  return (
    <div
      ref={box}
      role="dialog"
      aria-modal="true"
      aria-labelledby={`${id}-h`}
      className="k-tours k-glass"
      data-demo-tours=""
      style={pos}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        } else holdTab(e);
      }}
    >
      <div className="k-tours-top">
        <h2 id={`${id}-h`} className="k-tours-h">
          Tours of the demo
        </h2>
        <button type="button" className="k-tour-x" aria-label="Close the list of tours" onClick={onClose}>
          <CloseIcon />
        </button>
      </div>
      {note && (
        <p className="k-tours-note" role="status">
          {note}
        </p>
      )}
      {here.length > 0 && (
        <>
          <h3 className="k-tours-k">On this page</h3>
          <ul>{here.map((t) => row(t, "here"))}</ul>
        </>
      )}
      <h3 className="k-tours-k">{here.length > 0 ? "All the others" : "All tours"}</h3>
      <ul>{others.map((t) => row(t, "plain"))}</ul>
      {elsewhere.length > 0 && (
        <>
          <h3 className="k-tours-k">As someone else</h3>
          <ul>
            {elsewhere.map((t) => (
              <li key={t.id} className="k-tours-row" data-tour-row={t.id}>
                <span className="k-tours-name">
                  <b>{t.name}</b>
                  <span className="k-tours-sub">{tourPeople(t)}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="k-tours-foot">To take these, sign out and choose who to be.</p>
        </>
      )}
    </div>
  );
}

type Geo = {
  spot: { top: number; left: number; width: number; height: number; radius: string } | null;
  top: number;
  left: number;
  side: "below" | "above" | "right" | "left" | "middle";
  arrow: number;
};

/**
 * True when the thing stays put as the page scrolls (the top bar, the phone's tabs, the menu): something between
 * it and what scrolls the page is fixed or sticky. On a computer or a tablet the frame itself is fixed in the
 * window and the page scrolls in a pane inside it (app/lib/page-scroll.ts), so the search stops at that pane.
 */
function staysPut(el: HTMLElement) {
  const page = pageScroller();
  for (let at: HTMLElement | null = el; at && at !== page; at = at.parentElement) {
    const p = getComputedStyle(at).position;
    if (p === "fixed" || p === "sticky") return true;
  }
  return false;
}

/** The room the page's own bars take at the top and bottom of the screen. */
function bars() {
  const vh = window.innerHeight;
  let top = 12;
  let bottom = 12;
  for (const sel of ["#topbar", ".k-ptop", "#play-bar", "#builder-bar", "#review-top"]) {
    const el = document.querySelector<HTMLElement>(sel);
    const r = el?.getBoundingClientRect();
    if (el && r && r.height > 0 && staysPut(el) && r.top < 40) top = Math.max(top, r.bottom + 12);
  }
  const tabs = document.querySelector<HTMLElement>(".k-tabs");
  const t = tabs?.getBoundingClientRect();
  if (tabs && t && t.height > 0 && t.top > vh / 2) bottom = Math.max(bottom, vh - t.top + 12);
  return { top, bottom };
}

/** One step: the thing lit up, and the pop-up beside it (never over it). */
export function TourPop({
  run,
  onMove,
  onClose,
}: {
  run: Running;
  onMove: (i: number) => void;
  onClose: () => void;
}) {
  const { tour, steps, i } = run;
  const step = steps[i] ?? steps[0];
  const last = i === steps.length - 1;
  const id = useId();
  const pop = useRef<HTMLDivElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const [geo, setGeo] = useState<Geo | null>(null);
  const marked = useRef<HTMLElement | null>(null);
  useEffect(() => () => marked.current?.removeAttribute("data-tour-target"), []);
  const [said, setSaid] = useState("");
  const first = useRef(true);
  // Set when the pop-up could not be measured because the layer it sits in had not opened yet.
  const waiting = useRef(false);

  const place = useCallback(
    (scroll: boolean) => {
      const box = pop.current;
      if (!box || !step) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const w = box.offsetWidth;
      const h = box.offsetHeight;
      // Not drawn yet (its layer opens just after this step is first shown): placed once it has a size, below.
      if (w === 0 && h === 0) {
        waiting.current = true;
        return;
      }
      waiting.current = false;
      const m = 12;
      const gap = 16;
      const el = findTarget(step.target);
      if (!el) {
        // Nothing to light just now: the last step's thing is no longer marked as this one's.
        marked.current?.removeAttribute("data-tour-target");
        marked.current = null;
        setGeo({ spot: null, top: Math.max(m, (vh - h) / 2), left: (vw - w) / 2, side: "middle", arrow: 0 });
        return;
      }
      // The thing this step describes is named on the page, for the browser tests and anyone checking.
      if (marked.current !== el || !el.hasAttribute("data-tour-target")) {
        marked.current?.removeAttribute("data-tour-target");
        el.setAttribute("data-tour-target", "");
        marked.current = el;
      }
      const room = bars();
      if (scroll && !staysPut(el)) {
        const r0 = el.getBoundingClientRect();
        const space = vh - room.top - room.bottom;
        const wanted = r0.height + gap + h;
        const fine =
          r0.top >= room.top &&
          r0.bottom <= vh - room.bottom &&
          (r0.bottom + gap + h <= vh - m || r0.top - gap - h >= room.top);
        if (!fine) {
          const at = wanted <= space ? room.top + (space - wanted) / 2 : room.top;
          const before = el.style.scrollMarginTop;
          el.style.scrollMarginTop = `${Math.round(at)}px`;
          el.scrollIntoView({ block: "start", inline: "nearest", behavior: "instant" });
          el.style.scrollMarginTop = before;
          // What scrolls the page may keep room of its own at its top, for its bar, and that was added to the
          // room asked for here: the thing is moved to exactly where it was meant to be.
          const off = el.getBoundingClientRect().top - at;
          if (Math.abs(off) >= 1) pageScroller().scrollBy({ top: off, behavior: "instant" });
        }
      }
      const r = el.getBoundingClientRect();
      const pad = 6;
      const s = {
        top: Math.max(r.top - pad, 2),
        left: Math.max(r.left - pad, 2),
        bottom: Math.min(r.bottom + pad, vh - 2),
        right: Math.min(r.right + pad, vw - 2),
      };
      const cx = (s.left + s.right) / 2;
      const cy = (s.top + s.bottom) / 2;
      const across = (x: number) => Math.min(Math.max(m, x - w / 2), vw - w - m);
      const down = (y: number) => Math.min(Math.max(m, y - h / 2), vh - h - m);
      const options: Record<Exclude<Geo["side"], "middle">, () => { top: number; left: number } | null> = {
        below: () => (s.bottom + gap + h <= vh - m ? { top: s.bottom + gap, left: across(cx) } : null),
        above: () => (s.top - gap - h >= m ? { top: s.top - gap - h, left: across(cx) } : null),
        right: () => (s.right + gap + w <= vw - m ? { top: down(cy), left: s.right + gap } : null),
        left: () => (s.left - gap - w >= m ? { top: down(cy), left: s.left - gap - w } : null),
      };
      const tall = s.bottom - s.top > vh * 0.45;
      const order: Exclude<Geo["side"], "middle">[] = tall
        ? ["right", "left", "below", "above"]
        : ["below", "above", "right", "left"];
      let side: Geo["side"] = "middle";
      let at: { top: number; left: number } | null = null;
      for (const o of order) {
        at = options[o]();
        if (at) {
          side = o;
          break;
        }
      }
      // Nowhere beside it has room (a very large thing): the pop-up goes where it covers least.
      if (!at) {
        const roomBelow = vh - s.bottom;
        at = roomBelow >= s.top ? { top: vh - h - m, left: across(cx) } : { top: m, left: across(cx) };
      }
      const arrow =
        side === "below" || side === "above"
          ? Math.min(Math.max(cx - at.left, 22), w - 22)
          : Math.min(Math.max(cy - at.top, 22), h - 22);
      setGeo({
        spot: {
          top: s.top,
          left: s.left,
          width: s.right - s.left,
          height: s.bottom - s.top,
          radius: getComputedStyle(el).borderRadius || "12px",
        },
        top: at.top,
        left: at.left,
        side,
        arrow,
      });
    },
    [step],
  );

  // Placed before it shows, each step; then kept beside its thing as the page moves or the window changes size.
  useLayoutEffect(() => {
    place(true);
  }, [place]);
  useEffect(() => {
    let queued = 0;
    const again = () => {
      if (!queued)
        queued = requestAnimationFrame(() => {
          queued = 0;
          place(false);
        });
    };
    window.addEventListener("resize", again);
    window.addEventListener("scroll", again, true);
    // The pop-up gets its size when its layer opens, and a new one when its words change: placed again each time,
    // and the first time in full, as if just shown.
    const sized = new ResizeObserver(() => {
      if (waiting.current) place(true);
      else again();
    });
    if (pop.current) sized.observe(pop.current);
    // The page may draw its things again (a refresh of its data): the light follows the thing as it is now.
    const redrawn = new MutationObserver((changes) => {
      if (changes.some((c) => !(c.target as Element).closest?.("[data-demo-tour]"))) again();
    });
    redrawn.observe(document.body, { childList: true, subtree: true });
    return () => {
      sized.disconnect();
      redrawn.disconnect();
      window.removeEventListener("resize", again);
      window.removeEventListener("scroll", again, true);
      if (queued) cancelAnimationFrame(queued);
    };
  }, [place]);

  // Focus moves into the pop-up as it opens; each later step is read out, and focus stays on its buttons.
  const shown = geo !== null;
  useEffect(() => {
    if (!step || !shown) return;
    if (first.current) {
      first.current = false;
      pop.current?.focus();
      return;
    }
    setSaid(`Step ${i + 1} of ${steps.length}. ${step.heading}. ${step.text}`);
    if (!pop.current?.contains(document.activeElement)) next.current?.focus();
  }, [i, step, steps.length, shown]);

  if (!step) return null;
  const go = (to: number) => onMove(Math.min(Math.max(0, to), steps.length - 1));
  const forward = () => (last ? onClose() : go(i + 1));

  const arrowStyle: CSSProperties =
    geo?.side === "below"
      ? { top: -7, left: geo.arrow - 7 }
      : geo?.side === "above"
        ? { bottom: -7, left: geo.arrow - 7 }
        : geo?.side === "right"
          ? { left: -7, top: geo.arrow - 7 }
          : geo?.side === "left"
            ? { right: -7, top: geo.arrow - 7 }
            : { display: "none" };

  return (
    <div className="k-tour" data-demo-tour={tour.id} data-tour-step={i + 1}>
      {/* The page behind waits while a tour is showing; the tour closes with its own button or Escape. */}
      <div className="k-tour-catch" aria-hidden="true" />
      {geo?.spot ? (
        <div
          className="k-tour-spot"
          aria-hidden="true"
          data-tour-spot=""
          style={{
            top: geo.spot.top,
            left: geo.spot.left,
            width: geo.spot.width,
            height: geo.spot.height,
            borderRadius: geo.spot.radius,
          }}
        />
      ) : (
        <div className="k-tour-dim" aria-hidden="true" />
      )}
      <div
        ref={pop}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-k ${id}-h`}
        aria-describedby={`${id}-p`}
        tabIndex={-1}
        className="k-tour-pop"
        data-side={geo?.side ?? "middle"}
        data-tour-pop=""
        style={geo ? { top: geo.top, left: geo.left } : { top: 0, left: 0, visibility: "hidden" }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            onClose();
          } else if (e.key === "ArrowRight" || e.key === "ArrowDown") {
            e.preventDefault();
            if (!last) go(i + 1);
          } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
            e.preventDefault();
            go(i - 1);
          } else if (e.key === "Enter" && e.target === e.currentTarget) {
            e.preventDefault();
            forward();
          } else holdTab(e);
        }}
      >
        <span className="k-tour-arrow" aria-hidden="true" style={arrowStyle} />
        <p className="k-tour-k" id={`${id}-k`}>
          <span>{tour.name}</span>{" "}
          <span>
            {i + 1} of {steps.length}
          </span>
        </p>
        <h2 className="k-tour-h" id={`${id}-h`}>
          {step.heading}
        </h2>
        {step.locked && (
          <span className="k-demo-pill k-tour-lock">
            <LockIcon />
            {LOCKED_WORDS}
          </span>
        )}
        <p className="k-tour-p" id={`${id}-p`}>
          {step.text}
        </p>
        <div className="k-tour-acts">
          <span className="k-tour-dots" aria-hidden="true">
            {steps.map((s, j) => (
              <i key={s.target + s.heading} className={j === i ? "on" : ""} />
            ))}
          </span>
          {!last && (
            <button type="button" className="k-lnk k-tour-skip min-h-10 cursor-pointer" onClick={onClose}>
              Skip
            </button>
          )}
          <button
            type="button"
            className="k-btn k-btn-alt k-btn-sm"
            disabled={i === 0}
            onClick={() => go(i - 1)}
          >
            Back
          </button>
          <button ref={next} type="button" className="k-btn k-btn-pri k-btn-sm" onClick={forward}>
            {last ? "Done" : "Next"}
          </button>
        </div>
        <button type="button" className="k-tour-x" aria-label="Close the tour" onClick={onClose}>
          <CloseIcon />
        </button>
        <p className="sr-only" aria-live="polite">
          {said}
        </p>
      </div>
    </div>
  );
}
