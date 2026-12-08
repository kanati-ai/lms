import { type ReactNode, useEffect, useMemo, useState } from "react";
import { changedItems } from "~/config/course-compare";
import { type Item, kindLabel, moduleHeading, newModule } from "~/config/course-model";
import { itemProgress, minutesOf, outcomesOf } from "~/config/course-stages";
import { courseTime, moduleTime, timeOrTarget } from "~/config/course-view";
import { useBuilder } from "./context";
import { stageOfItem } from "./describe";
import { useBuilderFrame, Work } from "./frame";
import { BIcon } from "./icons";
import { LivePreview } from "./live-preview";
import { Library } from "./media";
import { type PopSide, PopSideContext, useInItemPop, usePopLive } from "./pop-context";
import { PopItems } from "./pop-items";
import { Toolbar, type ToolGroup } from "./toolbar";

/**
 * A stage of the builder in its workspace (docs/features/course-builder.md, section 16; decision 0068): the toolbar
 * with the stage's tools, the left panel, the work and the right panel. On Outline, Content and Test the left panel
 * is the one list of the course's parts, with their minutes and where each outcome is taught, and the library
 * (sources and media) a tab beside it; on the other stages it is the library.
 */

const PARTS_STAGES = new Set(["outline", "content", "test"]);

/** The block chosen in a page's editor, for its live preview to mark and to change. */
export type LiveBlocks = { selected: string | null; onSelect: (blockId: string) => void };
/** Where this browser keeps whether the panel beside the live preview is pinned open. */
const PIN_KEY = "kanati-pop-pin";
const CALL_ICON = { item: "settings", library: "book", coach: "bulb", claude: "spark" } as const;

/** A tool that takes the person to a part of the stage's page: brought into view, with focus on its first control. */
export function jumpTo(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ block: "start" });
  el.querySelector<HTMLElement>(
    "button:not(:disabled), input:not(:disabled), select, textarea, a[href]",
  )?.focus({
    preventScroll: true,
  });
}
/**
 * The same, once the place is drawn: after a move to another stage it is drawn a moment later. Fix on a check put
 * right on Publish (who can see the course) leaves focus there, never on the page as a whole.
 */
export function jumpWhenShown(id: string, tries = 60) {
  if (typeof document === "undefined") return;
  if (document.getElementById(id)) {
    jumpTo(id);
    return;
  }
  if (tries > 0) window.requestAnimationFrame(() => jumpWhenShown(id, tries - 1));
}
/** Where on Publish a check is put right: who can see the course. */
export const PUBLISH_FIX_PLACE = "publish-who";
const STATE_WORDS = { done: "written", wip: "part-written", todo: "nothing in it yet" } as const;

/**
 * An item's workspace inside its pop-up over the Design screen (decision 0074): the item's own toolbar across the
 * top, its editor, and beside it the item's settings, with the library a tab beside them where things can be added
 * to the page.
 */
function PopWork({
  children,
  panel,
  tools,
  view,
  board,
  library,
  live,
}: {
  children: ReactNode;
  panel: ReactNode;
  tools: ToolGroup[];
  view: boolean;
  board: boolean;
  library?: { onAdd: Parameters<typeof Library>[0]["onAdd"]; pageOpen: boolean; openId: string | null };
  live?: LiveBlocks;
}) {
  const b = useBuilder();
  const frame = useBuilderFrame();
  // Side by side with the live preview (decision 0092): the panel is on call from the right edge, or pinned open.
  const sideBySide = usePopLive() && Boolean(live);
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  useEffect(() => {
    try {
      if (window.localStorage.getItem(PIN_KEY) === "on") setPinned(true);
    } catch {
      // Storage may be out of reach (a private window): the panel stays on call.
    }
  }, []);
  const pin = (on: boolean) => {
    setPinned(on);
    // Unpinned, the panel stays open where it was until it is closed: it does not vanish under the pointer.
    if (!on) setOpen(true);
    try {
      window.localStorage.setItem(PIN_KEY, on ? "on" : "off");
    } catch {
      // As above: the choice lasts while the page is open.
    }
  };
  // Beside the item: its settings, the library (for a page), the coach and Claude, as tabs (decision 0076). The way
  // you chose to build decides which opens first.
  const [side, setSide] = useState<PopSide>(
    b.way === "claude" && b.claude.state ? "claude" : b.way === "coach" && frame?.coach ? "coach" : "item",
  );
  const sides: { key: PopSide; label: string }[] = [
    { key: "item", label: "This item" },
    ...(library?.pageOpen === true ? [{ key: "library" as const, label: "Library" }] : []),
    ...(frame?.coach ? [{ key: "coach" as const, label: "Coach" }] : []),
    ...(b.claude.state ? [{ key: "claude" as const, label: "Claude" }] : []),
  ];
  const tabs = sides.length > 1;
  return (
    <>
      <Toolbar
        history={frame?.history ?? null}
        groups={tools}
        view={view ? { value: b.view, onChange: b.setView } : null}
        help={null}
      />
      <div
        className="b-ipbody"
        data-side-by-side={sideBySide ? "" : undefined}
        data-panel={sideBySide ? (pinned ? "pinned" : open ? "open" : "closed") : undefined}
      >
        {!sideBySide && <PopItems />}
        <div className={board ? "b-ippane b-stage" : "b-ippane"} id="item-pane" tabIndex={-1}>
          {board ? children : <div className="b-wcol b-canvas">{children}</div>}
        </div>
        {sideBySide && live && <LivePreview selected={live.selected} onSelect={live.onSelect} />}
        {sideBySide && (
          // biome-ignore lint/a11y/useSemanticElements: buttons that say which is pressed read better than a fieldset here.
          <div className="b-ipcall" role="group" aria-label="Open beside the page" data-panel-rail="">
            {sides.map((s) => (
              <button
                key={s.key}
                type="button"
                id={`pop-call-${s.key}`}
                aria-pressed={(open || pinned) && side === s.key}
                aria-controls="pop-side"
                onClick={() => {
                  // The one already open closes; another opens in its place.
                  if (!pinned && open && side === s.key) setOpen(false);
                  else {
                    setSide(s.key);
                    setOpen(true);
                    if (s.key !== "library") frame?.onWay(s.key === "item" ? "self" : s.key);
                  }
                }}
              >
                <BIcon name={CALL_ICON[s.key]} size={20} />
                <span>{s.label}</span>
              </button>
            ))}
          </div>
        )}
        {/* Closed, the panel is hidden by the style sheet at the widths that have the preview: on a narrower window
            the pop-up is laid out as it was, panel and tabs in view. */}
        <div className="b-ipside" id="pop-side">
          {sideBySide && (
            <div className="b-ipsideh">
              <b>{sides.find((s) => s.key === side)?.label ?? "This item"}</b>
              <button
                type="button"
                className="k-btn k-btn-alt k-btn-sm"
                id="pop-pin"
                aria-pressed={pinned}
                onClick={() => pin(!pinned)}
              >
                Pin
              </button>
              {!pinned && (
                <button
                  type="button"
                  className="b-rnd"
                  id="pop-side-close"
                  aria-label="Close the panel"
                  onClick={() => {
                    setOpen(false);
                    document.getElementById(`pop-call-${side}`)?.focus();
                  }}
                >
                  <BIcon name="x" size={16} />
                </button>
              )}
            </div>
          )}
          {tabs && (
            // biome-ignore lint/a11y/useSemanticElements: buttons that say which is pressed read better than a fieldset here.
            <div className="b-ltabs" role="group" aria-label="Show beside the item">
              {sides.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  id={`pop-side-${s.key}`}
                  aria-pressed={side === s.key}
                  onClick={() => {
                    setSide(s.key);
                    // The tab chosen is remembered as the way you build this course: the next item opens on it.
                    if (s.key !== "library") frame?.onWay(s.key === "item" ? "self" : s.key);
                  }}
                >
                  {s.label}
                </button>
              ))}
            </div>
          )}
          {side === "library" && library?.pageOpen ? (
            <aside aria-label="Library">
              <Library onAdd={library.onAdd} pageOpen={library.pageOpen} openId={library.openId} />
            </aside>
          ) : side === "coach" && frame?.coach ? (
            // The coach on the item: what it says about it (a page step by step).
            frame.coach.panel
          ) : (
            <PopSideContext.Provider value={side === "claude" && b.claude.state ? "claude" : "item"}>
              {panel}
            </PopSideContext.Provider>
          )}
        </div>
      </div>
    </>
  );
}

export function StageWork({
  children,
  panel,
  tools = [],
  view = false,
  board = false,
  library,
  live,
}: {
  /** In an item's pop-up, the block chosen in a page's editor: with it the page is drawn beside its live preview. */
  live?: LiveBlocks;
  children: ReactNode;
  panel: ReactNode;
  tools?: ToolGroup[];
  /** Whether the middle shows a page as learners will see it, so View as applies. */
  view?: boolean;
  board?: boolean;
  /** In the library: whether a file can be added to the page open, and how. */
  library?: { onAdd: Parameters<typeof Library>[0]["onAdd"]; pageOpen: boolean; openId: string | null };
}) {
  const b = useBuilder();
  const inPop = useInItemPop();
  const parts = PARTS_STAGES.has(b.stage);
  const showing = parts ? b.leftTab : "library";
  if (inPop)
    return (
      <PopWork tools={tools} view={view} board={board} panel={panel} library={library} live={live}>
        {children}
      </PopWork>
    );
  return (
    <Work
      railAside
      railLabel={showing === "parts" ? "Course modules" : "Library"}
      tools={tools}
      view={view ? { value: b.view, onChange: b.setView } : null}
      board={board}
      panel={panel}
      rail={
        <>
          {parts && (
            // biome-ignore lint/a11y/useSemanticElements: buttons that say which is pressed read better than a fieldset here.
            <div className="b-ltabs" role="group" aria-label="Show in this panel" data-keep-sheet="">
              <button
                type="button"
                id="left-parts"
                aria-pressed={showing === "parts"}
                onClick={() => b.setLeftTab("parts")}
              >
                Modules
              </button>
              <button
                type="button"
                id="left-library"
                aria-pressed={showing === "library"}
                onClick={() => b.setLeftTab("library")}
              >
                Library
              </button>
            </div>
          )}
          {showing === "parts" ? (
            <PartsList />
          ) : (
            <Library
              onAdd={library?.onAdd ?? (() => undefined)}
              pageOpen={library?.pageOpen ?? false}
              openId={library?.openId ?? null}
            />
          )}
        </>
      }
    >
      {children}
    </Work>
  );
}

/**
 * The parts of the course, one list on Outline, Content and Test: each part with its minutes, each item in it with
 * its own, marks for what needs putting right, what Claude has sent and (while comparing) what changed, and the way
 * to open any item where it is worked on. Choosing an outcome shows where it is taught.
 */
function PartsList() {
  const b = useBuilder();
  const { doc, checks, comparing, changes } = b;
  const [outcome, setOutcome] = useState<number | null>(null);
  const drafts = b.claude.state?.drafts ?? [];
  const changed = useMemo(() => (comparing ? changedItems(changes) : new Map()), [comparing, changes]);
  const all = doc.modules.flatMap((m) => m.items);
  const openId = b.stage === "content" || b.stage === "test" ? b.itemId : null;
  // Content and Test open their first item when none is chosen: the list marks that one.
  const current =
    openId ??
    (b.stage === "content" || b.stage === "test"
      ? all.find((it) => stageOfItem(it) === b.stage)?.id
      : null) ??
    null;
  const outcomes = outcomesOf(doc);
  const covering = (index: number) =>
    new Set(all.filter((it) => it.covers?.includes(index)).map((it) => it.id));
  const lit = comparing ? new Set(changed.keys()) : outcome !== null ? covering(outcome) : null;
  // The course's one time, as learners are told it (decision 0083), with a bar against the target length.
  const target = doc.details.durationMinutes;
  const minutes = courseTime(doc) ?? 0;
  const altered = [...changed.values()].filter((v) => v === "changed").length;
  const added = [...changed.values()].filter((v) => v === "new").length;
  const open = (it: Item) => b.go({ stage: stageOfItem(it), item: it.id });
  const addPart = () => {
    const m = newModule();
    b.update((d) => ({ ...d, modules: [...d.modules, m] }));
    b.go({ stage: "outline", part: m.id, item: null });
    b.setNotice("Module added.");
  };

  if (doc.modules.length === 0)
    return (
      <div className="b-lempty" data-parts-empty="">
        <b>No modules yet</b>
        <span>A module groups lessons and checks on one topic.</span>
        {b.editable && (
          <button type="button" className="k-btn k-btn-alt k-btn-sm" onClick={addPart}>
            <BIcon name="plus" size={16} />
            Add a module
          </button>
        )}
      </div>
    );

  return (
    <div className="b-parts" data-parts="">
      <div className="b-ptime">
        <div className="b-rh">
          {comparing ? "Since the live version" : "Course time"}
          <span data-map-summary="">
            {comparing
              ? `${changes.length} ${changes.length === 1 ? "change" : "changes"}: ${altered} changed, ${added} new`
              : timeOrTarget(doc)}
          </span>
        </div>
        {!comparing && target ? (
          <div className="b-bar" aria-hidden="true">
            <i style={{ width: `${Math.min(100, Math.round((minutes / target) * 100))}%` }} />
          </div>
        ) : null}
      </div>
      <nav aria-label="Modules of the course">
        {doc.modules.map((m, mi) => (
          <div key={m.id} className="b-ppart">
            <div className="b-ptt">
              <span className="b-t">{moduleHeading(mi + 1, m.title)}</span>
              <span className="b-pm">{moduleTime(doc, m)} min</span>
            </div>
            {m.items.length === 0 && <p className="b-lnote">No items in this module.</p>}
            {m.items.map((it) => {
              const state = itemProgress(it, checks);
              const fix =
                !comparing && checks.some((c) => !c.ok && c.level === "problem" && c.fix.item === it.id);
              const fromClaude = !comparing && drafts.some((d) => "itemId" in d && d.itemId === it.id);
              const change = changed.get(it.id);
              const words = [
                STATE_WORDS[state],
                fix ? "needs fixing" : "",
                fromClaude ? "a draft from Claude waiting" : "",
                change === "new"
                  ? "new in the draft"
                  : change === "changed"
                    ? "changed since the live version"
                    : "",
                lit?.has(it.id) ? (comparing ? "" : `teaches outcome ${(outcome ?? 0) + 1}`) : "",
              ].filter(Boolean);
              const m2 = minutesOf([it]);
              return (
                <button
                  key={it.id}
                  type="button"
                  className={`b-pi${lit?.has(it.id) ? " lit" : ""}`}
                  aria-current={it.id === current ? "page" : undefined}
                  data-part-item={it.id}
                  onClick={() => open(it)}
                >
                  <BIcon name={it.kind} size={16} />
                  <span className="b-t">{it.title || kindLabel(it.kind)}</span>
                  {/* Its whole name in words: its kind, how far it has got and its marks. */}
                  <span className="sr-only">{`, ${[kindLabel(it.kind), ...words].join(", ")}`}</span>
                  {fix && (
                    <span className="b-pmark" aria-hidden="true" title="Needs fixing">
                      <BIcon name="warn" size={16} />
                    </span>
                  )}
                  {fromClaude && (
                    <span className="b-pmark" aria-hidden="true" title="A draft from Claude waiting">
                      <BIcon name="spark" size={16} />
                    </span>
                  )}
                  {change && (
                    <span className="b-tag" aria-hidden="true">
                      {change === "new" ? "New" : "Changed"}
                    </span>
                  )}
                  <span className="b-pm" aria-hidden="true">
                    {m2.unknown ? "" : `${m2.minutes}m`}
                  </span>
                </button>
              );
            })}
          </div>
        ))}
      </nav>
      {outcomes.length > 0 && !comparing && (
        <div className="b-pouts">
          <div className="b-rh">Where is it taught?</div>
          <div className="b-pocs">
            {/* biome-ignore lint/a11y/useSemanticElements: buttons that say which is pressed read better than a fieldset here. */}
            <div role="group" aria-label="Show where an outcome is taught">
              {outcomes.map((o) => (
                <button
                  key={o.index}
                  type="button"
                  aria-pressed={outcome === o.index}
                  title={o.text}
                  aria-label={`Outcome ${o.index + 1}: ${o.text}`}
                  onClick={() => setOutcome(outcome === o.index ? null : o.index)}
                >
                  {o.index + 1}
                </button>
              ))}
            </div>
            <span className="b-lnote">
              {outcome === null
                ? "Pick an outcome"
                : `${covering(outcome).size} ${covering(outcome).size === 1 ? "item teaches" : "items teach"} it`}
            </span>
          </div>
          {outcome !== null && (
            <p className="sr-only" role="status">
              {covering(outcome).size} {covering(outcome).size === 1 ? "item teaches" : "items teach"} outcome{" "}
              {outcome + 1}.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
