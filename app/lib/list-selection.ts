import type { ShouldRevalidateFunctionArgs } from "react-router";

/**
 * What is chosen in a list, kept in the page's address (docs/features/next-gen-look.md, "The list pattern"), so it
 * survives a reload, the frame's right panel can be drawn with the page, and its button can carry the count.
 *
 * `?sel=` holds the ids of the rows chosen, joined by full stops, or "all" for every row that matches the list's
 * filters, on every page. One id alone is the row whose details the panel shows; the page's loader reads it.
 * A new page of the list, another order or another filter starts with nothing chosen: links that change those
 * leave `sel` out (`withoutSelection`).
 */
export const SEL = "sel";

export type ListSelection = {
  /** Every row that matches, on every page. */
  all: boolean;
  /** The chosen rows on this page. */
  ids: string[];
  /** The one row chosen, when it is exactly one: the row the panel shows. */
  one: string | null;
  /** How many are chosen: with `all`, the list's total. */
  count: number;
};

/** The one id `sel` holds, or "" when it holds none, several or "all". */
export function oneChosen(search: URLSearchParams | string): string {
  const raw = new URLSearchParams(search).get(SEL) ?? "";
  return raw && raw !== "all" && !raw.includes(".") ? raw : "";
}

export function selectionOf(
  search: URLSearchParams | string,
  pageIds: string[],
  total: number,
): ListSelection {
  const raw = new URLSearchParams(search).get(SEL) ?? "";
  const all = raw === "all";
  const ids = all ? pageIds : raw ? raw.split(".").filter((id) => pageIds.includes(id)) : [];
  const one = ids.length === 1 && !all ? (ids[0] as string) : null;
  return { all, ids, one, count: all ? total : ids.length };
}

/** The address's search part with these rows chosen ("" leaves `sel` out). */
export function withSelection(search: string, next: string[] | "all"): string {
  const p = new URLSearchParams(search);
  const value = next === "all" ? "all" : next.join(".");
  if (value) p.set(SEL, value);
  else p.delete(SEL);
  const q = p.toString();
  return q ? `?${q}` : "";
}

/** The address's search part with nothing chosen and these changes made: for a link to another page or order. */
export function withoutSelection(search: string, changes: Record<string, string> = {}): string {
  const p = new URLSearchParams(search);
  p.delete(SEL);
  for (const [k, v] of Object.entries(changes)) {
    if (v) p.set(k, v);
    else p.delete(k);
  }
  const q = p.toString();
  return q ? `?${q}` : "";
}

/**
 * A list page's `shouldRevalidate`: ticking rows changes only `sel`, and the list need not be fetched again for
 * that. It is fetched when the one row the panel shows changes, since the loader reads that row's details.
 */
export function selectionRevalidate({
  currentUrl,
  nextUrl,
  formMethod,
  defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs) {
  if (formMethod || currentUrl.pathname !== nextUrl.pathname || currentUrl.search === nextUrl.search)
    return defaultShouldRevalidate;
  if (oneChosen(currentUrl.search) !== oneChosen(nextUrl.search)) return defaultShouldRevalidate;
  const a = new URLSearchParams(currentUrl.search);
  const b = new URLSearchParams(nextUrl.search);
  a.delete(SEL);
  b.delete(SEL);
  return a.toString() === b.toString() ? false : defaultShouldRevalidate;
}

/**
 * The `shouldRevalidate` of a list whose loader already has every row's details to hand, so its panel reads the
 * chosen row from them: choosing or ticking rows never fetches the list again.
 */
export function rowsRevalidate({
  currentUrl,
  nextUrl,
  formMethod,
  defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs) {
  if (formMethod || currentUrl.pathname !== nextUrl.pathname || currentUrl.search === nextUrl.search)
    return defaultShouldRevalidate;
  const a = new URLSearchParams(currentUrl.search);
  const b = new URLSearchParams(nextUrl.search);
  a.delete(SEL);
  b.delete(SEL);
  return a.toString() === b.toString() ? false : defaultShouldRevalidate;
}
