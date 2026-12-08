import { LAYOUTS, type LayoutKey, layoutBlocks } from "~/config/course-coach";
import { type Block, kindLabel, moduleHeading, newId } from "~/config/course-model";
import { findItem, useBuilder } from "./context";
import { BIcon } from "./icons";

/**
 * Tools for a page in Content (docs/features/course-builder.md, "Copy a block to another page" and "Layouts to
 * start from"): a block copied to another page, and an empty page started from a layout.
 */

/** A block with fresh ids for itself and its parts, for a copy that is its own block. */
export function copyOf(b: Block): Block {
  const id = newId();
  if (b.type === "steps") return { ...b, id, steps: b.steps.map((s) => ({ ...s, id: newId() })) };
  if (b.type === "example") return { ...b, id, steps: b.steps.map((s) => ({ ...s, id: newId() })) };
  if (b.type === "question") return { ...b, id, options: b.options.map((o) => ({ ...o, id: newId() })) };
  return { ...structuredClone(b), id } as Block;
}

/** Copy to another page: a menu of the course's other pages, by part. The copy goes at the end of the page chosen. */
export function CopyToPage({ block, fromId }: { block: Block; fromId: string }) {
  const b = useBuilder();
  const pages = b.doc.modules.map((m, mi) => ({
    part: moduleHeading(mi + 1, m.title),
    items: m.items.filter((it) => it.kind === "page" && it.id !== fromId),
  }));
  if (!pages.some((p) => p.items.length)) return null;
  const copyTo = (pageId: string, title: string) => {
    const fresh = copyOf(block);
    b.update((d) => {
      const at = findItem(d, pageId);
      if (at?.item.kind === "page") at.item.blocks.push(fresh);
      return d;
    });
    b.setNotice(`Copied to “${title}”, at the end of the page. Undo takes it back.`);
  };
  return (
    <details className="b-menuwrap b-copyto" data-k-pop>
      <summary className="b-fsum" aria-label="Copy to another page" title="Copy to another page">
        <BIcon name="page" size={16} />
        <BIcon name="right" size={16} />
      </summary>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: closes the menu after a choice; the choices are buttons. */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: a key press on a button arrives here as a click. */}
      <div
        className="b-menu b-copymenu"
        onClick={(e) => {
          const menu = e.currentTarget.parentElement;
          if ((e.target as HTMLElement).closest("button") && menu instanceof HTMLDetailsElement)
            menu.open = false;
        }}
      >
        <p className="b-menucap">Copy this block to the end of</p>
        {pages
          .filter((p) => p.items.length)
          .map((p) => (
            <div key={p.part}>
              <p className="b-menucap">{p.part}</p>
              {p.items.map((it) => (
                <button
                  key={it.id}
                  type="button"
                  onClick={() => copyTo(it.id, it.title || kindLabel(it.kind))}
                >
                  {it.title || kindLabel(it.kind)}
                </button>
              ))}
            </div>
          ))}
      </div>
    </details>
  );
}

/** An empty page: start it from a layout, which puts its blocks in place, ready to be written. */
export function LayoutChoice({ pageId }: { pageId: string }) {
  const b = useBuilder();
  const start = (key: LayoutKey, label: string) => {
    b.update((d) => {
      const at = findItem(d, pageId);
      if (at?.item.kind === "page") at.item.blocks = layoutBlocks(key);
      return d;
    }, "");
    b.setNotice(`The page now has the blocks of “${label}”. Undo takes them back.`);
  };
  return (
    <div className="b-lays" data-layouts="">
      <p className="b-menucap">Or start this page from a layout</p>
      <LayoutButtons onPick={start} />
    </div>
  );
}

export function LayoutButtons({ onPick }: { onPick: (key: LayoutKey, label: string) => void }) {
  return (
    <div className="b-lay">
      {LAYOUTS.map((l) => (
        <button
          key={l.key}
          type="button"
          title={l.hint}
          onClick={() => onPick(l.key, l.label)}
          data-layout={l.key}
        >
          <i aria-hidden="true">
            {layoutBlocks(l.key).map((x) => (
              <u
                key={x.id}
                className={x.type === "image" || x.type === "video" || x.type === "steps" ? "b" : ""}
              />
            ))}
          </i>
          {l.label}
        </button>
      ))}
    </div>
  );
}
