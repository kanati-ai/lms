import {
  type DragEvent,
  memo,
  type SyntheticEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  type Item,
  type ItemKind,
  kindLabel,
  type Module,
  newId,
  newItem,
  newModule,
  placeholderTitle,
} from "~/config/course-model";
import { moduleTime, timeOrTarget } from "~/config/course-view";
import { colourLabel, TEXT_COLOURS, type TextColour } from "~/config/markup";
import { findItem, move, useBuilder } from "./context";
import { itemLine, itemStanding, partName, stageOfItem } from "./describe";
import { Menu } from "./frame";
import { BIcon, type BIconName, KindTile } from "./icons";
import { takeFiles } from "./pending";
import { useRemoveModule } from "./remove-module";
import { itemFromFile } from "./uploads";

/**
 * The modules on the Design screen (docs/features/course-builder.md, "Modules"; decision 0072): the drag-in bar of
 * things to add, sticky above them, and the modules as numbered cards in a grid. A card is selected by clicking it;
 * the bar adds to the selected module. Cards are dragged to reorder, items between cards, and things from the bar
 * into a card. Every drag has a keyboard and menu way to do the same (WCAG 2.5.7): the bar's tiles are buttons that
 * add to the selected module, and each module and item has a menu that moves it.
 */

type AddKind = ItemKind | "module";
type Tile = { key: AddKind; label: string; icon: BIconName; group: string; rank: number; hint: string };

/**
 * What the bar offers, in its groups. `rank` is how often each is used, 1 the most: as the window narrows the
 * least-used fold into More first: Feedback form, then Course package, Live session, Audio, Evidence task, Slides,
 * Scenario and Worked example (decision 0074). A kind added later is one more entry here, with its group, rank and
 * line, and the bar makes room for it by itself.
 */
export const PALETTE: Tile[] = [
  {
    key: "module",
    label: "Module",
    icon: "part",
    group: "Structure",
    rank: 1,
    hint: "A section of the course",
  },
  {
    key: "page",
    label: "Page",
    icon: "page",
    group: "Content",
    rank: 2,
    hint: "Text, pictures and callouts",
  },
  { key: "video", label: "Video", icon: "video", group: "Content", rank: 4, hint: "A video with captions" },
  { key: "document", label: "Document", icon: "document", group: "Content", rank: 6, hint: "A PDF document" },
  {
    key: "example",
    label: "Worked example",
    icon: "example",
    group: "Content",
    rank: 7,
    hint: "A worked example, step by step",
  },
  {
    key: "slides",
    label: "Slides",
    icon: "slides",
    group: "Content",
    rank: 9,
    hint: "A slide deck with notes",
  },
  {
    key: "audio",
    label: "Audio",
    icon: "audio",
    group: "Content",
    rank: 11,
    hint: "An audio recording with a transcript",
  },
  {
    key: "scorm",
    label: "Course package",
    icon: "scorm",
    group: "Content",
    rank: 13,
    hint: "A SCORM, cmi5 or xAPI package",
  },
  {
    key: "check",
    label: "Knowledge check",
    icon: "check",
    group: "Activities",
    rank: 3,
    hint: "Practice questions",
  },
  { key: "exam", label: "Exam", icon: "exam", group: "Activities", rank: 5, hint: "A scored test" },
  {
    key: "scenario",
    label: "Scenario",
    icon: "scenario",
    group: "Activities",
    rank: 8,
    hint: "A workplace situation with decisions",
  },
  {
    key: "evidence",
    label: "Evidence task",
    icon: "evidence",
    group: "Activities",
    rank: 10,
    hint: "Learners submit evidence, such as a photo, for assessment",
  },
  {
    key: "live",
    label: "Live session",
    icon: "live",
    group: "Activities",
    rank: 12,
    hint: "A bookable session, in person or online",
  },
  {
    key: "form",
    label: "Feedback form",
    icon: "form",
    group: "Activities",
    rank: 14,
    hint: "A short survey",
  },
];
const GROUPS = ["Structure", "Content", "Activities"];

/** What is being dragged on the Design screen. */
type Drag = { kind: "add"; what: AddKind } | { kind: "module"; id: string } | { kind: "item"; id: string };
const DRAG_TYPE = "application/x-kanati-design";

/**
 * Fits the bar to its width: everything shows where there is room; with less, the least-used tiles fold into More,
 * one at a time, and every tile still showing shares the room left, to the same width. Returns those folded away.
 */
function fitBar(bar: HTMLElement): AddKind[] {
  const tiles = [...bar.querySelectorAll<HTMLElement>("[data-rank]")];
  const groups = [...bar.querySelectorAll<HTMLElement>("[data-pgroup]")];
  const more = bar.querySelector<HTMLElement>("[data-pmore]");
  for (const t of tiles) t.hidden = false;
  for (const g of groups) g.hidden = false;
  bar.style.setProperty("--tw", "72px");
  if (more) more.hidden = true;
  const over = () => bar.scrollWidth > bar.clientWidth + 1;
  const folded: AddKind[] = [];
  if (over()) {
    if (more) more.hidden = false;
    for (const t of [...tiles].sort((a, b) => Number(b.dataset.rank) - Number(a.dataset.rank))) {
      if (!over()) break;
      t.hidden = true;
      folded.push(t.dataset.key as AddKind);
      for (const g of groups) g.hidden = !g.querySelector("[data-rank]:not([hidden])");
    }
  }
  // Every tile the bar shows has the same width: the room left is shared out, up to 112 pixels each, among those
  // that add, More while it shows, and Undo and Redo.
  const shown = [...bar.querySelectorAll<HTMLElement>(".b-ptile")].filter(
    (t) => t.offsetParent !== null,
  ).length;
  // The room the bar's contents take at their narrowest: each part's width and the gaps between them.
  const parts = [...bar.children].filter((c) => !(c as HTMLElement).hidden);
  const style = getComputedStyle(bar);
  const gap = Number.parseFloat(style.columnGap) || 0;
  const inner =
    bar.clientWidth -
    (Number.parseFloat(style.paddingLeft) || 0) -
    (Number.parseFloat(style.paddingRight) || 0);
  const used =
    parts.reduce((w, c) => w + c.getBoundingClientRect().width, 0) + gap * Math.max(0, parts.length - 1);
  const free = Math.max(0, inner - used - 1);
  bar.style.setProperty("--tw", `${Math.min(112, 72 + Math.floor(free / Math.max(1, shown)))}px`);
  return folded;
}

const DragBar = memo(function DragBar({
  target,
  editable,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onAdd,
  onUpload,
  dragging,
  busy,
  said,
}: {
  /** What the last Undo or Redo did, in words, shown under the bar until the next change. */
  said: string;
  /** The module the bar adds to, by name ("Module 2"), or null when there is none. */
  target: string | null;
  editable: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onAdd: (what: AddKind) => void;
  onUpload: (files: File[]) => void;
  dragging: (d: Drag | null) => void;
  busy: string;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [folded, setFolded] = useState<AddKind[]>([]);
  const refit = useCallback(() => {
    if (!bar.current) return;
    const next = fitBar(bar.current);
    setFolded((now) => (now.join() === next.join() ? now : next));
  }, []);
  useLayoutEffect(() => {
    refit();
  });
  useEffect(() => {
    const el = bar.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(() => refit());
    watch.observe(el);
    return () => watch.disconnect();
  }, [refit]);
  const start = (what: AddKind) => (e: DragEvent) => {
    dragging({ kind: "add", what });
    e.dataTransfer.effectAllowed = "copy";
    try {
      e.dataTransfer.setData(DRAG_TYPE, what);
    } catch {
      // Not needed everywhere.
    }
  };
  const tile = (t: Tile) => (
    <button
      key={t.key}
      type="button"
      className={`b-ptile${t.key === "module" ? " major" : ""}`}
      data-rank={t.rank}
      data-key={t.key}
      draggable={editable}
      disabled={!editable || (t.key !== "module" && !target)}
      title={t.key === "module" ? "Add a module" : target ? `${t.hint}. Adds to ${target}` : t.hint}
      onDragStart={start(t.key)}
      onDragEnd={() => dragging(null)}
      onClick={() => onAdd(t.key)}
    >
      <BIcon name={t.icon} size={20} />
      <span className="b-ptl">{t.label}</span>
    </button>
  );
  const hiddenTiles = PALETTE.filter((t) => folded.includes(t.key)).sort((a, b) => a.rank - b.rank);
  // More's list opens under More, over the modules, moved left only as far as it must be to stay inside the bar.
  // It is placed against the whole bar, not the row of tiles, which clips whatever does not fit in it.
  const placeMore = (e: SyntheticEvent<HTMLDetailsElement>) => {
    const menu = e.currentTarget;
    const list = menu.querySelector<HTMLElement>(".b-pmenu");
    const palette = menu.closest<HTMLElement>(".b-palette");
    const more = menu.querySelector("summary");
    if (!menu.open || !list || !palette || !more) return;
    const room = palette.getBoundingClientRect();
    const from = more.getBoundingClientRect();
    const left = Math.max(8, Math.min(from.left - room.left, room.width - list.offsetWidth - 8));
    list.style.left = `${left}px`;
    list.style.top = `${from.bottom - room.top + 6}px`;
  };
  return (
    <section className="b-palette" aria-labelledby="palette-h" data-drag-bar="">
      <div className="b-palh">
        <h2 id="palette-h" className="b-palt">
          {target ? `Drag into a module, or click to add to ${target}` : "Add a module to start"}
        </h2>
        {editable && target && (
          // Kept as "outline-drop", the name the Outline's file chooser had, so links and tests that reach it still do.
          <span id="outline-drop" className="b-upwrap">
            <button
              type="button"
              className="b-uplink"
              id="design-upload"
              onClick={() => file.current?.click()}
            >
              <BIcon name="upload" size={16} />
              Upload files: each becomes an item in {target}
            </button>
            <input
              ref={file}
              type="file"
              multiple
              hidden
              aria-label={`Upload files to ${target}`}
              accept="video/mp4,video/webm,application/pdf,image/png,image/jpeg,image/webp,audio/mpeg,audio/mp4,.mp3,.m4a,.zip"
              onChange={(e) => {
                onUpload([...(e.target.files ?? [])]);
                e.target.value = "";
              }}
            />
          </span>
        )}
      </div>
      <div className="b-pal" role="toolbar" aria-label="Add to a module" ref={bar}>
        {GROUPS.map((g, gi) => (
          <div key={g} className="b-pgw" data-pgroup={g}>
            {gi > 0 && <span className="b-pdiv" aria-hidden="true" />}
            {/* biome-ignore lint/a11y/useSemanticElements: a named group of buttons inside the bar. */}
            <div className="b-pgrp" role="group" aria-label={g}>
              <span className="b-pglab" aria-hidden="true">
                {g}
              </span>
              <div className="b-pgi">{PALETTE.filter((t) => t.group === g).map(tile)}</div>
            </div>
          </div>
        ))}
        <div className="b-pgw" data-pmore="">
          <div className="b-pgrp">
            <span className="b-pglab" aria-hidden="true">
              &nbsp;
            </span>
            {/* While the course cannot be changed, or has no module to add to, More is greyed out as the tiles
                are, with nothing to open. */}
            {!editable || !target ? (
              <button type="button" className="b-ptile b-pplain" id="palette-more" disabled>
                <BIcon name="down" size={20} />
                <span className="b-ptl">More ({hiddenTiles.length})</span>
              </button>
            ) : (
              <details className="b-menuwrap b-pmore" data-k-pop onToggle={placeMore}>
                <summary className="b-ptile b-pplain" id="palette-more">
                  <BIcon name="down" size={20} />
                  <span className="b-ptl">More ({hiddenTiles.length})</span>
                </summary>
                {/* biome-ignore lint/a11y/noStaticElementInteractions: closes the menu after a choice; the choices are buttons. */}
                {/* biome-ignore lint/a11y/useKeyWithClickEvents: a key press on a button arrives here as a click. */}
                <div
                  className="b-menu b-pmenu"
                  onClick={(e) => {
                    const menu = e.currentTarget.parentElement;
                    if ((e.target as HTMLElement).closest("button") && menu instanceof HTMLDetailsElement)
                      menu.open = false;
                  }}
                >
                  {hiddenTiles.map((t) => (
                    <button
                      key={t.key}
                      type="button"
                      draggable={editable}
                      disabled={!editable || (t.key !== "module" && !target)}
                      onDragStart={start(t.key)}
                      onDragEnd={() => dragging(null)}
                      onClick={() => onAdd(t.key)}
                    >
                      <BIcon name={t.icon} size={16} />
                      <span>
                        <b>{t.label}</b>
                        <small>{t.hint}</small>
                      </span>
                    </button>
                  ))}
                </div>
              </details>
            )}
          </div>
        </div>
        <div className="b-pgw b-pend">
          <span className="b-pdiv" aria-hidden="true" />
          {/* biome-ignore lint/a11y/useSemanticElements: a named group of buttons inside the bar. */}
          <div className="b-pgrp" role="group" aria-label="Changes">
            <span className="b-pglab" aria-hidden="true">
              Changes
            </span>
            <div className="b-pgi">
              <button
                type="button"
                className="b-ptile b-pplain"
                disabled={!canUndo}
                title="Undo"
                onClick={onUndo}
              >
                <BIcon name="undo" size={20} />
                <span className="b-ptl">Undo</span>
              </button>
              <button
                type="button"
                className="b-ptile b-pplain"
                disabled={!canRedo}
                title="Redo"
                onClick={onRedo}
              >
                <BIcon name="redo" size={20} />
                <span className="b-ptl">Redo</span>
              </button>
            </div>
          </div>
        </div>
      </div>
      {busy && (
        <p role="status" className="b-hint b-palbusy">
          {busy}
        </p>
      )}
      {/* Seen by everyone; a screen reader has already been told it (the builder's notice). */}
      {!busy && said && (
        <p className="b-hint b-palbusy" aria-hidden="true" data-undo-said="">
          {said}
        </p>
      )}
    </section>
  );
});

const VIEW_KEY = "kanati-design-view";

/** The modules' heading, how many and how long, and Cards or Compact. */
function ModulesHead({
  view,
  onView,
}: {
  view: "cards" | "compact";
  onView: (v: "cards" | "compact") => void;
}) {
  const { doc } = useBuilder();
  // The course's one time, as learners are told it (decision 0083).
  const time = timeOrTarget(doc);
  return (
    <div className="b-mhead">
      <h2 id="modules-h" tabIndex={-1}>
        Modules
      </h2>
      <span className="b-hint" data-modules-summary="">
        {doc.modules.length} {doc.modules.length === 1 ? "module" : "modules"}
        {time ? ` · ${time}` : ""}
      </span>
      {/* biome-ignore lint/a11y/useSemanticElements: buttons that say which is pressed read better than a fieldset here. */}
      <div className="b-seg" role="group" aria-label="Show modules as">
        {(["cards", "compact"] as const).map((v) => (
          <button key={v} type="button" aria-pressed={view === v} onClick={() => onView(v)}>
            {v === "cards" ? "Cards" : "Compact"}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Required, Optional, Practice or Counts on an item, as a menu to change it where it can be changed. */
function StandingPill({ item, onSet }: { item: Item; onSet: (required: boolean) => void }) {
  const { editable } = useBuilder();
  const now = itemStanding(item);
  const name = item.title || kindLabel(item.kind);
  if (item.kind === "check" || !editable)
    return (
      <span
        className="b-pill"
        title={item.kind === "check" ? "Practice only. Not required to complete the course." : undefined}
      >
        {now}
      </span>
    );
  const choices: [boolean, string, string][] = [
    [true, item.kind === "exam" ? "Counts" : "Required", "Required to complete the course"],
    [false, "Optional", "Optional"],
  ];
  return (
    <details className="b-menuwrap b-pillwrap" data-k-pop>
      <summary className="b-pill" aria-label={`${now}: change whether ${name} counts`}>
        {now}
        <BIcon name="down" size={16} />
      </summary>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: closes the menu after a choice; the choices are buttons. */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: a key press on a button arrives here as a click. */}
      <div
        className="b-menu"
        onClick={(e) => {
          const menu = e.currentTarget.parentElement;
          if ((e.target as HTMLElement).closest("button") && menu instanceof HTMLDetailsElement)
            menu.open = false;
        }}
      >
        {choices.map(([required, label, line]) => (
          <button
            key={label}
            type="button"
            aria-current={item.required === required ? "true" : undefined}
            onClick={() => onSet(required)}
          >
            {item.required === required ? <BIcon name="tick" size={16} /> : <span className="b-noicon" />}
            <span>
              <b>{label}</b>
              <small>{line}</small>
            </span>
          </button>
        ))}
      </div>
    </details>
  );
}

export function DesignModules() {
  const b = useBuilder();
  const { doc, update, editable, courseId, setNotice } = b;
  const drag = useRef<Drag | null>(null);
  const [dropAt, setDropAt] = useState<string | null>(null);
  const [overCard, setOverCard] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  const [view, setView] = useState<"cards" | "compact">("cards");
  useEffect(() => {
    try {
      if (window.localStorage.getItem(VIEW_KEY) === "compact") setView("compact");
    } catch {
      // Storage may be out of reach (a private window): cards, as at first.
    }
  }, []);
  const chooseView = (v: "cards" | "compact") => {
    setView(v);
    try {
      window.localStorage.setItem(VIEW_KEY, v);
    } catch {
      // As above: the choice lasts while the page is open.
    }
  };

  const selected = doc.modules.findIndex((m) => m.id === b.partId);
  // The bar adds to the selected module, or the first while none is chosen.
  const active = selected > -1 ? selected : doc.modules.length > 0 ? 0 : -1;
  const activeId = doc.modules[active]?.id ?? null;
  const select = (id: string) => b.go({ part: id, item: null });

  // After a move, keep keyboard focus on what was moved, even when it lands in another module.
  const refocus = useRef<string | null>(null);
  useEffect(() => {
    if (!refocus.current) return;
    const target = document.querySelector<HTMLElement>(`[data-focus="${refocus.current}"]`);
    refocus.current = null;
    target?.focus();
  });

  const moveModule = (from: number, to: number) => {
    if (to < 0 || to >= doc.modules.length || from === to) return;
    const id = doc.modules[from]?.id;
    refocus.current = id ? `${id}:module` : null;
    update((d) => ({ ...d, modules: move(d.modules, from, to) }));
    setNotice(`Moved to place ${to + 1} of ${doc.modules.length}.`);
  };
  const moveItem = (id: string, toPart: number, toIndex: number) =>
    update((d) => {
      const from = findItem(d, id);
      if (!from) return d;
      const [it] = d.modules[from.m]?.items.splice(from.i, 1) ?? [];
      if (!it) return d;
      const target = d.modules[toPart];
      if (!target) return d;
      const index = from.m === toPart && from.i < toIndex ? toIndex - 1 : toIndex;
      target.items.splice(Math.max(0, Math.min(index, target.items.length)), 0, it);
      return d;
    });
  const step = (id: string, by: -1 | 1) => {
    const from = findItem(doc, id);
    if (!from) return;
    const part = doc.modules[from.m];
    if (!part) return;
    const to = from.i + by;
    refocus.current = `${id}:item`;
    if (to >= 0 && to < part.items.length) {
      moveItem(id, from.m, by > 0 ? to + 1 : to);
      setNotice(`Moved to place ${to + 1} in ${partName(doc, from.m)}.`);
    } else if (doc.modules[from.m + by]) {
      const target = doc.modules[from.m + by];
      moveItem(id, from.m + by, by > 0 ? 0 : (target?.items.length ?? 0));
      setNotice(`Moved to ${partName(doc, from.m + by)}.`);
    }
  };
  const moveToPart = (id: string, toPart: number) => {
    refocus.current = `${id}:item`;
    moveItem(id, toPart, doc.modules[toPart]?.items.length ?? 0);
    setNotice(`Moved to ${partName(doc, toPart)}.`);
  };
  const addModule = (at = doc.modules.length) => {
    // A new module has no title of its own: it shows as its number alone until it is named.
    const m = newModule();
    update((d) => {
      d.modules.splice(at, 0, m);
      return d;
    });
    select(m.id);
    setNotice(`Module added, in place ${at + 1}. It is selected: what you add goes into it.`);
  };
  const addItem = (partIndex: number, kind: ItemKind, at?: number) => {
    const it = newItem(kind);
    update((d) => {
      const target = d.modules[partIndex];
      if (target) target.items.splice(at ?? target.items.length, 0, it);
      return d;
    });
    const id = doc.modules[partIndex]?.id;
    if (id) b.go({ part: id, item: null });
    refocus.current = `${it.id}:item`;
    setNotice(`${kindLabel(kind)} added to ${partName(doc, partIndex)}.`);
  };
  const add = (what: AddKind, partIndex = active, at?: number) => {
    if (!editable) return;
    if (what === "module") addModule();
    else if (partIndex > -1) addItem(partIndex, what, at);
  };
  const setRequired = (id: string, required: boolean) =>
    update((d) => {
      const at = findItem(d, id);
      if (at) at.item.required = required;
      return d;
    });
  const duplicate = (id: string) => {
    const from = findItem(doc, id);
    if (!from) return;
    const copy: Item = structuredClone(from.item);
    copy.id = newId();
    copy.title = `${from.item.title} (copy)`;
    if (copy.kind === "page") copy.blocks = copy.blocks.map((x) => ({ ...x, id: newId() }));
    update((d) => {
      d.modules[from.m]?.items.splice(from.i + 1, 0, copy);
      return d;
    });
    refocus.current = `${copy.id}:item`;
    setNotice("Copied. The copy is under the original.");
  };
  const remove = (id: string) => {
    // Focus goes to the item that takes its place, or the one before it, or the module's name when it was the last.
    const from = findItem(doc, id);
    const list = from ? (doc.modules[from.m]?.items ?? []) : [];
    const after = from ? (list[from.i + 1] ?? list[from.i - 1]) : undefined;
    const moduleId = from ? doc.modules[from.m]?.id : undefined;
    refocus.current = after ? `${after.id}:item` : moduleId ? `${moduleId}:module` : null;
    update((d) => {
      const from = findItem(d, id);
      if (from) d.modules[from.m]?.items.splice(from.i, 1);
      return d;
    });
    setNotice("Removed. Undo brings it back.");
  };
  // A module with anything in it is asked about first ("Remove Module 2?"), saying what goes with it.
  const removing = useRemoveModule(() => b.go({ item: null, part: null }));
  const removeModule = removing.ask;

  const upload = useCallback(
    async (files: File[], partIndex: number) => {
      if (partIndex < 0) return;
      for (const file of files) {
        const r = await itemFromFile(courseId, file, setBusy);
        if (!r.ok) {
          setNotice(r.message);
          setBusy(r.message);
          continue;
        }
        setBusy("");
        update((d) => {
          d.modules[partIndex]?.items.push(r.item);
          return d;
        });
        // The library lists the file at once, on every stage, without the page being loaded again.
        const it = r.item;
        const media =
          (it.kind === "video" || it.kind === "document" || it.kind === "audio") && it.fileKey
            ? { key: it.fileKey, kind: it.kind, name: it.fileName || file.name }
            : it.kind === "scorm" && it.packageId
              ? { key: it.packageId, kind: "package" as const, name: it.packageName || file.name }
              : it.kind === "page" && it.blocks[0]?.type === "image" && it.blocks[0].imageKey
                ? { key: it.blocks[0].imageKey, kind: "image" as const, name: file.name }
                : null;
        if (media) b.addMedia({ ...media, size: file.size, uploadedAt: new Date().toISOString() });
        setNotice(r.said);
      }
    },
    [courseId, update, setNotice, b.addMedia],
  );
  // Packages chosen on the start screen's "Import a course" arrive here and are uploaded into the course.
  const imported = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once, when the Design screen first opens.
  useEffect(() => {
    if (imported.current) return;
    imported.current = true;
    const waiting = takeFiles();
    if (waiting.length) void upload(waiting, active);
  }, []);

  /** A drop on a card: something from the bar, a module moved, an item moved, or files. */
  const dropOn = (e: DragEvent, mi: number, at?: number) => {
    e.preventDefault();
    e.stopPropagation();
    const d = drag.current;
    drag.current = null;
    setDropAt(null);
    setOverCard(null);
    if (e.dataTransfer.files.length && !d) {
      void upload([...e.dataTransfer.files], mi);
      return;
    }
    if (!d) return;
    if (d.kind === "add") {
      if (d.what === "module") addModule(mi + 1);
      else addItem(mi, d.what, at);
    } else if (d.kind === "module") {
      moveModule(
        doc.modules.findIndex((x) => x.id === d.id),
        mi,
      );
    } else {
      const m = doc.modules[mi];
      moveItem(d.id, mi, at ?? m?.items.length ?? 0);
      setNotice(`Moved to ${partName(doc, mi)}.`);
    }
  };
  const canDrop = (e: DragEvent) => Boolean(drag.current) || e.dataTransfer.types.includes("Files");

  const target = active > -1 ? `Module ${active + 1}` : null;
  return (
    <>
      <DragBar
        target={target}
        editable={editable}
        canUndo={b.history.canUndo}
        canRedo={b.history.canRedo}
        onUndo={b.history.undo}
        onRedo={b.history.redo}
        onAdd={add}
        onUpload={(files) => void upload(files, active)}
        dragging={(d) => {
          drag.current = d;
          if (!d) {
            setDropAt(null);
            setOverCard(null);
          }
        }}
        busy={busy}
        said={b.history.said}
      />
      <section className="b-mods" aria-labelledby="modules-h">
        <ModulesHead view={view} onView={chooseView} />
        {editable && (
          <p className="b-hint" id="design-keys">
            Drag to reorder modules and items. With the keyboard, press Alt + Up or Alt + Down.
          </p>
        )}
        <div className={`b-mgrid${view === "compact" ? " compact" : ""}`}>
          {doc.modules.map((m, mi) => (
            <ModuleCard
              key={m.id}
              m={m}
              mi={mi}
              selected={activeId === m.id}
              over={overCard === m.id}
              dropAt={dropAt}
              compact={view === "compact"}
              onSelect={() => select(m.id)}
              onDragOver={(e, itemId) => {
                if (!canDrop(e)) return;
                e.preventDefault();
                if (itemId !== undefined) e.stopPropagation();
                setOverCard(m.id);
                setDropAt(itemId ?? null);
              }}
              onDrop={dropOn}
              onDragStart={(d) => {
                drag.current = d;
              }}
              onDragEnd={() => {
                drag.current = null;
                setDropAt(null);
                setOverCard(null);
              }}
              actions={{
                moveModule,
                removeModule,
                step,
                moveToPart,
                duplicate,
                remove,
                setRequired,
                open: (it) => b.go({ stage: stageOfItem(it), item: it.id }),
                settings: (id) => b.go({ pop: "module", part: id }),
              }}
            />
          ))}
          {editable && (
            <button
              type="button"
              className="b-addmod"
              id="add-part"
              onClick={() => addModule()}
              onDragOver={(e) => {
                if (drag.current?.kind === "add" && drag.current.what === "module") e.preventDefault();
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (drag.current?.kind === "add" && drag.current.what === "module") addModule();
                drag.current = null;
              }}
            >
              <BIcon name="plus" size={16} />
              Add a module
            </button>
          )}
        </div>
        {doc.modules.length === 0 && (
          <p className="b-hint">No modules yet. A module groups lessons and checks on one topic.</p>
        )}
      </section>
      {removing.box}
    </>
  );
}

type CardActions = {
  moveModule: (from: number, to: number) => void;
  removeModule: (id: string) => void;
  step: (id: string, by: -1 | 1) => void;
  moveToPart: (id: string, toPart: number) => void;
  duplicate: (id: string) => void;
  remove: (id: string) => void;
  setRequired: (id: string, required: boolean) => void;
  open: (it: Item) => void;
  /** Opens the module's settings in a pop-up (decision 0074). */
  settings: (id: string) => void;
};

function ModuleCard({
  m,
  mi,
  selected,
  over,
  dropAt,
  compact,
  onSelect,
  onDragOver,
  onDrop,
  onDragStart,
  onDragEnd,
  actions,
}: {
  m: Module;
  mi: number;
  selected: boolean;
  over: boolean;
  dropAt: string | null;
  compact: boolean;
  onSelect: () => void;
  onDragOver: (e: DragEvent, itemId?: string) => void;
  onDrop: (e: DragEvent, mi: number, at?: number) => void;
  onDragStart: (d: Drag) => void;
  onDragEnd: () => void;
  actions: CardActions;
}) {
  const b = useBuilder();
  const { doc, editable, checks } = b;
  // The module's minutes as the learner's course home gives them, so the modules add up as they do there.
  const time = moduleTime(doc, m);
  const own = !placeholderTitle(m.title);
  const name = `Module ${mi + 1}`;
  const label = own ? `${name}: ${m.title.trim()}` : name;
  const moduleFix = checks.some((c) => !c.ok && c.fix.part === m.id);
  // The module's colour (decision 0078): one of the site's own, on its number here and in the learner's list.
  const setColour = (colour: TextColour | undefined) => {
    b.update((d) => {
      const at = d.modules.find((x) => x.id === m.id);
      if (at) {
        if (colour) at.colour = colour;
        else delete at.colour;
      }
      return d;
    });
    b.setNotice(
      colour ? `${label} is now ${colourLabel(colour).toLowerCase()}.` : `${label} takes the site's colour.`,
    );
  };
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the module's name is the button that selects it from the keyboard.
    <article
      className={`b-mod${selected ? " sel" : ""}${over ? " over" : ""}${m.colour ? " b-modcol" : ""}`}
      data-c={m.colour}
      id={`part-${m.id}`}
      aria-labelledby={`part-${m.id}-h`}
      data-module={mi + 1}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("button, a, summary, details")) return;
        // In Compact a card is the module in one line: pressing it opens the module's first item for editing
        // (decision 0092). In Cards the card holds its items, and pressing its own ground selects the module.
        const first = m.items[0];
        if (compact && first) actions.open(first);
        else onSelect();
      }}
      onDragOver={(e) => onDragOver(e)}
      onDrop={(e) => onDrop(e, mi)}
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: dragging is a mouse shortcut; the module's menu does the same. */}
      <div
        className="b-modh"
        draggable={editable}
        title={editable ? "Drag to reorder" : undefined}
        onDragStart={(e) => {
          onDragStart({ kind: "module", id: m.id });
          e.dataTransfer.effectAllowed = "move";
          try {
            e.dataTransfer.setData(DRAG_TYPE, m.id);
          } catch {
            // Not needed everywhere.
          }
        }}
        onDragEnd={onDragEnd}
      >
        {editable && (
          <span className="b-grip" aria-hidden="true">
            <BIcon name="grip" size={16} />
          </span>
        )}
        <span className={`b-modn${m.colour ? " k-mcol" : ""}`} aria-hidden="true">
          {mi + 1}
        </span>
        {/* The name, and under it how many items and minutes, so neither is squeezed into the other. */}
        <div className="b-modtw">
          <h3 id={`part-${m.id}-h`}>
            <button
              type="button"
              className="b-modt"
              aria-pressed={selected}
              aria-label={label}
              data-focus={`${m.id}:module`}
              // The module's name opens its first item for editing (decision 0092); closing that leaves the module
              // selected. A module with nothing in it yet is selected, ready to be added to.
              onClick={() => {
                const first = m.items[0];
                if (first) actions.open(first);
                else onSelect();
              }}
              data-opens-first={m.items[0] ? "" : undefined}
            >
              {own ? m.title.trim() : name}
            </button>
          </h3>
          <span className="b-modc">
            {m.items.length} {m.items.length === 1 ? "item" : "items"}
            {time ? ` · ${time} min` : ""}
          </span>
        </div>
        {moduleFix && (
          <span className="b-issue" title="Something to fix before review">
            !<span className="sr-only">: something to fix before review</span>
          </span>
        )}
        {/* A module's settings are a pop-up (decision 0074): from here, or from Module settings in its menu. */}
        <button
          type="button"
          className="b-dots"
          aria-label={`Settings for ${label}`}
          title={`Settings for ${label}`}
          data-module-settings=""
          onClick={() => actions.settings(m.id)}
        >
          <BIcon name="settings" size={16} />
        </button>
        {editable && (
          <Menu label={`More for ${label}`}>
            <button type="button" onClick={() => actions.settings(m.id)}>
              <BIcon name="settings" size={16} />
              Module settings
            </button>
            <hr />
            <p className="b-menucap">Colour</p>
            <div className="b-modcols" data-module-colours="">
              {/* Each colour is named in words beside its swatch; the site's own is drawn as a ring, unlike any other. */}
              <button type="button" aria-pressed={!m.colour} onClick={() => setColour(undefined)}>
                <i className="k-sw b-accsw" aria-hidden="true" />
                Site colour
              </button>
              {TEXT_COLOURS.map((c) => (
                <button
                  key={c.name}
                  type="button"
                  aria-pressed={m.colour === c.name}
                  data-colour={c.name}
                  onClick={() => setColour(c.name)}
                >
                  <i className="k-sw" data-c={c.name} aria-hidden="true" />
                  {c.label}
                </button>
              ))}
            </div>
            <hr />
            <button type="button" disabled={mi === 0} onClick={() => actions.moveModule(mi, mi - 1)}>
              <BIcon name="left" size={16} />
              Move earlier
            </button>
            <button
              type="button"
              disabled={mi === doc.modules.length - 1}
              onClick={() => actions.moveModule(mi, mi + 1)}
            >
              <BIcon name="right" size={16} />
              Move later
            </button>
            <hr />
            <button type="button" onClick={() => actions.removeModule(m.id)}>
              <BIcon name="trash" size={16} />
              Remove this module
            </button>
          </Menu>
        )}
      </div>
      {!compact && (
        <ul className="b-moditems" aria-label={`Items in ${label}`}>
          {m.items.map((it, ii) => {
            const fix = checks.some((c) => !c.ok && c.fix.item === it.id);
            const title = it.title || kindLabel(it.kind);
            return (
              <li key={it.id}>
                {dropAt === it.id && <div className="b-dropline" aria-hidden="true" />}
                {/* biome-ignore lint/a11y/noStaticElementInteractions: dragging is a mouse shortcut; the item's menu and Alt with an arrow key do the same. */}
                <div
                  className="b-it"
                  data-item={it.id}
                  draggable={editable}
                  onDragStart={(e) => {
                    e.stopPropagation();
                    onDragStart({ kind: "item", id: it.id });
                    e.dataTransfer.effectAllowed = "move";
                    try {
                      e.dataTransfer.setData(DRAG_TYPE, it.id);
                    } catch {
                      // Not needed everywhere.
                    }
                  }}
                  onDragEnd={onDragEnd}
                  onDragOver={(e) => onDragOver(e, it.id)}
                  onDrop={(e) => onDrop(e, mi, ii)}
                >
                  <KindTile kind={it.kind} size={16} />
                  {/* Its name is its title; its kind and how far it has got are the line under it, its description. */}
                  <div className="b-itmain">
                    <button
                      type="button"
                      className="b-itt"
                      data-focus={`${it.id}:item`}
                      aria-describedby={`${it.id}-line${editable ? " design-keys" : ""}`}
                      onClick={() => actions.open(it)}
                      onKeyDown={(e) => {
                        if (!editable || !e.altKey) return;
                        if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                          e.preventDefault();
                          actions.step(it.id, e.key === "ArrowUp" ? -1 : 1);
                        }
                      }}
                    >
                      {title}
                    </button>
                    <small className={fix ? "todo" : undefined} id={`${it.id}-line`}>
                      {itemLine(it)}
                      {fix && <span className="sr-only">, something to fix before review</span>}
                    </small>
                  </div>
                  <div className="b-itside">
                    {fix && (
                      <span className="b-issue" aria-hidden="true" title="Something to fix before review">
                        !
                      </span>
                    )}
                    <StandingPill item={it} onSet={(r) => actions.setRequired(it.id, r)} />
                    {editable && (
                      <Menu label={`More for ${title}`}>
                        <button type="button" onClick={() => actions.open(it)}>
                          <BIcon name={it.kind} size={16} />
                          {stageOfItem(it) === "test" ? "Set up its questions" : "Open it"}
                        </button>
                        <hr />
                        <button
                          type="button"
                          onClick={() => actions.step(it.id, -1)}
                          disabled={mi === 0 && ii === 0}
                        >
                          <BIcon name="up" size={16} />
                          Move up
                        </button>
                        <button
                          type="button"
                          onClick={() => actions.step(it.id, 1)}
                          disabled={mi === doc.modules.length - 1 && ii === m.items.length - 1}
                        >
                          <BIcon name="down" size={16} />
                          Move down
                        </button>
                        {doc.modules.length > 1 && (
                          <>
                            <p className="b-mh">Move to module</p>
                            {doc.modules.map(
                              (pm, pi) =>
                                pi !== mi && (
                                  <button
                                    key={pm.id}
                                    type="button"
                                    onClick={() => actions.moveToPart(it.id, pi)}
                                  >
                                    Move to {partName(doc, pi)}
                                  </button>
                                ),
                            )}
                          </>
                        )}
                        <hr />
                        <button type="button" onClick={() => actions.duplicate(it.id)}>
                          <BIcon name="copy" size={16} />
                          Duplicate
                        </button>
                        <button type="button" onClick={() => actions.remove(it.id)}>
                          <BIcon name="trash" size={16} />
                          Remove
                        </button>
                      </Menu>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {/* Where things are dropped, only while something can be added: a course in review says nothing of it. */}
      {!compact && (editable || m.items.length === 0) && (
        <p className="b-moddrop" aria-hidden="true">
          {m.items.length === 0
            ? selected && editable
              ? "No items. Drag an item here, or select one in the toolbar."
              : "Nothing here yet"
            : selected
              ? "Selected. Drag an item here, or select one in the toolbar."
              : "Drop here"}
        </p>
      )}
    </article>
  );
}
