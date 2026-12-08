import { type ReactNode, useState } from "react";
import { Form, useNavigation } from "react-router";
import { DetailSection } from "~/components/detail-parts";
import { RoutePopupClose } from "~/components/route-popup";
import type { HelpRequest } from "~/server/help-requests.server";

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/London",
  });

export const STATUS_WORDS = { new: "New", answered: "Answered", closed: "Closed" } as const;

/** A part of the thread: a section of the detail page, or, in a pop-up, a part under the pop-up's own heading. */
function Part({
  id,
  title,
  inPopup,
  children,
}: {
  id: string;
  title: string;
  inPopup: boolean;
  children: ReactNode;
}) {
  if (!inPopup)
    return (
      <DetailSection id={id} title={title}>
        {children}
      </DetailSection>
    );
  return (
    <section aria-labelledby={id} className="mt-3">
      <h3 id={id} className="mb-1 font-semibold">
        {title}
      </h3>
      {children}
    </section>
  );
}

/**
 * A help request's messages, oldest first, and a box to add one (docs/features/learner-journey.md, section 10), as
 * sections of a detail page (docs/features/next-gen-look.md, "Detail pages"): the messages are rows under fine
 * lines, a reply set in from the left so the two read apart, and Send is the page's main button. In a pop-up
 * (`inPopup`) the same parts sit under the pop-up's heading, and Send reply is at its foot beside Close.
 */
export function HelpThread({
  r,
  replyLabel,
  message,
  ok,
  inPopup = false,
}: {
  r: HelpRequest;
  replyLabel: string;
  message?: string;
  ok?: boolean;
  inPopup?: boolean;
}) {
  const busy = useNavigation().state !== "idle";
  // An empty reply is stopped here, with words beside the box, so nothing is sent for the server to refuse.
  const [missing, setMissing] = useState(false);
  const send = (
    <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
      Send reply
    </button>
  );
  return (
    <>
      <Part id="messages-h" title="Messages" inPopup={inPopup}>
        <ol className={inPopup ? "k-dp-rows mx-0!" : "k-dp-rows"}>
          {r.messages.map((m) => (
            <li key={m.id} className={`k-dp-row-full ${m.fromAsker ? "" : "k-dp-reply"}`}>
              <div className="py-1">
                <p className="text-(--ink2)">
                  <span className="font-semibold text-(--ink)">{m.name}</span> · {when(m.at)}
                </p>
                <p className="mt-1 whitespace-pre-wrap">{m.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </Part>
      {message && (
        <p role={ok ? "status" : "alert"} className={`k-note ${ok ? "k-note-ok" : "k-note-bad"}`}>
          {message}
        </p>
      )}
      <Part id="reply-h" title="Reply" inPopup={inPopup}>
        <Form
          method="post"
          className={inPopup ? "space-y-1" : "k-dp-form"}
          noValidate
          preventScrollReset={inPopup}
          onSubmit={(e) => {
            const box = e.currentTarget.elements.namedItem("message");
            if (box instanceof HTMLTextAreaElement && !box.value.trim()) {
              e.preventDefault();
              setMissing(true);
              box.focus();
            }
          }}
        >
          <input type="hidden" name="intent" value="reply" />
          <label htmlFor="reply" className="k-label">
            {replyLabel}
          </label>
          {/* A new box once the message is added, so a reply sent is not left there to send twice; a refused one
              keeps its words. */}
          <textarea
            key={r.messages.length}
            id="reply"
            name="message"
            rows={4}
            maxLength={4000}
            required
            className="k-field"
            aria-invalid={missing || undefined}
            aria-describedby={missing ? "reply-need" : undefined}
            onChange={(e) => {
              if (missing && e.target.value.trim()) setMissing(false);
            }}
          />
          {missing && (
            <p id="reply-need" className="k-err basis-full w-full" role="alert">
              Write your reply.
            </p>
          )}
          {inPopup ? (
            <div className="k-dlg-f">
              <RoutePopupClose>Close</RoutePopupClose>
              {send}
            </div>
          ) : (
            <div className="k-dp-acts">{send}</div>
          )}
        </Form>
      </Part>
    </>
  );
}
