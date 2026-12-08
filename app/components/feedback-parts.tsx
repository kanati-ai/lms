import { useEffect, useRef, useState } from "react";
import { Link, useFetcher } from "react-router";
import { Tag } from "~/components/kanati";
import { type FeedbackKind, type FeedbackStatus, KIND_SHORT, KINDS, STATUS_WORDS } from "~/config/feedback";

/**
 * Send feedback to Kanati (decision 35; docs/features/send-feedback.md): the list of a person's own reports, and
 * the short form on the dashboard. Both are shared with the full page at /admin/feedback.
 */

/** Kanati's guide for beta testers: where everything is, what to try, how to report. */
export const BETA_GUIDE = "https://kanati.ai/beta/";

export type ReportRow = {
  id: string;
  reference: string;
  kind: FeedbackKind;
  message: string;
  status: FeedbackStatus;
  note: string | null;
  when: string;
};

export const TONE: Record<FeedbackStatus, "plain" | "accent" | "ok" | "warn"> = {
  new: "plain",
  fixing: "accent",
  fixed: "ok",
  "wont-do": "warn",
};

/** A person's reports, newest first, with how each stands at Kanati. */
export function FeedbackList({ rows, compact = false }: { rows: ReportRow[]; compact?: boolean }) {
  if (rows.length === 0)
    return <p className="k-hint">Nothing sent yet. What you send is listed here, with how it stands.</p>;
  return (
    <ul className="divide-y divide-(--sep)">
      {rows.map((r) => (
        <li key={r.id} className="space-y-1 py-2 first:pt-0 last:pb-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            <span className="font-mono font-semibold">{r.reference}</span>
            <span>{KIND_SHORT[r.kind]}</span>
            <span className="text-(--tx2)">{r.when}</span>
            <Tag tone={TONE[r.status]} dot className="ml-auto">
              {STATUS_WORDS[r.status]}
            </Tag>
          </div>
          <p className={`min-w-0 break-words text-sm ${compact ? "line-clamp-2" : "line-clamp-4"}`}>
            {r.message}
          </p>
          {r.note && (
            <p className="min-w-0 break-words text-sm text-(--tx2)">
              <span className="font-semibold">Kanati: </span>
              {r.note}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}

type Sent =
  | { sent: true; reference: string; replyTo: string | null }
  | { sent: false; errors?: Record<string, string>; message?: string };

/**
 * The dashboard's Tell Kanati card: what it is, a few words and Send, without leaving the dashboard. The full page
 * adds a screenshot and lists everything the person has sent.
 */
export function TellKanati({ rows, email, beta }: { rows: ReportRow[]; email: string; beta: boolean }) {
  const f = useFetcher<Sent>();
  // Closed at first, so it takes one line of the dashboard until someone wants it.
  const [open, setOpen] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const busy = f.state !== "idle";
  const result = f.data;
  const errors = result && !result.sent ? (result.errors ?? {}) : {};
  useEffect(() => {
    if (f.state === "idle" && result?.sent) form.current?.reset();
  }, [f.state, result]);
  return (
    <section className={`k-zone k-zone-tell ${open ? "" : "k-zone-shut"}`} aria-labelledby="tell-h">
      <div className="k-zh">
        <div className="min-w-0">
          <h2 id="tell-h" className="k-zt">
            Tell Kanati
            {beta && <Tag tone="accent">Beta</Tag>}
          </h2>
          <p className="k-zs">
            {beta ? "For beta testers: found" : "Found"} a bug, got stuck or had an idea? It goes straight to
            the people who build Kanati LMS.
            {beta && (
              <>
                {" "}
                <a href={BETA_GUIDE} target="_blank" rel="noreferrer" className="k-lnk">
                  The beta tester guide
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
              </>
            )}
          </p>
        </div>
        <button
          type="button"
          className="k-btn k-btn-sm flex-none"
          aria-expanded={open}
          aria-controls="tell-body"
          onClick={() => setOpen((o) => !o)}
        >
          {open ? "Close" : "Open"}
        </button>
      </div>
      <div className="k-tell" id="tell-body" hidden={!open}>
        <f.Form ref={form} method="post" action="/admin/feedback?from=/admin" className="k-card" noValidate>
          <div className="k-cb space-y-3 pt-4">
            <input type="hidden" name="page" value="/admin" />
            <input type="hidden" name="reply" value="yes" />
            <fieldset>
              <legend className="k-label">What is it?</legend>
              <div className="k-seg k-seg-pick mt-1">
                {KINDS.map((k, i) => (
                  <label key={k} className="k-seg-opt">
                    <input type="radio" name="kind" value={k} defaultChecked={i === 0} className="sr-only" />
                    <span>{KIND_SHORT[k]}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="space-y-1">
              <label htmlFor="tell-message" className="k-label">
                What happened, or what would you like?
              </label>
              <textarea
                id="tell-message"
                name="message"
                rows={3}
                maxLength={5000}
                required
                aria-invalid={errors.message ? true : undefined}
                aria-describedby={errors.message ? "tell-message-error tell-help" : "tell-help"}
                className="k-field leading-relaxed"
              />
              <p id="tell-help" className="k-hint">
                Kanati replies to {email}. Please don't include learners' personal details.
              </p>
              {errors.message && (
                <p id="tell-message-error" className="k-err">
                  {errors.message}
                </p>
              )}
            </div>
            {result?.sent && (
              <p role="status" className="k-note k-note-ok">
                Sent. Thank you. Your reference is <strong className="font-mono">{result.reference}</strong>.
              </p>
            )}
            {result && !result.sent && result.message && (
              <p role="alert" className="k-note k-note-bad">
                {result.message}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
                {busy ? "Sending…" : "Send to Kanati"}
              </button>
              <Link to="/admin/feedback?from=/admin" className="k-lnk inline-flex min-h-11 items-center">
                Add a screenshot or more detail
              </Link>
            </div>
          </div>
        </f.Form>
        <section className="k-card" aria-labelledby="tell-list-h">
          <div className="k-cb space-y-2 pt-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 id="tell-list-h" className="k-ct p-0">
                Your feedback
              </h3>
              {rows.length > 0 && (
                <Link to="/admin/feedback#yours" className="k-lnk inline-flex min-h-11 items-center text-sm">
                  See all you've sent
                </Link>
              )}
            </div>
            <FeedbackList rows={rows} compact />
          </div>
        </section>
      </div>
    </section>
  );
}
