import { type MouseEvent, useEffect, useId, useRef, useState } from "react";
import { useRouteLoaderData } from "react-router";
import { useHelpPanel } from "~/components/help-panel";
import { KIcon } from "~/components/kanati";
import { hintById } from "~/lib/hints";
import { useTerms } from "~/lib/terms";

/**
 * A help hint (docs/features/context-help.md, decision 49): a small help icon beside a tricky part of a page. It is a
 * button named "Help: <the part>"; it opens a short card with two or three sentences and, when there is a guide for
 * that part the person may read, "Read the guide", which opens the guide in full in the Help panel.
 *
 * The card is a non-modal popover: it opens under the icon (or above it near the foot of the window), takes focus
 * so a screen reader reads it, and closes with Escape, the icon again or a click anywhere else (pressed and let go
 * there), with focus back on the icon. The words are the registry's (docs/hints), put into the organisation's own
 * words (Labels). Nothing is drawn when the person has turned help hints off in Account settings, or when the id is
 * not in the registry (`npm run docs:check` fails on that).
 */

type Layout = { hintsOn?: boolean; guideIds?: string[] } | undefined;

const popoverWorks = () =>
  typeof HTMLElement !== "undefined" && Object.hasOwn(HTMLElement.prototype, "popover");

/** Where the card goes: under the icon, kept inside the window, or above the icon when there is no room below. */
function place(card: HTMLElement, button: HTMLElement) {
  const gap = 8;
  const edge = 12;
  const b = button.getBoundingClientRect();
  const width = Math.min(320, window.innerWidth - edge * 2);
  card.style.width = `${width}px`;
  const left = Math.min(Math.max(b.left + b.width / 2 - width / 2, edge), window.innerWidth - width - edge);
  card.style.left = `${left}px`;
  const height = card.offsetHeight;
  const below = b.bottom + gap;
  const top =
    below + height > window.innerHeight - edge && b.top - gap - height >= edge ? b.top - gap - height : below;
  card.style.top = `${Math.max(edge, top)}px`;
}

export function HelpHint({ id }: { id: string }) {
  const hint = hintById(id);
  const layout = useRouteLoaderData("routes/app/layout") as Layout;
  const help = useHelpPanel();
  const { t } = useTerms();
  const [open, setOpen] = useState(false);
  // The card is drawn only once the page's scripts run, so it never shows before it can be closed.
  const [ready, setReady] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLSpanElement>(null);
  // Set while "Read the guide" hands over to the Help panel, which takes focus itself.
  const handingOver = useRef(false);
  const cardId = `hint-${useId().replace(/:/g, "")}`;
  const titleId = `${cardId}-t`;

  useEffect(() => setReady(true), []);

  // The browser opens and closes the card (the icon is its popover's button); the page follows what it did.
  useEffect(() => {
    const el = card.current;
    if (!ready || !el || !popoverWorks()) return;
    const before = (e: Event) => {
      if ((e as ToggleEvent).newState === "open" && button.current) {
        // The card's words are drawn only while it is open, so a closed card adds nothing to the page.
        setOpen(true);
        el.style.visibility = "hidden";
        requestAnimationFrame(() => {
          if (button.current) place(el, button.current);
          el.style.visibility = "";
          el.focus();
        });
      }
    };
    const toggled = (e: Event) => {
      const nowOpen = (e as ToggleEvent).newState === "open";
      setOpen(nowOpen);
      if (nowOpen) return;
      const at = document.activeElement;
      if (!handingOver.current && (!at || at === document.body || el.contains(at))) button.current?.focus();
      handingOver.current = false;
    };
    el.addEventListener("beforetoggle", before);
    el.addEventListener("toggle", toggled);
    return () => {
      el.removeEventListener("beforetoggle", before);
      el.removeEventListener("toggle", toggled);
    };
  }, [ready]);

  // While it is open the card follows the icon as the page scrolls or the window changes size.
  useEffect(() => {
    if (!open) return;
    const follow = () => {
      if (card.current && button.current) place(card.current, button.current);
    };
    window.addEventListener("resize", follow);
    window.addEventListener("scroll", follow, true);
    if (!popoverWorks()) {
      follow();
      card.current?.focus();
    }
    return () => {
      window.removeEventListener("resize", follow);
      window.removeEventListener("scroll", follow, true);
    };
  }, [open]);

  // Without popovers (older browsers) the page closes the card itself on a click elsewhere: pressed and let go
  // outside the card, so pressing outside and moving back onto it before letting go leaves it open (WCAG 2.2
  // 2.5.2), as the browser's own popovers do.
  useEffect(() => {
    if (!open || popoverWorks()) return;
    const outside = (e: PointerEvent) => {
      const at = e.target as Node;
      return !card.current?.contains(at) && !button.current?.contains(at);
    };
    let pressedAway = false;
    const down = (e: PointerEvent) => {
      pressedAway = outside(e);
    };
    const up = (e: PointerEvent) => {
      if (pressedAway && outside(e)) setOpen(false);
      pressedAway = false;
    };
    document.addEventListener("pointerdown", down);
    document.addEventListener("pointerup", up);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("pointerup", up);
    };
  }, [open]);

  if (!hint || layout?.hintsOn === false) return null;

  const part = t(hint.part);
  const close = () => {
    if (popoverWorks()) card.current?.hidePopover();
    else {
      setOpen(false);
      button.current?.focus();
    }
  };
  const guide = hint.guide && help && layout?.guideIds?.includes(hint.guide) ? hint.guide : null;
  const readGuide = (e: MouseEvent<HTMLAnchorElement>) => {
    // A click with a key held, or the middle button, opens the guide's own page as usual.
    if (!guide || !help || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    handingOver.current = true;
    if (popoverWorks()) card.current?.hidePopover();
    else setOpen(false);
    help.open(`hint:${hint.id}`, button.current, guide);
  };

  return (
    <span className="k-hint-at" data-hint={hint.id}>
      <button
        ref={button}
        type="button"
        className="k-hintb"
        aria-label={`Help: ${part}`}
        title={`Help: ${part}`}
        aria-expanded={open}
        aria-controls={ready ? cardId : undefined}
        // The browser's own popover button, where it has one; otherwise the page opens and closes the card.
        {...(ready && popoverWorks() ? { popoverTarget: cardId } : {})}
        onClick={() => {
          if (!popoverWorks()) setOpen((v) => !v);
        }}
      >
        <KIcon name="help" size={16} />
      </button>
      {ready && (
        <span
          ref={card}
          id={cardId}
          role="dialog"
          aria-modal="false"
          aria-labelledby={titleId}
          tabIndex={-1}
          className="k-hintc"
          {...(popoverWorks() ? { popover: "auto" as const } : { hidden: !open })}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              close();
            }
          }}
        >
          {open && (
            <>
              <span id={titleId} className="k-hintt">
                {part}
              </span>
              <span className="k-hintx">{t(hint.text)}</span>
              {guide && (
                <a href={`/guides/${guide}`} onClick={readGuide} className="k-lnk k-hintg">
                  Read the guide
                </a>
              )}
            </>
          )}
        </span>
      )}
    </span>
  );
}
