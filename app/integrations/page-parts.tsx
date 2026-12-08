import { type ReactNode, useEffect, useRef, useState } from "react";
import { useFetcher } from "react-router";

/**
 * A change asked for in the panel beside a list (a switch, Remove), checked there, beside the control that asked
 * for it. Its form is a fetcher's, so the page's own answer area, above the list, is left alone: the change to check
 * comes back to the panel. `key` names the row and how it stands, so once the change is saved and the row changes,
 * the panel starts afresh. `asked` says which control asked, so the check sits under that one; `close` is Cancel.
 */
export function usePanelChange<T>(key: string): {
  Form: ReturnType<typeof useFetcher>["Form"];
  busy: boolean;
  data: T | undefined;
  asked: string;
  ask: (from: string) => void;
  close: () => void;
} {
  const fetcher = useFetcher({ key });
  const [asked, setAsked] = useState("");
  const [closed, setClosed] = useState<unknown>(null);
  // What the page's own action answers: plain data, as the page itself would receive it.
  const data = fetcher.data !== undefined && fetcher.data !== closed ? (fetcher.data as T) : undefined;
  return {
    Form: fetcher.Form,
    busy: fetcher.state !== "idle",
    data,
    asked,
    ask: setAsked,
    close: () => setClosed(fetcher.data),
  };
}

/** An address that may wrap only after a slash, never in the middle of a word: "localhost:3370/" then "xapi/". */
export function Address({ url }: { url: string }) {
  return (
    <code className="wrap-break-word" data-address="">
      {breakAfterSlashes(url)}
    </code>
  );
}

/**
 * An address's text with a place to wrap after each slash, for inside a `code` of its own (marked `wrap-break-word`,
 * so a word is broken only when it can't fit on a line by itself).
 */
export function breakAfterSlashes(url: string): ReactNode {
  return url.split(/(?<=\/)/).map((p, i) => (
    // The parts of one address never change order, so their place is their key.
    // biome-ignore lint/suspicious/noArrayIndexKey: see above
    <span key={i}>
      {p}
      <wbr />
    </span>
  ));
}

/** A Copy button for a value the person must give to another system, saying when it is copied. */
export function CopyButton({ text, what }: { text: string; what: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        className="k-btn k-btn-alt k-btn-sm"
        onClick={() =>
          void navigator.clipboard
            ?.writeText(text)
            .then(() => setCopied(true))
            .catch(() => setCopied(false))
        }
      >
        Copy<span className="sr-only"> {what}</span>
      </button>
      <span aria-live="polite" className="k-em2">
        {copied ? `Copied ${what}.` : ""}
      </span>
    </span>
  );
}

/**
 * Brings what a person has just asked for into view and gives it focus: the change to check, shown in the page
 * after a switch in the panel beside the list was pressed, so it never appears out of sight.
 */
export function useBroughtIntoView<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: "nearest" });
    ref.current?.focus({ preventScroll: true });
  }, []);
  return ref;
}

/**
 * Parts shared by the Integrations package's pages (decision 47). Each page is named in plain words ("Tell other
 * systems"), with the known technical term kept in a "For your IT team" fold; its trail runs Settings ›
 * Integrations › the page (`integrationsTrail`, app/lib/trail.ts).
 */

/** The fold near the foot of a page with the technical words an IT team looks for. Closed until opened. */
export function ForYourItTeam({ children }: { children: ReactNode }) {
  return (
    <details className="k-itf rounded-xl border border-(--tedge) bg-(--tile)" data-it-team="">
      <summary>For your IT team</summary>
      <div className="k-cs space-y-2 pb-3">{children}</div>
    </details>
  );
}

/**
 * When something happened, in words as the rest of the site writes it: "20 November 2026 at 15:47". `none` is
 * what to say when it hasn't happened.
 */
export function whenInWords(iso: string | Date | null | undefined, none = ""): string {
  if (!iso) return none;
  const d = new Date(iso);
  const day = d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/London",
  });
  const time = d.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/London",
  });
  return `${day} at ${time}`;
}

/**
 * The page's own add or set-up button, inside the page beside the list it adds to (never in the top bar, which is
 * the site's own): a line saying what the list holds, with the button. While the list is empty its empty state
 * offers the button instead.
 */
export function ListAdd({ says, children }: { says: ReactNode; children: ReactNode }) {
  return (
    <div className="k-ladd" data-list-add="">
      <p className="k-cs">{says}</p>
      {children}
    </div>
  );
}

/** What an empty list says: what adding the first one gives the organisation, and the button to add it. */
export function ListEmpty({ says, children }: { says: ReactNode; children?: ReactNode }) {
  return (
    <div className="k-lempty" data-list-empty-add="">
      <p>{says}</p>
      {children}
    </div>
  );
}

/** The steps of a guided set-up, with the current one marked for screen readers too. */
export function SetUpSteps({ names, current }: { names: readonly string[]; current: number }) {
  return (
    <ol className="k-steps" aria-label="Steps" data-setup-steps="">
      {names.map((n, i) => (
        <li key={n} aria-current={i === current ? "step" : undefined}>
          {i + 1}. {n}
        </li>
      ))}
    </ol>
  );
}
