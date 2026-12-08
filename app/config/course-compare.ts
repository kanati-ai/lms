import { backgroundWords, schemeName } from "./course-look";
import type { Block, Course, Item, Module } from "./course-model";
import { blockWords, kindLabel } from "./course-model";
import { courseSize, isCourseSize, sizeName } from "./course-size";

/**
 * Comparing the draft with the live version (docs/features/course-builder.md, "Versions and Compare"). Each change
 * is said in plain words and can be put back on its own: the draft takes the live version's part again, and
 * nothing else moves. On publishing, the list becomes the "What's new" note. Everything is compared by the ids the
 * course gives its parts, items and blocks, so a block that moved is the same block.
 */

export type Change = {
  /** Stable for as long as the change is there: what it is about, by id. */
  id: string;
  /** The item it is on, or null for the course as a whole (its brief, its rules, a part). */
  itemId: string | null;
  /** In a few words: "Key point reworded", "Picture added". */
  title: string;
  /** What changed, plainly: “Old words” became “new words”, or where it is. */
  detail: string;
  /** Put it back (the live version's), or take it out (it is new in the draft). */
  back: "put" | "take";
  /** For the "What's new" note: the page or part it is on, when it has one. */
  on?: string;
};

const json = (v: unknown) => JSON.stringify(v ?? null);
const same = (a: unknown, b: unknown) => json(a) === json(b);
const quote = (s: string, n = 70) => {
  const t = s.replace(/\s+/g, " ").trim();
  return `“${t.length > n ? `${t.slice(0, n - 1)}…` : t}”`;
};
const BLOCK_NAME: Record<Block["type"], string> = {
  heading: "Heading",
  text: "Text",
  callout: "Callout",
  image: "Picture",
  video: "Video",
  document: "Document",
  table: "Table",
  steps: "Steps",
  example: "Worked example",
  question: "Quick question",
  addon: "Block from an add-on",
};
const blockName = (b: Block) => (b.type === "addon" ? b.label || BLOCK_NAME.addon : BLOCK_NAME[b.type]);

/** The words of the brief and card that are compared one by one, with what each is called. */
const DETAILS: [keyof Course["details"], string][] = [
  ["title", "Title"],
  ["shortDescription", "Summary"],
  ["description", "Full description"],
  ["outcomes", "Outcomes"],
  ["outcomeFade", "How quickly each outcome fades"],
  ["why", "What this course is for"],
  ["goal", "Goal at work"],
  ["audience", "Who it is for"],
  ["audienceOptions", "Roles learners choose from"],
  ["prerequisites", "What people should already know"],
  ["category", "Category"],
  ["tags", "Tags"],
  ["code", "Course code"],
  ["size", "Course size"],
  ["durationMinutes", "Target length"],
  ["level", "Level"],
  ["cpdHours", "CPD hours"],
  ["shortName", "Short name"],
  ["icon", "Icon"],
  ["cover", "Cover"],
  ["imageKey", "Course picture"],
  ["imageAlt", "Course picture's description"],
];

function wordsOf(v: unknown): string {
  if (typeof v === "string") return v;
  if (Array.isArray(v))
    return v
      .map((x) =>
        typeof x === "string" ? x : x && typeof x === "object" && "label" in x ? String(x.label) : "",
      )
      .filter(Boolean)
      .join("; ");
  if (typeof v === "number") return String(v);
  return "";
}

/** “Old” became “new”, when both are short words; otherwise just that it changed. */
function became(a: string, b: string, what = "") {
  if (!a.trim() && b.trim()) return `Now ${quote(b)}.`;
  if (a.trim() && !b.trim()) return `${quote(a)} was taken out.`;
  if (a.length <= 140 && b.length <= 140) {
    // One word changed: say which.
    const wa = a.split(/\s+/);
    const wb = b.split(/\s+/);
    if (wa.length === wb.length) {
      const diff = wa.map((w, i) => [w, wb[i] ?? ""] as const).filter(([x, y]) => x !== y);
      if (diff.length === 1 && diff[0])
        return `${quote(diff[0][0], 40)} became ${quote(diff[0][1], 40)}${what ? `, ${what}` : ""}.`;
    }
    return `${quote(a)} became ${quote(b)}.`;
  }
  return what ? `The words of ${what} changed.` : "The words changed.";
}

type Where = { m: number; i: number; item: Item };
function index(doc: Course): Map<string, Where> {
  const at = new Map<string, Where>();
  doc.modules.forEach((m, mi) => {
    m.items.forEach((item, i) => {
      at.set(item.id, { m: mi, i, item });
    });
  });
  return at;
}
const partName = (m: number) => `Module ${m + 1}`;

/** Whether two blocks differ in anything a learner sees or the course records. */
const blockDiffers = (a: Block, b: Block) => !same(a, b);

function blockChange(live: Block, draft: Block): { title: string; detail: string } {
  const name = blockName(draft);
  if (live.type !== draft.type)
    return { title: `${blockName(live)} turned into ${name.toLowerCase()}`, detail: "" };
  if (draft.type === "image" && live.type === "image") {
    if (live.imageKey !== draft.imageKey)
      return { title: "Picture replaced", detail: "A different picture." };
    if (live.caption !== draft.caption)
      return { title: "Picture's caption changed", detail: became(live.caption, draft.caption) };
    if (live.alt !== draft.alt)
      return { title: "Picture's description changed", detail: became(live.alt, draft.alt) };
    return { title: "Picture changed", detail: "Its settings." };
  }
  if ((draft.type === "video" || draft.type === "document") && draft.type === live.type) {
    if (live.fileKey !== draft.fileKey)
      return { title: `${name} replaced`, detail: `Now ${draft.fileName || "a new file"}.` };
    if (live.caption !== draft.caption)
      return { title: `${name}'s caption changed`, detail: became(live.caption, draft.caption) };
    return { title: `${name} changed`, detail: "Its captions, transcript or width." };
  }
  const a = blockWords(live);
  const b = blockWords(draft);
  if (a === b) return { title: `${name} changed`, detail: "Its settings." };
  const one = became(a, b);
  return { title: `${name} reworded`, detail: one };
}

/** Every change from the live version to the draft, in the order the course runs. */
export function compareCourse(live: Course, draft: Course): Change[] {
  const out: Change[] = [];
  for (const [key, label] of DETAILS) {
    const a = live.details[key];
    const b = draft.details[key];
    if (same(a, b)) continue;
    const words = typeof a === "string" || Array.isArray(a) || typeof a === "number";
    // A size is said by its name; one not chosen yet was only suggested.
    const sized = (v: unknown) => (isCourseSize(v) ? sizeName(v) : "Not chosen");
    out.push({
      id: `detail:${key}`,
      itemId: null,
      title: `${label} changed`,
      detail:
        key === "size" ? `${sized(a)} became ${sized(b)}.` : words ? became(wordsOf(a), wordsOf(b)) : "",
      back: "put",
    });
  }
  if (!same(live.access, draft.access))
    out.push({
      id: "access",
      itemId: null,
      title: "Who gets it changed",
      detail: "Who can see the course, or enrol and leave.",
      back: "put",
    });
  if (!same(live.rules, draft.rules))
    out.push({
      id: "rules",
      itemId: null,
      title: "Rules changed",
      detail: "The order, completion, due date or certificate.",
      back: "put",
    });
  if (!same(live.theme?.scheme ?? null, draft.theme?.scheme ?? null))
    out.push({
      id: "theme",
      itemId: null,
      title: "Course look changed",
      detail:
        schemeName(live.theme?.scheme) === schemeName(draft.theme?.scheme)
          ? "The colours of the scheme changed."
          : `Colour scheme: ${schemeName(live.theme?.scheme)} became ${schemeName(draft.theme?.scheme)}.`,
      back: "put",
    });
  if (!same(live.theme?.logo ?? null, draft.theme?.logo ?? null))
    out.push({
      id: "logo",
      itemId: null,
      title: "Course logo changed",
      detail: !draft.theme?.logo
        ? "The logo was taken off."
        : !live.theme?.logo
          ? "A logo was added."
          : live.theme.logo.imageKey !== draft.theme.logo.imageKey
            ? "The logo's picture was replaced."
            : live.theme.logo.show !== draft.theme.logo.show
              ? draft.theme.logo.show
                ? "Learners are shown the logo again."
                : "Learners are no longer shown the logo."
              : "The logo's alt text changed.",
      back: "put",
    });
  if (!same(live.theme?.background ?? null, draft.theme?.background ?? null))
    out.push({
      id: "background",
      itemId: null,
      title: "Course background changed",
      detail:
        backgroundWords(live.theme?.background) === backgroundWords(draft.theme?.background)
          ? draft.theme?.background?.imageKey !== live.theme?.background?.imageKey
            ? "The background picture was replaced."
            : "The modules and pages it is on changed."
          : `${backgroundWords(live.theme?.background)} became ${backgroundWords(draft.theme?.background).replace(/^[A-Z]/, (c) => c.toLowerCase())}.`,
      back: "put",
    });
  if (!same(live.looks ?? [], draft.looks ?? []))
    out.push({ id: "looks", itemId: null, title: "Look from an add-on changed", detail: "", back: "put" });

  // Parts.
  const liveParts = new Map(live.modules.map((m, i) => [m.id, { m, i }]));
  const draftParts = new Map(draft.modules.map((m, i) => [m.id, { m, i }]));
  for (const [id, { m, i }] of liveParts)
    if (!draftParts.has(id))
      out.push({
        id: `part:${id}`,
        itemId: null,
        title: "Module taken out",
        detail: `${quote(m.title || "Untitled module")}, which was module ${i + 1}.`,
        back: "put",
      });
  draft.modules.forEach((m, i) => {
    const was = liveParts.get(m.id);
    if (!was) {
      out.push({
        id: `part:${m.id}`,
        itemId: null,
        title: "Module added",
        detail: `${quote(m.title || "Untitled module")}, module ${i + 1}.`,
        back: "take",
        on: m.title,
      });
      return;
    }
    if (was.m.title !== m.title)
      out.push({
        id: `ptname:${m.id}`,
        itemId: null,
        title: "Module renamed",
        detail: became(was.m.title, m.title),
        back: "put",
      });
    if (
      !same([was.m.intro, was.m.opens, was.m.opensOn, was.m.canNow], [m.intro, m.opens, m.opensOn, m.canNow])
    )
      out.push({
        id: `ptset:${m.id}`,
        itemId: null,
        title: "Module's introduction or settings changed",
        detail: `${partName(i)}, ${quote(m.title || "Untitled module")}.`,
        back: "put",
      });
  });

  // Items, in the draft's order, then those taken out.
  const liveAt = index(live);
  const draftAt = index(draft);
  draft.modules.forEach((m, mi) => {
    for (const item of m.items) {
      const was = liveAt.get(item.id);
      const name = kindLabel(item.kind);
      const where = `${quote(item.title || name)}, ${partName(mi)}`;
      if (!was) {
        out.push({
          id: `item:${item.id}`,
          itemId: item.id,
          title: `${name} added`,
          detail: `${where}.`,
          back: "take",
          on: item.title,
        });
        continue;
      }
      const liveItem = was.item;
      if (live.modules[was.m]?.id !== m.id)
        out.push({
          id: `move:${item.id}`,
          itemId: item.id,
          title: `Moved to ${partName(mi)}`,
          detail: `${quote(item.title || name)} was in Module ${was.m + 1}.`,
          back: "put",
          on: item.title,
        });
      if (item.kind !== "page" || liveItem.kind !== "page") {
        if (!same(liveItem, item))
          out.push({
            id: `iset:${item.id}`,
            itemId: item.id,
            title: `${name} changed`,
            detail: `${where}.`,
            back: "put",
            on: item.title,
          });
        continue;
      }
      out.push(...pageChanges(liveItem, item));
    }
  });
  for (const [id, { item, m }] of liveAt)
    if (!draftAt.has(id))
      out.push({
        id: `item:${id}`,
        itemId: null,
        title: `${kindLabel(item.kind)} taken out`,
        detail: `${quote(item.title || kindLabel(item.kind))}, which was in Module ${m + 1}.`,
        back: "put",
        on: item.title,
      });
  return out;
}

type Page = Extract<Item, { kind: "page" }>;
function pageChanges(live: Page, draft: Page): Change[] {
  const out: Change[] = [];
  const on = draft.title;
  const base = { itemId: draft.id, on };
  if (live.title !== draft.title)
    out.push({
      ...base,
      id: `ptitle:${draft.id}`,
      title: "Page title changed",
      detail: became(live.title, draft.title),
      back: "put",
    });
  if ((live.lead ?? "") !== (draft.lead ?? ""))
    out.push({
      ...base,
      id: `lead:${draft.id}`,
      title: live.lead?.trim()
        ? draft.lead?.trim()
          ? "Key point reworded"
          : "Key point taken out"
        : "Key point added",
      detail: became(live.lead ?? "", draft.lead ?? ""),
      back: "put",
    });
  const settings = (p: Page) => [p.required, p.doneWhen, p.covers ?? [], p.minutes ?? null, p.topics ?? []];
  if (!same(settings(live), settings(draft)))
    out.push({
      ...base,
      id: `pset:${draft.id}`,
      title: "Page settings changed",
      detail: "Required, finished when, time, outcomes or topics.",
      back: "put",
    });
  const liveBlocks = new Map(live.blocks.map((b) => [b.id, b]));
  const draftIds = new Set(draft.blocks.map((b) => b.id));
  for (const b of draft.blocks) {
    const was = liveBlocks.get(b.id);
    if (!was)
      out.push({
        ...base,
        id: `block:${draft.id}:${b.id}`,
        title: `${blockName(b)} added`,
        detail: blockWords(b).trim() ? quote(blockWords(b)) : "",
        back: "take",
      });
    else if (blockDiffers(was, b))
      out.push({ ...base, id: `block:${draft.id}:${b.id}`, ...blockChange(was, b), back: "put" });
  }
  for (const b of live.blocks)
    if (!draftIds.has(b.id))
      out.push({
        ...base,
        id: `block:${draft.id}:${b.id}`,
        title: `${blockName(b)} taken out`,
        detail: blockWords(b).trim() ? quote(blockWords(b)) : "",
        back: "put",
      });
  const order = (list: Block[], keep: (id: string) => boolean) =>
    list.filter((b) => keep(b.id)).map((b) => b.id);
  const common = order(draft.blocks, (id) => liveBlocks.has(id));
  if (
    !same(
      common,
      order(live.blocks, (id) => draftIds.has(id)),
    )
  )
    out.push({
      ...base,
      id: `order:${draft.id}`,
      title: "Blocks moved",
      detail: "The same blocks, in a different order.",
      back: "put",
    });
  return out;
}

/** Which items changed or are new, for the course map while comparing. */
export function changedItems(changes: readonly Change[]): Map<string, "changed" | "new"> {
  const out = new Map<string, "changed" | "new">();
  for (const c of changes) {
    if (!c.itemId) continue;
    if (c.id === `item:${c.itemId}`) out.set(c.itemId, "new");
    else if (!out.has(c.itemId)) out.set(c.itemId, "changed");
  }
  return out;
}

const clone = <T>(v: T): T => structuredClone(v);

/** Puts one change back: the draft takes the live version's part again. Unknown changes leave the draft as it is. */
export function putBack(draft: Course, live: Course, changeId: string): Course {
  const d = clone(draft);
  const [kind, a, b] = changeId.split(":");
  const liveAt = index(live);
  const draftAt = index(d);
  if (kind === "detail" && a) {
    const key = a as keyof Course["details"];
    const value = live.details[key];
    if (value === undefined) delete (d.details as Record<string, unknown>)[key];
    else (d.details as Record<string, unknown>)[key] = clone(value);
    return d;
  }
  if (kind === "access") return { ...d, access: clone(live.access) };
  if (kind === "rules") return { ...d, rules: clone(live.rules) };
  if (kind === "theme" || kind === "logo" || kind === "background") {
    // Each part of the look is put back on its own, leaving the others as they stand in the draft.
    const scheme = kind === "theme" ? (live.theme?.scheme ?? null) : (d.theme?.scheme ?? null);
    const logo = kind === "logo" ? (live.theme?.logo ?? null) : (d.theme?.logo ?? null);
    const background =
      kind === "background" ? (live.theme?.background ?? null) : (d.theme?.background ?? null);
    if (!scheme && !logo && !background && live.theme === undefined) delete d.theme;
    else d.theme = clone({ scheme, ...(logo ? { logo } : {}), ...(background ? { background } : {}) });
    return d;
  }
  if (kind === "looks") {
    if (live.looks === undefined) delete d.looks;
    else d.looks = clone(live.looks);
    return d;
  }
  if ((kind === "ptname" || kind === "ptset") && a) {
    const m = d.modules.find((x) => x.id === a);
    const w = live.modules.find((x) => x.id === a);
    if (!m || !w) return d;
    if (kind === "ptname") m.title = w.title;
    else Object.assign(m, { intro: w.intro, opens: w.opens, opensOn: w.opensOn, canNow: clone(w.canNow) });
    if (w.canNow === undefined) delete m.canNow;
    return d;
  }
  if (kind === "part" && a) {
    const inDraft = d.modules.findIndex((x) => x.id === a);
    if (inDraft > -1) {
      // A new part: its new items go with it; items it took from the live version go to the part before it.
      const [gone] = d.modules.splice(inDraft, 1);
      const kept = (gone?.items ?? []).filter((it) => liveAt.has(it.id));
      const to = d.modules[Math.max(0, inDraft - 1)];
      if (to) to.items.push(...kept);
      return d;
    }
    const wasAt = live.modules.findIndex((x) => x.id === a);
    const w = live.modules[wasAt];
    if (!w) return d;
    // Back where it was, with the items the draft does not have somewhere else.
    const part: Module = { ...clone(w), items: w.items.filter((it) => !draftAt.has(it.id)).map(clone) };
    d.modules.splice(Math.min(wasAt, d.modules.length), 0, part);
    return d;
  }
  if (kind === "item" && a) {
    const here = draftAt.get(a);
    if (here) {
      d.modules[here.m]?.items.splice(here.i, 1);
      return d;
    }
    const was = liveAt.get(a);
    if (!was) return d;
    const part = d.modules.find((m) => m.id === live.modules[was.m]?.id) ?? d.modules[d.modules.length - 1];
    if (!part) return d;
    part.items.splice(Math.min(was.i, part.items.length), 0, clone(was.item));
    return d;
  }
  if (kind === "move" && a) {
    const here = draftAt.get(a);
    const was = liveAt.get(a);
    const part = was ? d.modules.find((m) => m.id === live.modules[was.m]?.id) : undefined;
    if (!here || !was || !part) return d;
    const [item] = d.modules[here.m]?.items.splice(here.i, 1) ?? [];
    if (item) part.items.splice(Math.min(was.i, part.items.length), 0, item);
    return d;
  }
  if (kind === "iset" && a) {
    const here = draftAt.get(a);
    const was = liveAt.get(a);
    if (!here || !was || !d.modules[here.m]) return d;
    (d.modules[here.m] as Module).items[here.i] = clone(was.item);
    return d;
  }
  const page = a ? draftAt.get(a)?.item : undefined;
  const livePage = a ? liveAt.get(a)?.item : undefined;
  if (page?.kind !== "page" || livePage?.kind !== "page") return d;
  if (kind === "ptitle") page.title = livePage.title;
  if (kind === "lead") {
    if (livePage.lead === undefined) delete page.lead;
    else page.lead = livePage.lead;
  }
  if (kind === "pset") {
    page.required = livePage.required;
    page.doneWhen = livePage.doneWhen;
    for (const key of ["covers", "minutes", "topics"] as const) {
      if (livePage[key] === undefined) delete page[key];
      else (page as Record<string, unknown>)[key] = clone(livePage[key]);
    }
  }
  if (kind === "block" && b) {
    const at = page.blocks.findIndex((x) => x.id === b);
    const liveAtBlock = livePage.blocks.findIndex((x) => x.id === b);
    const w = livePage.blocks[liveAtBlock];
    if (at > -1 && !w) page.blocks.splice(at, 1);
    else if (at > -1 && w) page.blocks[at] = clone(w);
    else if (w) {
      // Back after the block that came before it in the live version, where the draft still has it.
      let after = -1;
      for (let i = liveAtBlock - 1; i >= 0 && after < 0; i--) {
        const prev = livePage.blocks[i];
        if (prev) after = page.blocks.findIndex((x) => x.id === prev.id);
      }
      page.blocks.splice(after + 1, 0, clone(w));
    }
  }
  if (kind === "order") {
    const liveOrder = livePage.blocks.map((x) => x.id).filter((id) => page.blocks.some((x) => x.id === id));
    const common = new Set(liveOrder);
    const byId = new Map(page.blocks.map((x) => [x.id, x]));
    let n = 0;
    page.blocks = page.blocks.map((x) => (common.has(x.id) ? (byId.get(liveOrder[n++] ?? "") ?? x) : x));
  }
  return d;
}

/**
 * The "What's new" note made from the changes: one line for each, in the course's order. Several changes on one
 * page are one line, so the note stays short enough to read.
 */
export function whatsNew(changes: readonly Change[]): string {
  const lines: string[] = [];
  const byPage = new Map<string, Change[]>();
  for (const c of changes) {
    if (c.itemId && !c.id.startsWith("item:") && !c.id.startsWith("move:")) {
      const list = byPage.get(c.itemId) ?? [];
      list.push(c);
      byPage.set(c.itemId, list);
    }
  }
  const told = new Set<string>();
  for (const c of changes) {
    if (c.itemId && byPage.has(c.itemId) && !c.id.startsWith("item:") && !c.id.startsWith("move:")) {
      if (told.has(c.itemId)) continue;
      told.add(c.itemId);
      const list = byPage.get(c.itemId) ?? [];
      const on = c.on ? ` on ${quote(c.on, 60)}` : "";
      lines.push(
        list.length > 2 ? `${list.length} changes${on}` : list.map((x) => `${x.title}${on}`).join("; "),
      );
      continue;
    }
    lines.push(
      c.detail && (c.id.startsWith("item:") || c.id.startsWith("part:"))
        ? `${c.title}: ${c.detail.replace(/\.$/, "")}`
        : c.title,
    );
  }
  return lines.map((l) => `- ${l}`).join("\n");
}

// ---- Words, marked up ----

export type DiffPart = { kind: "same" | "del" | "ins"; text: string };

/**
 * The words of `a` against those of `b`, as runs kept, taken out and put in (the longest run in common, word by
 * word). Each run is its words with single spaces between them; the runs are shown with a space between each.
 * Very long texts fall back to "all of it changed" so the page stays quick.
 */
export function wordDiff(a: string, b: string): DiffPart[] {
  const x = a.split(/\s+/).filter(Boolean);
  const y = b.split(/\s+/).filter(Boolean);
  if (x.join(" ") === y.join(" ")) return x.length ? [{ kind: "same", text: x.join(" ") }] : [];
  if (x.length * y.length > 2_000_000)
    return [
      ...(a ? [{ kind: "del" as const, text: a }] : []),
      ...(b ? [{ kind: "ins" as const, text: b }] : []),
    ];
  const n = x.length;
  const m = y.length;
  const len: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      (len[i] as number[])[j] =
        x[i] === y[j]
          ? ((len[i + 1] as number[])[j + 1] as number) + 1
          : Math.max((len[i + 1] as number[])[j] as number, (len[i] as number[])[j + 1] as number);
  const out: DiffPart[] = [];
  const push = (kind: DiffPart["kind"], text: string) => {
    const last = out[out.length - 1];
    if (last && last.kind === kind) last.text += ` ${text}`;
    else out.push({ kind, text });
  };
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (x[i] === y[j]) {
      push("same", x[i] as string);
      i++;
      j++;
    } else if (((len[i + 1] as number[])[j] as number) >= ((len[i] as number[])[j + 1] as number))
      push("del", x[i++] as string);
    else push("ins", y[j++] as string);
  }
  while (i < n) push("del", x[i++] as string);
  while (j < m) push("ins", y[j++] as string);
  return out;
}

/**
 * A page as the two versions line up, block by block: the draft's blocks in order, with a block the draft took out
 * put back in its old place. For the page shown marked up, or side by side.
 */
export function pageRows(
  live: Page | null,
  draft: Page,
): { id: string; live: Block | null; draft: Block | null }[] {
  const rows: { id: string; live: Block | null; draft: Block | null }[] = draft.blocks.map((b) => ({
    id: b.id,
    live: live?.blocks.find((x) => x.id === b.id) ?? null,
    draft: b,
  }));
  if (!live) return rows;
  live.blocks.forEach((b, i) => {
    if (draft.blocks.some((x) => x.id === b.id)) return;
    let after = -1;
    for (let k = i - 1; k >= 0 && after < 0; k--) {
      const prev = live.blocks[k];
      if (prev) after = rows.findIndex((r) => r.id === prev.id);
    }
    rows.splice(after + 1, 0, { id: b.id, live: b, draft: null });
  });
  return rows;
}

/**
 * What changed in an order that holds the same entries: one entry moved (the one whose taking out leaves the two
 * orders the same), two side by side that swapped places (where either could be the one moved), or nothing to say.
 */
function reordered(
  before: readonly string[],
  after: readonly string[],
): { moved: string } | { swapped: [string, string] } | null {
  if (before.length !== after.length || before.join() === after.join()) return null;
  const moved = after.filter(
    (id) => before.filter((x) => x !== id).join() === after.filter((x) => x !== id).join(),
  );
  if (moved.length === 1 && moved[0]) return { moved: moved[0] };
  const [x, y] = moved;
  if (moved.length === 2 && x && y && Math.abs(after.indexOf(x) - after.indexOf(y)) === 1)
    return { swapped: after.indexOf(x) < after.indexOf(y) ? [y, x] : [x, y] };
  return null;
}

/**
 * A module or an item moved within its module, in words ("“Ladder types” moved down in Module 2", "Module “On the
 * job” moved from 4 to 3", "“Feet” and “Rungs” swapped places in Module 1"): what Compare does not list, as nothing
 * in the course changed but its order. Two side by side that swap places are named both, in their order before.
 */
function moves(before: Course, after: Course): string[] {
  const out: string[] = [];
  const ids = (c: Course) => c.modules.map((m) => m.id);
  const moduleName = (id: string) => {
    const at = ids(before).indexOf(id);
    const title = before.modules[at]?.title.trim();
    return title ? `Module “${title}”` : `Module ${at + 1}`;
  };
  const modules = reordered(ids(before), ids(after));
  if (modules && "moved" in modules)
    out.push(
      `${moduleName(modules.moved)} moved from ${ids(before).indexOf(modules.moved) + 1} to ${ids(after).indexOf(modules.moved) + 1}`,
    );
  if (modules && "swapped" in modules)
    out.push(`${moduleName(modules.swapped[0])} and ${moduleName(modules.swapped[1])} swapped places`);
  after.modules.forEach((m, mi) => {
    const was = before.modules.find((x) => x.id === m.id);
    if (!was) return;
    const order = reordered(
      was.items.map((x) => x.id),
      m.items.map((x) => x.id),
    );
    if (!order) return;
    const name = (id: string) => {
      const it = m.items.find((x) => x.id === id);
      return `“${it?.title.trim() || (it ? kindLabel(it.kind) : "An item")}”`;
    };
    if ("moved" in order) {
      const from = was.items.findIndex((x) => x.id === order.moved);
      const to = m.items.findIndex((x) => x.id === order.moved);
      out.push(`${name(order.moved)} moved ${to > from ? "down" : "up"} in Module ${mi + 1}`);
    } else
      out.push(`${name(order.swapped[0])} and ${name(order.swapped[1])} swapped places in Module ${mi + 1}`);
  });
  return out;
}

/**
 * What one change to the draft did, in a few words, for Undo and Redo to say what they took back or put back
 * ("Undone: Module renamed."): the first difference Compare would list, how many more there are, or a module's colour.
 */
export function changeWords(before: Course, after: Course): string {
  // A size the designer never chose is kept, with their first change, at the size it showed (decision 0081): that is
  // not a change of theirs, so it is not named as one.
  const [was, now] = [before, after].map((c, i, both) => {
    const other = both[1 - i] as Course;
    return !isCourseSize(c.details.size) &&
      isCourseSize(other.details.size) &&
      courseSize(c).size === other.details.size
      ? { ...c, details: { ...c.details, size: other.details.size } }
      : c;
  }) as [Course, Course];
  const list = compareCourse(was, now).map((c) => (c.on ? `${c.title} (${c.on})` : c.title));
  after.modules.forEach((m, i) => {
    const was = before.modules.find((x) => x.id === m.id);
    if (was && (was.colour ?? "") !== (m.colour ?? "")) list.push(`Module ${i + 1}'s colour changed`);
  });
  if (list.length === 0) list.push(...moves(before, after));
  if (list.length === 0) return "the last change";
  const more = list.length - 1;
  return `${list[0]}${more ? `, and ${more} more ${more === 1 ? "change" : "changes"}` : ""}`;
}
