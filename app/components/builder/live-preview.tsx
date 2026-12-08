import { type CSSProperties, type ReactNode, useEffect, useRef } from "react";
import { BlockView, fileUrl } from "~/components/course-player";
import { backgroundFor, backgroundProps, lookProps, shownLogo } from "~/config/course-look";
import { type Block, blockFilled, moduleHeading } from "~/config/course-model";
import { PREVIEW_SIZES } from "~/config/course-preview";
import { findItem, useBuilder } from "./context";
import { GoneArea, GoneLabel, goneMark, useGoneComment } from "./gone-comment";
import { VIEW_WORDS } from "./toolbar";

/**
 * The page as learners see it, beside its editor in the item's pop-up (docs/features/course-builder.md, section 37;
 * decision 0092): drawn from the course as it stands in the builder, so it changes as the designer types, in the
 * course's own look, at the width chosen in the toolbar. It is the learner's own drawing of each block, never a
 * copy. A click on a block chooses that block in the editor, and the block chosen in the editor is marked here.
 */

/**
 * How wide the page is drawn for each width in the toolbar: the widths "Preview as a learner" and the reviewer's
 * page use (decision 0094). A computer takes the room there is.
 */
const WIDTHS = {
  desktop: "none",
  tablet: `${PREVIEW_SIZES.tablet}px`,
  phone: `${PREVIEW_SIZES.phone}px`,
} as const;

export function LivePreview({
  selected,
  onSelect,
}: {
  /** The block chosen in the editor, marked here too. */
  selected: string | null;
  onSelect: (blockId: string) => void;
}) {
  const b = useBuilder();
  const at = findItem(b.doc, b.itemId);
  const page = useRef<HTMLDivElement>(null);
  const gone = useGoneComment();
  // The block chosen in the editor is brought into view here.
  useEffect(() => {
    if (!selected) return;
    const el = page.current?.querySelector<HTMLElement>(`[data-live-block="${CSS.escape(selected)}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  if (at?.item.kind !== "page") return null;
  const { item, m } = at;
  const module = b.doc.modules[m];
  const look = lookProps(b.doc.theme);
  const ground = backgroundProps(
    backgroundFor(b.doc.theme, module ? { moduleId: module.id, itemId: item.id } : null),
  );
  const logo = shownLogo(b.doc.theme);
  const blocks = item.blocks.filter(blockFilled);
  /** One block as learners see it, to press: choosing it here chooses it in the editor. */
  const block = (x: Block) => (
    // biome-ignore lint/a11y/noStaticElementInteractions: a pointer's way to choose the block; the keyboard chooses it in the editor beside.
    // biome-ignore lint/a11y/useKeyWithClickEvents: as above.
    <div
      key={x.id}
      className={`b-liveblk${x.id === selected ? " on" : ""}`}
      data-live-block={x.id}
      data-live-chosen={x.id === selected ? "" : undefined}
      {...goneMark(gone, x.id)}
      onClick={() => onSelect(x.id)}
    >
      <BlockView block={x} />
      {gone &&
        gone.blockId === x.id &&
        (gone.area && x.type === "image" ? (
          <GoneArea area={gone.area} n={gone.n} at={`${x.imageKey}:${b.view}`} />
        ) : (
          <GoneLabel n={gone.n} />
        ))}
    </div>
  );
  const out: ReactNode[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const x = blocks[i] as Block;
    const next = blocks[i + 1];
    // A picture set beside the block after it, as the learner's page lays the two out.
    if (x.type === "image" && x.beside && next) {
      out.push(
        <div key={x.id} className="cv-beside" data-beside="">
          {block(x)}
          <div className="min-w-0">{block(next)}</div>
        </div>,
      );
      i++;
      continue;
    }
    out.push(block(x));
  }
  return (
    <section className="b-iplive" aria-labelledby="live-h" data-live-preview="">
      <div className="b-liveh">
        <h3 id="live-h">
          <i className="b-livedot" aria-hidden="true" />
          Live preview
        </h3>
        <span className="b-hint" data-live-width="">
          {VIEW_WORDS[b.view]}
        </span>
      </div>
      <div className="b-livescroll">
        {/* Looked at, and pressed to choose a block: links and players in it are not for use here. */}
        <div
          ref={page}
          className={["b-livepage", look.className, ground.className].filter(Boolean).join(" ")}
          style={{ ...look.style, ...ground.style, maxWidth: WIDTHS[b.view] } as CSSProperties}
          data-live-page={b.view}
          data-course-look={look.className ? "own" : undefined}
        >
          {logo && (
            <p className="b-livelogo">
              <img className="cv-logo" src={fileUrl(logo.imageKey)} alt={logo.alt} />
            </p>
          )}
          <p className="cv-kick">{moduleHeading(m + 1, module?.title ?? "")}</p>
          <p className="cv-h1" data-live-title="">
            {item.title || "Untitled page"}
          </p>
          {item.lead?.trim() && (
            <p className="cv-lead" data-page-lead="">
              {item.lead}
            </p>
          )}
          <div className="cv-body">{out}</div>
          {blocks.length === 0 && !item.lead?.trim() && (
            <p className="b-hint" data-live-empty="">
              Nothing on this page yet.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
