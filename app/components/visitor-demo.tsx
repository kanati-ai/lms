import { useCallback, useEffect, useState } from "react";
import { useRouteLoaderData } from "react-router";
import { useDemoTours } from "~/components/demo-tours";
import {
  LOCKED_MESSAGES,
  LOCKED_WORDS,
  lockedMessage,
  lockedMessageId,
  NOT_SAVED_WORDS,
  VISITOR_BANNER,
  visitorEntry,
  visitorPath,
  visitorVerdict,
} from "~/config/demo-visitors";
import { useUntilNextStep } from "~/lib/until-next-step";

/**
 * The visitor demo in the browser (decision 0030). The server refuses every change that is not open on purpose; these
 * pieces make that plain before anyone presses anything: every locked button shows a lock and "Locked in the demo",
 * and wherever a change shows on screen but is not kept, "Not saved: this is the demo".
 *
 * A button or link that opens the form for a locked change (adding, importing, editing) still opens it, so a visitor
 * can see it, but carries the same lock from the start. The tours (decision 0031) open from the demo's banner.
 */

/** True on the visitor demo. */
export function useVisitorDemo(): boolean {
  return Boolean(useRouteLoaderData<{ visitors?: boolean }>("root")?.visitors);
}

const LockIcon = () => (
  <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" focusable="false" className="k-demo-ic">
    <rect
      x="5.5"
      y="10.5"
      width="13"
      height="9.5"
      rx="2.2"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
    />
    <path fill="none" stroke="currentColor" strokeWidth="1.9" d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
  </svg>
);

const TryIcon = () => (
  <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" focusable="false" className="k-demo-ic">
    <circle cx="12" cy="12" r="8.6" fill="none" stroke="currentColor" strokeWidth="1.9" />
    <path fill="none" stroke="currentColor" strokeWidth="1.9" d="M12 11v5.5M12 7.6v.4" />
  </svg>
);

/** The line at the top of every signed-in page of the visitor demo, with the way into its tours. */
export function DemoBanner() {
  const tours = useDemoTours();
  return (
    <div role="note" aria-label="About this demo" className="k-demo-banner k-glass" data-demo-banner="">
      <p className="k-demo-bt">
        <strong>Demo</strong> <span>{VISITOR_BANNER}</span>{" "}
        <span className="k-demo-pill" data-demo-pill="">
          <LockIcon />
          {LOCKED_WORDS}
        </span>{" "}
        <span>is on purpose.</span>
      </p>
      {tours && (
        <button
          type="button"
          className="k-btn k-btn-alt k-btn-sm k-demo-tourbtn"
          data-demo-tours-open=""
          aria-haspopup="dialog"
          aria-expanded={tours.listOpen}
          onClick={(e) => tours.openList(e.currentTarget)}
        >
          Take a tour
        </button>
      )}
    </div>
  );
}

/** Says that what the visitor did shows on screen but is not kept. */
export function NotSaved({ children, className = "" }: { children?: React.ReactNode; className?: string }) {
  return (
    <p className={`k-demo-notsaved ${className}`} data-demo-not-saved="">
      <TryIcon />
      <span>
        <strong>{NOT_SAVED_WORDS}.</strong>
        {children ? <> {children}</> : null}
      </span>
    </p>
  );
}

/** For a button that sends a change by script rather than by a form: marks it locked on the visitor demo. */
export function demoLock(visitors: boolean, path: string): Record<string, string> {
  return visitors ? { "data-demo-lock": path } : {};
}

/**
 * For a control that opens the form for a locked change without sending anything itself (a heading over a form, a
 * button that opens a comment box): on the visitor demo it carries the lock from the start but still works.
 */
export function demoEntry(visitors: boolean, path: string): Record<string, string> {
  return visitors ? { "data-demo-entry": path } : {};
}

const SUBMITTERS =
  'button:not([type="button"]):not([type="reset"]), input[type="submit"], input[type="image"]';

/** Marks one control as locked, with the reason a screen reader reads and the words the page shows beside it. */
function lock(el: Element, message: string) {
  const id = lockedMessageId(message);
  el.setAttribute("data-demo-locked", id);
  const described = (el.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean);
  if (!described.includes(id)) el.setAttribute("aria-describedby", [...described, id].join(" "));
}

/** Marks a control that leads into a locked change: it shows the lock and says why, but still opens what it opens. */
function entry(el: Element, message: string) {
  if (el.hasAttribute("data-demo-locked")) return;
  const id = lockedMessageId(message);
  el.setAttribute("data-demo-locked-entry", id);
  const described = (el.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean);
  if (!described.includes(id)) el.setAttribute("aria-describedby", [...described, id].join(" "));
}

/** Menus and Back name places, not actions: they carry no locks. */
const PLACES = '[data-trail], nav[aria-label="Main"], #menu-flyout, .k-ppop';

/** Finds every form that sends a change, and every control that does so by script, and marks the locked ones. */
function markLocked(root: ParentNode) {
  for (const form of root.querySelectorAll("form")) {
    if ((form.getAttribute("method") ?? "get").toLowerCase() !== "post") continue;
    let path: string;
    try {
      path = visitorPath(
        new URL(form.getAttribute("action") ?? window.location.pathname, window.location.href).pathname,
      );
    } catch {
      continue;
    }
    const hidden = form.querySelector<HTMLInputElement>('input[type="hidden"][name="intent"]')?.value ?? "";
    const submitters = [
      ...form.querySelectorAll<HTMLButtonElement | HTMLInputElement>(SUBMITTERS),
      ...(form.id
        ? document.querySelectorAll<HTMLButtonElement>(`button[form="${CSS.escape(form.id)}"]`)
        : []),
    ];
    let locked: string | null = null;
    for (const b of submitters) {
      const intent = b.getAttribute("name") === "intent" ? (b.getAttribute("value") ?? "") : hidden;
      const v = visitorVerdict("POST", path, intent);
      if (v.kind === "locked") {
        lock(b, v.message);
        locked = v.message;
      }
    }
    // A form with no button of its own (one that sends as soon as a choice is made) is marked as a whole.
    const v = visitorVerdict("POST", path, hidden);
    if (submitters.length === 0 && v.kind === "locked") locked = v.message;
    if (locked) form.setAttribute("data-demo-locked-form", lockedMessageId(locked));
  }
  for (const el of root.querySelectorAll("[data-demo-lock]"))
    lock(el, lockedMessage(visitorPath(el.getAttribute("data-demo-lock") ?? "")));
  // Every upload is locked: the file picker, and the label that opens it (where the lock shows).
  for (const input of root.querySelectorAll<HTMLInputElement>('input[type="file"]')) {
    const action = input.form?.getAttribute("action") ?? window.location.pathname;
    let message: string;
    try {
      message = lockedMessage(visitorPath(new URL(action, window.location.href).pathname));
    } catch {
      message = lockedMessage("/x");
    }
    lock(input, message);
    for (const label of input.labels ?? []) lock(label, message);
  }
  // The ways into a locked change: marked in their code, links to the pages and boxes that make one, and buttons that
  // open a box whose form is locked.
  for (const el of root.querySelectorAll("[data-demo-entry]"))
    entry(el, lockedMessage(visitorPath((el.getAttribute("data-demo-entry") ?? "").split("?")[0] ?? "")));
  for (const a of root.querySelectorAll<HTMLAnchorElement>("a[href]")) {
    if (a.closest(PLACES)) continue;
    let url: URL;
    try {
      url = new URL(a.getAttribute("href") ?? "", window.location.href);
    } catch {
      continue;
    }
    if (url.origin !== window.location.origin) continue;
    const message = visitorEntry(`${url.pathname}${url.search}`);
    if (message) entry(a, message);
  }
  for (const opener of root.querySelectorAll("button[commandfor]")) {
    const box = document.getElementById(opener.getAttribute("commandfor") ?? "");
    const inner = box?.querySelector("[data-demo-locked], [data-demo-locked-form]");
    if (inner)
      entry(
        opener,
        messageOf(inner.getAttribute("data-demo-locked") ?? inner.getAttribute("data-demo-locked-form")),
      );
  }
}

const messageOf = (id: string | null) =>
  LOCKED_MESSAGES[Number((id ?? "").replace("demo-why-", ""))] ?? lockedMessage("/x");

/**
 * Marks locked controls as pages change, stops them doing anything, and says why in a message that screen readers
 * announce. The server's refusal stays the real safeguard.
 */
export function VisitorLocks() {
  const [said, setSaid] = useState<{ text: string; n: number } | null>(null);
  const say = useCallback((text: string) => {
    setSaid((s) => ({ text, n: (s?.n ?? 0) + 1 }));
  }, []);
  // The message stays until the visitor moves on (WCAG 2.2.1), not for a few seconds; the click that showed it
  // has already happened, so the next one clears it.
  const clearSaid = useCallback(() => setSaid(null), []);
  useUntilNextStep(Boolean(said), clearSaid);

  useEffect(() => {
    let queued = 0;
    const mark = () => {
      queued = 0;
      markLocked(document);
    };
    mark();
    const observer = new MutationObserver(() => {
      if (!queued) queued = window.requestAnimationFrame(mark);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    const onClick = (e: MouseEvent) => {
      const el = (e.target as Element | null)?.closest?.("[data-demo-locked]");
      if (!el) return;
      e.preventDefault();
      e.stopPropagation();
      say(messageOf(el.getAttribute("data-demo-locked")));
    };
    const onSubmit = (e: SubmitEvent) => {
      const form = e.target as HTMLFormElement;
      const by = e.submitter?.getAttribute("data-demo-locked") ?? null;
      const whole = form.getAttribute?.("data-demo-locked-form") ?? null;
      if (!by && !(whole && !e.submitter)) return;
      e.preventDefault();
      e.stopPropagation();
      say(messageOf(by ?? whole));
    };
    // On the window, before the page's own handlers (which React keeps on the document) can act.
    window.addEventListener("click", onClick, true);
    window.addEventListener("submit", onSubmit, true);
    return () => {
      observer.disconnect();
      if (queued) window.cancelAnimationFrame(queued);
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("submit", onSubmit, true);
    };
  }, [say]);

  return (
    <>
      {/* What each lock means, for screen readers (each locked control points at one of these). */}
      <div hidden>
        {LOCKED_MESSAGES.map((m) => (
          <span key={m} id={lockedMessageId(m)}>
            {m}
          </span>
        ))}
      </div>
      <div className="k-demo-toast-wrap" role="status" aria-live="polite">
        {said && (
          <p key={said.n} className="k-demo-toast" data-demo-toast="">
            <LockIcon />
            <span>
              <strong>{LOCKED_WORDS}.</strong> {said.text.replace(`${LOCKED_WORDS}. `, "")}
            </span>
          </p>
        )}
      </div>
    </>
  );
}
