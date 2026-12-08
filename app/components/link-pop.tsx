import { type FormEvent, useEffect, useId, useState } from "react";
import { SAFE_LINK } from "~/config/markup";
import { AskBox, PopupActions } from "./popup";

/** What a link is, as the editors' Link pop-up says it: what was chosen, and the link it is in. */
export type LinkChoice = { words: string; href: string | null };

/** Why an address is not kept as a link, in words; empty when it is fine. */
export function linkProblem(address: string): string {
  const a = address.trim();
  if (!a || a === "https://") return "Type the address the link goes to.";
  if (SAFE_LINK.test(a)) return "";
  if (/^http:\/\//i.test(a))
    return "Links must start https://, so the page they open comes over a secure connection. Change http:// to https://.";
  return "Links must start https:// (or mailto: for an email address). Other kinds of address are not kept.";
}

/**
 * The course text editors' own Link pop-up (docs/features/course-builder.md, "Formatting text"): the address for the
 * chosen words, or, on words already in a link, its address to change, with Remove the link. An address that would
 * not be kept is refused in words where it is typed, never dropped silently. It replaces the browser's own prompt.
 */
export function LinkPop({
  choice,
  onDone,
  onClose,
}: {
  /** What is chosen; null while the pop-up is closed. */
  choice: LinkChoice | null;
  /** The address to use, or null to take the link off. */
  onDone: (href: string | null) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [address, setAddress] = useState("https://");
  const [problem, setProblem] = useState("");
  const href = choice?.href ?? null;
  useEffect(() => {
    if (!choice) return;
    setAddress(choice.href ?? "https://");
    setProblem("");
  }, [choice]);
  const save = (e: FormEvent) => {
    e.preventDefault();
    const said = linkProblem(address);
    setProblem(said);
    if (!said) onDone(address.trim());
  };
  const nothing = choice !== null && !choice.href && !choice.words.trim();
  return (
    <AskBox
      open={choice !== null}
      title={href ? "Change the link" : "Add a link"}
      intro={
        nothing
          ? "Choose the words to make into a link first, then press Link."
          : href
            ? "Change where these words lead, or take the link off. The words stay."
            : `“${(choice?.words ?? "").trim().slice(0, 80)}” will lead to the address you give.`
      }
      onStay={onClose}
    >
      {nothing ? (
        <PopupActions />
      ) : (
        <form onSubmit={save} noValidate data-link-pop="">
          <div className="mb-3">
            <label htmlFor={`${id}-a`} className="k-label mb-1">
              Link address
            </label>
            <input
              id={`${id}-a`}
              className="k-field"
              type="url"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              maxLength={2000}
              value={address}
              aria-invalid={problem ? true : undefined}
              aria-describedby={problem ? `${id}-p` : `${id}-h`}
              onChange={(e) => setAddress(e.target.value)}
            />
            {problem ? (
              <p id={`${id}-p`} className="k-note k-note-bad mt-2" role="alert">
                {problem}
              </p>
            ) : (
              // Far enough below the box that its focus ring never covers the words.
              <p id={`${id}-h`} className="k-hint k-hint-gap">
                Starting https://, or mailto: for an email address.
              </p>
            )}
          </div>
          <PopupActions>
            {href && (
              <button type="button" className="k-btn k-btn-alt" onClick={() => onDone(null)}>
                Remove the link
              </button>
            )}
            <button type="submit" className="k-btn k-btn-pri">
              {href ? "Save the link" : "Add the link"}
            </button>
          </PopupActions>
        </form>
      )}
    </AskBox>
  );
}
