/**
 * A small Markdown reader for the public help site: headings, paragraphs, lists (nested by indent), fenced code,
 * tables, block quotes, inline code, bold, italics and links. Everything is escaped first, so a page cannot carry
 * HTML of its own. Links to files in the repository become plain text, since the help site does not hold them.
 */

export const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Inline Markdown in one line of text. */
export function inline(text: string): string {
  const codes: string[] = [];
  let s = text.replace(/`([^`]+)`/g, (_, c: string) => {
    codes.push(`<code>${escapeHtml(c)}</code>`);
    return `\uE000${codes.length - 1}\uE000`;
  });
  s = escapeHtml(s);
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label: string, url: string) =>
    /^https:\/\//.test(url) ? `<a href="${url}">${label}</a>` : label,
  );
  s = s.replace(/(^|[\s(])(https:\/\/[^\s<)]+[^\s<).,;:])/g, '$1<a href="$2">$2</a>');
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>");
  return s.replace(/\uE000(\d+)\uE000/g, (_, i: string) => codes[Number(i)] ?? "");
}

type ListItem = { lines: string[] };

/** A heading's link name (the same rule as the documentation map's anchors). */
const anchor = (text: string) =>
  text
    .trim()
    .toLowerCase()
    .replace(/[`*]/g, "")
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");

/**
 * Markdown to HTML. `shift` moves every heading down (a page's own title is its h1), and `dropTitle` leaves out
 * the first top heading, which the page shows itself.
 */
export function markdown(source: string, opts: { shift?: number; dropTitle?: boolean } = {}): string {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  let droppedTitle = !opts.dropTitle;
  const out: string[] = [];
  let i = 0;
  const indentOf = (l: string) => l.length - l.trimStart().length;
  const at = (n: number) => lines[n] ?? "";
  const listMarker = /^( *)([-*]|\d+\.) +(.*)$/;

  while (i < lines.length) {
    const line = at(i);
    if (!line.trim()) {
      i++;
      continue;
    }
    const fence = line.match(/^ *```/);
    if (fence) {
      const indent = indentOf(line);
      const code: string[] = [];
      i++;
      while (i < lines.length && !/^ *```/.test(at(i))) code.push(at(i++).slice(indent));
      i++;
      out.push(`<pre tabindex="0"><code>${escapeHtml(code.join("\n"))}</code></pre>`);
      continue;
    }
    const h = line.match(/^(#{1,6}) +(.+)$/);
    if (h) {
      i++;
      if (!droppedTitle && h[1] === "#") {
        droppedTitle = true;
        continue;
      }
      const [, hashes = "#", words = ""] = h;
      const level = Math.min(6, hashes.length + (opts.shift ?? 0));
      out.push(`<h${level} id="${anchor(words)}">${inline(words)}</h${level}>`);
      continue;
    }
    if (/^\|.*\|\s*$/.test(line)) {
      const rows: string[][] = [];
      while (i < lines.length && /^\|.*\|\s*$/.test(at(i))) {
        const cells = at(i)
          .trim()
          .slice(1, -1)
          .split("|")
          .map((c) => c.trim());
        if (!cells.every((c) => /^:?-{3,}:?$/.test(c))) rows.push(cells);
        i++;
      }
      const [head, ...body] = rows;
      out.push(
        `<div class="table" tabindex="0"><table><thead><tr>${(head ?? []).map((c) => `<th scope="col">${inline(c)}</th>`).join("")}</tr></thead><tbody>${body
          .map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`)
          .join("")}</tbody></table></div>`,
      );
      continue;
    }
    if (/^> ?/.test(line)) {
      const quote: string[] = [];
      while (i < lines.length && /^> ?/.test(at(i))) quote.push(at(i++).replace(/^> ?/, ""));
      out.push(`<blockquote>${markdown(quote.join("\n"), { shift: opts.shift })}</blockquote>`);
      continue;
    }
    const li = line.match(listMarker);
    if (li) {
      const base = (li[1] ?? "").length;
      const ordered = /\d/.test(li[2] ?? "");
      const items: ListItem[] = [];
      while (i < lines.length) {
        const l = at(i);
        const m = l.match(listMarker);
        if (m && (m[1] ?? "").length === base && /\d/.test(m[2] ?? "") === ordered) {
          items.push({ lines: [m[3] ?? ""] });
          i++;
          continue;
        }
        // A blank line, then more of the same item (indented past the marker), keeps the list going.
        if (!l.trim()) {
          const next = lines.slice(i + 1).find((x) => x.trim());
          if (
            next !== undefined &&
            (indentOf(next) > base || (next.match(listMarker) && indentOf(next) === base))
          ) {
            items.at(-1)?.lines.push("");
            i++;
            continue;
          }
          break;
        }
        if (indentOf(l) > base) {
          items.at(-1)?.lines.push(l.slice(Math.min(indentOf(l), base + (ordered ? 3 : 2))));
          i++;
          continue;
        }
        break;
      }
      const tag = ordered ? "ol" : "ul";
      out.push(
        `<${tag}>${items
          .map((it) => {
            const [first, ...rest] = it.lines;
            const tail = rest.join("\n");
            const restHtml = tail.trim() ? markdown(tail, { shift: opts.shift }) : "";
            return `<li>${inline(first ?? "")}${restHtml}</li>`;
          })
          .join("")}</${tag}>`,
      );
      continue;
    }
    const para: string[] = [];
    while (
      i < lines.length &&
      at(i).trim() &&
      !/^(#{1,6} |```|> ?|\|)/.test(at(i).trimStart()) &&
      !listMarker.test(at(i))
    )
      para.push(at(i++).trim());
    out.push(`<p>${inline(para.join(" "))}</p>`);
  }
  return out.join("\n");
}

/** A Markdown file's first top heading, for its page title. */
export const titleOf = (source: string) =>
  source
    .match(/^# +(.+)$/m)?.[1]
    ?.replace(/[`*]/g, "")
    .trim() ?? "";
