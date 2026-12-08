import {
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { usePictureBox } from "~/components/picture-box";
import { type Anchor, type Area, clock } from "~/config/review-model";
import { PinNumber, pinName, useReviewing } from "./comments";
import { RvIcon } from "./icons";
import type { Numbered } from "./places";

/**
 * Comments marked on media (docs/features/course-reviews.md, "The reviewer's tools"; decision 0057): a box drawn on
 * a picture, and a moment of a video. Each open one has a numbered pin on the picture or on a line under the video;
 * pressing it shows the comment's card. Drawing a box works with a pointer (drag, or a single tap), with the
 * keyboard (arrow keys move the box, Shift and an arrow key change its size) and with buttons that make it wider,
 * narrower, taller or shorter, so no dragging is ever needed (WCAG 2.2 2.5.7); nothing is decided by colour.
 */

const START: Area = { x: 35, y: 35, w: 30, h: 30 };
const clamp = (a: Area): Area => {
  const w = Math.min(100, Math.max(4, a.w));
  const h = Math.min(100, Math.max(4, a.h));
  return { w, h, x: Math.min(100 - w, Math.max(0, a.x)), y: Math.min(100 - h, Math.max(0, a.y)) };
};
/** How much one press of a size button changes the box, in hundredths of the picture. */
const SIZE_STEP = 5;
const SIZES: { label: string; w: number; h: number }[] = [
  { label: "Wider", w: SIZE_STEP, h: 0 },
  { label: "Narrower", w: -SIZE_STEP, h: 0 },
  { label: "Taller", w: 0, h: SIZE_STEP },
  { label: "Shorter", w: 0, h: -SIZE_STEP },
];
/** A size change keeps the box's middle where it was, as far as the picture's edges allow. */
const resize = (a: Area, dw: number, dh: number): Area => {
  const w = Math.min(100, Math.max(4, a.w + dw));
  const h = Math.min(100, Math.max(4, a.h + dh));
  return clamp({ w, h, x: a.x - (w - a.w) / 2, y: a.y - (h - a.h) / 2 });
};
const round = (a: Area): Area => ({
  x: Math.round(a.x * 10) / 10,
  y: Math.round(a.y * 10) / 10,
  w: Math.round(a.w * 10) / 10,
  h: Math.round(a.h * 10) / 10,
});

/**
 * The layer over a picture in a page under review: the boxes of open comments on it, and while an area is being
 * marked, the box being drawn with what to do with it.
 */
export function AreaLayer({
  holder,
  comments,
  marking,
  onMarked,
  onStop,
}: {
  /** The block the picture is in. */
  holder: RefObject<HTMLElement | null>;
  /** The open comments marked on this picture. */
  comments: Numbered[];
  /** Whether an area of this picture is being marked now. */
  marking: boolean;
  onMarked: (area: Area) => void;
  onStop: () => void;
}) {
  const { show } = useReviewing();
  const over = usePictureBox(() => holder.current);
  const [area, setArea] = useState<Area>(START);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const boxButton = useRef<HTMLButtonElement>(null);
  const guide = useRef<HTMLDivElement>(null);
  const help = useId();
  useEffect(() => {
    if (!marking) return;
    setArea(START);
    boxButton.current?.focus({ preventScroll: true });
    // How to mark sits above the picture: it and the top of the picture are brought into view together.
    guide.current?.scrollIntoView({ block: "start" });
  }, [marking]);
  if (!over) return null;
  const at = (e: PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)),
      y: Math.min(100, Math.max(0, ((e.clientY - r.top) / r.height) * 100)),
    };
  };
  const keys = (e: KeyboardEvent<HTMLButtonElement>) => {
    const step = e.altKey ? 1 : 5;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[
      e.key
    ];
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onStop();
      return;
    }
    if (!d) return;
    e.preventDefault();
    const [dx, dy] = d as [number, number];
    setArea((a) =>
      clamp(e.shiftKey ? { ...a, w: a.w + dx, h: a.h + dy } : { ...a, x: a.x + dx, y: a.y + dy }),
    );
  };
  const pos = (a: Area) => ({ left: `${a.x}%`, top: `${a.y}%`, width: `${a.w}%`, height: `${a.h}%` });
  return (
    <>
      <div
        className={`rv-over${marking ? " drawing" : ""}`}
        style={{ left: over.left, top: over.top, width: over.width, height: over.height }}
        data-area-layer=""
        onPointerDown={(e) => {
          if (!marking || e.target !== e.currentTarget) return;
          const p = at(e);
          drag.current = { ...p, moved: false };
          e.currentTarget.setPointerCapture(e.pointerId);
          e.preventDefault();
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!marking || !d) return;
          const p = at(e);
          if (Math.abs(p.x - d.x) + Math.abs(p.y - d.y) < 2) return;
          d.moved = true;
          setArea({
            x: Math.min(p.x, d.x),
            y: Math.min(p.y, d.y),
            w: Math.abs(p.x - d.x),
            h: Math.abs(p.y - d.y),
          });
        }}
        onPointerUp={(e) => {
          const d = drag.current;
          drag.current = null;
          if (!marking || !d) return;
          // A single tap puts the box where it was tapped, so no dragging is needed.
          if (!d.moved) setArea((a) => clamp({ ...a, x: d.x - a.w / 2, y: d.y - a.h / 2 }));
          else setArea((a) => clamp(a));
          boxButton.current?.focus({ preventScroll: true });
          void e;
        }}
      >
        {!marking &&
          comments.map((c) =>
            c.anchor.kind === "item" && c.anchor.area ? (
              // The box is drawn; its pin, at its corner, is what is pressed, so it is always large enough to press.
              <div
                key={c.id}
                className={`rv-area${c.severity === "must" ? " must" : ""}`}
                style={pos(c.anchor.area)}
              >
                <button
                  type="button"
                  className={`rv-pin rv-apin${c.severity === "must" ? " must" : ""}`}
                  data-pin={c.id}
                  aria-label={`${pinName(c)}, on an area of the picture: show it`}
                  title={pinName(c)}
                  onClick={() => show(c.id)}
                >
                  <PinNumber c={c} pin />
                </button>
              </div>
            ) : null,
          )}
        {marking && (
          <button
            ref={boxButton}
            type="button"
            className="rv-dbox"
            data-drawn-area=""
            style={pos(area)}
            aria-label="The area you are marking: press to comment on it"
            aria-describedby={help}
            onKeyDown={keys}
            onClick={() => onMarked(round(area))}
          />
        )}
      </div>
      {marking && (
        <div className="rv-marking" data-marking="" ref={guide}>
          <p id={help}>
            Drag on the picture to draw a box round what you mean, or tap where it is. The buttons below
            change its size. With the keyboard, arrow keys move the box, and Shift with an arrow key changes
            its size.
          </p>
          {/* biome-ignore lint/a11y/useSemanticElements: a row of buttons, not a form field. */}
          <div className="rv-crow" role="group" aria-label="Size of the box" data-area-size="">
            {SIZES.map((s) => {
              const next = round(resize(area, s.w, s.h));
              const same = next.w === round(area).w && next.h === round(area).h;
              return (
                <button
                  key={s.label}
                  type="button"
                  className="cv-tbtn"
                  aria-disabled={same || undefined}
                  onClick={() => {
                    if (!same) setArea((a) => resize(a, s.w, s.h));
                  }}
                >
                  {s.label}
                </button>
              );
            })}
          </div>
          <p className="sr-only" aria-live="polite" data-area-said="">
            The box is {Math.round(area.w)}% of the picture's width and {Math.round(area.h)}% of its height.
          </p>
          <div className="rv-crow">
            <button type="button" className="cv-tbtn" onClick={onStop}>
              Cancel
            </button>
            <button type="button" className="cv-tbtn" onClick={() => onMarked(round(area))}>
              Comment on this area
            </button>
          </div>
        </div>
      )}
    </>
  );
}

/**
 * Under a video in a page under review: "Comment at 0:12", which follows the video as it plays, and a line with a
 * pin for each open comment at a moment of it.
 */
export function Moments({
  video,
  anchor,
  comments,
}: {
  /** What holds the video. */
  video: RefObject<HTMLElement | null>;
  /** Where a comment on this video goes; its moment is added when the button is pressed. */
  anchor: Extract<Anchor, { kind: "item" }>;
  comments: Numbered[];
}) {
  const { canComment, start, show } = useReviewing();
  const [now, setNow] = useState(0);
  const [length, setLength] = useState(0);
  useEffect(() => {
    const v = video.current?.querySelector("video");
    if (!v) return;
    const tick = () => setNow(Math.floor(v.currentTime || 0));
    const meta = () => setLength(Number.isFinite(v.duration) ? v.duration : 0);
    meta();
    v.addEventListener("timeupdate", tick);
    v.addEventListener("seeked", tick);
    v.addEventListener("loadedmetadata", meta);
    v.addEventListener("durationchange", meta);
    return () => {
      v.removeEventListener("timeupdate", tick);
      v.removeEventListener("seeked", tick);
      v.removeEventListener("loadedmetadata", meta);
      v.removeEventListener("durationchange", meta);
    };
  }, [video]);
  const timed = comments.filter((c) => c.anchor.kind === "item" && c.anchor.time !== undefined);
  return (
    <>
      {timed.length > 0 && (
        <ul
          className={`rv-vmarks${length ? "" : " plain"}`}
          aria-label="Comments at moments of the video"
          data-moments=""
        >
          {timed.map((c) => {
            const t = c.anchor.kind === "item" ? (c.anchor.time ?? 0) : 0;
            return (
              <li key={c.id} style={length ? { left: `${Math.min(100, (t / length) * 100)}%` } : undefined}>
                <button
                  type="button"
                  className={`rv-pin${c.severity === "must" ? " must" : ""}`}
                  data-pin={c.id}
                  aria-label={`${pinName(c)}, at ${clock(t)}: show it`}
                  title={`${pinName(c)}, at ${clock(t)}`}
                  onClick={() => show(c.id)}
                >
                  <PinNumber c={c} pin />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {canComment && (
        <button
          type="button"
          className="rv-cb rv-cbw"
          data-moment=""
          onClick={(e) => {
            const v = video.current?.querySelector("video");
            v?.pause();
            const time = Math.floor(v?.currentTime ?? now);
            start({ ...anchor, quote: "", time }, e.currentTarget);
          }}
        >
          <RvIcon name="time" size={16} />
          <span>
            Comment at <span className="tabular-nums">{clock(now)}</span>
          </span>
        </button>
      )}
    </>
  );
}
