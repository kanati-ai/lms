import { type KeyboardEvent, type PointerEvent, useRef, useState } from "react";

/**
 * Choosing the part of the sign-in picture that stays in view on every screen (docs/features/branding.md, slice 2):
 * click or drag on the picture, or move the point with the arrow keys (Shift for bigger steps). The point is a
 * slider for screen readers, read as "x% across, y% down", and its values go with the form as `nameX` and `nameY`.
 */
export function FocalPoint({
  image,
  x: startX,
  y: startY,
  nameX,
  nameY,
  labelledBy,
  describedBy,
  onChange,
}: {
  /** The picture's address, or null when there is none yet. */
  image: string | null;
  x: number;
  y: number;
  nameX: string;
  nameY: string;
  labelledBy: string;
  describedBy?: string;
  onChange?: (x: number, y: number) => void;
}) {
  const [point, setPoint] = useState({ x: startX, y: startY });
  const box = useRef<HTMLDivElement>(null);
  const dot = useRef<HTMLButtonElement>(null);
  const dragging = useRef(false);
  const words = `${point.x}% across, ${point.y}% down`;

  const set = (x: number, y: number) => {
    const next = {
      x: Math.round(Math.max(0, Math.min(100, x))),
      y: Math.round(Math.max(0, Math.min(100, y))),
    };
    setPoint(next);
    onChange?.(next.x, next.y);
  };
  const fromPointer = (e: PointerEvent) => {
    const r = box.current?.getBoundingClientRect();
    if (!r || r.width === 0 || r.height === 0) return;
    set(((e.clientX - r.left) / r.width) * 100, ((e.clientY - r.top) / r.height) * 100);
  };
  const onKey = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 10 : 2;
    const move: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
      Home: [-100, 0],
      End: [100, 0],
    };
    const m = move[e.key];
    if (!m) return;
    e.preventDefault();
    set(point.x + m[0], point.y + m[1]);
  };

  return (
    <div className="k-focal-wrap">
      <div
        ref={box}
        className={`k-focal ${image ? "" : "k-focal-empty"}`}
        data-focal-box=""
        style={
          image
            ? { backgroundImage: `url("${image}")`, backgroundPosition: `${point.x}% ${point.y}%` }
            : undefined
        }
        onPointerDown={(e) => {
          if (!image) return;
          dragging.current = true;
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // Capturing the pointer is a convenience; dragging still works without it.
          }
          fromPointer(e);
          dot.current?.focus({ preventScroll: true });
        }}
        onPointerMove={(e) => {
          if (dragging.current) fromPointer(e);
        }}
        onPointerUp={() => {
          dragging.current = false;
        }}
      >
        {image && (
          <button
            ref={dot}
            type="button"
            role="slider"
            className="k-focal-dot"
            data-focal-dot=""
            aria-labelledby={labelledBy}
            aria-describedby={describedBy}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={point.x}
            aria-valuetext={words}
            style={{ left: `${point.x}%`, top: `${point.y}%` }}
            onKeyDown={onKey}
          />
        )}
      </div>
      <p className="k-focal-v" data-focal-value="">
        {image ? words : "Add a picture to choose its focal point."}
      </p>
      <input type="hidden" name={nameX} value={point.x} />
      <input type="hidden" name={nameY} value={point.y} />
    </div>
  );
}
