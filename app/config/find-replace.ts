import type { Block, Course, Item } from "./course-model";
import { kindLabel } from "./course-model";
import { type Inline, parseInline, plainInline, writeInline } from "./markup";

/**
 * Find and replace across a course (docs/features/course-builder.md, "Find and replace"): every word a learner
 * reads, in every part, item and block. Replacing is one change to the draft, so Undo takes it all back.
 */

export type Found = {
  /** The item it is in, or null for a part's own words. */
  itemId: string | null;
  partId: string;
  /** Where, in words: "“The fire triangle”, text". */
  where: string;
  /** A little of the words round it. */
  snippet: string;
  count: number;
};

type Opts = { matchCase?: boolean; wholeWords?: boolean };

function pattern(find: string, o: Opts): RegExp | null {
  if (!find) return null;
  const body = find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(
    o.wholeWords ? `(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])` : body,
    `gu${o.matchCase ? "" : "i"}`,
  );
}

/** Each run of words a course holds that a learner reads, with where it is and a way to change it. */
type Spot = {
  itemId: string | null;
  partId: string;
  where: string;
  get: () => string;
  set: (v: string) => void;
};

function blockSpots(b: Block): { label: string; get: () => string; set: (v: string) => void }[] {
  const s = <K extends string>(o: Record<K, string>, k: K, label: string) => ({
    label,
    get: () => o[k],
    set: (v: string) => (o[k] = v),
  });
  switch (b.type) {
    case "heading":
      return [s(b, "text", "heading")];
    case "text":
      return [s(b, "text", "text")];
    case "callout": {
      const out = [s(b, "text", "callout")];
      if (b.title !== undefined)
        out.push({ label: "callout's bold words", get: () => b.title ?? "", set: (v) => (b.title = v) });
      return out;
    }
    case "image": {
      const out = [s(b, "caption", "picture's caption"), s(b, "alt", "picture's description")];
      if (b.description !== undefined)
        out.push({
          label: "picture's written description",
          get: () => b.description ?? "",
          set: (v) => (b.description = v),
        });
      return out;
    }
    case "video":
      return [s(b, "caption", "video's caption"), s(b, "transcript", "video's transcript")];
    case "document":
      return [s(b, "caption", "document's caption")];
    case "table":
      return [
        s(b, "caption", "table's caption"),
        ...b.rows.flatMap((row, r) =>
          row.map((_, c) => ({
            label: "table",
            get: () => b.rows[r]?.[c] ?? "",
            set: (v: string) => {
              const at = b.rows[r];
              if (at) at[c] = v;
            },
          })),
        ),
      ];
    case "steps":
      return b.steps.flatMap((x) => [s(x, "title", "step"), s(x, "text", "step")]);
    case "example":
      return [
        s(b, "title", "worked example"),
        ...b.steps.map((x) => s(x, "text", "worked example")),
        s(b, "outcome", "worked example"),
      ];
    case "question":
      return [
        s(b, "text", "quick question"),
        ...b.options.flatMap((o) => [s(o, "text", "quick question"), s(o, "feedback", "quick question")]),
      ];
    case "addon":
      return [];
  }
}

function itemSpots(it: Item): { label: string; get: () => string; set: (v: string) => void }[] {
  const out: { label: string; get: () => string; set: (v: string) => void }[] = [
    {
      label: "title",
      get: () => it.title,
      set: (v: string) => {
        it.title = v;
      },
    },
  ];
  if (it.kind === "page") {
    if (it.lead !== undefined)
      out.push({ label: "key point", get: () => it.lead ?? "", set: (v) => (it.lead = v) });
    for (const b of it.blocks) out.push(...blockSpots(b));
  }
  if (it.kind === "video")
    out.push({ label: "transcript", get: () => it.transcript, set: (v) => (it.transcript = v) });
  if (it.kind === "document")
    out.push({ label: "description", get: () => it.description, set: (v) => (it.description = v) });
  if (it.kind === "check" || it.kind === "exam")
    out.push({ label: "introduction", get: () => it.intro, set: (v) => (it.intro = v) });
  return out;
}

function spots(doc: Course): Spot[] {
  const out: Spot[] = [];
  doc.modules.forEach((m, mi) => {
    const part = `Module ${mi + 1}`;
    out.push({
      itemId: null,
      partId: m.id,
      where: `${part}, its title`,
      get: () => m.title,
      set: (v) => (m.title = v),
    });
    out.push({
      itemId: null,
      partId: m.id,
      where: `${part}, its introduction`,
      get: () => m.intro,
      set: (v) => (m.intro = v),
    });
    for (const it of m.items)
      for (const x of itemSpots(it))
        out.push({
          itemId: it.id,
          partId: m.id,
          where: `“${it.title || kindLabel(it.kind)}”, ${x.label}`,
          get: x.get,
          set: x.set,
        });
  });
  return out;
}

/**
 * The words a reader sees are searched, never the marks round them: looking for "red" finds the word, not the
 * colour mark "{red}", and replacing never breaks a mark (the test plan, FA5). Each line is read into
 * its words and marks; only the words are matched.
 */
const wordsOf = (nodes: Inline[]): string[] =>
  nodes.flatMap((n) => (n.kind === "text" ? [n.text] : wordsOf(n.children)));

const withWords = (nodes: Inline[], change: (words: string) => string): Inline[] =>
  nodes.map((n) =>
    n.kind === "text" ? { ...n, text: change(n.text) } : { ...n, children: withWords(n.children, change) },
  );

/** How many times the words are in the text, and the text as a reader sees it (its marks left out). */
function hitsIn(text: string, re: RegExp): { count: number; plain: string } {
  let count = 0;
  const lines = text.split("\n").map((line) => {
    const nodes = parseInline(line);
    for (const words of wordsOf(nodes)) count += words.match(re)?.length ?? 0;
    return plainInline(nodes);
  });
  return { count, plain: lines.join(" ") };
}

/** Where the words are found: one entry for each place, with how many times. */
export function findInCourse(doc: Course, find: string, o: Opts = {}): Found[] {
  const re = pattern(find, o);
  if (!re) return [];
  const out: Found[] = [];
  for (const sp of spots(doc)) {
    const { count, plain } = hitsIn(sp.get(), re);
    if (count === 0) continue;
    const text = plain.replace(/\s+/g, " ");
    re.lastIndex = 0;
    const first = Math.max(0, text.search(re));
    const from = Math.max(0, first - 30);
    const to = first + find.length + 40;
    const snippet = `${from > 0 ? "…" : ""}${text.slice(from, to)}${to < text.length ? "…" : ""}`;
    out.push({ itemId: sp.itemId, partId: sp.partId, where: sp.where, snippet, count });
  }
  return out;
}

/** The course with every match replaced, and how many were. Only the items named, when `onlyItem` is given. */
export function replaceInCourse(
  doc: Course,
  find: string,
  replacement: string,
  o: Opts & { onlyItem?: string | null } = {},
): { doc: Course; count: number } {
  const re = pattern(find, o);
  if (!re) return { doc, count: 0 };
  const copy = structuredClone(doc);
  let n = 0;
  for (const sp of spots(copy)) {
    if (o.onlyItem && sp.itemId !== o.onlyItem) continue;
    const text = sp.get();
    if (hitsIn(text, re).count === 0) continue;
    // Only a line that holds the words is written again, and only its words change: its marks stay as they are.
    // The replacement is taken as it is written: "$" in it means a "$".
    sp.set(
      text
        .split("\n")
        .map((line) => {
          const nodes = parseInline(line);
          const here = wordsOf(nodes).reduce((c, words) => c + (words.match(re)?.length ?? 0), 0);
          if (here === 0) return line;
          n += here;
          return writeInline(withWords(nodes, (words) => words.replace(re, () => replacement)));
        })
        .join("\n"),
    );
  }
  return { doc: copy, count: n };
}
