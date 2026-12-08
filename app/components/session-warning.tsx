import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useLocation } from "react-router";
import { estimate, left, type NextEnd, plan, type SessionEnds } from "~/lib/session-timing";
import type { SessionLimits } from "~/server/session.server";

/**
 * The warning before a timed sign-out (WCAG 2.2 2.2.1, timing adjustable). Two minutes before a sign-in ends a
 * dialog takes focus and says how long is left. When it ends for inactivity, Stay signed in keeps it going (the
 * standard's "extend", as often as wanted). The overall end cannot be moved (ASVS 3.3.2): the dialog says when it is
 * and that signing in again is quick, so work can be saved first. Before warning, the page asks the server how
 * long is really left (`/session-state`), so activity in another tab or a form sent in the background is counted;
 * asking is not itself counted as activity.
 */
export function SessionWarning({ limits }: { limits: SessionLimits | null | undefined }) {
  const { key } = useLocation();
  const [warn, setWarn] = useState<NextEnd | null>(null);
  const [gone, setGone] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const askLater = useRef<(stay: boolean) => Promise<void>>(async () => {});

  const schedule = useCallback((ends: SessionEnds) => {
    clearTimeout(timer.current);
    const next = plan(ends, Date.now());
    if ("warn" in next) {
      setWarn(next.warn);
      return;
    }
    setWarn(null);
    timer.current = setTimeout(() => void askLater.current(false), next.waitMs);
  }, []);

  const ask = useCallback(
    async (stay: boolean) => {
      try {
        const res = await fetch("/session-state", {
          method: stay ? "POST" : "GET",
          credentials: "same-origin",
        });
        if (res.status === 401) {
          clearTimeout(timer.current);
          setGone(true);
          return;
        }
        if (!res.ok) throw new Error(String(res.status));
        const ends = (await res.json()) as SessionEnds;
        schedule(ends);
      } catch {
        // Offline or the server is busy: try again shortly rather than warn on a guess.
        clearTimeout(timer.current);
        timer.current = setTimeout(() => void ask(false), 30_000);
      }
    },
    [schedule],
  );
  askLater.current = ask;

  // A page opened is a request the server counted as activity: estimate afresh from now.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs for each page visited
  useEffect(() => {
    if (!limits || gone) return;
    schedule(estimate(limits, Date.now()));
    return () => clearTimeout(timer.current);
  }, [key, limits?.idleMinutes, limits?.endsAt, gone]);

  if (!limits) return null;
  if (gone) return <SignedOutDialog />;
  if (!warn) return null;
  return (
    <WarningDialog
      end={warn}
      idleMinutes={limits.idleMinutes}
      onStay={() => void ask(true)}
      onClose={() => {
        // Closing the overall warning just closes it; the sign-in still ends then.
        setWarn(null);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => void ask(false), Math.max(1_000, warn.at - Date.now()));
      }}
      onEnded={() => void ask(false)}
    />
  );
}

function WarningDialog({
  end,
  idleMinutes,
  onStay,
  onClose,
  onEnded,
}: {
  end: NextEnd;
  idleMinutes: number | null;
  onStay: () => void;
  onClose: () => void;
  onEnded: () => void;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [now, setNow] = useState(() => Date.now());
  // Said once, as the dialog opens: a screen reader is not read the countdown every second.
  const [minutesLeft] = useState(() => Math.max(1, Math.round((end.at - Date.now()) / 60_000)));
  const ended = useRef(false);
  useLayoutEffect(() => {
    const d = dialog.current;
    if (!d) return;
    const back = document.activeElement as HTMLElement | null;
    if (!d.open) d.showModal();
    button.current?.focus();
    return () => {
      if (d.open) d.close();
      requestAnimationFrame(() => back?.isConnected && back.focus());
    };
  }, []);
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(tick);
  }, []);
  useEffect(() => {
    if (now >= end.at && !ended.current) {
      ended.current = true;
      onEnded();
    }
  }, [now, end.at, onEnded]);
  const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" }).format(end.at);
  const idle = end.kind === "idle";
  return (
    <dialog
      ref={dialog}
      role="alertdialog"
      aria-labelledby={`${id}-t`}
      aria-describedby={`${id}-d`}
      className="k-dlg"
      data-session-warning={end.kind}
      onCancel={(e) => {
        // Escape: for inactivity it is taken as still being there; overall it just closes.
        e.preventDefault();
        if (idle) onStay();
        else onClose();
      }}
    >
      <div className="k-dlg-in">
        <h2 id={`${id}-t`} className="k-dlg-h">
          {idle ? "Are you still there?" : "You'll be signed out soon"}
        </h2>
        <div id={`${id}-d`} className="space-y-3 text-sm">
          {idle ? (
            <p>
              For security, you'll be signed out in <span aria-hidden="true">{left(end.at - now)}</span>
              <span className="sr-only">
                {minutesLeft === 1 ? "about a minute" : `about ${minutesLeft} minutes`}
              </span>{" "}
              because nothing has happened for {idleMinutes === 1 ? "a minute" : `${idleMinutes} minutes`}.
              Anything not saved would be lost.
            </p>
          ) : (
            <p>
              For security, sign-ins last a set time, and yours ends at {time}. Save anything you're working
              on. You can sign straight back in.
            </p>
          )}
        </div>
        <div className="k-dlg-f">
          <button ref={button} type="button" className="k-btn k-btn-pri" onClick={idle ? onStay : onClose}>
            {idle ? "Stay signed in" : "OK"}
          </button>
        </div>
      </div>
    </dialog>
  );
}

function SignedOutDialog() {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
    button.current?.focus();
  }, []);
  return (
    <dialog
      ref={dialog}
      role="alertdialog"
      aria-labelledby={`${id}-t`}
      className="k-dlg"
      data-session-warning="ended"
      onCancel={(e) => e.preventDefault()}
    >
      <div className="k-dlg-in">
        <h2 id={`${id}-t`} className="k-dlg-h">
          You've been signed out
        </h2>
        <p className="text-sm">
          For security, your sign-in has ended. Sign in again to carry on where you were.
        </p>
        <div className="k-dlg-f">
          <button
            ref={button}
            type="button"
            className="k-btn k-btn-pri"
            onClick={() => window.location.reload()}
          >
            Sign in again
          </button>
        </div>
      </div>
    </dialog>
  );
}
