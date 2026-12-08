import { type ComponentType, type ReactNode, useId, useLayoutEffect, useRef, useState } from "react";

/**
 * "Are you sure?" before a step in a review that tells someone else or cannot simply be taken back (decision 0075):
 * Remind, Replace and Withdraw a reviewer, sending questions, finishing a review, signing off and sending back. A
 * button opens a modal dialog in the site's style (WCAG 2.2 3.3.4): it says what will happen, holds any field the
 * step needs, and its form sends the step only from its own button. Escape, Cancel or a click on the dimmed page
 * closes it, and focus goes back to the button that opened it.
 */
export function Sure({
  label,
  buttonClass = "k-btn k-btn-alt",
  buttonLabel,
  title,
  children,
  confirm,
  intent,
  hidden = {},
  Form,
  disabled = false,
  id,
}: {
  /** The words on the button that opens it. */
  label: string;
  buttonClass?: string;
  /** A fuller name for the button, when its words alone do not say whom it is for. */
  buttonLabel?: string;
  /** The question, as the box's heading. */
  title: string;
  /** What will happen, and any field the step needs. */
  children: ReactNode;
  /** The words on the button that takes the step. */
  confirm: string;
  intent: string;
  hidden?: Record<string, string>;
  /** The form that sends it: the builder's own (a fetcher's) or the page's. */
  // biome-ignore lint/suspicious/noExplicitAny: a router form component, whichever the page sends through.
  Form: ComponentType<any>;
  disabled?: boolean;
  id?: string;
}) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={opener}
        type="button"
        className={buttonClass}
        aria-label={buttonLabel}
        aria-haspopup="dialog"
        disabled={disabled}
        id={id}
        onClick={() => setOpen(true)}
      >
        {label}
      </button>
      {open && (
        <SureBox
          title={title}
          confirm={confirm}
          intent={intent}
          hidden={hidden}
          Form={Form}
          onClose={() => {
            setOpen(false);
            requestAnimationFrame(() => opener.current?.focus());
          }}
        >
          {children}
        </SureBox>
      )}
    </>
  );
}

function SureBox({
  title,
  children,
  confirm,
  intent,
  hidden,
  Form,
  onClose,
}: {
  title: string;
  children: ReactNode;
  confirm: string;
  intent: string;
  hidden: Record<string, string>;
  // biome-ignore lint/suspicious/noExplicitAny: as above.
  Form: ComponentType<any>;
  onClose: () => void;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
    cancel.current?.focus();
    return () => {
      if (d?.open) d.close();
    };
  }, []);
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: a click on the dimmed page; the keyboard closes it with Escape.
    <dialog
      ref={dialog}
      role="alertdialog"
      aria-labelledby={`${id}-t`}
      aria-describedby={`${id}-d`}
      className="k-dlg"
      data-sure={intent}
      // A close that arrives once the box is open again (closed and reopened as it was put on the page, as React's
      // development checks do) is not the person closing it.
      onClose={(e) => {
        if (!e.currentTarget.open) onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
    >
      <Form
        method="post"
        className="k-dlg-in"
        onSubmit={() => window.setTimeout(() => dialog.current?.close(), 0)}
      >
        <div aria-hidden="true" className="k-dlg-grab" />
        <h2 id={`${id}-t`} className="k-dlg-h">
          {title}
        </h2>
        <input type="hidden" name="intent" value={intent} />
        {Object.entries(hidden).map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        <div id={`${id}-d`} className="rs-sure">
          {children}
        </div>
        <div className="k-dlg-f">
          <button
            ref={cancel}
            type="button"
            className="k-btn k-btn-alt"
            onClick={() => dialog.current?.close()}
          >
            Cancel
          </button>
          <button type="submit" className="k-btn k-btn-pri">
            {confirm}
          </button>
        </div>
      </Form>
    </dialog>
  );
}
