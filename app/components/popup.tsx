import {
  createContext,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Form, useNavigation } from "react-router";
import { KIcon } from "~/components/kanati";

/**
 * One pop-up for every button that opens a box (docs/features/kanati-style.md, "Pop-ups"), in the style of the
 * course details on Learning: a modal dialog that rises from the bottom of a phone and into the middle of a wider
 * screen while the page behind dims. It has a heading, its form or content and Cancel; Escape and a click on the
 * dimmed page close it as well. The button that opens it stays where it is, focus stays inside while it is open
 * and goes back to that button when it closes.
 *
 * A form inside sends as it always did. Once the page has the answer the box closes, unless the answer is a
 * refusal (`refusal`), which it shows inside itself and stays open so the person can put it right.
 */

// How many pop-ups are showing a refusal themselves, so the page behind does not repeat it.
let holding = 0;
const listeners = new Set<() => void>();
const hold = (by: number) => {
  holding += by;
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
/** True while a pop-up shows the page's refusal inside itself: the page then leaves its own copy out. */
export function useRefusalInPopup() {
  return useSyncExternalStore(
    subscribe,
    () => holding > 0,
    () => false,
  );
}

type Ctx = { close: () => void };
const PopupContext = createContext<Ctx | null>(null);

/** Things a person can choose or tab to inside the box. */
const STOPS =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** The browser opens the box from the button's own attributes, even before the page's scripts have loaded. */
const commands =
  typeof HTMLButtonElement !== "undefined" && "commandForElement" in HTMLButtonElement.prototype;

/** The page behind does not scroll while a box is open, and does not shift sideways when its scroll bar goes. */
function usePageLock() {
  const lock = useRef<{ overflow: string; paddingRight: string } | null>(null);
  const lockPage = useCallback(() => {
    if (lock.current) return;
    const root = document.documentElement;
    lock.current = { overflow: root.style.overflow, paddingRight: root.style.paddingRight };
    const bar = window.innerWidth - root.clientWidth;
    root.style.overflow = "hidden";
    if (bar > 0) root.style.paddingRight = `${bar}px`;
  }, []);
  const unlockPage = useCallback(() => {
    if (!lock.current) return;
    const root = document.documentElement;
    root.style.overflow = lock.current.overflow;
    root.style.paddingRight = lock.current.paddingRight;
    lock.current = null;
  }, []);
  return [lockPage, unlockPage] as const;
}

/** Tab goes round the box's own controls and nowhere else. */
function keepTabInside(e: KeyboardEvent<HTMLDialogElement>) {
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
}

export function Popup({
  label,
  openerClassName,
  title,
  intro,
  refusal,
  startOpen = false,
  disabled = false,
  openerAttrs,
  children,
}: {
  /** What the button that opens the box says. */
  label: ReactNode;
  openerClassName: string;
  /** The box's heading. It differs from the button's words, so each can be found on its own. */
  title: ReactNode;
  /** A sentence under the heading, when the box needs one. */
  intro?: ReactNode;
  /** The page's refusal of the last form sent, if it was refused: shown inside, and the box stays open. */
  refusal?: string | null;
  /** Open as the page loads (a form sent back with mistakes to correct). */
  startOpen?: boolean;
  disabled?: boolean;
  /** Extra attributes for the button that opens the box (a name the visitor demo's tours find it by). */
  openerAttrs?: Record<`data-${string}`, string>;
  children: ReactNode;
}) {
  const id = useId();
  const titleId = `${id}-t`;
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const [held, setHeld] = useState<{ text: string; n: number } | null>(null);

  const [lockPage, unlockPage] = usePageLock();

  const show = useCallback(() => {
    const d = dialog.current;
    if (!d) return;
    lockPage();
    if (!d.open) d.showModal();
  }, [lockPage]);
  const close = useCallback(() => dialog.current?.close(), []);

  // Open on arrival when asked.
  useLayoutEffect(() => {
    if (startOpen) show();
  }, [startOpen, show]);
  // Let go of the page if the box leaves it while open.
  useLayoutEffect(() => {
    const d = dialog.current;
    return () => {
      unlockPage();
      if (d?.open) d.close();
    };
  }, [unlockPage]);

  const holds = held !== null;
  useLayoutEffect(() => {
    if (!holds) return;
    hold(1);
    return () => hold(-1);
  }, [holds]);

  // While the box is open the page behind cannot be reached, so any form sent is one of the box's own. Once the
  // answer has come back the box closes, unless it was refused.
  const state = useNavigation().state;
  const sent = useRef(false);
  const refusalNow = useRef(refusal);
  refusalNow.current = refusal;
  // A layout effect, so a refusal moves into the box before the page is drawn with it.
  useLayoutEffect(() => {
    if (!dialog.current?.open) return;
    if (state !== "idle") {
      sent.current = true;
      return;
    }
    if (!sent.current) return;
    sent.current = false;
    const why = refusalNow.current;
    if (why) setHeld((h) => ({ text: why, n: (h?.n ?? 0) + 1 }));
    else close();
  }, [state, close]);

  return (
    <PopupContext.Provider value={{ close }}>
      <button
        ref={opener}
        type="button"
        aria-haspopup="dialog"
        className={openerClassName}
        disabled={disabled}
        {...openerAttrs}
        {...{ command: "show-modal", commandfor: id }}
        onClick={() => {
          lockPage();
          if (!commands) show();
        }}
      >
        {label}
      </button>
      <dialog
        ref={dialog}
        id={id}
        aria-labelledby={titleId}
        className="k-dlg"
        data-popup=""
        closedby="any"
        onClose={() => {
          unlockPage();
          setHeld(null);
          sent.current = false;
          opener.current?.focus();
        }}
        onClick={(e) => {
          // Everything in the box sits in its inner part, so a click on the dialog itself is on the dimmed page.
          if (e.target === e.currentTarget) close();
        }}
        onKeyDown={keepTabInside}
      >
        <div className="k-dlg-in">
          <div aria-hidden="true" className="k-dlg-grab" />
          <h2 id={titleId} className="k-dlg-h">
            {title}
          </h2>
          {intro && <div className="k-dlg-intro">{intro}</div>}
          {held && (
            <p key={held.n} role="alert" className="k-note k-note-bad mb-3" data-popup-refusal="">
              {held.text}
            </p>
          )}
          {children}
          <button type="button" onClick={close} aria-label="Close" title="Close" className="k-dlg-x">
            <KIcon name="x" size={16} />
          </button>
        </div>
      </dialog>
    </PopupContext.Provider>
  );
}

/** Closes the box this is inside: for a link in it that goes to another part of the same page. */
export function usePopupClose() {
  const ctx = useContext(PopupContext);
  return () => ctx?.close();
}

/** Cancel: closes the box without sending anything. */
export function PopupCancel() {
  const ctx = useContext(PopupContext);
  return (
    <button type="button" className="k-btn k-btn-alt" onClick={() => ctx?.close()}>
      Cancel
    </button>
  );
}

/** The foot of a box: Cancel, then the box's own button (the form's submit), if it has one. */
export function PopupActions({ children }: { children?: ReactNode }) {
  return (
    <div className="k-dlg-f">
      <PopupCancel />
      {children}
    </div>
  );
}

/**
 * Asks before something that can't be undone (decision 61): a button that opens the box, a heading that asks the
 * question, a sentence or two saying what will happen, then Cancel and one red button naming the action. Focus goes
 * to Cancel, so pressing Enter alone never does it. The red button sends the form as the plain button did before,
 * so the page's action, its checks and the audit log are as they were: either the box's own form (`fields`, sent to
 * `action`), or a form elsewhere on the page named by `form`.
 */
export function AskFirst({
  label,
  openerClassName,
  openerAttrs,
  title,
  says,
  confirm,
  fields = {},
  action,
  form,
  preventScrollReset,
  refusal,
  disabled = false,
  extra,
  safe = false,
}: {
  /** What the button that opens the box says: the action's own button, as before. */
  label: ReactNode;
  openerClassName: string;
  openerAttrs?: Record<`data-${string}`, string>;
  /** The question, such as "Sign everyone out?". */
  title: ReactNode;
  /** What happens, in one or two plain sentences. */
  says: ReactNode;
  /** The red button's words, naming the action ("Sign everyone out"). */
  confirm: string;
  /** The form's hidden fields: its intent and what it is for. */
  fields?: Record<string, string>;
  /** Where the form is sent, when not to the page shown. */
  action?: string;
  /** The id of a form elsewhere on the page for the red button to send, instead of a form of the box's own. */
  form?: string;
  preventScrollReset?: boolean;
  /** The page's refusal of the last form sent, shown inside the box. */
  refusal?: string | null;
  disabled?: boolean;
  /** More of the box's own form: the page's hidden fields, or a field to fill in (`<ReasonField>`). */
  extra?: ReactNode;
  /** A step that harms nothing (another attempt): the main button, not the red one, for asking before it. */
  safe?: boolean;
}) {
  const busy = useNavigation().state !== "idle";
  const red = (
    <button
      type="submit"
      form={form}
      className={safe ? "k-btn k-btn-pri" : "k-btn k-btn-bad"}
      disabled={busy}
      data-ask-confirm=""
    >
      {confirm}
    </button>
  );
  return (
    <Popup
      label={label}
      openerClassName={openerClassName}
      openerAttrs={openerAttrs}
      title={title}
      intro={says}
      refusal={refusal}
      disabled={disabled}
    >
      {form ? (
        <PopupActions>{red}</PopupActions>
      ) : (
        <Form method="post" action={action} preventScrollReset={preventScrollReset}>
          {Object.entries(fields).map(([k, v]) => (
            <input key={k} type="hidden" name={k} value={v} />
          ))}
          {extra}
          <PopupActions>{red}</PopupActions>
        </Form>
      )}
    </Popup>
  );
}

/** A reason to record with the action, which may be left empty: the field the browser's own prompt used to ask for. */
export function ReasonField() {
  const id = useId();
  return (
    <div className="mb-3">
      <label htmlFor={id} className="k-label mb-1">
        Reason (optional)
      </label>
      <input id={id} name="reason" className="k-field" maxLength={500} autoComplete="off" />
    </div>
  );
}

/**
 * A box the page opens itself, with no button of its own: a question the page must ask before it can go on
 * (leaving with changes not saved). It looks and behaves as every other pop-up. Escape, a click on the dimmed page
 * and the close button all mean `onStay`, and focus goes back to where it was when the box opened. Its buttons are
 * the page's own, in `children`.
 */
export function AskBox({
  open,
  title,
  intro,
  onStay,
  children,
}: {
  open: boolean;
  title: ReactNode;
  intro?: ReactNode;
  onStay: () => void;
  children: ReactNode;
}) {
  const id = useId();
  const titleId = `${id}-t`;
  const dialog = useRef<HTMLDialogElement>(null);
  const back = useRef<HTMLElement | null>(null);
  const [lockPage, unlockPage] = usePageLock();
  // Whether the page still wants the box open: a close it did not ask for is the person choosing to stay.
  const meant = useRef(open);
  meant.current = open;
  const stay = useRef(onStay);
  stay.current = onStay;
  useLayoutEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) {
      back.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      lockPage();
      d.showModal();
    } else if (!open && d.open) d.close();
  }, [open, lockPage]);
  // Let go of the page if the box leaves it while open.
  useLayoutEffect(() => {
    const d = dialog.current;
    return () => {
      unlockPage();
      if (d?.open) d.close();
    };
  }, [unlockPage]);
  const close = useCallback(() => dialog.current?.close(), []);
  return (
    <PopupContext.Provider value={{ close }}>
      <dialog
        ref={dialog}
        id={id}
        aria-labelledby={titleId}
        className="k-dlg"
        data-popup=""
        closedby="any"
        onClose={() => {
          unlockPage();
          back.current?.focus();
          if (meant.current) stay.current();
        }}
        onClick={(e) => {
          // Everything in the box sits in its inner part, so a click on the dialog itself is on the dimmed page.
          if (e.target === e.currentTarget) close();
        }}
        onKeyDown={keepTabInside}
      >
        <div className="k-dlg-in">
          <div aria-hidden="true" className="k-dlg-grab" />
          <h2 id={titleId} className="k-dlg-h">
            {title}
          </h2>
          {intro && <div className="k-dlg-intro">{intro}</div>}
          {children}
          <button type="button" onClick={close} aria-label="Close" title="Close" className="k-dlg-x">
            <KIcon name="x" size={16} />
          </button>
        </div>
      </dialog>
    </PopupContext.Provider>
  );
}

/**
 * What an action that can be undone did, said straight after it, with Undo (decision 61): the action is not asked
 * about first. The words are announced as they appear; Undo is the next thing to reach by keyboard, and with
 * `takeFocus` (when the button pressed has gone from the page) focus moves to the message so nobody is left at the
 * top of the page. Undo sends `fields` to `action`, as a plain form, so it works before scripts load too.
 */
export function UndoNote({
  message,
  fields,
  action,
  undoLabel,
  takeFocus = false,
}: {
  message: ReactNode;
  fields: Record<string, string>;
  action?: string;
  /** Undo's name for a screen reader, when "Undo" alone would not say what it undoes. */
  undoLabel?: string;
  takeFocus?: boolean;
}) {
  const busy = useNavigation().state !== "idle";
  const here = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!takeFocus) return;
    // After any pop-up the action came from has handed focus back.
    const t = window.setTimeout(() => here.current?.focus({ preventScroll: false }), 0);
    return () => window.clearTimeout(t);
  }, [takeFocus]);
  return (
    <div
      ref={here}
      tabIndex={-1}
      className="k-note k-note-ok flex flex-wrap items-center justify-between gap-3"
      data-undo-note=""
    >
      <p role="status">{message}</p>
      <Form method="post" action={action} preventScrollReset>
        {Object.entries(fields).map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        <button type="submit" className="k-btn k-btn-alt k-btn-sm" disabled={busy} aria-label={undoLabel}>
          Undo
        </button>
      </Form>
    </div>
  );
}
