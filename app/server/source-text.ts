import { CLAUDE_LIMITS } from "~/config/course-claude";
import { unzipSync } from "~/lib/outside/zip";
import { pdfText } from "~/server/pdf-text";

/**
 * The text of a course's source document, for Claude to read (docs/features/course-builder-claude.md, section 5).
 * It uses only what the core already has, so it behaves the same on a server and on Cloudflare: PDF that holds
 * real text, the current Word, slide and spreadsheet formats, CSV and plain text. Everything else is refused with
 * a plain reason.
 */

export type SourceText =
  | { readable: true; text: string; units: number | null; unitName: string }
  | { readable: false; reason: string; units: number | null; unitName: string };

const no = (reason: string, units: number | null = null, unitName = ""): SourceText => ({
  readable: false,
  reason,
  units,
  unitName,
});

/** Why a type of file cannot be read at all, or null when it can be tried. */
export function unreadableType(extension: string): string | null {
  switch (extension) {
    case "pdf":
    case "docx":
    case "pptx":
    case "xlsx":
    case "csv":
    case "txt":
      return null;
    case "doc":
      return "This is the older Word format (.doc). Save it as .docx or PDF and add it again.";
    case "ppt":
      return "This is the older PowerPoint format (.ppt). Save it as .pptx or PDF and add it again.";
    case "xls":
      return "This is the older Excel format (.xls). Save it as .xlsx or CSV and add it again.";
    case "png":
    case "jpg":
    case "webp":
    case "gif":
      return "This is a picture. Claude cannot read words in pictures here: add what it says as a typed document.";
    case "mp4":
    case "webm":
      return "This is a video. Claude cannot watch or listen to it here: add its transcript as a document.";
    default:
      return "This type of file cannot be read.";
  }
}

/** Why a file of this type and size is too large to read, or null when it is not. */
export function tooLarge(extension: string, size: number): string | null {
  const limit = extension === "pdf" ? CLAUDE_LIMITS.pdfBytes : CLAUDE_LIMITS.sourceBytes;
  if (size <= limit) return null;
  return `This file is over ${limit / 1024 / 1024} MB, which is too large to read here. Split it, or add only the part you need.`;
}

export const extensionOf = (fileKeyOrName: string) => (fileKeyOrName.split(".").pop() ?? "").toLowerCase();

// ---- The office formats: zipped XML ----

export const UNZIP_LIMITS = {
  /** The most any one part may unpack to. */
  partBytes: 40 * 1024 * 1024,
  /** The most all the parts read may unpack to together. */
  totalBytes: 120 * 1024 * 1024,
  /** The most entries a file may list; a long office document has a few hundred. */
  entries: 5000,
};
const MAX_PART = UNZIP_LIMITS.partBytes;
const MAX_TOTAL = UNZIP_LIMITS.totalBytes;

class TooLarge extends Error {}

/**
 * The named parts of an office file, refusing one that would unpack too large or lists too many entries (a "zip
 * bomb", security review M7). Each part is unpacked into space of the size its entry declares and no more, so a part
 * that claims to be small cannot grow past the limits while it is unpacked.
 */
export function unzip(bytes: Uint8Array, wanted: (name: string) => boolean): Map<string, string> {
  let total = 0;
  let entries = 0;
  const files = unzipSync(bytes, {
    filter: (file) => {
      entries += 1;
      if (entries > UNZIP_LIMITS.entries) throw new TooLarge();
      if (!wanted(file.name)) return false;
      total += file.originalSize;
      if (file.originalSize > MAX_PART || total > MAX_TOTAL) throw new TooLarge();
      return true;
    },
  });
  const decoder = new TextDecoder("utf-8");
  return new Map(Object.entries(files).map(([name, data]) => [name, decoder.decode(data)]));
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const point = (n: number) => String.fromCodePoint(n > 0 && n <= 0x10ffff ? n : 0xfffd);
const plain = (s: string) =>
  s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-z]+);/g, (whole, e: string) => {
    if (e.startsWith("#x")) return point(Number.parseInt(e.slice(2), 16));
    if (e.startsWith("#")) return point(Number.parseInt(e.slice(1), 10));
    return ENTITIES[e] ?? whole;
  });

type Tag = { close: boolean; name: string; attrs: string; selfClosing: boolean } | { text: string };
/** Walks XML as tags and text, in order. Nothing is expanded or fetched, so a hostile file can do no harm. */
function* walk(xml: string): Generator<Tag> {
  // A tag never runs past the next "<", so a file of broken tags is still walked in one pass.
  const re = /<(\/?)([A-Za-z_][\w:.-]*)([^<>]*?)(\/?)>|([^<]+)/g;
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    if (m[5] !== undefined) yield { text: plain(m[5]) };
    else yield { close: m[1] === "/", name: m[2] ?? "", attrs: m[3] ?? "", selfClosing: m[4] === "/" };
  }
}
const attr = (attrs: string, name: string) =>
  plain(new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attrs)?.[1] ?? "");

/** A Word document: paragraphs, headings (marked with #), and tables a row to a line. */
export function docxText(documentXml: string): string {
  const out: string[] = [];
  let para = "";
  let inText = false;
  let heading = "";
  let inCell = 0;
  let row: string[] = [];
  let cell = "";
  for (const t of walk(documentXml)) {
    if ("text" in t) {
      if (inText) para += t.text;
      continue;
    }
    switch (t.name) {
      case "w:t":
        inText = !t.close && !t.selfClosing;
        break;
      case "w:tab":
        para += "\t";
        break;
      case "w:br":
      case "w:cr":
        para += "\n";
        break;
      case "w:pStyle": {
        const level = /^heading\s?(\d)$/i.exec(attr(t.attrs, "w:val"));
        if (level?.[1]) heading = "#".repeat(Math.min(6, Number(level[1])));
        else if (/^title$/i.test(attr(t.attrs, "w:val"))) heading = "#";
        break;
      }
      case "w:p":
        if (t.close) {
          const line = para.trim();
          if (inCell) cell += (cell && line ? " " : "") + line;
          else if (line) out.push(heading ? `${heading} ${line}` : line);
          para = "";
          heading = "";
        }
        break;
      case "w:tc":
        if (t.close) {
          inCell--;
          row.push(cell.trim());
          cell = "";
        } else if (!t.selfClosing) inCell++;
        break;
      case "w:tr":
        if (t.close) {
          if (row.some(Boolean)) out.push(row.join("\t"));
          row = [];
        }
        break;
    }
  }
  return out.join("\n\n");
}

/** The text of one slide or notes page: each paragraph on a line. */
function slideText(xml: string): string {
  const lines: string[] = [];
  let para = "";
  let inText = false;
  let inField = 0;
  for (const t of walk(xml)) {
    if ("text" in t) {
      if (inText && !inField) para += t.text;
      continue;
    }
    if (t.name === "a:t") inText = !t.close && !t.selfClosing;
    else if (t.name === "a:fld") inField += t.close ? -1 : t.selfClosing ? 0 : 1;
    else if (t.name === "a:br") para += "\n";
    else if (t.name === "a:p" && t.close) {
      if (para.trim()) lines.push(para.trim());
      para = "";
    }
  }
  return lines.join("\n");
}

const relationships = (xml: string | undefined) =>
  new Map(
    [...(xml ?? "").matchAll(/<Relationship\b([^<>]*)>/g)].map((m) => [
      attr(m[1] ?? "", "Id"),
      { type: attr(m[1] ?? "", "Type"), target: attr(m[1] ?? "", "Target") },
    ]),
  );
const resolve = (folder: string, target: string) => {
  const parts = (target.startsWith("/") ? target.slice(1) : `${folder}/${target}`).split("/");
  const out: string[] = [];
  for (const p of parts) {
    if (p === "..") out.pop();
    else if (p && p !== ".") out.push(p);
  }
  return out.join("/");
};

function pptxText(files: Map<string, string>): { text: string; slides: number } {
  const rels = relationships(files.get("ppt/_rels/presentation.xml.rels"));
  let order = [...(files.get("ppt/presentation.xml") ?? "").matchAll(/<p:sldId\b([^<>]*)>/g)]
    .map((m) => rels.get(attr(m[1] ?? "", "r:id"))?.target)
    .filter((t): t is string => Boolean(t))
    .map((t) => resolve("ppt", t))
    .filter((name) => files.has(name));
  if (order.length === 0)
    order = [...files.keys()]
      .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
      .sort((a, b) => Number(/\d+/.exec(a.slice(16))?.[0]) - Number(/\d+/.exec(b.slice(16))?.[0]));
  const slides = order.map((name, i) => {
    const file = name.split("/").pop() ?? "";
    const own = relationships(files.get(`ppt/slides/_rels/${file}.rels`));
    const notesTarget = [...own.values()].find((r) => r.type.endsWith("/notesSlide"))?.target;
    const notes = notesTarget ? slideText(files.get(resolve("ppt/slides", notesTarget)) ?? "") : "";
    const body = slideText(files.get(name) ?? "");
    return `[Slide ${i + 1}]\n${body}${notes ? `\nNotes: ${notes}` : ""}`.trim();
  });
  return { text: slides.join("\n\n"), slides: slides.length };
}

const columnOf = (ref: string) => {
  let n = 0;
  for (const ch of ref.replace(/\d+/g, "")) n = n * 26 + (ch.charCodeAt(0) - 64);
  return Math.max(0, n - 1);
};

function xlsxText(files: Map<string, string>): { text: string; sheets: number } {
  const shared: string[] = [];
  {
    let current: string | null = null;
    let inText = false;
    for (const t of walk(files.get("xl/sharedStrings.xml") ?? "")) {
      if ("text" in t) {
        if (inText && current !== null) current += t.text;
      } else if (t.name === "si") {
        if (t.close) {
          shared.push(current ?? "");
          current = null;
        } else current = t.selfClosing ? null : "";
        if (t.selfClosing) shared.push("");
      } else if (t.name === "t") inText = !t.close && !t.selfClosing;
      else if (t.name === "rPh") inText = false;
    }
  }
  const rels = relationships(files.get("xl/_rels/workbook.xml.rels"));
  let sheets = [...(files.get("xl/workbook.xml") ?? "").matchAll(/<sheet\b([^<>]*)>/g)]
    .map((m) => ({
      name: attr(m[1] ?? "", "name"),
      file: resolve("xl", rels.get(attr(m[1] ?? "", "r:id"))?.target ?? ""),
    }))
    .filter((s) => files.has(s.file));
  if (sheets.length === 0)
    sheets = [...files.keys()]
      .filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
      .sort()
      .map((file, i) => ({ name: `Sheet ${i + 1}`, file }));
  const out = sheets.map((sheet) => {
    const rows: string[] = [];
    let row: string[] = [];
    let type = "";
    let column = 0;
    let value = "";
    let reading = false;
    for (const t of walk(files.get(sheet.file) ?? "")) {
      if ("text" in t) {
        if (reading) value += t.text;
        continue;
      }
      if (t.name === "row" && t.close) {
        if (row.some((c) => c !== undefined && c !== ""))
          rows.push(Array.from(row, (c) => c ?? "").join("\t"));
        row = [];
      } else if (t.name === "c") {
        if (!t.close) {
          type = attr(t.attrs, "t");
          column = columnOf(attr(t.attrs, "r"));
          value = "";
        } else if (value !== "" && column < 500) {
          row[column] =
            type === "s"
              ? (shared[Number(value)] ?? "")
              : type === "b"
                ? value === "1"
                  ? "TRUE"
                  : "FALSE"
                : value;
        }
      } else if (t.name === "v" || t.name === "t") reading = !t.close && !t.selfClosing;
    }
    return `[Sheet: ${sheet.name}]\n${rows.join("\n")}`.trim();
  });
  return { text: out.join("\n\n"), sheets: sheets.length };
}

// ---- Plain text ----

const WIN_HIGH = "€\uFFFD‚ƒ„…†‡ˆ‰Š‹Œ\uFFFDŽ\uFFFD\uFFFD‘’“”•–—˜™š›œ\uFFFDžŸ";

/** Text in UTF-8 or UTF-16 (by its mark), or else Windows Latin 1, which every byte fits. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    let out = "";
    for (let i = 2; i + 1 < bytes.length; i += 2)
      out += String.fromCharCode(((bytes[i] ?? 0) << 8) | (bytes[i + 1] ?? 0));
    return out;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes).replace(/^\uFEFF/, "");
  } catch {
    let out = "";
    for (const b of bytes)
      out += b >= 0x80 && b <= 0x9f ? (WIN_HIGH[b - 0x80] ?? "\uFFFD") : String.fromCharCode(b);
    return out;
  }
}

/** Control characters other than tab and new line mean nothing to a reader. */
function withoutControls(text: string) {
  let out = "";
  for (const ch of text) {
    const c = ch.charCodeAt(0);
    if (c >= 32 || c === 9 || c === 10) out += ch;
  }
  return out;
}

/** Tidy text: one kind of line end, no trailing spaces, no more than one blank line together. */
const clean = (text: string) =>
  withoutControls(text.replace(/\r\n?/g, "\n"))
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/** Reads one source file. `extension` is what the site found the file to be when it was uploaded. */
export async function extractSourceText(extension: string, bytes: Uint8Array): Promise<SourceText> {
  const never = unreadableType(extension);
  if (never) return no(never);
  const large = tooLarge(extension, bytes.length);
  if (large) return no(large);
  const limit = CLAUDE_LIMITS.sourceChars;
  const done = (text: string, units: number | null, unitName: string): SourceText => {
    const tidy = clean(text);
    if (!tidy) return no("There is no text in this file.", units, unitName);
    return { readable: true, text: tidy.slice(0, limit), units, unitName };
  };
  try {
    if (extension === "pdf") {
      const r = await pdfText(bytes, limit);
      if (r.ok)
        return done(
          r.pages
            .map((p, i) => (p ? `[Page ${i + 1}]\n${p}` : ""))
            .filter(Boolean)
            .join("\n\n"),
          r.pages.length,
          "page",
        );
      const reason = {
        protected:
          "This PDF is protected with a password or restrictions. Save a copy without protection and add it again.",
        damaged: "This PDF could not be opened: it may be damaged. Save it again and add the new copy.",
        "no-text":
          "This PDF holds pictures of pages, not text (it looks scanned). Add a version with real text, or type up what it says.",
        unmapped:
          "The letters in this PDF are stored in a way that cannot be turned back into text. Save it again from the program that made it, or add it as a Word document.",
      }[r.why];
      return no(reason, r.pages || null, r.pages ? "page" : "");
    }
    if (extension === "docx") {
      const files = unzip(bytes, (n) => n === "word/document.xml");
      const xml = files.get("word/document.xml");
      if (!xml) return no("This Word document could not be opened: it may be damaged.");
      return done(docxText(xml), null, "");
    }
    if (extension === "pptx") {
      const files = unzip(
        bytes,
        (n) =>
          /^ppt\/(presentation\.xml|_rels\/presentation\.xml\.rels|slides\/|notesSlides\/)/.test(n) &&
          !/\/media\//.test(n),
      );
      const r = pptxText(files);
      if (r.slides === 0) return no("These slides could not be opened: the file may be damaged.");
      return done(r.text, r.slides, "slide");
    }
    if (extension === "xlsx") {
      const files = unzip(bytes, (n) =>
        /^xl\/(workbook\.xml|sharedStrings\.xml|_rels\/workbook\.xml\.rels|worksheets\/[^/]+\.xml)$/.test(n),
      );
      const r = xlsxText(files);
      if (r.sheets === 0) return no("This spreadsheet could not be opened: the file may be damaged.");
      return done(r.text, r.sheets, "sheet");
    }
    return done(decodeText(bytes), null, "");
  } catch (error) {
    if (error instanceof TooLarge)
      return no(
        "This file unpacks to more than can be read here. Add only the part you need, as a smaller file.",
      );
    return no("This file could not be opened: it may be damaged. Save it again and add the new copy.");
  }
}

/**
 * Splits text into sections of at most `size` characters, breaking at the end of a paragraph where it can, then
 * a line, then a sentence; a single run longer than a section is cut.
 */
export function splitSections(text: string, size: number = CLAUDE_LIMITS.sectionChars): string[] {
  const sections: string[] = [];
  let rest = text;
  while (rest.length > size) {
    const window = rest.slice(0, size);
    let cut = window.lastIndexOf("\n\n");
    if (cut < size * 0.5) cut = Math.max(cut, window.lastIndexOf("\n"));
    if (cut < size * 0.5) cut = Math.max(cut, window.lastIndexOf(". ") + 1);
    if (cut < size * 0.5) cut = size;
    sections.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  if (rest || sections.length === 0) sections.push(rest);
  return sections;
}
