import { useEffect } from "react";

/**
 * Keeps a message on screen until the person moves on (WCAG 2.2 2.2.1: no time limit on reading it): it goes when
 * they change a field, press Escape or click or tap anywhere, never by itself after a few seconds.
 */
export function useUntilNextStep(shown: boolean, clear: () => void) {
  useEffect(() => {
    if (!shown) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") clear();
    };
    const opts = { capture: true } as const;
    document.addEventListener("input", clear, opts);
    document.addEventListener("change", clear, opts);
    document.addEventListener("pointerdown", clear, opts);
    document.addEventListener("keydown", onKey, opts);
    return () => {
      document.removeEventListener("input", clear, opts);
      document.removeEventListener("change", clear, opts);
      document.removeEventListener("pointerdown", clear, opts);
      document.removeEventListener("keydown", onKey, opts);
    };
  }, [shown, clear]);
}
