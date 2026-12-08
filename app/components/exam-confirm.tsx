import { type ReactNode, useId, useLayoutEffect, useRef } from "react";

/**
 * The question an exam asks before a step that cannot be taken back (WCAG 2.2 3.3.4 and 4.1.2): handing in, and in a
 * forward-only exam, moving on from a question. It is a modal dialog in the style of the site's pop-ups: it takes
 * focus as it opens, on its way back so that a key pressed by mistake changes nothing; Escape, the way back or a
 * click on the dimmed page closes it; and focus then goes back to the button that opened it (`returnFocus`).
 * Nothing about the attempt changes while it is open: the clock keeps running and answers stay as they are.
 */
export function ExamConfirm({
  title,
  children,
  confirm,
  back,
  busy = false,
  onConfirm,
  onBack,
  returnFocus,
}: {
  /** The question asked, as the box's heading. */
  title: ReactNode;
  /** What to check before answering it. */
  children?: ReactNode;
  /** The words on the button that takes the step. */
  confirm: string;
  /** The words on the way back. */
  back: string;
  busy?: boolean;
  onConfirm: () => void;
  /** The box closes without the step being taken. */
  onBack: () => void;
  /** Puts focus back where it belongs once the box has gone. */
  returnFocus: () => void;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const restore = useRef(returnFocus);
  restore.current = returnFocus;
  useLayoutEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (!d.open) d.showModal();
    backButton.current?.focus();
    return () => {
      if (d.open) d.close();
      // After the page has been drawn without the box, as the button to go back to may have changed; not if the
      // same box has been opened again meanwhile (React's development checks mount it twice).
      requestAnimationFrame(() => {
        if (!(d.isConnected && d.open)) restore.current();
      });
    };
  }, []);
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: a click on the dimmed page; the keyboard closes it with Escape.
    <dialog
      ref={dialog}
      role="alertdialog"
      aria-labelledby={`${id}-t`}
      aria-describedby={children ? `${id}-d` : undefined}
      className="k-dlg"
      data-exam-confirm=""
      onClose={(e) => {
        // A close that arrives once the box is open again (closed and reopened as it was put on the page) is not
        // the person closing it.
        if (!e.currentTarget.open) onBack();
      }}
      onClick={(e) => {
        // Everything in the box sits in its inner part, so a click on the dialog itself is on the dimmed page.
        if (e.target === e.currentTarget && !busy) e.currentTarget.close();
      }}
    >
      <div className="k-dlg-in">
        <div aria-hidden="true" className="k-dlg-grab" />
        <h2 id={`${id}-t`} className="k-dlg-h">
          {title}
        </h2>
        {children && (
          <div id={`${id}-d`} className="space-y-3 text-sm">
            {children}
          </div>
        )}
        <div className="k-dlg-f">
          <button
            ref={backButton}
            type="button"
            className="k-btn k-btn-alt"
            disabled={busy}
            onClick={() => dialog.current?.close()}
          >
            {back}
          </button>
          <button type="button" className="k-btn k-btn-pri" disabled={busy} onClick={onConfirm}>
            {confirm}
          </button>
        </div>
      </div>
    </dialog>
  );
}

/** The questions of an attempt, each said to be answered or not, for the check before handing in. */
export function AnsweredList({ questions }: { questions: { text: string; answered: boolean }[] }) {
  return (
    <ol className="space-y-1" aria-label="Your answers so far" data-answered-list="">
      {questions.map((q, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the questions of one attempt, in their fixed order.
        <li key={i} className="flex gap-2" data-answered={q.answered ? "yes" : "no"}>
          <span className="shrink-0 font-semibold">
            Question {i + 1}: {q.answered ? "answered" : "not answered"}
          </span>
          {q.text && <span className="min-w-0 truncate text-(--tx2)">{q.text}</span>}
        </li>
      ))}
    </ol>
  );
}
