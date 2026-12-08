import { sql } from "drizzle-orm";
import {
  type CatalogueLists,
  type Entry,
  findEntry,
  mergeInto,
  newEntryKey,
  rename,
} from "~/config/catalogue";
import { type Actor, applyChange, loadSettings } from "~/config/store.server";
import type { Database } from "~/server/db";

/**
 * Categories and tags (docs/features/admin-completion.md, section 4): how many courses use each entry,
 * bringing values typed before the lists existed into the lists, and each change through the configuration
 * model (so it is in Change history with undo).
 */

type Draft = { category: string; tags: string[] };

async function drafts(db: Database): Promise<Draft[]> {
  const r = (await db.execute(
    sql`select draft->'details'->>'category' as category, coalesce(draft->'details'->'tags', '[]'::jsonb) as tags
        from courses where is_template = false`,
  )) as unknown as { rows: { category: string | null; tags: string[] }[] };
  return r.rows.map((x) => ({ category: x.category ?? "", tags: Array.isArray(x.tags) ? x.tags : [] }));
}

export type Usage = { categories: Record<string, number>; tags: Record<string, number> };

/** How many courses (drafts, not templates) use each category and tag. */
export async function catalogueUsage(db: Database, lists: CatalogueLists): Promise<Usage> {
  const out: Usage = { categories: {}, tags: {} };
  for (const d of await drafts(db)) {
    const c = findEntry(lists.categories, d.category);
    if (c) out.categories[c.key] = (out.categories[c.key] ?? 0) + 1;
    const seen = new Set<string>();
    for (const t of d.tags) {
      const e = findEntry(lists.tags, t);
      if (e && !seen.has(e.key)) {
        seen.add(e.key);
        out.tags[e.key] = (out.tags[e.key] ?? 0) + 1;
      }
    }
  }
  return out;
}

/**
 * Adds to the lists any category or tag typed on a course before the lists existed. Run when the page
 * opens; recorded like any other change. Returns the lists as they now are. With `keep: false` (the visitor demo,
 * where opening a page writes nothing) the lists are shown with them added, but nothing is saved.
 */
export async function bringInTyped(
  db: Database,
  actor: Actor,
  siteName?: string,
  { keep = true }: { keep?: boolean } = {},
): Promise<CatalogueLists> {
  const lists = (await loadSettings(db, siteName)).catalogue;
  const add = { categories: new Map<string, string>(), tags: new Map<string, string>() };
  for (const d of await drafts(db)) {
    const c = d.category.trim();
    if (c && !findEntry(lists.categories, c)) add.categories.set(c.toLowerCase(), c.slice(0, 80));
    for (const raw of d.tags) {
      const t = String(raw).trim();
      if (t && !findEntry(lists.tags, t)) add.tags.set(t.toLowerCase(), t.slice(0, 40));
    }
  }
  if (add.categories.size === 0 && add.tags.size === 0) return lists;
  const next: CatalogueLists = {
    categories: [
      ...lists.categories,
      ...[...add.categories.values()].map((name) => ({ key: newEntryKey("c"), name, aliases: [] })),
    ].slice(0, 100),
    tags: [
      ...lists.tags,
      ...[...add.tags.values()].map((name) => ({ key: newEntryKey("t"), name, aliases: [] })),
    ].slice(0, 300),
  };
  if (!keep) return next;
  const r = await applyChange(db, actor, "catalogue", next, { siteName });
  return r.ok ? next : lists;
}

export type CatalogueOp =
  | { op: "add"; list: "categories" | "tags"; name: string }
  | { op: "rename"; list: "categories" | "tags"; key: string; name: string }
  | { op: "move"; list: "categories" | "tags"; key: string; by: -1 | 1 }
  | { op: "merge"; list: "categories" | "tags"; key: string; into: string }
  | { op: "delete"; list: "categories" | "tags"; key: string };

const what = (list: "categories" | "tags") => (list === "categories" ? "category" : "tag");

/** Applies one change to the lists. A category or tag that courses use can only be merged, never deleted. */
export async function changeCatalogue(
  db: Database,
  actor: Actor,
  op: CatalogueOp,
  siteName?: string,
): Promise<{ ok: true; changeId: string | null; message: string } | { ok: false; message: string }> {
  const lists = (await loadSettings(db, siteName)).catalogue;
  const list: Entry[] = lists[op.list];
  const entry = "key" in op ? list.find((e) => e.key === op.key) : undefined;
  if ("key" in op && !entry) return { ok: false, message: `That ${what(op.list)} could not be found.` };
  let next: Entry[] = list;
  let message = "";
  switch (op.op) {
    case "add": {
      const name = op.name.trim();
      if (findEntry(list, name))
        return { ok: false, message: `There is already a ${what(op.list)} called ${name}.` };
      next = [...list, { key: newEntryKey(op.list === "categories" ? "c" : "t"), name, aliases: [] }];
      message = `Added ${name}.`;
      break;
    }
    case "rename": {
      const name = op.name.trim();
      const clash = findEntry(list, name);
      if (clash && clash.key !== op.key)
        return { ok: false, message: `There is already a ${what(op.list)} called ${name}.` };
      next = rename(list, op.key, name);
      message = `Renamed ${entry?.name} to ${name}.`;
      break;
    }
    case "move": {
      const i = list.findIndex((e) => e.key === op.key);
      const j = i + op.by;
      if (j < 0 || j >= list.length) return { ok: false, message: "It cannot move further." };
      next = [...list];
      [next[i], next[j]] = [next[j] as Entry, next[i] as Entry];
      message = `Moved ${entry?.name} ${op.by < 0 ? "up" : "down"}.`;
      break;
    }
    case "merge": {
      const merged = mergeInto(list, op.key, op.into);
      if (!merged) return { ok: false, message: `Choose another ${what(op.list)} to merge into.` };
      next = merged;
      message = `Merged ${entry?.name} into ${list.find((e) => e.key === op.into)?.name}.`;
      break;
    }
    case "delete": {
      const used = (await catalogueUsage(db, lists))[op.list][op.key] ?? 0;
      if (used > 0)
        return {
          ok: false,
          message: `${used === 1 ? "1 course uses" : `${used} courses use`} ${entry?.name}. Merge it into another ${what(op.list)} instead.`,
        };
      next = list.filter((e) => e.key !== op.key);
      message = `Deleted ${entry?.name}.`;
      break;
    }
  }
  const r = await applyChange(db, actor, "catalogue", { ...lists, [op.list]: next }, { siteName });
  if (!r.ok) return { ok: false, message: Object.values(r.errors)[0] ?? "Not saved." };
  return { ok: true, changeId: r.changeId, message };
}
