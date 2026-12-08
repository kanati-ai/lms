import type { CSSProperties, ReactNode } from "react";

/** One figure in a strip: what it counts, above its value. */
export type StripFigure = {
  label: ReactNode;
  value: ReactNode;
  /** Red, for a figure that counts what is overdue or failed and is above nought. Its label says what it is too. */
  bad?: boolean;
};

/**
 * How many figures go on each row where the strip is too narrow for one row: full rows of three where they come out
 * even, and never one figure alone on a row.
 */
export function narrowColumns(n: number): number {
  if (n <= 3) return Math.max(1, n);
  if (n === 4) return 2;
  return n % 3 === 1 ? 4 : 3;
}

/**
 * A page's key figures in one strip, split by thin lines (decision 61): each its label above a plain number, the
 * same kind of figure always drawn the same way. Where the strip is narrow they go in full rows (`narrowColumns`).
 */
export function FigureStrip({ label, figures }: { label: string; figures: StripFigure[] }) {
  return (
    <div className="k-fstrip-w">
      <ul
        aria-label={label}
        className="k-fstrip"
        data-figure-strip=""
        style={{ "--n": figures.length, "--nn": narrowColumns(figures.length) } as CSSProperties}
      >
        {figures.map((f, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a figure's place in the strip is its identity
          <li key={i} data-bad={f.bad ? "" : undefined}>
            <span>{f.label}</span>
            <b>{f.value}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}
