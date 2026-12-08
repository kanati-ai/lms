import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { TOUR_STEPS } from "~/config/help";

/**
 * The first-visit tour (docs/features/learner-journey.md, section 8): three short steps, each beside the
 * menu link it describes, or above the tab it describes on phones.
 * Next, Back, Skip; Escape closes. Finishing or skipping is remembered.
 */
export function Tour({ onClose }: { onClose: () => void }) {
  const [i, setI] = useState(0);
  const [pos, setPos] = useState<{ top?: number; bottom?: number; left: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const before = useRef<Element | null>(null);
  const step = TOUR_STEPS[i] ?? TOUR_STEPS[0];
  const last = i === TOUR_STEPS.length - 1;

  const finish = () => {
    // Sent with keepalive, as the tour closes at once (and may be leaving the page).
    void fetch("/help", {
      method: "POST",
      body: new URLSearchParams({ intent: "tour-done" }),
      keepalive: true,
    });
    onClose();
    if (before.current instanceof HTMLElement) before.current.focus();
  };

  useEffect(() => {
    before.current = document.activeElement;
  }, []);

  useLayoutEffect(() => {
    const side = document.querySelector<HTMLElement>(`nav[aria-label="Main"] a[href="${step.to}"]`);
    const tab = document.querySelector<HTMLElement>(`nav[aria-label="Tabs"] a[href="${step.to}"]`);
    const r = side?.getBoundingClientRect();
    const t = tab?.getBoundingClientRect();
    const width = Math.min(330, window.innerWidth - 32);
    setPos(
      r && r.width > 0
        ? { top: Math.max(16, r.top - 8), left: r.right + 16 }
        : t && t.width > 0
          ? {
              bottom: window.innerHeight - t.top + 12,
              left: Math.min(Math.max(16, t.left + t.width / 2 - width / 2), window.innerWidth - width - 16),
            }
          : null,
    );
    box.current?.focus();
  }, [step.to]);

  return (
    <div
      ref={box}
      role="dialog"
      aria-modal="false"
      aria-labelledby="tour-title"
      aria-describedby="tour-text"
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          finish();
        }
      }}
      className="k-glass k-page fixed z-50 w-[330px] max-w-[calc(100vw-32px)] rounded-[22px] p-[18px] text-(--tx) outline-none [--tx2:var(--tx2g)]"
      style={
        pos
          ? { top: pos.top, bottom: pos.bottom, left: pos.left }
          : { top: "50%", left: "50%", transform: "translate(-50%, -50%)" }
      }
    >
      <p className="k-n2">
        Step {i + 1} of {TOUR_STEPS.length}
      </p>
      <p id="tour-title" className="k-ct mt-1">
        {step.title}
      </p>
      <p id="tour-text" className="mb-4 mt-1 text-[0.875rem]">
        {step.text}
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" className="k-lnk min-h-10 cursor-pointer" onClick={finish}>
          Skip the tour
        </button>
        <div className="flex gap-2">
          {i > 0 && (
            <button type="button" className="k-btn k-btn-alt k-btn-sm" onClick={() => setI(i - 1)}>
              Back
            </button>
          )}
          <button
            type="button"
            className="k-btn k-btn-pri k-btn-sm"
            onClick={() => (last ? finish() : setI(i + 1))}
          >
            {last ? "Finish" : "Next"}
          </button>
        </div>
      </div>
    </div>
  );
}
