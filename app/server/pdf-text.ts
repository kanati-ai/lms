import {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFStream,
} from "~/lib/outside/pdf";
import { Unzlib } from "~/lib/outside/zip";

/**
 * The text of a PDF (docs/features/course-builder-claude.md, section 5). The file's structure is read with the
 * PDF library the core already uses for certificates; this file follows each page's drawing instructions and
 * turns the letters they show back into text. It runs the same on a server and on Cloudflare, with nothing
 * native. It reads PDFs that hold real text; a scan, a protected file, or letters with no way back to text
 * are reported, never guessed at. Each stream it unpacks is capped; the library's own first pass over the file
 * is not, so the file's size is limited before it gets here.
 */

export type PdfText =
  | { ok: true; pages: string[] }
  | { ok: false; why: "protected" | "damaged" | "no-text" | "unmapped"; pages: number };

type Matrix = [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
/** m then n: a point goes through m first. */
const mul = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[1] * n[2],
  m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2],
  m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4],
  m[4] * n[1] + m[5] * n[3] + n[5],
];

const UNKNOWN = "\uFFFD";

// ---- Letters ----

/** Windows Latin 1 where it differs from Latin 1 (0x80 to 0x9F). */
const WIN_HIGH = "€\uFFFD‚ƒ„…†‡ˆ‰Š‹Œ\uFFFDŽ\uFFFD\uFFFD‘’“”•–—˜™š›œ\uFFFDžŸ";
/** Mac Roman, 0x80 to 0xFF. */
const MAC_HIGH =
  "ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆«»… ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄€‹›ﬁﬂ‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔ\uFFFDÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ";
/** The standard encoding where it differs from ASCII and Latin 1. */
const STANDARD: Record<number, string> = {
  39: "’",
  96: "‘",
  164: "⁄",
  166: "ƒ",
  168: "¤",
  169: "'",
  170: "“",
  172: "‹",
  173: "›",
  174: "ﬁ",
  175: "ﬂ",
  177: "–",
  178: "†",
  179: "‡",
  180: "·",
  183: "•",
  184: "‚",
  185: "„",
  186: "”",
  188: "…",
  189: "‰",
  208: "—",
  225: "Æ",
  233: "Ø",
  234: "Œ",
  241: "æ",
  249: "ø",
  250: "œ",
  251: "ß",
};

type Table = (code: number) => string;
const winAnsi: Table = (c) =>
  c < 0x20 ? "" : c >= 0x80 && c <= 0x9f ? (WIN_HIGH[c - 0x80] ?? UNKNOWN) : String.fromCharCode(c);
const macRoman: Table = (c) =>
  c < 0x20 ? "" : c >= 0x80 ? (MAC_HIGH[c - 0x80] ?? UNKNOWN) : String.fromCharCode(c);
const standard: Table = (c) => (c < 0x20 ? "" : (STANDARD[c] ?? String.fromCharCode(c)));

const GLYPHS: Record<string, string> = {
  space: " ",
  nbspace: " ",
  nonbreakingspace: " ",
  zero: "0",
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",
  exclam: "!",
  quotedbl: '"',
  numbersign: "#",
  dollar: "$",
  percent: "%",
  ampersand: "&",
  quotesingle: "'",
  parenleft: "(",
  parenright: ")",
  asterisk: "*",
  plus: "+",
  comma: ",",
  hyphen: "-",
  minus: "−",
  period: ".",
  slash: "/",
  colon: ":",
  semicolon: ";",
  less: "<",
  equal: "=",
  greater: ">",
  question: "?",
  at: "@",
  bracketleft: "[",
  backslash: "\\",
  bracketright: "]",
  asciicircum: "^",
  underscore: "_",
  grave: "`",
  braceleft: "{",
  bar: "|",
  braceright: "}",
  asciitilde: "~",
  quoteleft: "‘",
  quoteright: "’",
  quotedblleft: "“",
  quotedblright: "”",
  quotesinglbase: "‚",
  quotedblbase: "„",
  endash: "–",
  emdash: "—",
  bullet: "•",
  ellipsis: "…",
  fi: "fi",
  fl: "fl",
  ff: "ff",
  ffi: "ffi",
  ffl: "ffl",
  sterling: "£",
  Euro: "€",
  yen: "¥",
  cent: "¢",
  copyright: "©",
  registered: "®",
  trademark: "™",
  degree: "°",
  plusminus: "±",
  multiply: "×",
  divide: "÷",
  section: "§",
  paragraph: "¶",
  dagger: "†",
  daggerdbl: "‡",
  periodcentered: "·",
  guillemotleft: "«",
  guillemotright: "»",
  guilsinglleft: "‹",
  guilsinglright: "›",
  exclamdown: "¡",
  questiondown: "¿",
  onehalf: "½",
  onequarter: "¼",
  threequarters: "¾",
  onesuperior: "¹",
  twosuperior: "²",
  threesuperior: "³",
  mu: "µ",
  perthousand: "‰",
  fraction: "⁄",
  ae: "æ",
  AE: "Æ",
  oe: "œ",
  OE: "Œ",
  oslash: "ø",
  Oslash: "Ø",
  germandbls: "ß",
  eth: "ð",
  Eth: "Ð",
  thorn: "þ",
  Thorn: "Þ",
  dotlessi: "ı",
  lslash: "ł",
  Lslash: "Ł",
};
const ACCENTS: Record<string, string> = {
  grave: "\u0300",
  acute: "\u0301",
  circumflex: "\u0302",
  tilde: "\u0303",
  dieresis: "\u0308",
  ring: "\u030A",
  cedilla: "\u0327",
  caron: "\u030C",
};

/** The letter a glyph's name stands for, where the name says. */
export function glyphLetter(name: string): string | null {
  const plain = name.split(".")[0] ?? "";
  if (/^[A-Za-z]$/.test(plain)) return plain;
  if (GLYPHS[plain] !== undefined) return GLYPHS[plain];
  const uni = /^uni((?:[0-9A-F]{4})+)$/.exec(plain);
  if (uni?.[1])
    return (uni[1].match(/.{4}/g) ?? []).map((h) => String.fromCharCode(Number.parseInt(h, 16))).join("");
  const u = /^u([0-9A-F]{4,6})$/.exec(plain);
  if (u?.[1]) {
    const point = Number.parseInt(u[1], 16);
    return point <= 0x10ffff ? String.fromCodePoint(point) : null;
  }
  const accented = /^([A-Za-z])(grave|acute|circumflex|tilde|dieresis|ring|cedilla|caron)$/.exec(plain);
  if (accented?.[1] && accented[2]) return (accented[1] + ACCENTS[accented[2]]).normalize("NFC");
  return null;
}

const hexToText = (hex: string) =>
  (hex.match(/.{1,4}/g) ?? [])
    .map((h) => String.fromCharCode(Number.parseInt(h.padEnd(4, "0"), 16)))
    .join("");

/** A font's own map from its codes to text (its ToUnicode table). */
export function parseCodeMap(text: string): { map: Map<number, string>; bytes: 1 | 2 | null } {
  const map = new Map<number, string>();
  const space = /begincodespacerange\s*<([0-9A-Fa-f]+)>/.exec(text);
  const bytes = space?.[1] ? (space[1].length <= 2 ? 1 : 2) : null;
  // Sections are found by position, and the work is capped, so a file built to waste time cannot.
  let budget = 1_000_000;
  const sections = (begin: string, end: string) => {
    const found: string[] = [];
    for (let at = text.indexOf(begin); at >= 0 && found.length < 10_000; ) {
      const stop = text.indexOf(end, at);
      if (stop < 0) break;
      found.push(text.slice(at + begin.length, stop));
      at = text.indexOf(begin, stop);
    }
    return found;
  };
  for (const body of sections("beginbfchar", "endbfchar"))
    for (const pair of body.matchAll(/<([0-9A-Fa-f]{1,8})>\s*<([0-9A-Fa-f]{0,64})>/g)) {
      if (--budget < 0) return { map, bytes };
      map.set(Number.parseInt(pair[1] ?? "0", 16), hexToText(pair[2] ?? ""));
    }
  const row = /<([0-9A-Fa-f]{1,8})>\s*<([0-9A-Fa-f]{1,8})>\s*(?:<([0-9A-Fa-f]{0,64})>|\[([^\]]*)\])/g;
  for (const body of sections("beginbfrange", "endbfrange"))
    for (const m of body.matchAll(row)) {
      const lo = Number.parseInt(m[1] ?? "0", 16);
      const hi = Math.min(Number.parseInt(m[2] ?? "0", 16), 0xffff);
      if (lo > hi) continue;
      if (m[4] !== undefined) {
        const each = [...m[4].matchAll(/<([0-9A-Fa-f]{0,64})>/g)].map((x) => hexToText(x[1] ?? ""));
        for (let c = lo; c <= hi && c - lo < each.length; c++) {
          if (--budget < 0) return { map, bytes };
          map.set(c, each[c - lo] ?? "");
        }
      } else {
        const start = hexToText(m[3] ?? "");
        const head = start.slice(0, -1);
        const last = start.charCodeAt(start.length - 1);
        for (let c = lo; c <= hi; c++) {
          if (--budget < 0) return { map, bytes };
          map.set(c, head + String.fromCharCode(last + (c - lo)));
        }
      }
    }
  return { map, bytes };
}

/** How a font's codes become letters, and how far each moves along the line (in thousandths of its size). */
type Font = { bytes: 1 | 2; letter: (code: number) => string; width: (code: number) => number };
const HALF = () => 500;
const PLAIN: Font = { bytes: 1, letter: winAnsi, width: HALF };

/** The most one stream inside a PDF may unpack to. A stream built to unpack far larger is left unread. */
const MAX_STREAM = 32 * 1024 * 1024;
/** A stream this small cannot unpack to more than a server can hold, however it is packed. */
const SMALL_STREAM = 64 * 1024;
class TooLarge extends Error {}

/** Unpacks a compressed stream a little at a time, stopping once it passes the limit. */
function inflateWithin(data: Uint8Array, limit: number): Uint8Array | null {
  const chunks: Uint8Array[] = [];
  let total = 0;
  const unpacker = new Unzlib((chunk) => {
    total += chunk.length;
    if (total > limit) throw new TooLarge();
    chunks.push(chunk);
  });
  try {
    for (let at = 0; at < data.length; at += 16_384)
      unpacker.push(data.subarray(at, at + 16_384), at + 16_384 >= data.length);
  } catch (error) {
    if (error instanceof TooLarge) return null;
    // A stream that ends badly still gives what came before the fault.
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function streamBytes(stream: PDFStream): Uint8Array {
  try {
    if (!(stream instanceof PDFRawStream)) {
      const own = (stream as unknown as { getUnencodedContents?: () => Uint8Array }).getUnencodedContents;
      return own ? own.call(stream) : new Uint8Array();
    }
    const filter = stream.dict.lookup(PDFName.of("Filter"));
    const filters =
      filter instanceof PDFName
        ? [filter.decodeText()]
        : filter instanceof PDFArray
          ? filter.asArray().map((f) => (f instanceof PDFName ? f.decodeText() : "?"))
          : [];
    if (filters.length === 0)
      return stream.contents.length <= MAX_STREAM ? stream.contents : new Uint8Array();
    const plain =
      filters.length === 1 && filters[0] === "FlateDecode" && !stream.dict.has(PDFName.of("DecodeParms"));
    if (plain) {
      const out = inflateWithin(stream.contents, MAX_STREAM);
      if (out === null) return new Uint8Array();
      if (out.length > 0) return out;
    }
    // Other packings are rare in text. The library unpacks them with no limit, so only small ones go to it.
    return stream.contents.length <= SMALL_STREAM ? decodePDFRawStream(stream).decode() : new Uint8Array();
  } catch {
    return new Uint8Array();
  }
}

const latin = (bytes: Uint8Array) => {
  let out = "";
  for (let i = 0; i < bytes.length; i += 8192) out += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return out;
};

const numberAt = (list: PDFArray, i: number) => {
  const v = list.lookup(i);
  return v instanceof PDFNumber ? v.asNumber() : null;
};

/** The widths of a font's letters, so the gap between two runs of text can be told from a word space. */
function readWidths(dict: PDFDict, composite: boolean): (code: number) => number {
  try {
    if (!composite) {
      const first = dict.lookup(PDFName.of("FirstChar"));
      const widths = dict.lookup(PDFName.of("Widths"));
      if (!(first instanceof PDFNumber) || !(widths instanceof PDFArray)) return HALF;
      const from = first.asNumber();
      const table: number[] = [];
      for (let i = 0; i < widths.size() && i < 1024; i++) table.push(numberAt(widths, i) ?? 0);
      return (code) => table[code - from] || 500;
    }
    const descendants = dict.lookup(PDFName.of("DescendantFonts"));
    const child = descendants instanceof PDFArray ? descendants.lookup(0) : undefined;
    if (!(child instanceof PDFDict)) return () => 1000;
    const dw = child.lookup(PDFName.of("DW"));
    const fallback = dw instanceof PDFNumber ? dw.asNumber() : 1000;
    const w = child.lookup(PDFName.of("W"));
    const table = new Map<number, number>();
    if (w instanceof PDFArray) {
      let i = 0;
      while (i < w.size() && table.size < 70_000) {
        const start = numberAt(w, i);
        const next = w.lookup(i + 1);
        if (start === null) break;
        if (next instanceof PDFArray) {
          for (let k = 0; k < next.size(); k++) table.set(start + k, numberAt(next, k) ?? fallback);
          i += 2;
        } else {
          const end = numberAt(w, i + 1);
          const width = numberAt(w, i + 2);
          if (end === null || width === null) break;
          for (let c = start; c <= end && c - start < 70_000; c++) table.set(c, width);
          i += 3;
        }
      }
    }
    return (code) => table.get(code) ?? fallback;
  } catch {
    return HALF;
  }
}

function readFont(dict: PDFDict): Font {
  const name = (key: string) => {
    const v = dict.lookup(PDFName.of(key));
    return v instanceof PDFName ? v.decodeText() : "";
  };
  const composite = name("Subtype") === "Type0";
  const width = readWidths(dict, composite);
  const toUnicode = dict.lookup(PDFName.of("ToUnicode"));
  if (toUnicode instanceof PDFStream) {
    const { map, bytes } = parseCodeMap(latin(streamBytes(toUnicode)));
    if (map.size > 0) {
      const fallback = composite ? null : simpleTable(dict);
      return {
        bytes: bytes ?? (composite ? 2 : 1),
        letter: (code) => map.get(code) ?? (fallback ? fallback(code) : UNKNOWN),
        width,
      };
    }
  }
  if (composite) {
    // Without its own map, a composite font can be read only when its codes are already Unicode.
    const encoding = name("Encoding");
    if (/UCS2|UTF16/i.test(encoding)) return { bytes: 2, letter: (code) => String.fromCharCode(code), width };
    return { bytes: 2, letter: () => UNKNOWN, width };
  }
  return { bytes: 1, letter: simpleTable(dict), width };
}

function simpleTable(dict: PDFDict): Table {
  const encoding = dict.lookup(PDFName.of("Encoding"));
  const byName = (n: string): Table =>
    n === "MacRomanEncoding" ? macRoman : n === "StandardEncoding" ? standard : winAnsi;
  if (encoding instanceof PDFName) return byName(encoding.decodeText());
  if (!(encoding instanceof PDFDict)) return winAnsi;
  const baseName = encoding.lookup(PDFName.of("BaseEncoding"));
  const base = byName(baseName instanceof PDFName ? baseName.decodeText() : "");
  const differences = encoding.lookup(PDFName.of("Differences"));
  if (!(differences instanceof PDFArray)) return base;
  const own = new Map<number, string>();
  let code = 0;
  for (let i = 0; i < differences.size(); i++) {
    const entry = differences.lookup(i);
    if (entry instanceof PDFNumber) code = entry.asNumber();
    else if (entry instanceof PDFName) own.set(code++, glyphLetter(entry.decodeText()) ?? UNKNOWN);
  }
  return (c) => own.get(c) ?? base(c);
}

// ---- Drawing instructions ----

type Token = number | Uint8Array | Token[] | { name: string } | { op: string };
const isSpace = (c: number) => c === 0 || c === 9 || c === 10 || c === 12 || c === 13 || c === 32;
const isDelimiter = (c: number) =>
  c === 0x28 ||
  c === 0x29 ||
  c === 0x3c ||
  c === 0x3e ||
  c === 0x5b ||
  c === 0x5d ||
  c === 0x2f ||
  c === 0x25;

/** Splits a page's drawing instructions into numbers, names, strings, lists and operators. */
function* tokens(data: Uint8Array): Generator<Token> {
  let i = 0;
  const n = data.length;
  const at = (k: number) => data[k] ?? 0;
  const regular = () => {
    const start = i;
    while (i < n && !isSpace(at(i)) && !isDelimiter(at(i))) i++;
    return latin(data.subarray(start, i));
  };
  const literal = (): Uint8Array => {
    const out: number[] = [];
    let depth = 1;
    i++;
    while (i < n) {
      let c = at(i++);
      if (c === 0x5c) {
        c = at(i++);
        if (c >= 0x30 && c <= 0x37) {
          let v = c - 0x30;
          for (let k = 0; k < 2 && at(i) >= 0x30 && at(i) <= 0x37; k++) v = v * 8 + (at(i++) - 0x30);
          out.push(v & 0xff);
        } else if (c === 0x0d) {
          if (at(i) === 0x0a) i++;
        } else if (c !== 0x0a)
          out.push(c === 0x6e ? 10 : c === 0x72 ? 13 : c === 0x74 ? 9 : c === 0x62 ? 8 : c === 0x66 ? 12 : c);
      } else if (c === 0x28) {
        depth++;
        out.push(c);
      } else if (c === 0x29) {
        if (--depth === 0) break;
        out.push(c);
      } else out.push(c);
    }
    return Uint8Array.from(out);
  };
  const hex = (): Uint8Array => {
    i++;
    let digits = "";
    while (i < n && at(i) !== 0x3e) {
      const c = at(i++);
      if (!isSpace(c)) digits += String.fromCharCode(c);
    }
    i++;
    if (digits.length % 2) digits += "0";
    const out = new Uint8Array(digits.length / 2);
    for (let k = 0; k < out.length; k++) out[k] = Number.parseInt(digits.substr(k * 2, 2), 16) || 0;
    return out;
  };
  const one = (): Token | null | undefined => {
    while (i < n) {
      const c = at(i);
      if (isSpace(c)) i++;
      else if (c === 0x25) while (i < n && at(i) !== 10 && at(i) !== 13) i++;
      else break;
    }
    if (i >= n) return undefined;
    const c = at(i);
    if (c === 0x28) return literal();
    if (c === 0x3c) {
      if (at(i + 1) !== 0x3c) return hex();
      // A dictionary (marked content properties): skipped whole.
      let depth = 0;
      while (i < n) {
        if (at(i) === 0x3c && at(i + 1) === 0x3c) {
          depth++;
          i += 2;
        } else if (at(i) === 0x3e && at(i + 1) === 0x3e) {
          i += 2;
          if (--depth === 0) break;
        } else if (at(i) === 0x28) literal();
        else i++;
      }
      return null;
    }
    if (c === 0x5b) {
      i++;
      const list: Token[] = [];
      while (i < n) {
        while (i < n && isSpace(at(i))) i++;
        if (at(i) === 0x5d) {
          i++;
          break;
        }
        const t = one();
        if (t === undefined) break;
        if (t !== null) list.push(t);
      }
      return list;
    }
    if (c === 0x2f) {
      i++;
      return {
        name: regular().replace(/#([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(Number.parseInt(h, 16))),
      };
    }
    if (c === 0x5d || c === 0x3e || c === 0x29) {
      i++;
      return null;
    }
    const word = regular();
    if (word === "") {
      i++;
      return null;
    }
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) return Number.parseFloat(word);
    if (word === "BI") {
      // An inline picture: its data runs from ID to EI and is not text.
      while (i < n && !(at(i) === 0x49 && at(i + 1) === 0x44 && isSpace(at(i + 2)))) i++;
      i += 3;
      while (
        i < n &&
        !(isSpace(at(i)) && at(i + 1) === 0x45 && at(i + 2) === 0x49 && (i + 3 >= n || isSpace(at(i + 3))))
      )
        i++;
      i += 3;
      return null;
    }
    return { op: word };
  };
  while (i < n) {
    const t = one();
    if (t === undefined) return;
    if (t !== null) yield t;
  }
}

type Counts = { letters: number; unknown: number; chars: number };

class PageReader {
  out: string[] = [];
  /** Where the last run of text ended on the page, and the height of its letters. */
  private last: { x: number; y: number; unit: number } | null = null;
  private fonts = new Map<PDFDict, Font>();
  constructor(
    private counts: Counts,
    private limit: number,
  ) {}

  private font(resources: PDFDict | undefined, name: string): Font {
    const set = resources?.lookup(PDFName.of("Font"));
    const dict = set instanceof PDFDict ? set.lookup(PDFName.of(name)) : undefined;
    if (!(dict instanceof PDFDict)) return PLAIN;
    let font = this.fonts.get(dict);
    if (!font) {
      font = readFont(dict);
      this.fonts.set(dict, font);
    }
    return font;
  }

  private push(text: string) {
    if (!text) return;
    this.out.push(text);
    this.counts.chars += text.length;
  }

  private endsWithSpace() {
    return /\s$/.test(this.out[this.out.length - 1] ?? "\n");
  }

  /** Reads one stream of instructions; `depth` stops shapes that draw themselves. */
  run(data: Uint8Array, resources: PDFDict | undefined, ctmStart: Matrix, depth: number) {
    let ctm = ctmStart;
    const saved: Matrix[] = [];
    let tm: Matrix = IDENTITY;
    let line: Matrix = IDENTITY;
    let font = PLAIN;
    let size = 12;
    let leading = 0;
    let charSpace = 0;
    let wordSpace = 0;
    let stretch = 1;
    const stack: Token[] = [];
    const num = (k: number) => {
      const v = stack[stack.length - k];
      return typeof v === "number" ? v : 0;
    };
    const moveLine = (tx: number, ty: number) => {
      line = mul([1, 0, 0, 1, tx, ty], line);
      tm = line;
    };
    const advance = (tx: number) => {
      tm = mul([1, 0, 0, 1, tx, 0], tm);
    };
    const show = (bytes: Uint8Array) => {
      if (this.counts.chars > this.limit) return;
      let text = "";
      let moved = 0;
      for (let k = 0; k + font.bytes <= bytes.length; k += font.bytes) {
        const code = font.bytes === 2 ? ((bytes[k] ?? 0) << 8) | (bytes[k + 1] ?? 0) : (bytes[k] ?? 0);
        const letter = font.letter(code);
        if (letter === UNKNOWN) this.counts.unknown++;
        else if (letter.trim()) this.counts.letters++;
        text += letter;
        moved +=
          ((font.width(code) / 1000) * size + charSpace + (font.bytes === 1 && code === 32 ? wordSpace : 0)) *
          stretch;
      }
      const at = mul(tm, ctm);
      // The height of a letter on the page, which sets how big a gap counts as a space or a new line.
      const unit = Math.max(1, Math.abs(size) * (Math.hypot(at[2], at[3]) || 1));
      if (this.last && text) {
        const down = Math.abs(at[5] - this.last.y);
        const tall = Math.max(unit, this.last.unit);
        const along = at[4] - this.last.x;
        if (down > tall * 0.5) this.push(down > tall * 1.6 ? "\n\n" : "\n");
        else if ((along > unit * 0.18 || along < -unit) && !this.endsWithSpace() && !/^\s/.test(text))
          this.push(" ");
      }
      this.push(text);
      advance(moved);
      const end = mul(tm, ctm);
      if (text) this.last = { x: end[4], y: end[5], unit };
    };
    for (const t of tokens(data)) {
      if (this.counts.chars > this.limit) return;
      if (typeof t !== "object" || t instanceof Uint8Array || Array.isArray(t) || !("op" in t)) {
        stack.push(t);
        if (stack.length > 64) stack.shift();
        continue;
      }
      switch (t.op) {
        case "q":
          saved.push(ctm);
          break;
        case "Q":
          ctm = saved.pop() ?? ctm;
          break;
        case "cm":
          ctm = mul([num(6), num(5), num(4), num(3), num(2), num(1)], ctm);
          break;
        case "BT":
          tm = IDENTITY;
          line = IDENTITY;
          break;
        case "Tf": {
          const name = stack[stack.length - 2];
          if (name && typeof name === "object" && "name" in name) font = this.font(resources, name.name);
          size = num(1) || size;
          break;
        }
        case "Tc":
          charSpace = num(1);
          break;
        case "Tw":
          wordSpace = num(1);
          break;
        case "Tz":
          stretch = (num(1) || 100) / 100;
          break;
        case "TL":
          leading = num(1);
          break;
        case "Td":
          moveLine(num(2), num(1));
          break;
        case "TD":
          leading = -num(1);
          moveLine(num(2), num(1));
          break;
        case "Tm":
          line = [num(6), num(5), num(4), num(3), num(2), num(1)];
          tm = line;
          break;
        case "T*":
          moveLine(0, -leading);
          break;
        case "Tj":
        case "'":
        case '"': {
          if (t.op !== "Tj") moveLine(0, -leading);
          if (t.op === '"') {
            wordSpace = num(3);
            charSpace = num(2);
          }
          const s = stack[stack.length - 1];
          if (s instanceof Uint8Array) show(s);
          break;
        }
        case "TJ": {
          const parts = stack[stack.length - 1];
          if (Array.isArray(parts))
            for (const part of parts) {
              if (part instanceof Uint8Array) show(part);
              else if (typeof part === "number") advance((-part / 1000) * size * stretch);
            }
          break;
        }
        case "Do": {
          const name = stack[stack.length - 1];
          if (depth >= 4 || !name || typeof name !== "object" || !("name" in name)) break;
          const set = resources?.lookup(PDFName.of("XObject"));
          const shape = set instanceof PDFDict ? set.lookup(PDFName.of(name.name)) : undefined;
          if (!(shape instanceof PDFStream)) break;
          const subtype = shape.dict.lookup(PDFName.of("Subtype"));
          if (!(subtype instanceof PDFName) || subtype.decodeText() !== "Form") break;
          const own = shape.dict.lookup(PDFName.of("Resources"));
          this.run(streamBytes(shape), own instanceof PDFDict ? own : resources, ctm, depth + 1);
          break;
        }
      }
      stack.length = 0;
    }
  }
}

const tidy = (text: string) =>
  text
    .replace(/[ \t\u00A0]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/** The text of each page, or why the file cannot be read. */
export async function pdfText(bytes: Uint8Array, limit = 5_000_000): Promise<PdfText> {
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: false });
  } catch (error) {
    const protectedFile = /encrypt/i.test(error instanceof Error ? `${error.name} ${error.message}` : "");
    return { ok: false, why: protectedFile ? "protected" : "damaged", pages: 0 };
  }
  const counts: Counts = { letters: 0, unknown: 0, chars: 0 };
  const pages: string[] = [];
  let all: ReturnType<PDFDocument["getPages"]>;
  try {
    all = doc.getPages();
  } catch {
    return { ok: false, why: "damaged", pages: 0 };
  }
  if (all.length === 0) return { ok: false, why: "damaged", pages: 0 };
  for (const page of all) {
    const reader = new PageReader(counts, limit);
    try {
      const contents = page.node.Contents();
      const streams: PDFStream[] = [];
      if (contents instanceof PDFStream) streams.push(contents);
      else if (contents instanceof PDFArray)
        for (let i = 0; i < contents.size(); i++) {
          const part = contents.lookup(i);
          if (part instanceof PDFStream) streams.push(part);
        }
      // A page's streams are one run of instructions, so they are read as one.
      const parts = streams.map(streamBytes);
      const joined = new Uint8Array(parts.reduce((n, p) => n + p.length + 1, 0));
      let offset = 0;
      for (const p of parts) {
        joined.set(p, offset);
        offset += p.length;
        joined[offset++] = 10;
      }
      reader.run(joined, page.node.Resources(), IDENTITY, 0);
    } catch {
      // A page that cannot be followed is left blank; the others are still read.
    }
    pages.push(tidy(reader.out.join("")));
    if (counts.chars > limit) break;
  }
  if (counts.unknown > 20 && counts.unknown > counts.letters * 0.25)
    return { ok: false, why: "unmapped", pages: all.length };
  if (counts.letters < 10) return { ok: false, why: "no-text", pages: all.length };
  return { ok: true, pages };
}
