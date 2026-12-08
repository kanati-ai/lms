/**
 * Course text's small markup (docs/features/course-builder.md, "Formatting text"; decision 0078), read the same way in
 * the browser and on the server. Text is stored as plain text with this markup, never as HTML, so nothing an author
 * types or pastes can run in a learner's browser. Paragraphs are separated by a blank line; lines starting "- " are
 * bullets and "1. " numbered. Inside a line:
 *
 * - `**bold**`, `*italic*`, `++underlined++` and `==highlighted==`;
 * - `{teal}coloured words{/}`, where the colour is one of the site's own text colours (`TEXT_COLOURS`), or
 *   `{#c2185b}coloured words{/}` for any colour, written as six hexadecimal digits (decision 0091), and nothing else;
 * - `[words](https://link)` or `[words](mailto:someone@example.org)`.
 *
 * These can hold one another (`**{teal}bold teal{/}**`). Underlining and highlighting need words that touch their
 * marks, so "a == b == c" stays as it is typed. Anything that is not one of these is shown as the words it is.
 */

/**
 * The colours words can take, and module cards (decision 0078). Each has a shade for the light look and one for the
 * dark: every shade keeps at least 4.5 to 1 against every ground of its look and against the highlight, so coloured
 * words are as readable as any others (WCAG 1.4.3). A module's number is white on the light shade and near-black on
 * the dark one, at 4.5 to 1 or more.
 */
export const TEXT_COLOURS = [
  { name: "teal", label: "Teal", light: "#0a6a64", dark: "#5fd6cd" },
  { name: "blue", label: "Blue", light: "#1a56b0", dark: "#9cc2ff" },
  { name: "purple", label: "Purple", light: "#6236b5", dark: "#c9b2ff" },
  { name: "orange", label: "Orange", light: "#9a420c", dark: "#ffb27e" },
  { name: "red", label: "Red", light: "#a8201a", dark: "#ffa29a" },
  { name: "green", label: "Green", light: "#1b6e37", dark: "#86dc9f" },
] as const;
export type TextColour = (typeof TEXT_COLOURS)[number]["name"];
export const TEXT_COLOUR_NAMES = TEXT_COLOURS.map((c) => c.name) as [TextColour, ...TextColour[]];
export const isTextColour = (v: unknown): v is TextColour =>
  typeof v === "string" && (TEXT_COLOUR_NAMES as readonly string[]).includes(v);
/** Any colour words can take: one of the site's own by name, or a picked colour as #rrggbb in small letters. */
export type AnyColour = TextColour | `#${string}`;
export const isHexColour = (v: unknown): v is `#${string}` =>
  typeof v === "string" && /^#[0-9a-f]{6}$/.test(v);
export const isAnyColour = (v: unknown): v is AnyColour => isTextColour(v) || isHexColour(v);
/** A colour as the markup names it: a picked colour in small letters. Null for anything that is not a colour. */
export const asColour = (v: string | undefined): AnyColour | null => {
  const c = v?.startsWith("#") ? v.toLowerCase() : v;
  return isAnyColour(c) ? c : null;
};
export const colourLabel = (name: AnyColour) => TEXT_COLOURS.find((c) => c.name === name)?.label ?? name;
/** The highlight behind words, in each look; body text keeps at least 4.5 to 1 on it. */
export const HIGHLIGHT = { light: "#fff1a6", dark: "#4a3d00" } as const;

export type Inline =
  | { kind: "text"; text: string }
  | { kind: "b" | "i" | "u" | "mark"; children: Inline[] }
  | { kind: "colour"; colour: AnyColour; children: Inline[] }
  | { kind: "a"; href: string; children: Inline[] };
export type Para = { kind: "p"; lines: string[] } | { kind: "ul" | "ol"; items: string[] };

export const SAFE_LINK = /^(https:\/\/|mailto:)[^\s"<>]+$/;
/** How deeply marks can hold one another; deeper marks are shown as the words they are. */
const DEPTH = 6;
const LINK = /^\[([^\]]+)\]\(([^)\s]+)\)/;
const COLOUR_OPEN = /^\{([a-z]{1,12}|#[0-9a-fA-F]{6})\}/;
const COLOUR_CLOSE = "{/}";

/** Underlining and highlighting need words that touch their marks: "==a==", never "== a ==". */
const touching = (inner: string) => inner.length > 0 && !/^\s|\s$/.test(inner);

function pushText(out: Inline[], text: string) {
  const last = out[out.length - 1];
  if (last?.kind === "text") last.text += text;
  else out.push({ kind: "text", text });
}

/** Where the colour opened just before `from` ends, counting colours opened inside it; -1 when it never does. */
function matchingClose(line: string, from: number): number {
  let open = 1;
  for (let i = from; i < line.length; i++) {
    if (line.startsWith(COLOUR_CLOSE, i)) {
      open--;
      if (open === 0) return i;
      i += COLOUR_CLOSE.length - 1;
      continue;
    }
    const m = line[i] === "{" ? COLOUR_OPEN.exec(line.slice(i, i + 14)) : null;
    if (m && asColour(m[1])) {
      open++;
      i += m[0].length - 1;
    }
  }
  return -1;
}

/** One line of course text, as words and the marks around them. */
export function parseInline(line: string, depth = 0): Inline[] {
  const out: Inline[] = [];
  if (depth >= DEPTH) {
    if (line) out.push({ kind: "text", text: line });
    return out;
  }
  let i = 0;
  while (i < line.length) {
    const rest = line.slice(i);
    const pair = (mark: string, kind: "b" | "u" | "mark", needTouch: boolean) => {
      if (!rest.startsWith(mark)) return false;
      const close = line.indexOf(mark, i + mark.length);
      const inner = close < 0 ? "" : line.slice(i + mark.length, close);
      if (close < 0 || !inner || (needTouch && !touching(inner))) return false;
      out.push({ kind, children: parseInline(inner, depth + 1) });
      i = close + mark.length;
      return true;
    };
    if (pair("**", "b", false) || pair("++", "u", true) || pair("==", "mark", true)) continue;
    if (rest[0] === "*" && rest[1] !== "*") {
      const close = line.indexOf("*", i + 1);
      if (close > i + 1) {
        out.push({ kind: "i", children: parseInline(line.slice(i + 1, close), depth + 1) });
        i = close + 1;
        continue;
      }
    }
    const open = COLOUR_OPEN.exec(rest);
    const colour = open ? asColour(open[1]) : null;
    if (open && colour) {
      const start = i + open[0].length;
      const close = matchingClose(line, start);
      if (close > start) {
        out.push({
          kind: "colour",
          colour,
          children: parseInline(line.slice(start, close), depth + 1),
        });
        i = close + COLOUR_CLOSE.length;
        continue;
      }
    }
    const link = LINK.exec(rest);
    if (link) {
      const [whole, words = "", href = ""] = link;
      if (SAFE_LINK.test(href)) out.push({ kind: "a", href, children: parseInline(words, depth + 1) });
      else pushText(out, whole);
      i += whole.length;
      continue;
    }
    pushText(out, rest[0] as string);
    i++;
  }
  return out;
}

/** Course text as paragraphs and lists. */
export function parseMarkup(text: string): Para[] {
  const paras: Para[] = [];
  for (const chunk of text.replace(/\r\n/g, "\n").split(/\n{2,}/)) {
    const lines = chunk.split("\n").filter((l) => l.trim() !== "");
    if (lines.length === 0) continue;
    let current: Para | null = null;
    for (const line of lines) {
      const bullet = /^\s*[-•]\s+(.*)$/.exec(line);
      const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
      const kind = bullet ? "ul" : numbered ? "ol" : "p";
      const content = (bullet?.[1] ?? numbered?.[1] ?? line).trim();
      if (!current || current.kind !== kind) {
        current = kind === "p" ? { kind, lines: [content] } : { kind, items: [content] };
        paras.push(current);
      } else if (current.kind === "p") current.lines.push(content);
      else current.items.push(content);
    }
  }
  return paras;
}

/** The words of a line without its marks, for counting and searching. */
export function plainInline(nodes: Inline[]): string {
  return nodes.map((n) => (n.kind === "text" ? n.text : plainInline(n.children))).join("");
}

/** Course text as the words a reader sees, without any of its marks: for quoting it where it is not formatted. */
export function plainMarkup(text: string): string {
  return parseMarkup(text)
    .flatMap((p) => (p.kind === "p" ? p.lines : p.items))
    .map((l) => plainInline(parseInline(l)))
    .join(" ");
}

/** The marks a plain box of words (a table's cell) takes from the toolbar, as they are written. */
export const PLAIN_MARKS = { bold: "**", italic: "*", underline: "++", highlight: "==" } as const;
export type PlainMark = keyof typeof PLAIN_MARKS;

/**
 * Puts a mark round the chosen words of a plain box (start and end are where the choice begins and ends), or takes it
 * off when they already have it. The words keep no spaces inside the marks, as the marks need words that touch them.
 * Returns the new words and where the chosen words now are; nothing changes when no words are chosen.
 */
export function toggleWords(
  text: string,
  start: number,
  end: number,
  mark: PlainMark,
): { text: string; start: number; end: number } {
  const m = PLAIN_MARKS[mark];
  let from = Math.max(0, Math.min(start, end));
  let to = Math.min(text.length, Math.max(start, end));
  while (from < to && /\s/.test(text[from] ?? "")) from += 1;
  while (to > from && /\s/.test(text[to - 1] ?? "")) to -= 1;
  if (from === to) return { text, start, end };
  const before = text.slice(0, from);
  const after = text.slice(to);
  // Already marked just outside the choice (and, for italic, not part of a bold mark): the mark comes off.
  const single = (s: string, at: "end" | "start") =>
    m !== "*" || (at === "end" ? !s.endsWith("**") : !s.startsWith("**"));
  if (before.endsWith(m) && after.startsWith(m) && single(before, "end") && single(after, "start"))
    return {
      text: before.slice(0, -m.length) + text.slice(from, to) + after.slice(m.length),
      start: from - m.length,
      end: to - m.length,
    };
  return {
    text: `${before}${m}${text.slice(from, to)}${m}${after}`,
    start: from + m.length,
    end: to + m.length,
  };
}

/** A line written out again from what was read: only the marks above, in their one way of writing. */
export function writeInline(nodes: Inline[]): string {
  return nodes
    .map((n) => {
      if (n.kind === "text") return n.text;
      const inner = writeInline(n.children);
      switch (n.kind) {
        case "b":
          return `**${inner}**`;
        case "i":
          return `*${inner}*`;
        case "u":
          return `++${inner}++`;
        case "mark":
          return `==${inner}==`;
        case "colour":
          return `{${n.colour}}${inner}{/}`;
        case "a":
          return `[${inner.replace(/[[\]]/g, "")}](${n.href})`;
      }
      return inner;
    })
    .join("");
}

/**
 * Course text made tidy and safe on the server before it is kept (decision 0078): characters that are not text are
 * taken out (keeping line breaks and tabs), a colour that is neither one of the site's own nor six hexadecimal
 * digits loses its marks but keeps its words, a picked colour is written in small letters, and a stray end of colour
 * is taken out. Everything else is kept exactly as typed.
 */
export function cleanMarkup(text: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: taking control characters out is the point.
  const plain = text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f​-‏‪-‮⁦-⁩]/g, "");
  return plain
    .split("\n")
    .map((line) => {
      if (!line.includes("{")) return line;
      // A colour the site does not have keeps its words. Its end mark goes with it.
      let out = "";
      let i = 0;
      // For each colour opened, whether it is one the site has (0) or not (1).
      const unknown: number[] = [];
      while (i < line.length) {
        const m = COLOUR_OPEN.exec(line.slice(i));
        if (m) {
          const known = asColour(m[1]);
          unknown.push(known ? 0 : 1);
          if (known) out += `{${known}}`;
          i += m[0].length;
          continue;
        }
        if (line.startsWith(COLOUR_CLOSE, i)) {
          const was = unknown.pop();
          if (was === 0) out += COLOUR_CLOSE;
          i += COLOUR_CLOSE.length;
          continue;
        }
        out += line[i];
        i++;
      }
      return out;
    })
    .join("\n");
}
