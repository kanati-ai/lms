import { useState } from "react";
import { Form, useNavigation } from "react-router";
import { secondaryButton } from "~/components/forms";
import { breakAfterSlashes, useBroughtIntoView } from "~/integrations/page-parts";
import { ANY_EMAIL_WARNING, type PreviewData } from "./config";

/**
 * Small parts the single sign-on pages share (decision 44): a value with its Copy button, and the preview of a
 * change with its confirmation, Cancel and Save.
 */

/** A value to copy, under its name: the sign-in return address, the start address, a DNS record. */
export function CopyLine({
  id,
  label,
  value,
  what,
}: {
  id: string;
  label: string;
  value: string;
  what: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-1" data-copy={id}>
      <p className="k-label" id={id}>
        {label}
      </p>
      <span className="flex flex-wrap items-center gap-2">
        <code className="font-mono wrap-break-word" data-copy-value="">
          {breakAfterSlashes(value)}
        </code>
        <button
          type="button"
          className="k-btn k-btn-alt"
          onClick={() => void navigator.clipboard?.writeText(value).then(() => setCopied(true))}
        >
          Copy<span className="sr-only"> {what}</span>
        </button>
        <span role="status" className="sr-only">
          {copied ? `Copied ${what}.` : ""}
        </span>
      </span>
    </div>
  );
}

export type { PreviewData };

/**
 * The preview of a change: its lines, the confirmation an untied connection needs, Cancel and Save. In the panel
 * beside the list it sits under the control that asked for it: `action` sends Save to the page's own address (the
 * panel is drawn outside the page), and Cancel just closes it, as no secret is held for a switch or a removal.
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
  const nothing = preview.lines.length === 0 && !preview.secret;
  const shown = useBroughtIntoView<HTMLDivElement>();
  return (
    <div
      ref={shown}
      tabIndex={-1}
      role="status"
      // In the panel, its buttons are kept clear of the panel's own buttons at its foot when it is brought into view.
      className={onCancel ? "k-card mx-3 mb-3 scroll-mb-28" : "k-card max-w-4xl"}
      data-sso-preview=""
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
              {preview.secret && (
                <li>The client secret you entered, ending {preview.secret}, is saved with it.</li>
              )}
            </ul>
            {preview.secret && (
              <p className="k-cs mt-2">
                The client secret is recorded as entered, never shown, and can't be undone.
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
          <Form
            method="post"
            action={action}
            preventScrollReset
            className="flex flex-wrap items-center gap-3"
          >
            <input type="hidden" name="intent" value="apply" />
            <input type="hidden" name="after" value={preview.after} />
            <input type="hidden" name="since" value={preview.since} />
            <input type="hidden" name="connectionId" value={preview.connectionId} />
            {preview.confirm.length > 0 && (
              <label className="flex min-h-11 basis-full items-start gap-3" data-sso-confirm="">
                <input type="checkbox" name="confirmAny" value="yes" required className="k-check mt-0.5" />
                <span>
                  <strong className="font-semibold">{preview.confirm.join(", ")}:</strong> {ANY_EMAIL_WARNING}{" "}
                  I confirm this.
                </span>
              </label>
            )}
            <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
              Save
            </button>
          </Form>
        )}
      </div>
    </div>
  );
}

/** When something happened, as people read it: "today at 10:58", "18 November at 09:12". */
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
