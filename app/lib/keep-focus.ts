/**
 * Keeps Tab inside a panel that lies over the page (a dialog): from its last control Tab goes to its first, and
 * Shift and Tab from its first to its last. Call it from the panel's own key handler.
 */
export function keepTabInside(
  e: { key: string; shiftKey: boolean; preventDefault: () => void },
  panel: HTMLElement | null,
) {
  if (e.key !== "Tab" || !panel) return;
  const all = [
    ...panel.querySelectorAll<HTMLElement>(
      'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex]:not([tabindex="-1"])',
    ),
  ].filter((el) => el.getClientRects().length > 0);
  const first = all[0];
  const last = all[all.length - 1];
  if (!first || !last) {
    e.preventDefault();
    return;
  }
  const at = document.activeElement;
  if (e.shiftKey && (at === first || at === panel)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && at === last) {
    e.preventDefault();
    first.focus();
  }
}
