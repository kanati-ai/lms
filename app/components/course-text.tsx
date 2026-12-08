import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import {
  type AnyColour,
  asColour,
  type Inline,
  isHexColour,
  isTextColour,
  parseInline,
  parseMarkup,
  SAFE_LINK,
  TEXT_COLOUR_NAMES,
  type TextColour,
} from "~/config/markup";
import { type LinkChoice, LinkPop } from "./link-pop";

/**
 * Course text: stored as plain text with a small markup (app/config/markup.ts), never as HTML, so nothing an author
 * pastes can run in a learner's browser. This file draws it for learners and edits it in the builder.
 */

export { parseInline, parseMarkup } from "~/config/markup";

/** One line of course text as React: words, their marks and safe links. */
function renderNodes(nodes: Inline[], key: string, top = true): ReactNode[] {
  return nodes.map((t, i) => {
    const k = `${key}-${i}`;
    // Words inside a mark are plain text; words between marks each have a span of their own, as they always have.
    if (t.kind === "text") return top ? <span key={k}>{t.text}</span> : t.text;
    const inner = renderNodes(t.children, k, false);
    switch (t.kind) {
      case "b":
        return <strong key={k}>{inner}</strong>;
      case "i":
        return <em key={k}>{inner}</em>;
      case "u":
        return (
          <u key={k} className="k-u">
            {inner}
          </u>
        );
      case "mark":
        return (
          <mark key={k} className="k-hl">
            {inner}
          </mark>
        );
      case "colour":
        return (
          <span key={k} className="k-tc" data-c={t.colour} style={colourStyle(t.colour)}>
            {inner}
          </span>
        );
      case "a":
        return (
          <a key={k} href={t.href} target="_blank" rel="noopener noreferrer">
            {inner}
          </a>
        );
    }
    return null;
  });
}

/** A picked colour is the run's own, in both looks; one of the site's own takes its shade from the style sheet. */
const colourStyle = (colour: AnyColour): CSSProperties | undefined =>
  isHexColour(colour) ? ({ "--c": colour } as CSSProperties) : undefined;

const renderInline = (line: string, key: string) => renderNodes(parseInline(line), key);

/** Course text shown to a learner (and in previews). */
export function CourseText({ text, className = "" }: { text: string; className?: string }) {
  const paras = parseMarkup(text);
  return (
    <div className={`space-y-3 ${className}`}>
      {paras.map((p, i) => {
        const key = `p${i}`;
        if (p.kind === "p")
          return (
            <p key={key}>
              {p.lines.flatMap((l, j) => [
                // biome-ignore lint/suspicious/noArrayIndexKey: lines are read-only text with no identity beyond position.
                ...(j > 0 ? [<br key={`${key}-br${j}`} />] : []),
                ...renderInline(l, `${key}-${j}`),
              ])}
            </p>
          );
        const items = p.items.map((it, j) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: list items are read-only text with no identity beyond position.
          <li key={`${key}-${j}`}>{renderInline(it, `${key}-${j}`)}</li>
        ));
        return p.kind === "ul" ? (
          <ul key={key} className="list-disc space-y-1 pl-6">
            {items}
          </ul>
        ) : (
          <ol key={key} className="list-decimal space-y-1 pl-6">
            {items}
          </ol>
        );
      })}
    </div>
  );
}

/** One line of course text drawn inline (a table's cell): its marks, with no paragraphs. */
export function CourseLine({ text }: { text: string }) {
  return <>{renderInline(text.replace(/\s*\n\s*/g, " "), "l")}</>;
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function nodesHtml(nodes: Inline[]): string {
  return nodes
    .map((t) => {
      if (t.kind === "text") return escapeHtml(t.text);
      const inner = nodesHtml(t.children);
      switch (t.kind) {
        case "b":
          return `<strong>${inner}</strong>`;
        case "i":
          return `<em>${inner}</em>`;
        case "u":
          return `<u>${inner}</u>`;
        case "mark":
          return `<mark>${inner}</mark>`;
        // The colour is one of the site's own by name (TEXT_COLOURS) or six hexadecimal digits, as the markup's
        // reader took it: never what was typed as it was typed.
        case "colour":
          return isHexColour(t.colour)
            ? `<span data-c="${t.colour}" style="--c:${t.colour}">${inner}</span>`
            : `<span data-c="${escapeHtml(t.colour)}">${inner}</span>`;
        case "a":
          return `<a href="${escapeHtml(t.href)}">${inner}</a>`;
      }
      return inner;
    })
    .join("");
}
const inlineHtml = (line: string) => nodesHtml(parseInline(line));

/** One line of course text as HTML for an editor that holds one line (a table's cell), built only from escaped text. */
export const lineHtml = (line: string) => `<p>${inlineHtml(line) || "<br>"}</p>`;

/**
 * One line read back from an editor that holds one line: its marks kept, and any line breaks or paragraphs a browser
 * made while typing joined into spaces.
 */
export function lineMarkup(root: HTMLElement): string {
  const holder = document.createElement("div");
  const line = document.createElement("p");
  for (const node of root.childNodes) line.append(node.cloneNode(true));
  holder.append(line);
  return domToMarkup(holder)
    .replace(/\s*\n+\s*/g, " ")
    .trim();
}

/** HTML for the editor, built only from escaped text: what the author sees while typing. */
export function markupToHtml(text: string): string {
  const html = parseMarkup(text)
    .map((p) =>
      p.kind === "p"
        ? `<p>${p.lines.map(inlineHtml).join("<br>")}</p>`
        : `<${p.kind}>${p.items.map((i) => `<li>${inlineHtml(i)}</li>`).join("")}</${p.kind}>`,
    )
    .join("");
  return html || "<p><br></p>";
}

/** Marks typed as words are kept out of the text, so only the toolbar makes them. */
const TYPED_MARKS = new RegExp(`\\*|\\{/\\}|\\{(?:${TEXT_COLOUR_NAMES.join("|")}|#[0-9a-fA-F]{6})\\}`, "g");

/** Puts a mark round words, with any spaces at either end left outside it. */
function wrapped(open: string, inner: string, close = open): string {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(inner);
  if (!m?.[2]) return inner;
  return `${m[1]}${open}${m[2]}${close}${m[3]}`;
}

/**
 * Reads the editor back into markup, keeping only bold, italic, underlining, highlighting, the site's colours,
 * links, lists and paragraphs.
 */
export function domToMarkup(root: HTMLElement): string {
  const inline = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? "").replace(TYPED_MARKS, "");
    if (!(node instanceof HTMLElement)) return "";
    const inner = [...node.childNodes].map(inline).join("");
    const tag = node.tagName;
    if (tag === "BR") return "\n";
    if (!inner.trim()) return inner;
    if (tag === "B" || tag === "STRONG") return wrapped("**", inner);
    if (tag === "I" || tag === "EM") return wrapped("*", inner);
    if (tag === "U") return wrapped("++", inner);
    if (tag === "MARK") return wrapped("==", inner);
    const colour = tag === "SPAN" ? asColour(node.dataset.c) : null;
    if (colour) return wrapped(`{${colour}}`, inner, "{/}");
    if (tag === "A") {
      const href = node.getAttribute("href") ?? "";
      return SAFE_LINK.test(href) ? `[${inner.replace(/[[\]]/g, "")}](${href})` : inner;
    }
    return inner;
  };
  const paras: string[] = [];
  const walk = (node: Node) => {
    if (node instanceof HTMLElement && (node.tagName === "UL" || node.tagName === "OL")) {
      const items = [...node.children].filter((c) => c.tagName === "LI");
      paras.push(
        items
          .map(
            (li, i) =>
              `${node.tagName === "UL" ? "-" : `${i + 1}.`} ${inline(li).replace(/\n+/g, " ").trim()}`,
          )
          .join("\n"),
      );
      return;
    }
    if (node instanceof HTMLElement && (node.tagName === "P" || node.tagName === "DIV")) {
      const hasBlocks = [...node.children].some((c) => ["UL", "OL", "P", "DIV"].includes(c.tagName));
      if (hasBlocks) {
        node.childNodes.forEach(walk);
        return;
      }
      const t = inline(node)
        .replace(/\n{2,}/g, "\n")
        .trim();
      if (t) paras.push(t);
      return;
    }
    const t = inline(node).trim();
    if (t) paras.push(t);
  };
  root.childNodes.forEach(walk);
  return paras.join("\n\n");
}

/** A list item left with no words where a run of text was cut in two. */
const EMPTY_ITEM = /^\s*(?:[-•]|\d+[.)])\s*$/;

/**
 * The text of an editor cut round the lines the chosen words are on (a line ends at a line break, a paragraph's
 * end or a list item's end): the markup before them, theirs, and the markup after. A style chosen in the toolbar
 * (a heading, say) applies to those lines alone, and the rest keep their words and marks. Null when nothing in
 * this editor is chosen.
 */
export function splitAtLines(
  root: HTMLElement,
  range: Range | null,
): { before: string; chosen: string; after: string } | null {
  if (!range || !root.contains(range.commonAncestorContainer)) return null;
  const blockOf = (n: Node): Node => {
    for (let el = elementAt(n); el && el !== root; el = el.parentElement)
      if (["P", "DIV", "LI"].includes(el.tagName)) return el;
    return root;
  };
  const breaks = (block: Node) =>
    block instanceof Element ? [...block.querySelectorAll("br")] : ([] as HTMLBRElement[]);
  // Where the first chosen line starts: after the last line break before the choice, or at its block's start.
  const startBlock = blockOf(range.startContainer);
  const lineStart = document.createRange();
  const before = breaks(startBlock).filter((br) => range.comparePoint(br, 0) < 0);
  const lastBefore = before.at(-1);
  if (lastBefore) lineStart.setStartAfter(lastBefore);
  else lineStart.setStart(startBlock, 0);
  // Where the last chosen line ends: at the first line break after the choice, or at its block's end.
  const endBlock = blockOf(range.endContainer);
  const lineEnd = document.createRange();
  const firstAfter = breaks(endBlock).find((br) => range.comparePoint(br, 0) > 0);
  if (firstAfter) lineEnd.setStartBefore(firstAfter);
  else lineEnd.setStart(endBlock, endBlock.childNodes.length);
  const markupOf = (from: [Node, number], to: [Node, number]) => {
    const r = document.createRange();
    r.setStart(...from);
    r.setEnd(...to);
    const holder = document.createElement("div");
    holder.append(r.cloneContents());
    return domToMarkup(holder)
      .split("\n")
      .filter((l) => !EMPTY_ITEM.test(l))
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  };
  const a: [Node, number] = [lineStart.startContainer, lineStart.startOffset];
  const b: [Node, number] = [lineEnd.startContainer, lineEnd.startOffset];
  return {
    before: markupOf([root, 0], a),
    chosen: markupOf(a, b),
    after: markupOf(b, [root, root.childNodes.length]),
  };
}

/** The link the chosen words are in, if they are in one. */
export function linkAround(root: HTMLElement, range: Range | null): HTMLAnchorElement | null {
  if (!range || !root.contains(range.commonAncestorContainer)) return null;
  for (let el = elementAt(range.startContainer); el && el !== root; el = el.parentElement)
    if (el instanceof HTMLAnchorElement) return el;
  return null;
}

/**
 * Makes the chosen words a link to `href`, changes the link they are in, or takes it off (`href` null). Only an
 * address the markup keeps (https or mailto) is used. Returns whether anything was done.
 */
export function setLink(root: HTMLElement, range: Range | null, href: string | null): boolean {
  if (href !== null && !SAFE_LINK.test(href)) return false;
  // Built from the page's own elements, as the marks are: it works whether or not the editor has focus.
  const around = linkAround(root, range);
  if (around) {
    if (href === null) unwrapEl(around);
    else around.setAttribute("href", href);
    return true;
  }
  if (href === null || !range || range.collapsed || !root.contains(range.commonAncestorContainer))
    return false;
  const a = document.createElement("a");
  a.setAttribute("href", href);
  a.append(range.extractContents());
  range.insertNode(a);
  return true;
}

/** What the editor can put round the words chosen in it: a highlight, or one of the site's colours. */
export type WrapMark = { kind: "mark" } | { kind: "colour"; colour: AnyColour };

/** Gives a run its colour: the name for one of the site's own; a picked colour is also set as the run's own. */
function paint(el: Element, colour: AnyColour) {
  el.setAttribute("data-c", colour);
  if (!(el instanceof HTMLElement)) return;
  if (isHexColour(colour)) el.style.setProperty("--c", colour);
  else el.style.removeProperty("--c");
  if (!el.getAttribute("style")) el.removeAttribute("style");
}

/** Takes an element out, leaving what it held in its place. */
function unwrapEl(el: Element) {
  const parent = el.parentNode;
  if (!parent) return;
  while (el.firstChild) parent.insertBefore(el.firstChild, el);
  parent.removeChild(el);
}

const elementAt = (n: Node) => (n instanceof Element ? n : n.parentElement);

/** Every coloured run the chosen words are in or touch, outermost first: found before anything is changed. */
function coloursAt(root: HTMLElement, range: Range): Element[] {
  const found = new Set<Element>();
  for (const at of [range.startContainer, range.endContainer]) {
    let el = elementAt(at)?.closest("span[data-c]") ?? null;
    while (el && root.contains(el)) {
      found.add(el);
      el = el.parentElement?.closest("span[data-c]") ?? null;
    }
  }
  for (const el of root.querySelectorAll("span[data-c]")) if (range.intersectsNode(el)) found.add(el);
  return [...root.querySelectorAll("span[data-c]")].filter((el) => found.has(el));
}

/** Puts the choice back round the same words after the elements round them were taken out. */
function chooseAgain(sel: Selection, at: { start: Node; so: number; end: Node; eo: number }) {
  if (!at.start.isConnected || !at.end.isConnected) return;
  const again = document.createRange();
  again.setStart(at.start, at.so);
  again.setEnd(at.end, at.eo);
  sel.removeAllRanges();
  sel.addRange(again);
}

/**
 * Highlights the chosen words, or colours them, building the marks from the page's own elements (never from HTML):
 * a highlight already round them is taken off instead. A colour replaces the colour the words already have: chosen
 * again in another colour, coloured words change colour and never keep the old one underneath, so No colour takes
 * off all there is (the test plan, FA6). Part of a coloured run can still take a colour of its own.
 * Returns whether anything changed.
 */
export function toggleMark(root: HTMLElement, mark: WrapMark): boolean {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return false;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return false;
  const selector = mark.kind === "mark" ? "mark" : "span[data-c]";
  const inside = elementAt(range.startContainer)?.closest(selector);
  if (inside && root.contains(inside) && (mark.kind === "mark" || range.collapsed)) {
    if (mark.kind === "mark") unwrapEl(inside);
    else paint(inside, mark.colour);
    return true;
  }
  if (range.collapsed) return false;
  if (mark.kind === "colour") {
    // The chosen words are all of a coloured run (or of several, one inside another): that run changes colour.
    const words = range.toString();
    const whole = coloursAt(root, range).filter((el) => el.textContent === words);
    const outer = whole[0];
    if (outer) {
      paint(outer, mark.colour);
      for (const el of [...outer.querySelectorAll("span[data-c]")]) unwrapEl(el);
      const again = document.createRange();
      again.selectNodeContents(outer);
      sel.removeAllRanges();
      sel.addRange(again);
      return true;
    }
  }
  const words = range.extractContents();
  for (const el of [...words.querySelectorAll(selector)]) unwrapEl(el);
  const el = document.createElement(mark.kind === "mark" ? "mark" : "span");
  if (mark.kind === "colour") paint(el, mark.colour);
  el.appendChild(words);
  range.insertNode(el);
  const again = document.createRange();
  again.selectNodeContents(el);
  sel.removeAllRanges();
  sel.addRange(again);
  return true;
}

/**
 * Takes the colour off the chosen words, or off the coloured words the cursor is in: every colour round them, however
 * many were put one inside another, in one go. The words stay chosen.
 */
export function clearColour(root: HTMLElement): boolean {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return false;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return false;
  // Listed first, then taken out: taking one out moves the choice, so the rest would be missed.
  const coloured = coloursAt(root, range);
  if (coloured.length === 0) return false;
  // Where the choice begins and ends, as places in the words themselves where it can be: those outlast the change.
  const edge = (node: Node, offset: number, last: boolean) => {
    if (node.nodeType === Node.TEXT_NODE) return { node, offset };
    const child = node.childNodes[last ? offset - 1 : offset];
    const walker = child ? document.createTreeWalker(child, NodeFilter.SHOW_TEXT) : null;
    let text: Node | null = child?.nodeType === Node.TEXT_NODE ? child : null;
    if (!text && walker) {
      let next = walker.nextNode();
      while (next) {
        text = next;
        if (!last) break;
        next = walker.nextNode();
      }
    }
    return text ? { node: text, offset: last ? (text.textContent ?? "").length : 0 } : null;
  };
  const from = edge(range.startContainer, range.startOffset, false);
  const to = edge(range.endContainer, range.endOffset, true);
  for (const el of coloured) unwrapEl(el);
  if (from && to) chooseAgain(sel, { start: from.node, so: from.offset, end: to.node, eo: to.offset });
  return true;
}

const toolButton =
  "h-9 min-w-9 rounded-lg border border-[#D9DEE6] bg-white px-2 text-sm hover:bg-[#F4F6F9] dark:border-gray-700 dark:bg-gray-900 dark:hover:bg-gray-800";

/**
 * A plain editor for course text: type normally, with buttons for bold, italic, lists and links.
 * Pasted text arrives as plain text, so formatting from elsewhere never comes with it.
 */
export function RichText({
  value,
  onChange,
  label,
  placeholder,
  disabled,
}: {
  value: string;
  onChange: (markup: string) => void;
  label: string;
  placeholder?: string;
  disabled?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const lastSent = useRef<string | null>(null);
  // Load the content when it changes from outside (undo, another block), never while the author types.
  useEffect(() => {
    const el = ref.current;
    if (!el || value === lastSent.current) return;
    el.innerHTML = markupToHtml(value);
    lastSent.current = value;
  }, [value]);
  const emit = () => {
    if (!ref.current) return;
    const md = domToMarkup(ref.current);
    if (md === lastSent.current) return;
    lastSent.current = md;
    onChange(md);
  };
  const run = (command: string, arg?: string) => {
    ref.current?.focus();
    document.execCommand(command, false, arg);
    emit();
  };
  // The words last chosen, for the Link pop-up, which takes focus away from them.
  const chosen = useRef<Range | null>(null);
  const keep = () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && ref.current?.contains(sel.getRangeAt(0).commonAncestorContainer))
      chosen.current = sel.getRangeAt(0).cloneRange();
  };
  const [linking, setLinking] = useState<LinkChoice | null>(null);
  return (
    <div className="rounded-xl border border-[#D9DEE6] dark:border-gray-700">
      <LinkPop
        choice={linking}
        onClose={() => setLinking(null)}
        onDone={(href) => {
          setLinking(null);
          // Once the pop-up has closed: the page behind it is out of reach while it is open.
          window.setTimeout(() => {
            if (ref.current && setLink(ref.current, chosen.current, href)) emit();
          }, 0);
        }}
      />
      <div
        role="toolbar"
        aria-label={`Formatting for ${label}`}
        className="flex flex-wrap gap-1 border-b border-[#E6E9EF] p-2 dark:border-gray-800"
      >
        <button
          type="button"
          className={`${toolButton} font-semibold`}
          onClick={() => run("bold")}
          disabled={disabled}
          aria-label="Bold"
        >
          B
        </button>
        <button
          type="button"
          className={`${toolButton} italic`}
          onClick={() => run("italic")}
          disabled={disabled}
          aria-label="Italic"
        >
          I
        </button>
        <button
          type="button"
          className={toolButton}
          onClick={() => run("insertUnorderedList")}
          disabled={disabled}
        >
          • List
        </button>
        <button
          type="button"
          className={toolButton}
          onClick={() => run("insertOrderedList")}
          disabled={disabled}
        >
          1. List
        </button>
        <button
          type="button"
          className={toolButton}
          disabled={disabled}
          onClick={() => {
            const el = ref.current;
            setLinking({
              words: chosen.current?.toString() ?? "",
              href: el ? (linkAround(el, chosen.current)?.getAttribute("href") ?? null) : null,
            });
          }}
        >
          Link
        </button>
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: a text area cannot show bold, lists or links while typing. */}
      <div
        ref={ref}
        role="textbox"
        aria-multiline="true"
        aria-label={label}
        tabIndex={0}
        contentEditable={!disabled}
        suppressContentEditableWarning
        data-placeholder={placeholder}
        className="course-richtext min-h-24 px-3 py-2 text-sm outline-none focus:bg-[#FAFBFD] dark:focus:bg-gray-950 [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:my-2 [&_ul]:list-disc [&_ul]:pl-6"
        onInput={emit}
        onBlur={() => {
          keep();
          emit();
        }}
        onKeyUp={keep}
        onMouseUp={keep}
        onPaste={(e) => {
          e.preventDefault();
          document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
        }}
      />
    </div>
  );
}
