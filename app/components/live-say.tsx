import { useEffect, useState } from "react";

/**
 * Says the result of what was just done to screen readers without moving focus (WCAG 2.2 4.1.3, status messages).
 * The two areas are always on the page, empty, and the words are written into one a moment after the result
 * arrives: some screen readers say nothing when an area appears with its words already in it. A refusal or
 * mistake goes in the urgent area. The note on screen shows the same words.
 */
export function LiveSay({
  message,
  urgent = false,
  token,
}: {
  message: string | null | undefined;
  urgent?: boolean;
  /** Changes with each result, so the same words said twice are said again. */
  token?: unknown;
}) {
  const [said, setSaid] = useState("");
  // biome-ignore lint/correctness/useExhaustiveDependencies: token marks a new result with the same words
  useEffect(() => {
    setSaid("");
    if (!message) return;
    const t = setTimeout(() => setSaid(message), 150);
    return () => clearTimeout(t);
  }, [message, token]);
  return (
    <>
      <div role="status" aria-live="polite" className="sr-only" data-live-say="polite">
        {urgent ? "" : said}
      </div>
      <div role="alert" aria-live="assertive" className="sr-only" data-live-say="urgent">
        {urgent ? said : ""}
      </div>
    </>
  );
}
