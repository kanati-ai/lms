import { type ReactNode, useEffect, useState } from "react";
import { AskBox, PopupActions } from "~/components/popup";
import { useScreenTour } from "~/components/screen-tour";
import { kindLabel, moduleHeading } from "~/config/course-model";
import { PAGE_TOUR } from "~/config/role-tours";
import { ContentStage } from "./content";
import { findItem, useBuilder } from "./context";
import { stageOfItem } from "./describe";
import { Pop } from "./design-home";
import { GoneComment } from "./gone-comment";
import { BIcon } from "./icons";
import { ItemLocked } from "./locked";
import { InItemPop, PopGoContext, PopLiveContext } from "./pop-context";
import { PopItems } from "./pop-items";
import { TestStage } from "./test";
import { unsavedWork } from "./unsaved";

/**
 * An item open for editing over the Design screen (decision 0074; docs/features/course-builder.md, section 20). A
 * click on an item's card opens it here, in a pop-up with the item's own toolbar, its editor and, beside it, the
 * item's settings (and, for a page, the library). A page is drawn side by side with a live preview of the learner's
 * page, its panel on call from the right edge (decision 0092), unless Live preview is switched off. Full screen fills the window. Previous item and Next item go
 * through the course in order without closing it; Done, Escape or Close go back to the Design screen with the
 * item's module selected. The editors are the ones the separate Content and Test screens had; their old addresses
 * open them here.
 */

/** Where this browser keeps whether the live preview is shown. */
const LIVE_KEY = "kanati-pop-live";

export function ItemPop() {
  const b = useBuilder();
  const [full, setFull] = useState(false);
  const pageTour = useScreenTour(PAGE_TOUR);
  // The live preview beside the editor (decision 0092): on unless this browser was last told otherwise.
  const [live, setLive] = useState(true);
  useEffect(() => {
    try {
      if (window.localStorage.getItem(LIVE_KEY) === "off") setLive(false);
    } catch {
      // Storage may be out of reach (a private window): the preview stays on.
    }
  }, []);
  const chooseLive = (on: boolean) => {
    setLive(on);
    try {
      window.localStorage.setItem(LIVE_KEY, on ? "on" : "off");
    } catch {
      // As above: the choice lasts while the page is open.
    }
  };
  // Moving to another item with a question still being written asks first, naming what would be lost.
  const [leaving, setLeaving] = useState<{ to: string; words: string } | null>(null);
  // Another item, in the same pop-up: no menu of the last one's toolbar is left open over it.
  useEffect(() => {
    if (!b.itemId) return;
    for (const d of document.querySelectorAll<HTMLDetailsElement>('dialog[data-pop="item"] details[open]'))
      d.open = false;
  }, [b.itemId]);
  const at = findItem(b.doc, b.itemId);
  if (!at) return null;
  const { item, m } = at;
  const all = b.doc.modules.flatMap((x) => x.items);
  const index = all.findIndex((x) => x.id === item.id);
  const prev = all[index - 1];
  const next = all[index + 1];
  const module = b.doc.modules[m];
  // A page is drawn side by side with its live preview; other kinds of item keep the layout they had.
  const sideBySide = live && item.kind === "page";
  const goNow = (id: string) => {
    const it = all.find((x) => x.id === id);
    if (it) b.go({ stage: stageOfItem(it), item: it.id });
  };
  const goTo = (id: string) => {
    const words = unsavedWork();
    if (words) setLeaving({ to: id, words });
    else goNow(id);
  };
  const footer: ReactNode = (
    <span className="b-popnav">
      <button
        type="button"
        className="k-btn k-btn-alt"
        id="pop-prev"
        disabled={!prev}
        onClick={() => prev && goTo(prev.id)}
      >
        <BIcon name="left" size={16} />
        Previous item
      </button>
      <button
        type="button"
        className="k-btn k-btn-alt"
        id="pop-next"
        disabled={!next}
        onClick={() => next && goTo(next.id)}
      >
        Next item
        <BIcon name="right" size={16} />
      </button>
    </span>
  );
  return (
    <Pop
      id="item"
      title={item.title || kindLabel(item.kind)}
      sub={moduleHeading(m + 1, module?.title ?? "")}
      wide={1400}
      full={full}
      footer={footer}
      onClosed={() => b.go({ stage: "outline", part: module?.id ?? null })}
      // Back to the item that was open, on its module's card (spec, section 20), whichever item it was opened from.
      focusAfter={() => document.querySelector(`[data-item="${CSS.escape(item.id)}"] button.b-itt`)}
      tools={
        <>
          {/* With the live preview, the module's items fold into this menu, and the room goes to the page. */}
          {sideBySide && (
            <details className="b-menuwrap b-popitemsmenu" data-k-pop data-pop-items-menu="">
              <summary className="k-btn k-btn-alt" id="pop-items">
                Items in this module
                <BIcon name="down" size={16} />
              </summary>
              <div className="b-menu">
                <PopItems />
              </div>
            </details>
          )}
          {item.kind === "page" && (
            <button
              type="button"
              className="k-btn k-btn-alt b-poplive"
              id="pop-live"
              aria-pressed={live}
              onClick={() => chooseLive(!live)}
            >
              Live preview
            </button>
          )}
          {item.kind === "page" && (
            <button
              type="button"
              className="k-btn k-btn-alt"
              id="pop-tour"
              onClick={(e) => pageTour.start(e.currentTarget)}
            >
              Tour
            </button>
          )}
          <button type="button" className="k-btn k-btn-alt" id="pop-full" onClick={() => setFull((f) => !f)}>
            {full ? "Exit full screen" : "Full screen"}
          </button>
        </>
      }
    >
      {pageTour.node}
      <InItemPop.Provider value={true}>
        <PopGoContext.Provider value={goTo}>
          <PopLiveContext.Provider value={sideBySide}>
            <div className="b-ipop" data-item-pop={item.id} data-live={sideBySide ? "" : undefined}>
              <ItemLocked />
              <GoneComment />
              {stageOfItem(item) === "test" ? <TestStage /> : <ContentStage />}
            </div>
          </PopLiveContext.Provider>
        </PopGoContext.Provider>
      </InItemPop.Provider>
      <AskBox
        open={leaving !== null}
        title="Leave without saving the question?"
        intro={
          leaving ? (
            <p data-leave-says="">
              {leaving.words}. Opening another item discards the question. Save the question first to keep it.
            </p>
          ) : null
        }
        onStay={() => setLeaving(null)}
      >
        <PopupActions>
          <button
            type="button"
            className="k-btn k-btn-bad"
            data-leave-anyway=""
            onClick={() => {
              const to = leaving?.to;
              setLeaving(null);
              if (to) goNow(to);
            }}
          >
            Leave without saving
          </button>
        </PopupActions>
      </AskBox>
    </Pop>
  );
}
