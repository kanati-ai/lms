import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { findTarget, TourPop } from "~/components/demo-tours";
import type { RoleTour, RoleTourStep } from "~/config/role-tours";

/**
 * Runs one guided tour of a reviewer's or a designer's screen (app/config/role-tours.ts; decision 0095), with the
 * same pop-up the visitor demo's tours use: one step at a time beside the thing it describes, the rest of the screen
 * dimmed, Next, Back and Escape. It is started by the person. Only the steps whose things are showing are walked.
 *
 * The tour is drawn in a layer of its own above everything, a pop-up editor included, so it can point at things
 * inside one. Closing it gives focus back to what started it.
 */
type Run = { steps: RoleTourStep[]; i: number; from: HTMLElement | null };

export function useRoleTour(
  tour: RoleTour,
  /** Called when the tour ends, finished or skipped (rule B52). */
  onEnd?: () => void,
): {
  /** Starts the tour; `from` takes focus back when it ends (what has focus now, when not given). */
  start: (from?: HTMLElement | null) => void;
  /** The tour itself, to draw anywhere on the screen. */
  node: ReactNode;
} {
  const [run, setRun] = useState<Run | null>(null);
  const layer = useRef<HTMLDialogElement>(null);
  const start = useCallback(
    (from?: HTMLElement | null) => {
      const steps = tour.steps.filter((s) => findTarget(s.target));
      if (steps.length === 0) return;
      const back = from ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
      setRun({ steps, i: 0, from: back });
    },
    [tour],
  );
  const ended = useRef(onEnd);
  ended.current = onEnd;
  const close = useCallback(() => {
    setRun((r) => {
      // Once the layer has gone, focus returns to the button that started the tour.
      window.setTimeout(() => r?.from?.isConnected && r.from.focus(), 0);
      return null;
    });
    ended.current?.();
  }, []);
  const running = run !== null;
  useEffect(() => {
    const el = layer.current;
    if (!running || !el || el.open) return;
    el.showModal();
  }, [running]);
  const node = run ? (
    <dialog
      ref={layer}
      className="k-tour-layer"
      data-role-tour={tour.id}
      aria-label={tour.name}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <TourPop
        run={{ tour, steps: run.steps, i: run.i, from: run.from }}
        onMove={(i) => setRun((r) => (r ? { ...r, i } : r))}
        onClose={close}
      />
    </dialog>
  ) : null;
  return { start, node };
}
