/** Reads a selection posted from a list: the ticked rows, or "all matching" with the list's filters. */
export function selectionFrom(form: FormData) {
  const filters: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (k.startsWith("f_")) filters[k.slice(2)] = String(v);
  return { ids: form.getAll("id").map(String).filter(Boolean), all: form.get("all") === "1", filters };
}

/** The same selection as hidden fields, to carry from the check to Apply. */
export function selectionHidden(sel: ReturnType<typeof selectionFrom>): Record<string, string | string[]> {
  if (sel.all)
    return { all: "1", ...Object.fromEntries(Object.entries(sel.filters).map(([k, v]) => [`f_${k}`, v])) };
  return { id: sel.ids };
}
