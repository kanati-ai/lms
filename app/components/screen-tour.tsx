import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";
import { findTarget } from "~/components/demo-tours";
import { useRoleTour } from "~/components/role-tour";
import type { RoleTour } from "~/config/role-tours";
import {
  mayTakeTour,
  offerTour,
  type TourOfferState,
  type TourPerson,
  withTourSeen,
} from "~/config/tour-offer";

/**
 * The screen tours (decision 0102): each is offered once, the first time a person who may use its screen opens it,
 * in a small card at the foot of the screen, and Help on the screen starts it at any time. Finishing, skipping or
 * saying no is kept on the server for that person (rule B52). The page frame gives every screen what it needs here.
 */
export type ScreenTours = TourOfferState & { person: TourPerson };

const ToursContext = createContext<ScreenTours | null>(null);

export function ScreenToursProvider({ value, children }: { value: ScreenTours | null; children: ReactNode }) {
  return <ToursContext.Provider value={value}>{children}</ToursContext.Provider>;
}

/** Remembers, for this person, that a tour was finished, skipped or declined. */
function recordSeen(tourId: string) {
  // Sent with keepalive: the tour may close as the person leaves the screen.
  void fetch("/help", {
    method: "POST",
    body: new URLSearchParams({ intent: "tour-seen", tour: tourId }),
    keepalive: true,
  }).catch(() => undefined);
}

const NONE: RoleTour = { id: "", name: "", steps: [] };

/**
 * A screen's tour: whether this person may take it (rule B51), a start for Help, and what to draw: the tour itself
 * and, the first time, its offer.
 */
export function useScreenTour(
  tour: RoleTour | null,
  extra: Partial<TourPerson> = {},
): { available: boolean; name: string; start: (from?: HTMLElement | null) => void; node: ReactNode } {
  const info = useContext(ToursContext);
  const [seen, setSeen] = useState<readonly string[]>(info?.seen ?? []);
  const person: TourPerson = { permissions: [], groupManager: false, ...info?.person, ...extra };
  const id = tour?.id ?? "";
  const markSeen = useCallback(() => {
    if (!id) return;
    setSeen((s) => {
      if (!s.includes(id)) recordSeen(id);
      return withTourSeen(s, id);
    });
  }, [id]);
  const run = useRoleTour(tour ?? NONE, markSeen);
  const available = Boolean(tour) && (!info || mayTakeTour(tour ?? NONE, person));
  const due = Boolean(tour && info && offerTour(tour, person, { ...info, seen }));
  // Offered only once the screen has drawn something the tour points at.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setReady(false);
    if (!due || !tour) return;
    const timer = window.setTimeout(() => setReady(tour.steps.some((s) => findTarget(s.target))), 600);
    return () => window.clearTimeout(timer);
  }, [due, tour]);
  // Help's page starts a screen's tour by sending the person to it with ?tour= and the tour's name.
  const { search } = useLocation();
  const asked = useRef("");
  useEffect(() => {
    const want = new URLSearchParams(search).get("tour");
    if (!tour || !available || want !== tour.id || asked.current === search) return;
    asked.current = search;
    const timer = window.setTimeout(() => run.start(), 600);
    return () => window.clearTimeout(timer);
  }, [search, tour, available, run.start]);
  const node = (
    <>
      {run.node}
      {due && ready && tour && (
        <TourOffer
          name={tour.name}
          onStart={(el) => {
            markSeen();
            run.start(el);
          }}
          onDecline={markSeen}
        />
      )}
    </>
  );
  return { available, name: tour?.name ?? "", start: run.start, node };
}

/** The offer: a small card at the foot of the screen, never in the way of the page's own buttons. */
function TourOffer({
  name,
  onStart,
  onDecline,
}: {
  name: string;
  onStart: (el: HTMLElement | null) => void;
  onDecline: () => void;
}) {
  return (
    <section
      aria-label="Tour of this screen"
      data-tour-offer=""
      className="k-glass k-page fixed bottom-[max(16px,env(safe-area-inset-bottom))] left-1/2 z-40 w-[340px] max-w-[calc(100vw-32px)] -translate-x-1/2 rounded-[22px] p-[18px] text-(--tx) [--tx2:var(--tx2g)] sm:left-auto sm:right-4 sm:translate-x-0"
    >
      <p className="k-ct">New to {name}?</p>
      <p className="mb-4 mt-1 text-[0.875rem]">
        A short tour shows what is on this screen. Help starts it again at any time.
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="k-btn k-btn-alt k-btn-sm" onClick={onDecline}>
          No thanks
        </button>
        <button type="button" className="k-btn k-btn-pri k-btn-sm" onClick={(e) => onStart(e.currentTarget)}>
          Take the tour
        </button>
      </div>
    </section>
  );
}
