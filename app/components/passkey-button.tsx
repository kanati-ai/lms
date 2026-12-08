import { useEffect, useRef, useState } from "react";
import { useFetcher } from "react-router";
import { askPasskey, createPasskey, passkeyStopped, passkeysWork } from "~/lib/passkey-client";

/**
 * A button that uses a passkey or security key (app/server/passkeys.server.ts). It asks the page's action for the
 * options (`{intent: <options>}` answering `{passkeyOptions}`), lets the browser ask the key, then sends the answer
 * (`{intent: <answer>, credential}`); the action redirects when it is right, or answers `{passkeyMessage}`.
 * Shown only in browsers that can use passkeys.
 */
export function PasskeyButton({
  action,
  label,
  optionsIntent = "passkey-options",
  answerIntent = "passkey",
  make = false,
  extra = {},
  className = "k-btn w-full",
}: {
  action: string;
  label: string;
  optionsIntent?: string;
  answerIntent?: string;
  /** Adding a new key rather than using one. */
  make?: boolean;
  /** Other fields sent with the answer, such as the page to go back to or the key's name. */
  extra?: Record<string, string>;
  className?: string;
}) {
  const fetcher = useFetcher<{ passkeyOptions?: unknown; passkeyMessage?: string; passkeyDone?: string }>();
  const [works, setWorks] = useState(false);
  const [stopped, setStopped] = useState("");
  const asked = useRef<unknown>(null);
  useEffect(() => setWorks(passkeysWork()), []);
  const options = fetcher.data?.passkeyOptions;
  useEffect(() => {
    if (!options || asked.current === options) return;
    asked.current = options;
    (async () => {
      try {
        const credential = make
          ? await createPasskey(options as Parameters<typeof createPasskey>[0])
          : await askPasskey(options as Parameters<typeof askPasskey>[0]);
        fetcher.submit({ intent: answerIntent, credential, ...extra }, { method: "post", action });
      } catch (e) {
        setStopped(passkeyStopped(e));
      }
    })();
  }, [options, make, answerIntent, extra, action, fetcher]);
  if (!works) return null;
  const problem = stopped || (fetcher.state === "idle" ? fetcher.data?.passkeyMessage : "") || "";
  const done = !problem && fetcher.state === "idle" ? (fetcher.data?.passkeyDone ?? "") : "";
  return (
    <div className="space-y-2">
      <button
        type="button"
        className={className}
        disabled={fetcher.state !== "idle"}
        onClick={() => {
          setStopped("");
          asked.current = null;
          fetcher.submit({ intent: optionsIntent }, { method: "post", action });
        }}
      >
        {label}
      </button>
      {/* A live region of its own rather than a status, so a page's own status messages stay the only ones. */}
      <p aria-live="polite" className={problem ? "k-err" : done ? "k-acc-saved" : "sr-only"}>
        {problem || done}
      </p>
    </div>
  );
}
