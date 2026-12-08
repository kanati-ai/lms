import { useEffect, useRef } from "react";
import { usePictureBox } from "~/components/picture-box";
import type { Area } from "~/config/review-model";
import { findItem, useBuilder } from "./context";

/**
 * The reviewer's comment that Go to it led to, shown where its item is edited (docs/features/course-builder.md,
 * section 38; decision 0093): the comment itself above the item, with Resolve, and the block it is on outlined.
 * A comment on an area of a picture has that area drawn on the picture, in the editor and in the live preview.
 */

/** The comment gone to, when it is on the item that is open. */
export function useGoneComment() {
  const b = useBuilder();
  const t = b.goneTo ? b.data.review.threads.find((x) => x.id === b.goneTo) : undefined;
  return t && t.itemId === b.itemId ? t : null;
}

/** What marks the block a comment is on, in the editor and in the live preview: `{...goneMark(gone, block.id)}`. */
export const goneMark = (gone: { blockId: string; n: number } | null, blockId: string) =>
  gone && gone.blockId === blockId ? { "data-gone": String(gone.n) } : {};

export function GoneComment() {
  const b = useBuilder();
  const t = useGoneComment();
  if (!t) return null;
  const at = findItem(b.doc, b.itemId);
  const onPage = at?.item.kind === "page" && at.item.blocks.some((x) => x.id === t.blockId);
  const spot = !t.blockId
    ? ""
    : !onPage
      ? "The block it was on is no longer on this page."
      : t.area
        ? "The area marked is outlined on the picture."
        : "The block it is on is outlined.";
  return (
    <aside className="b-gone" aria-label={`Comment ${t.n}`} data-gone-comment={t.n}>
      <div className="b-gonet">
        <b>
          Comment {t.n} · {t.mine ? "You" : t.author}
        </b>
        {t.mustFix && <span className="b-tag warn">Must fix</span>}
        {t.done && (
          <span className="b-tag ok" data-gone-done="">
            Done
          </span>
        )}
        <span className="b-hint">{t.where}</span>
      </div>
      {t.quote && (
        <p className="b-goneq" data-gone-quote="">
          On the words “{t.quote}”
        </p>
      )}
      <p className="b-gonesay" data-gone-text="">
        {t.text || "(a label only)"}
      </p>
      {t.replies.map((r) => (
        <p key={r.id} className="b-gonesay reply">
          <strong>{r.mine ? "You" : r.author}:</strong> {r.text}
        </p>
      ))}
      <div className="b-goneacts">
        {spot && (
          <span className="b-hint" data-gone-spot="">
            {spot}
          </span>
        )}
        {b.data.canManage && !t.done && (
          <b.act.Form method="post">
            <input type="hidden" name="intent" value="done" />
            <input type="hidden" name="commentId" value={t.id} />
            <button type="submit" className="k-btn k-btn-alt k-btn-sm">
              <span aria-hidden="true">Resolve</span>
              <span className="sr-only">{`Resolve: comment ${t.n}`}</span>
            </button>
          </b.act.Form>
        )}
        <button type="button" className="k-btn k-btn-alt k-btn-sm" onClick={b.hideComment}>
          <span aria-hidden="true">Hide</span>
          <span className="sr-only">{`Hide comment ${t.n}`}</span>
        </button>
      </div>
    </aside>
  );
}

/** The comment's number on the block it is on: put inside that block, where no area of a picture is drawn. */
export function GoneLabel({ n }: { n: number }) {
  return (
    <span className="b-gonel" data-gone-label={n}>
      Comment {n}
    </span>
  );
}

/**
 * The area of a picture a comment is on, drawn over the picture: put inside the block that holds the picture. It is
 * looked at only, so it takes no presses.
 */
export function GoneArea({ area, n, at }: { area: Area; n: number; at: string }) {
  const me = useRef<HTMLDivElement>(null);
  const over = usePictureBox(() => me.current?.parentElement, at);
  // Once it is drawn, the area is brought into view: the block's own fields may have taken the picture off screen.
  const shown = over !== null;
  useEffect(() => {
    if (!shown) return;
    const t = window.setTimeout(() => me.current?.scrollIntoView({ block: "center" }), 150);
    return () => window.clearTimeout(t);
  }, [shown]);
  return (
    <div
      ref={me}
      className="b-gonebox"
      data-gone-area={n}
      hidden={!over}
      style={
        over
          ? {
              left: over.left + (over.width * area.x) / 100,
              top: over.top + (over.height * area.y) / 100,
              width: (over.width * area.w) / 100,
              height: (over.height * area.h) / 100,
            }
          : undefined
      }
    >
      <span className="b-gonen">Comment {n}</span>
    </div>
  );
}
