import type { CSSProperties, ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { type Range, rangeOf } from "~/lib/dashboard-time";
import { openPanel } from "~/lib/frame";

/**
 * What is chosen on the dashboard lives in the page's address (docs/features/dashboard.md, "Choosing"): `item` is
 * the thing shown in the right panel and `show` the figure the time line draws. So a choice survives a reload, can
 * be sent to someone, and works before scripts load. Choosing does not move the page or add a step to Back.
 */

/** The figures the time line can draw. */
export const SHOWN = ["active", "finished", "time"] as const;
export type Shown = (typeof SHOWN)[number];

/** What the address says is chosen. */
export function usePicked(): { item: string | null; shown: Shown } {
  const [search] = useSearchParams();
  const show = search.get("show");
  return {
    item: search.get("item"),
    shown: SHOWN.find((s) => s === show) ?? "active",
  };
}

/** The address with one choice changed and the others kept. */
function useChoice() {
  const [search] = useSearchParams();
  return (name: "item" | "show" | "range", value: string) => {
    const next = new URLSearchParams();
    for (const key of ["item", "show", "range"] as const) {
      const v = key === name ? value : search.get(key);
      if (v) next.set(key, v);
    }
    return `?${next}`;
  };
}

/**
 * A link that shows something in the right panel. From the main pane it also opens the panel when it is folded
 * away (`reveal`), so the choice is never made out of sight.
 */
export function PickLink({
  item,
  reveal = false,
  current,
  className,
  children,
  ...rest
}: {
  item: string;
  reveal?: boolean;
  /** Whether this is what is showing; left out, it is when the address says so. */
  current?: boolean;
  className?: string;
  children: ReactNode;
  style?: CSSProperties;
  title?: string;
  "aria-label"?: string;
  "data-pick"?: string;
}) {
  const to = useChoice()("item", item);
  const { item: chosen } = usePicked();
  return (
    <Link
      to={to}
      replace
      preventScrollReset
      aria-current={(current ?? chosen === item) ? "true" : undefined}
      className={className}
      onClick={reveal ? () => openPanel() : undefined}
      {...rest}
    >
      {children}
    </Link>
  );
}

/**
 * One choice of the range the time line covers. Unlike the other choices it fetches the figures again, for the
 * range's own days; Month, the first one shown, leaves the address without one.
 */
export function RangeLink({ range, children }: { range: Range; children: ReactNode }) {
  const to = useChoice()("range", range === "month" ? "" : range);
  const [search] = useSearchParams();
  return (
    <Link
      to={to}
      replace
      preventScrollReset
      aria-current={rangeOf(search.get("range")) === range ? "true" : undefined}
    >
      {children}
    </Link>
  );
}

/** One choice of what the time line draws. */
export function ShowLink({ show, children }: { show: Shown; children: ReactNode }) {
  const to = useChoice()("show", show);
  const { shown } = usePicked();
  return (
    <Link to={to} replace preventScrollReset aria-current={shown === show ? "true" : undefined}>
      {children}
    </Link>
  );
}
