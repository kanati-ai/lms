import * as z from "zod";

/**
 * Categories and tags (docs/features/admin-completion.md, section 4): the lists the catalogue filters by.
 * A course holds a category and tags as keys from these lists. Values typed before the lists existed, and
 * the old keys and names of merged or renamed entries, are kept as aliases, so every course still finds
 * its entry without anyone rewriting published course versions.
 */

const name = (what: string, max: number) =>
  z
    .string()
    .trim()
    .min(1, `Give the ${what} a name.`)
    .max(max, `Keep the ${what}'s name under ${max} characters.`);

const entry = (prefix: "c" | "t", what: string, max: number) =>
  z.object({
    key: z.string().regex(new RegExp(`^${prefix}-[0-9a-f]{8}$`), `That ${what} could not be found.`),
    name: name(what, max),
    aliases: z.array(z.string().max(80)).max(200),
  });

const unique = (what: string) => (list: { name: string }[], ctx: z.RefinementCtx) => {
  const seen = new Set<string>();
  for (const e of list) {
    const n = e.name.toLowerCase();
    if (seen.has(n)) {
      ctx.addIssue({ code: "custom", message: `There are two ${what}s called ${e.name}.` });
      return;
    }
    seen.add(n);
  }
};

export const catalogueSchema = z.object({
  categories: z
    .array(entry("c", "category", 80))
    .max(100, "At most 100 categories.")
    .superRefine(unique("category")),
  tags: z
    .array(entry("t", "tag", 40))
    .max(300, "At most 300 tags.")
    .superRefine(unique("tag")),
});
export type CatalogueLists = z.infer<typeof catalogueSchema>;
export type Entry = CatalogueLists["categories"][number];

export const defaultCatalogue = (): CatalogueLists => ({ categories: [], tags: [] });

export function newEntryKey(prefix: "c" | "t", random: () => number = Math.random) {
  return `${prefix}-${Math.floor(random() * 0xffffffff)
    .toString(16)
    .padStart(8, "0")}`;
}

/** The entry a course's stored value means: by key, by an alias, or by name. */
export function findEntry(list: readonly Entry[], value: string): Entry | undefined {
  const v = value.trim().toLowerCase();
  if (!v) return undefined;
  return (
    list.find((e) => e.key === value) ??
    list.find((e) => e.aliases.some((a) => a.toLowerCase() === v)) ??
    list.find((e) => e.name.toLowerCase() === v)
  );
}

/** A category as people see it: its current name, or the typed value if it is not in the list. */
export function categoryName(lists: CatalogueLists, value: string) {
  return findEntry(lists.categories, value)?.name ?? value;
}

/** Tags as people see them, without repeats. */
export function tagNames(lists: CatalogueLists, values: readonly string[]) {
  return [...new Set(values.map((v) => findEntry(lists.tags, v)?.name ?? v).filter(Boolean))];
}

/** Merges one entry into another: the first goes, and its key, name and aliases point at the second. */
export function mergeInto(list: readonly Entry[], fromKey: string, intoKey: string): Entry[] | null {
  const from = list.find((e) => e.key === fromKey);
  const into = list.find((e) => e.key === intoKey);
  if (!from || !into || from.key === into.key) return null;
  return list
    .filter((e) => e.key !== fromKey)
    .map((e) =>
      e.key === intoKey
        ? { ...e, aliases: [...new Set([...e.aliases, from.key, from.name, ...from.aliases])].slice(0, 200) }
        : e,
    );
}

/** Renames an entry, keeping the old name as an alias for values typed before. */
export function rename(list: readonly Entry[], key: string, to: string): Entry[] {
  return list.map((e) =>
    e.key === key && e.name !== to.trim()
      ? { ...e, name: to.trim(), aliases: [...new Set([...e.aliases, e.name])].slice(0, 200) }
      : e,
  );
}

/** A change to the lists, in words, for the preview and Change history. */
export function describeCatalogueChange(before: CatalogueLists, after: CatalogueLists): string[] {
  const lines: string[] = [];
  const compare = (was: readonly Entry[], now: readonly Entry[], what: string) => {
    for (const n of now) {
      const w = was.find((x) => x.key === n.key);
      if (!w) lines.push(`Added the ${what} ${n.name}`);
      else if (w.name !== n.name) lines.push(`Renamed the ${what} ${w.name} to ${n.name}`);
    }
    for (const w of was)
      if (!now.some((x) => x.key === w.key)) {
        const into = now.find((x) => x.aliases.includes(w.key));
        lines.push(into ? `Merged the ${what} ${w.name} into ${into.name}` : `Deleted the ${what} ${w.name}`);
      }
    const order = (l: readonly Entry[]) =>
      l
        .filter((e) => was.some((x) => x.key === e.key) && now.some((x) => x.key === e.key))
        .map((e) => e.key)
        .join();
    if (lines.length === 0 && order(was) !== order(now)) lines.push(`Changed the order of the ${what}s`);
  };
  compare(before.categories, after.categories, "category");
  compare(before.tags, after.tags, "tag");
  return lines.length ? lines : ["No visible change"];
}
