import { useState } from "react";
import { Form, useNavigation } from "react-router";
import { secondaryButton } from "~/components/forms";
import { useBroughtIntoView } from "~/integrations/page-parts";
import type { PreviewData } from "./config";

/**
 * Small parts the webhook pages share (decision 45): the signing secret shown once with Copy, the preview of a
 * change with Cancel and Save, and times as people read them.
 */

/** A new signing secret, shown this once, with Copy and what to do with it. */
export function NewSecret({ name, secret, replaced }: { name: string; secret: string; replaced?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <div role="status" className="k-note k-note-ok space-y-2" data-new-secret="">
      <p className="font-semibold">
        {replaced
          ? `${name} has a new signing secret. Copy it now: it won't be shown again.`
          : `${name} is saved, switched off. Copy its signing secret now: it won't be shown again.`}
      </p>
      <span className="flex flex-wrap items-center gap-2">
        <code className="font-mono wrap-anywhere" data-secret="">
          {secret}
        </code>
        <button
          type="button"
          className="k-btn k-btn-alt"
          onClick={() => void navigator.clipboard?.writeText(secret).then(() => setCopied(true))}
        >
          Copy<span className="sr-only"> the signing secret for {name}</span>
        </button>
        <span role="status" className="sr-only">
          {copied ? `Copied the signing secret for ${name}.` : ""}
        </span>
      </span>
      <p className="k-em2">
        {replaced
          ? "Give it to the receiving system. For the next 24 hours every message is signed with both the old and the new secret, so it can change over without refusing any."
          : "Give it to the receiving system, which uses it to check that each message came from this site. Then send a test event and switch the webhook on."}
      </p>
    </div>
  );
}

/**
 * The preview of a change: its lines, Cancel and Save. In the panel beside the list it sits under the control that
 * asked for it: `action` sends Save to the page's own address (the panel is drawn outside the page), and Cancel
 * just closes it, as nothing is held while a change is checked.
 */
export function PreviewCard({
  preview,
  action,
  onCancel,
}: {
  preview: PreviewData;
  action?: string;
  onCancel?: () => void;
}) {
  const busy = useNavigation().state !== "idle";
  const nothing = preview.lines.length === 0;
  const shown = useBroughtIntoView<HTMLDivElement>();
  return (
    <div
      ref={shown}
      tabIndex={-1}
      role="status"
      // In the panel, its buttons are kept clear of the panel's own buttons at its foot when it is brought into view.
      className={onCancel ? "k-card mx-3 mb-3 scroll-mb-28" : "k-card max-w-4xl"}
      data-webhook-preview=""
    >
      <div className="k-cb pt-4">
        {nothing ? (
          <p>Nothing has changed.</p>
        ) : (
          <>
            <p className="font-semibold">Check this change before saving it:</p>
            <ul className="k-chg mt-1">
              {preview.lines.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
            {preview.makesSecret && (
              <p className="k-cs mt-2">
                Saving makes this system's signing secret and shows it once. The system is saved switched off,
                so nothing is sent to it until you switch it on.
              </p>
            )}
          </>
        )}
      </div>
      <div className="k-cf">
        {onCancel ? (
          <button type="button" className={secondaryButton} onClick={onCancel}>
            Cancel
          </button>
        ) : (
          <Form method="post">
            <input type="hidden" name="intent" value="cancel" />
            <button type="submit" className={secondaryButton} disabled={busy}>
              Cancel
            </button>
          </Form>
        )}
        {!nothing && (
          <Form method="post" action={action} preventScrollReset>
            <input type="hidden" name="intent" value="apply" />
            <input type="hidden" name="after" value={preview.after} />
            <input type="hidden" name="since" value={preview.since} />
            <input type="hidden" name="webhookId" value={preview.webhookId} />
            <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
              Save
            </button>
          </Form>
        )}
      </div>
    </div>
  );
}

/** When something happened, as people read it: "today at 10:58", "18 November 2026 at 09:12". */
export function when(iso: string | Date | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  const day = (x: Date) => x.toLocaleDateString("en-GB", { timeZone: "Europe/London" });
  const time = d.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/London",
  });
  if (day(d) === day(new Date())) return `today at ${time}`;
  return `${d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" })} at ${time}`;
}
