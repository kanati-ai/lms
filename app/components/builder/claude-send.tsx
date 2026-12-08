import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { CLAUDE_SENT } from "~/components/claude-receives";
import { CLAUDE_OPENS_KEY, type ClaudeOpens, claudeChatLink, isClaudeOpens } from "~/config/claude-send";
import { BIcon, type BIconName } from "./icons";

/**
 * Send to Claude (decision 0076): where you use Claude, asked once and remembered in this browser; opening a new
 * Claude chat with your request typed in; and "How Kanati works with Claude", a pop-up with a picture of the
 * four steps. Claude works in your own chat: the site opens it for you and sees only the work that comes back.
 */

/** Where you use Claude, remembered in this browser (a device has the app or it does not). Null until chosen. */
export function useClaudeOpens(): [ClaudeOpens | null, (o: ClaudeOpens | null) => void] {
  const [opens, setOpens] = useState<ClaudeOpens | null>(null);
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(CLAUDE_OPENS_KEY);
      if (isClaudeOpens(saved)) setOpens(saved);
    } catch {
      // Storage may be out of reach (a private window): you are then asked again on each visit.
    }
  }, []);
  const save = (o: ClaudeOpens | null) => {
    setOpens(o);
    try {
      if (o) window.localStorage.setItem(CLAUDE_OPENS_KEY, o);
      else window.localStorage.removeItem(CLAUDE_OPENS_KEY);
    } catch {
      // As above.
    }
  };
  return [opens, save];
}

/**
 * Opens a new Claude chat with the words typed in: a new tab for Claude in a browser; for the Claude app, the
 * address the app answers to, which leaves this page where it is.
 */
export function openClaudeChat(opens: ClaudeOpens, text: string) {
  const url = claudeChatLink(opens, text);
  if (opens === "browser") window.open(url, "_blank", "noopener,noreferrer");
  else window.open(url, "_self");
}

/** A native dialog, opened as it arrives: the page behind is out of reach until it closes. */
function useShown() {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return ref;
}

const PLACES: { opens: ClaudeOpens; icon: BIconName; title: string; text: string }[] = [
  {
    opens: "app",
    icon: "desktop",
    title: "The Claude app",
    text: "Opens a new chat in the Claude app. When the app asks whether to add the request, choose Yes.",
  },
  {
    opens: "browser",
    icon: "link",
    title: "My web browser",
    text: "Opens Claude in a new browser tab containing the request.",
  },
];

/** Where do you use Claude? Asked the first time you send, and when you change it. */
export function WhereDialog({
  current,
  onChoose,
  onClose,
}: {
  current: ClaudeOpens | null;
  onChoose: (opens: ClaudeOpens) => void;
  onClose: () => void;
}) {
  const ref = useShown();
  return (
    <dialog
      ref={ref}
      className="b-sheet b-ask"
      aria-labelledby="where-h"
      aria-describedby="where-d"
      data-where-dialog=""
      onClose={onClose}
    >
      <div className="b-sheeth">
        <span className="b-mark">
          <BIcon name="spark" size={16} />
        </span>
        <h2 id="where-h">Where do you use Claude?</h2>
        <button type="button" className="b-rnd" aria-label="Close" onClick={() => ref.current?.close()}>
          <BIcon name="x" size={16} />
        </button>
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: buttons that say which is pressed read better than a fieldset here. */}
      <div className="b-choices" role="group" aria-labelledby="where-h">
        {PLACES.map((p) => (
          <button
            key={p.opens}
            type="button"
            className="b-choice"
            aria-pressed={current === p.opens}
            data-opens={p.opens}
            onClick={() => {
              // Chosen while the press still counts as yours, so the browser lets Claude open.
              onChoose(p.opens);
              ref.current?.close();
            }}
          >
            <BIcon name={p.icon} size={20} />
            <span>
              <b>{p.title}</b>
              <span>{p.text}</span>
            </span>
          </button>
        ))}
      </div>
      <p className="b-hint" id="where-d">
        Saved on this computer. Change it at any time under “Send to Claude”.
      </p>
    </dialog>
  );
}

/** "How Kanati works with Claude": the link at the top of Claude's panel, and the pop-up it opens. */
export function HowItWorks() {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={opener}
        type="button"
        className="b-howlink"
        aria-haspopup="dialog"
        data-how-open=""
        onClick={() => setOpen(true)}
      >
        <BIcon name="info" size={16} />
        How Kanati works with Claude
      </button>
      {open && (
        <HowDialog
          onClose={() => {
            setOpen(false);
            opener.current?.focus();
          }}
        />
      )}
    </>
  );
}

const STEPS: { n: number; side: "kanati" | "claude"; icon: BIconName; title: string; text: string }[] = [
  {
    n: 1,
    side: "kanati",
    icon: "list",
    title: "Collect what you need",
    text: "Select “Add for Claude” on a page, picture, test or check. The request is listed under “For Claude”.",
  },
  {
    n: 2,
    side: "claude",
    icon: "spark",
    title: "Work with Claude in your own chat",
    text: "“Send to Claude” opens a new chat containing your request. Press send, answer Claude's questions and ask for changes.",
  },
  {
    n: 3,
    side: "claude",
    icon: "next",
    title: "Claude sends the work back",
    text: "Claude returns each piece as a draft. Claude's final message says when the drafts are ready.",
  },
  {
    n: 4,
    side: "kanati",
    icon: "tick",
    title: "Keep what you want",
    text: "Drafts are listed under “Back from Claude”. Keep or discard each draft. Nothing is added to the course until you select “Keep”.",
  },
];

function HowDialog({ onClose }: { onClose: () => void }) {
  const ref = useShown();
  return (
    <dialog
      ref={ref}
      className="b-sheet b-ask b-howd"
      aria-labelledby="how-h"
      data-how-dialog=""
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) ref.current?.close();
      }}
      onKeyDown={() => undefined}
    >
      <div className="b-sheeth">
        <span className="b-mark">
          <BIcon name="spark" size={16} />
        </span>
        <h2 id="how-h">How Kanati works with Claude</h2>
        <button type="button" className="b-rnd" aria-label="Close" onClick={() => ref.current?.close()}>
          <BIcon name="x" size={16} />
        </button>
      </div>
      <div className="b-how" data-how-diagram="">
        <span className="b-howcol k" aria-hidden="true">
          <i>K</i>Kanati
        </span>
        <span className="b-howcol c" aria-hidden="true">
          <i>
            <BIcon name="spark" size={16} />
          </i>
          Your Claude
        </span>
        <ol>
          {STEPS.map((s) => (
            <li key={s.n} className={`b-hstep ${s.side} s${s.n}`} data-how-step={s.n}>
              <span className="b-hbig" aria-hidden="true">
                <BIcon name={s.icon} size={20} />
              </span>
              <span>
                <b>
                  {s.n} · {s.title}
                </b>
                <span className="sr-only">{s.side === "kanati" ? " (in Kanati)" : " (in your Claude)"}</span>
                <span className="b-d">{s.text}</span>
              </span>
            </li>
          ))}
        </ol>
        <span className="b-harrow r" aria-hidden="true">
          <b>Send to Claude</b>
          <i />
          your request goes across
        </span>
        <span className="b-harrow l" aria-hidden="true">
          <b>Drafts come back</b>
          <i />
          as each one is ready
        </span>
      </div>
      <div className="b-card b-howlock" data-how-private="">
        <BIcon name="lock" size={16} />
        <span>
          <b>Your conversation never reaches Kanati</b>
          <p>
            The conversation stays in Claude. Kanati receives only the drafts Claude sends back, checks each
            draft, and changes the course only when you select “Keep”.
          </p>
          <Link className="b-lnk" to={CLAUDE_SENT} onClick={() => ref.current?.close()}>
            What Kanati receives from your Claude
          </Link>
        </span>
      </div>
      <div className="b-sheetf">
        <span className="b-hint" />
        <button type="button" className="k-btn k-btn-alt" onClick={() => ref.current?.close()}>
          Close
        </button>
      </div>
    </dialog>
  );
}
