/**
 * The order a list is in, kept in the page's address as `?sort=` (docs/features/next-gen-look.md, "The list
 * pattern"): a column's key, with a minus in front for last first. The table's headings are links that change it
 * (`SelectTable` in app/components/list-parts.tsx). A page whose loader has every row to hand sorts them with
 * `sortRows`; a page that reads one page of a long list at a time sorts in its query instead.
 */
export type ListSort = { by: string; down: boolean };

/** The order the address asks for, if it is one the list offers; otherwise `fallback`. */
export function listSort(
  raw: string | null | undefined,
  keys: readonly string[],
  fallback: ListSort,
): ListSort {
  const down = Boolean(raw?.startsWith("-"));
  const by = (raw ?? "").replace(/^-/, "");
  return keys.includes(by) ? { by, down } : fallback;
}

/** The address's value for an order: what `listSort` reads back. */
export const sortParam = (s: ListSort) => `${s.down ? "-" : ""}${s.by}`;

type Key = string | number | boolean | null | undefined;

const words = new Intl.Collator("en-GB", { sensitivity: "base", numeric: true });

/**
 * The rows in the order asked for. Words are compared as a person reads them (letters before case, numbers by
 * value); something with no value goes last whichever way the list is turned. Rows that tie keep their order, so a
 * list that was newest first stays so within a tie.
 */
export function sortRows<Row>(
  rows: readonly Row[],
  sort: ListSort,
  keyOf: Record<string, (row: Row) => Key>,
): Row[] {
  const get = keyOf[sort.by];
  if (!get) return [...rows];
  const empty = (v: Key) => v === null || v === undefined || v === "";
  return rows
    .map((row, i) => ({ row, i, v: get(row) }))
    .sort((a, b) => {
      if (empty(a.v) || empty(b.v)) return empty(a.v) === empty(b.v) ? a.i - b.i : empty(a.v) ? 1 : -1;
      const c =
        typeof a.v === "string" && typeof b.v === "string"
          ? words.compare(a.v, b.v)
          : Number(a.v) - Number(b.v);
      return (sort.down ? -c : c) || a.i - b.i;
    })
    .map((x) => x.row);
}
