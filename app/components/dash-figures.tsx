import type { ReactNode } from "react";
import { PickLink, usePicked } from "~/components/dash-pick";
import { curveThrough } from "~/lib/dashboard-time";
import { KIcon, type KIconName } from "./k-icons";

/**
 * The dashboard's tiles and the small figures drawn in them (docs/features/dashboard.md, "Tiles"). Every tile has
 * the same parts in the same places: a small label, one big number and a figure drawn from the same data. The
 * figures are neutral: ink on the tile, a quieter shade for what came before, and a course's own colour only as a
 * small mark. Each one that carries figures the words beside it do not has them in words for a screen reader.
 */

/**
 * One tile: its label, then what it holds. With `item`, the label is a link that shows the tile's detail in the
 * right panel, and the link covers the whole tile, so choosing anywhere on it follows the link.
 */
export function Tile({
  id,
  icon,
  label,
  item,
  className = "",
  children,
}: {
  id: string;
  icon: KIconName;
  label: string;
  item?: string;
  className?: string;
  children: ReactNode;
}) {
  const { item: chosen } = usePicked();
  return (
    <section
      className={`k-dtile ${className}`}
      aria-labelledby={id}
      data-chosen={item && chosen === item ? "" : undefined}
    >
      <h3 id={id} className="k-dth">
        <KIcon name={icon} size={16} />
        {item ? (
          <PickLink item={item} reveal className="k-dtl" data-pick={item}>
            {label}
          </PickLink>
        ) : (
          <span>{label}</span>
        )}
      </h3>
      {children}
    </section>
  );
}

/** The tile's one big number, with a few quiet words after it. */
export function Big({ children, small }: { children: ReactNode; small?: ReactNode }) {
  return (
    <p className="k-dbig">
      {children}
      {small ? <small> {small}</small> : null}
    </p>
  );
}

/** A ring filled clockwise from the top by a share of 100. */
export function RingFigure({ percent, label }: { percent: number; label: string }) {
  const p = Math.max(0, Math.min(100, percent));
  return (
    <svg className="k-dring" viewBox="0 0 100 100" role="img" aria-label={label}>
      <circle className="k-dtrack" cx="50" cy="50" r="42" />
      {p > 0 && (
        <circle
          className="k-dfill k-ddraw"
          cx="50"
          cy="50"
          r="42"
          pathLength={100}
          strokeDasharray={`${p} 100`}
        />
      )}
    </svg>
  );
}

/** A half ring filled from the left by a share of 100, with the figure written under its arch. */
export function GaugeFigure({
  percent,
  label,
  children,
}: {
  percent: number | null;
  label: string;
  children: ReactNode;
}) {
  const p = Math.max(0, Math.min(100, percent ?? 0));
  return (
    <div className="k-dgauge" role="img" aria-label={label}>
      <svg viewBox="0 0 104 60" aria-hidden="true" focusable="false">
        <path className="k-dtrack" d="M8 54a44 44 0 0 1 88 0" />
        {p > 0 && (
          <path
            className="k-dfill k-ddraw"
            d="M8 54a44 44 0 0 1 88 0"
            pathLength={100}
            strokeDasharray={`${p} 100`}
          />
        )}
      </svg>
      <span className="k-dbig" aria-hidden="true">
        {children}
      </span>
    </div>
  );
}

/** A bar for each period, the latest in full ink and the earlier ones quieter. */
export function BarsFigure({ values, label }: { values: number[]; label: string }) {
  const max = Math.max(1, ...values);
  return (
    <div className="k-dbars" role="img" aria-label={label}>
      {values.map((v, i) => (
        <i
          // biome-ignore lint/suspicious/noArrayIndexKey: the periods in order, which never change place
          key={i}
          className={i === values.length - 1 ? "on" : undefined}
          style={{ height: v > 0 ? `${Math.max(6, Math.round((v / max) * 100))}%` : "2px" }}
        />
      ))}
    </div>
  );
}

/** One bar split by share, each part marked in its own colour, with a legend that names and counts each part. */
export function StackFigure({
  parts,
  label,
}: {
  parts: { key: string; name: string; value: number; colour: string }[];
  label: string;
}) {
  const shown = parts.filter((p) => p.value > 0);
  return (
    <>
      <div className="k-dstack" role="img" aria-label={label}>
        {shown.map((p) => (
          <i key={p.key} style={{ flexGrow: p.value, background: p.colour }} />
        ))}
      </div>
      <ul className="k-dleg">
        {shown.map((p) => (
          <li key={p.key}>
            <i style={{ background: p.colour }} aria-hidden="true" />
            <span>{p.name}</span>
            <b>{p.value.toLocaleString("en-GB")}</b>
          </li>
        ))}
      </ul>
    </>
  );
}

/** A line of recent figures over a soft fill, drawn for the eye: the figure it belongs to is written beside it. */
export function SparkFigure({ values }: { values: number[] }) {
  if (values.length < 2 || values.every((v) => v === 0))
    return <div className="k-dspark k-dspark-none" aria-hidden="true" />;
  const max = Math.max(...values);
  const line = curveThrough(
    values.map((v, i) => [(i / (values.length - 1)) * 100, 40 - (v / max) * 34] as const),
  );
  return (
    <svg
      className="k-dspark"
      viewBox="0 0 100 44"
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      <path className="k-darea" d={`${line}L100,44L0,44Z`} />
      <path className="k-dline" d={line} />
    </svg>
  );
}
