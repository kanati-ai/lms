import { type KeyboardEvent, type ReactNode, useId, useLayoutEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router";
import { KIcon } from "~/components/kanati";

/**
 * A small page that opens over the page it came from (docs/features/kanati-style.md, "Pop-ups", "Small pages over
 * their page"): the shared pop-up, drawn by a page of its own that sits inside its parent page. The page keeps its
 * address, so a link or bookmark to it shows the parent page with this box open, and Back in the browser closes it.
 *
 * It opens as soon as it is shown. Cancel, the close button, Escape and a click on the dimmed page all close it,
 * which goes back to the parent page's address (`back`, with the parent's own choices in the address kept), and focus
 * goes back to the link that opened it, or to the parent's link to this address when it was opened from elsewhere.
 * Forms inside send to this page, as they did when it was a page of its own.
 */
export function RoutePopup({
  title,
  intro,
  back,
  keepOpenOnOutsideClick = false,
  children,
}: {
  /** The box's heading: what it is for. */
  title: ReactNode;
  intro?: ReactNode;
  /** The parent page's address, without its query: the query of the address now is kept. */
  back: string;
  /** A box showing something once (a secret) is closed only on purpose: a stray click outside leaves it open. */
  keepOpenOnOutsideClick?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  const titleId = `${id}-t`;
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  // Read when it closes, so the latest address is used.
  const to = useRef("");
  to.current = back.includes("?") ? back : `${back}${search}`;
  const here = useRef(pathname);
  here.current = pathname;

  useLayoutEffect(() => {
    const d = dialog.current;
    if (!d) return;
    // Whatever had focus when the page changed is what opened it.
    const at = document.activeElement;
    opener.current = at && at !== document.body && !d.contains(at) ? at : null;
    // The page behind does not scroll while the box is open, and does not shift sideways when its scroll bar goes.
    const root = document.documentElement;
    const was = { overflow: root.style.overflow, paddingRight: root.style.paddingRight };
    const bar = window.innerWidth - root.clientWidth;
    root.style.overflow = "hidden";
    if (bar > 0) root.style.paddingRight = `${bar}px`;
    // Drawn open on the server, so the words show before the page's scripts load; made modal here.
    if (d.open && !d.matches(":modal")) d.close();
    if (!d.open) d.showModal();
    // Focus goes into the box: to its first field, or else its first control.
    if (!d.contains(document.activeElement) || document.activeElement === d)
      (d.querySelector<HTMLElement>(FIELDS) ?? d.querySelector<HTMLElement>(STOPS))?.focus();
    const path = here.current;
    return () => {
      root.style.overflow = was.overflow;
      root.style.paddingRight = was.paddingRight;
      const from = opener.current;
      requestAnimationFrame(() => {
        const target =
          from?.isConnected && from instanceof HTMLElement
            ? from
            : document.querySelector<HTMLElement>(`a[href="${path}"], a[href^="${path}?"]`);
        target?.focus({ preventScroll: true });
      });
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      id={id}
      open
      aria-labelledby={titleId}
      className="k-dlg"
      data-popup=""
      data-route-popup=""
      closedby={keepOpenOnOutsideClick ? "closerequest" : "any"}
      onClose={(e) => {
        // The close that turns the box drawn on the server into a modal one is not the person closing it.
        if (e.currentTarget.open) return;
        navigate(to.current, { replace: true, preventScrollReset: true });
      }}
      onClick={(e) => {
        // Everything in the box sits in its inner part, so a click on the dialog itself is on the dimmed page.
        if (e.target === e.currentTarget && !keepOpenOnOutsideClick) e.currentTarget.close();
      }}
      onKeyDown={(e: KeyboardEvent<HTMLDialogElement>) => {
        // Tab goes round the box's own controls and nowhere else.
        if (e.key !== "Tab") return;
        const stops = [...e.currentTarget.querySelectorAll<HTMLElement>(STOPS)].filter(
          (el) => el.offsetParent !== null || el === document.activeElement,
        );
        const first = stops[0];
        const last = stops.at(-1);
        const at = document.activeElement;
        if (e.shiftKey ? at === first || !e.currentTarget.contains(at) : at === last) {
          e.preventDefault();
          (e.shiftKey ? last : first)?.focus();
        }
      }}
    >
      <div className="k-dlg-in">
        <div aria-hidden="true" className="k-dlg-grab" />
        <h2 id={titleId} className="k-dlg-h">
          {title}
        </h2>
        {intro && <div className="k-dlg-intro">{intro}</div>}
        {children}
        <button
          type="button"
          onClick={() => dialog.current?.close()}
          aria-label="Close"
          title="Close"
          className="k-dlg-x"
        >
          <KIcon name="x" size={16} />
        </button>
      </div>
    </dialog>
  );
}

/** A button that closes the box this is in (Cancel, Close). */
export function RoutePopupClose({
  children = "Cancel",
  primary = false,
}: {
  children?: ReactNode;
  primary?: boolean;
}) {
  return (
    <button
      type="button"
      className={`k-btn ${primary ? "k-btn-pri" : "k-btn-alt"}`}
      onClick={(e) => e.currentTarget.closest("dialog")?.close()}
    >
      {children}
    </button>
  );
}

/** The fields a person types in or chooses from. */
const FIELDS = 'input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled])';

/** Things a person can choose or tab to inside the box. */
const STOPS =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
