import "~/course-map.css";
import type { ReactNode } from "react";
import { BIcon } from "~/components/builder/icons";
import { type ItemKind, kindLabel } from "~/config/course-model";

/**
 * The course map (docs/features/course-builder.md, "The course map"): the whole course as one line, each part as
 * long as its minutes and each item in it as long as its own. It is the builder's signature picture and its way
 * between pages, and the review's Overview draws the same course as bars (`look="bars"`). What an item's marks mean
 * is always said in words too, for a screen reader on the item and for everyone in the key.
 */

export type MapItem = {
  id: string;
  title: string;
  kind: ItemKind;
  /** The item's time; an item nobody has timed is drawn as two minutes. */
  minutes: number | null;
  /** How far along it is: drawn solid, hatched or as an outline. Left out, solid. */
  state?: "done" | "wip" | "todo";
  /** Words after its title and kind, for a screen reader and the tooltip ("written", "changed, not checked"). */
  status: string;
  current?: boolean;
  /** A mark at the top right: something to put right (the builder), or the reviewer's comments (the review). */
  flag?: "fix" | "comments";
  /** A mark at the bottom right: a draft from Claude waiting. */
  claude?: boolean;
  /** A mark at the top left while comparing: changed or new since the live version. */
  change?: "changed" | "new";
  /** Drawn in the accent: in the review, changed since the last round and still to check. */
  accent?: boolean;
  /** Can be chosen: false for something the map only shows. */
  go?: boolean;
};
export type MapPart = {
  id: string;
  label: string;
  items: MapItem[];
  /** The part's minutes as the learner is told them (`moduleMinutes`); left out, its items' minutes added up. */
  minutes?: number;
};

const span = (m: number | null, untimed = 2) => Math.max(1, m ?? untimed);

export function CourseMap({
  parts,
  look = "line",
  label = "Course map",
  highlight = null,
  onPick,
  head,
  legend,
  untimed = 2,
}: {
  /**
   * How long, in minutes, to draw an item nobody has timed. The builder draws it as two minutes; the review's map
   * draws it as one, outlined, so it never looks as long as a page that takes two.
   */
  untimed?: number;
  parts: MapPart[];
  look?: "line" | "bars";
  label?: string;
  /** Items to bring forward; every other item is dimmed. Null for none picked out. */
  highlight?: ReadonlySet<string> | null;
  onPick?: (item: MapItem) => void;
  /** The row over the line: its title and controls. */
  head?: ReactNode;
  /** The key under the line. */
  legend?: ReactNode;
}) {
  return (
    <div className={`k-map ${look}`} data-course-map={look}>
      {head}
      <nav className="k-mline" aria-label={label}>
        {parts.map((p) => {
          const minutes = p.items.reduce((n, it) => n + span(it.minutes, untimed), 0) || 1;
          const known = p.minutes ?? p.items.reduce((n, it) => n + (it.minutes ?? 0), 0);
          return (
            // biome-ignore lint/a11y/useSemanticElements: a part of the line, named, holding its items' buttons.
            <div
              key={p.id}
              className="k-mpart"
              style={{ flex: `${minutes} ${minutes} 0` }}
              role="group"
              aria-label={`${p.label}${known ? `, ${known} min` : ""}`}
            >
              {look === "line" && (
                <span className="k-mpl" aria-hidden="true">
                  {p.label}
                  {known ? ` · ${known} min` : ""}
                </span>
              )}
              <div className="k-mitems">
                {p.items.map((it) => {
                  const words = [
                    it.title || kindLabel(it.kind),
                    kindLabel(it.kind),
                    it.minutes
                      ? `${it.minutes} ${it.minutes === 1 ? "minute" : "minutes"}`
                      : untimed < 2
                        ? "no time set"
                        : "",
                    it.status,
                  ]
                    .filter(Boolean)
                    .join(", ");
                  const dim = highlight !== null && !highlight.has(it.id);
                  const cls = [
                    "k-mi",
                    it.state === "wip" ? "part" : it.state === "todo" ? "empty" : "",
                    it.accent ? "acc" : "",
                    !it.minutes && untimed < 2 ? "untimed" : "",
                    dim ? "dim" : "",
                    highlight?.has(it.id) ? "hit" : "",
                  ]
                    .filter(Boolean)
                    .join(" ");
                  const style =
                    look === "bars"
                      ? {
                          flex: `${span(it.minutes, untimed)} ${span(it.minutes, untimed)} 0`,
                          // In pixels of the line's 64, never lower than a target (24 pixels, WCAG 2.5.8).
                          height: `${Math.max(24, Math.round((Math.min(100, 22 + span(it.minutes, untimed) * 9) * 64) / 100))}px`,
                        }
                      : { flex: `${span(it.minutes, untimed)} ${span(it.minutes, untimed)} 0` };
                  const inner = (
                    <>
                      {look === "line" && <BIcon name={it.kind} size={16} />}
                      {it.flag === "fix" && (
                        <i className="k-mfx" aria-hidden="true">
                          !
                        </i>
                      )}
                      {it.flag === "comments" && <i className="k-mdot" aria-hidden="true" />}
                      {it.claude && (
                        <i className="k-mcl" aria-hidden="true">
                          <BIcon name="spark" size={16} />
                        </i>
                      )}
                      {it.change && (
                        <i className="k-mdv" aria-hidden="true">
                          {it.change === "new" ? "+" : "•"}
                        </i>
                      )}
                    </>
                  );
                  return it.go === false || !onPick ? (
                    <span
                      key={it.id}
                      className={cls}
                      style={style}
                      role="img"
                      aria-label={words}
                      title={words}
                      data-map-item={it.id}
                    >
                      {inner}
                    </span>
                  ) : (
                    <button
                      key={it.id}
                      type="button"
                      className={cls}
                      style={style}
                      aria-label={words}
                      aria-current={it.current ? "page" : undefined}
                      title={words}
                      data-map-item={it.id}
                      onClick={() => onPick(it)}
                    >
                      {inner}
                    </button>
                  );
                })}
              </div>
              {look === "bars" && (
                <small className="k-mpl" aria-hidden="true">
                  {p.label}
                  {known ? ` · ${known} min` : ""}
                </small>
              )}
            </div>
          );
        })}
      </nav>
      {legend}
    </div>
  );
}
