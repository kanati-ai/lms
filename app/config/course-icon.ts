import { contrastRatio } from "./contrast";
import {
  ICON_BACKGROUNDS,
  ICON_PICTURES,
  type IconBackground,
  type IconPicture,
  PICTURE_COLOUR,
} from "./course-icon-set";

/**
 * Course icons and covers (docs/features/learner-design.md, sections 2 and 3; decision 0017).
 *
 * A course stores only a picture, as a restricted set of SVG shapes, and two background colours. This module reads
 * that picture with its own small reader (nothing outside the allowed shapes and attributes gets through), checks it
 * against the rules for a good icon, and draws the finished icon or cover as a complete SVG: the background, the
 * soft light, the rounded corners with their fine edge and the one faint shadow are added here, never taken from
 * the picture. The result is shown as an image (a data address), never placed in the page as markup. It runs the
 * same on the server and in the browser.
 */

/** `imageKey`: an uploaded PNG drawn on the colours in place of the shapes (decision 0078). */
export type CourseIconData = { from: string; to: string; art: string; imageKey?: string };
export type CourseCoverData = { art: string };
/** One thing the checker found: a problem stops an icon being saved, advice does not. */
export type ArtFinding = { level: "problem" | "advice"; text: string; fix: string };

export const ICON_CANVAS = 512;
/** Where an uploaded picture used as the icon is kept (decision 0078): a course file, always a PNG. */
export const ICON_IMAGE_KEY = /^course\/[0-9a-f-]{36}\.png$/;
export const COVER_CANVAS = { width: 390, height: 470 };
export const ICON_LIMITS = {
  chars: 12_000,
  /** Shapes: advice above the first, a problem above the second. */
  shapesAdvice: 8,
  shapesProblem: 12,
  /** Lines are 22 to 26 units wide. A problem below the first; advice below the second or above the third. */
  strokeProblem: 16,
  strokeAdvice: 20,
  strokeHeavy: 40,
  strokeFrom: 22,
  strokeTo: 26,
  /** The picture is this one colour: advice when any other is used, a problem above this many colours. */
  colour: PICTURE_COLOUR,
  coloursProblem: 2,
  /** The main colour against each background colour. */
  contrast: 3,
  /** The two background colours' hues. */
  familyDegrees: 40,
  /** The outline keeps out of this much of each edge, and its longer side covers at least this much of the icon. */
  edge: 0.125,
  longSide: 0.35,
  /** Another course's background hue this close, with the same main colour, looks alike. */
  alikeDegrees: 25,
} as const;
/** A cover: up to 80 shapes in 40,000 characters, in at most three colours as well as white. */
export const COVER_LIMITS = { chars: 40_000, shapes: 80, colours: 3 } as const;

// ---- Reading the picture: only the allowed shapes and attributes ----

const SHAPE_TAGS = ["path", "rect", "circle", "ellipse", "polygon", "polyline", "line"] as const;
type ShapeTag = (typeof SHAPE_TAGS)[number];
type Tag = ShapeTag | "g";
export type ArtNode = { tag: Tag; attrs: Record<string, string>; children: ArtNode[] };

const GEOMETRY: Record<Tag, readonly string[]> = {
  g: [],
  path: ["d"],
  rect: ["x", "y", "width", "height", "rx", "ry"],
  circle: ["cx", "cy", "r"],
  ellipse: ["cx", "cy", "rx", "ry"],
  polygon: ["points"],
  polyline: ["points"],
  line: ["x1", "y1", "x2", "y2"],
};
const LOOK = [
  "fill",
  "fill-opacity",
  "stroke",
  "stroke-width",
  "stroke-linecap",
  "stroke-linejoin",
  "opacity",
  "transform",
] as const;
const ALLOWED_WORDS =
  "Use only g, path, rect, circle, ellipse, polygon, polyline and line, with their measurements, fill, fill-opacity, stroke, stroke-width, stroke-linecap, stroke-linejoin, opacity and transform.";

export type ParsedArt =
  | { ok: true; nodes: ArtNode[]; shapes: number }
  | { ok: false; text: string; fix: string };

const refuse = (text: string, fix: string): ParsedArt => ({ ok: false, text, fix });
const isSpace = (c: number) => c === 32 || c === 9 || c === 10 || c === 13;
const isNameChar = (c: number) =>
  (c >= 97 && c <= 122) || // a-z
  (c >= 65 && c <= 90) || // A-Z
  (c >= 48 && c <= 57) || // 0-9
  c === 45 || // -
  c === 95 || // _
  c === 58 || // :
  c === 46; // .
const shown = (s: string) => (s.length > 30 ? `${s.slice(0, 30)}…` : s);

/** Why an element that is not one of the allowed shapes is refused, in plain words. */
function refusedTag(name: string): ParsedArt {
  const n = name.toLowerCase();
  if (n === "svg")
    return refuse(
      "The picture is wrapped in <svg>.",
      "Send only the shapes inside it: the site adds the wrapper.",
    );
  if (n === "text" || n === "tspan" || n === "textpath")
    return refuse(
      "The picture contains text.",
      "Remove it: an icon has no letters, words or numbers. The course's name is always shown beside it.",
    );
  if (n === "image")
    return refuse(
      "The picture contains an image.",
      "Remove it: photos and screenshots can't be used. Draw the object with shapes.",
    );
  if (n === "a") return refuse("The picture contains a link.", `Remove it. ${ALLOWED_WORDS}`);
  if (n === "script")
    return refuse("The picture contains a script.", `Remove it: a picture can't run code. ${ALLOWED_WORDS}`);
  if (n === "style")
    return refuse(
      "The picture contains a style sheet.",
      "Remove it and put the colour on each shape with fill and stroke.",
    );
  if (n === "filter" || n.startsWith("fe"))
    return refuse(
      "The picture contains a filter.",
      "Remove it: no shadows, glows or blurs. The site adds its own faint shadow.",
    );
  if (
    [
      "use",
      "defs",
      "symbol",
      "clippath",
      "mask",
      "pattern",
      "marker",
      "lineargradient",
      "radialgradient",
    ].includes(n)
  )
    return refuse(
      `The picture contains <${shown(name)}>, which refers to something defined elsewhere.`,
      "Remove it: draw each shape directly, with a plain colour. Gradients, masks and reused shapes aren't allowed.",
    );
  if (n === "foreignobject")
    return refuse("The picture contains other content (foreignObject).", `Remove it. ${ALLOWED_WORDS}`);
  if (SHAPE_TAGS.includes(n as ShapeTag) || n === "g")
    return refuse(`<${shown(name)}> must be written in lower case.`, `Write it as <${n}>.`);
  return refuse(`<${shown(name)}> isn't allowed in a picture.`, ALLOWED_WORDS);
}

function refusedAttribute(tag: string, name: string): ParsedArt {
  const n = name.toLowerCase();
  if (n.startsWith("on"))
    return refuse(
      `The picture has an event handler (${shown(name)}).`,
      "Remove it: a picture can't run code.",
    );
  if (n === "href" || n.endsWith(":href") || n === "src")
    return refuse(
      `The picture has a link or reference (${shown(name)}).`,
      "Remove it: a picture can't point at anything else.",
    );
  if (n === "style" || n === "class")
    return refuse(
      `The picture uses ${n === "style" ? "a style attribute" : "a class"}.`,
      "Remove it and put the colour on each shape with fill and stroke.",
    );
  if (n === "filter" || n === "clip-path" || n === "mask" || n.startsWith("marker"))
    return refuse(
      `The picture uses ${shown(name)}, which refers to something defined elsewhere.`,
      "Remove it: no filters, masks or clipping. The site adds the rounded corners and its own faint shadow.",
    );
  return refuse(`The attribute "${shown(name)}" isn't allowed on <${tag}>.`, ALLOWED_WORDS);
}

/** A plain number: an optional sign, digits and an optional decimal part. Nothing else (no units, no exponent). */
function plainNumber(v: string): number | null {
  let i = 0;
  const c = (k: number) => v.charCodeAt(k);
  if (c(i) === 43 || c(i) === 45) i++;
  let digits = 0;
  while (c(i) >= 48 && c(i) <= 57) {
    i++;
    digits++;
  }
  if (c(i) === 46) {
    i++;
    while (c(i) >= 48 && c(i) <= 57) {
      i++;
      digits++;
    }
  }
  if (digits === 0 || i !== v.length || v.length > 20) return null;
  const n = Number(v);
  return Number.isFinite(n) && Math.abs(n) <= 100_000 ? n : null;
}

const isColour = (v: string) => {
  if (v === "none") return true;
  if (v.length !== 7 || v[0] !== "#") return false;
  for (let i = 1; i < 7; i++) {
    const c = v.charCodeAt(i);
    if (!((c >= 48 && c <= 57) || (c >= 97 && c <= 102) || (c >= 65 && c <= 70))) return false;
  }
  return true;
};

/** A list of numbers separated by spaces or commas, as in `points`. */
function numberList(v: string): number[] | null {
  const out: number[] = [];
  let word = "";
  for (let i = 0; i <= v.length; i++) {
    const c = i < v.length ? v.charCodeAt(i) : 32;
    if (isSpace(c) || c === 44) {
      if (word) {
        const n = plainNumber(word);
        if (n === null) return null;
        out.push(n);
        word = "";
      }
    } else word += v[i];
  }
  return out;
}

const TRANSFORMS: Record<string, readonly number[]> = {
  translate: [1, 2],
  scale: [1, 2],
  rotate: [1, 3],
  skewX: [1],
  skewY: [1],
  matrix: [6],
};

/** `translate(10 20) rotate(12)` and the like: named moves with plain numbers, nothing else. */
function isTransform(v: string): boolean {
  let i = 0;
  let found = 0;
  const skip = () => {
    while (i < v.length && (isSpace(v.charCodeAt(i)) || v[i] === ",")) i++;
  };
  skip();
  while (i < v.length) {
    let name = "";
    while (i < v.length && /[A-Za-z]/.test(v[i] as string)) name += v[i++];
    const counts = Object.hasOwn(TRANSFORMS, name) ? TRANSFORMS[name] : undefined;
    if (!counts) return false;
    while (i < v.length && isSpace(v.charCodeAt(i))) i++;
    if (v[i] !== "(") return false;
    const close = v.indexOf(")", i);
    if (close < 0) return false;
    const args = numberList(v.slice(i + 1, close));
    if (!args || !counts.includes(args.length)) return false;
    i = close + 1;
    found++;
    skip();
  }
  return found > 0 && found <= 6;
}

type Pt = { x: number; y: number };

/** Points along an elliptical arc (the SVG endpoint form), for estimating an outline. */
function arcPoints(
  p0: Pt,
  rxIn: number,
  ryIn: number,
  degrees: number,
  large: number,
  sweep: number,
  p1: Pt,
) {
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx === 0 || ry === 0 || (p0.x === p1.x && p0.y === p1.y)) return [p1];
  const phi = (degrees * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (p0.x - p1.x) / 2;
  const dy = (p0.y - p1.y) / 2;
  const x1 = cos * dx + sin * dy;
  const y1 = -sin * dx + cos * dy;
  const lam = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (lam > 1) {
    rx *= Math.sqrt(lam);
    ry *= Math.sqrt(lam);
  }
  const den = rx * rx * y1 * y1 + ry * ry * x1 * x1;
  let co = den === 0 ? 0 : Math.sqrt(Math.max(0, (rx * rx * ry * ry - den) / den));
  if (large === sweep) co = -co;
  const cxp = (co * rx * y1) / ry;
  const cyp = (-co * ry * x1) / rx;
  const cx = cos * cxp - sin * cyp + (p0.x + p1.x) / 2;
  const cy = sin * cxp + cos * cyp + (p0.y + p1.y) / 2;
  const angle = (ux: number, uy: number, vx: number, vy: number) =>
    Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const t1 = angle(1, 0, (x1 - cxp) / rx, (y1 - cyp) / ry);
  let dt = angle((x1 - cxp) / rx, (y1 - cyp) / ry, (-x1 - cxp) / rx, (-y1 - cyp) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  else if (sweep && dt < 0) dt += 2 * Math.PI;
  const out: Pt[] = [];
  const steps = 32;
  for (let k = 1; k <= steps; k++) {
    const t = t1 + (dt * k) / steps;
    out.push({
      x: cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin,
      y: cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos,
    });
  }
  out[out.length - 1] = p1;
  return out;
}

const PATH_ARGS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

/**
 * Walks path data (M L H V C S Q T A Z, in capitals or lower case) and returns points along it, or null when it is
 * not well-formed path data. Curves are sampled, which is close enough to estimate where a shape sits.
 */
export function pathPoints(d: string): Pt[] | null {
  const n = d.length;
  let i = 0;
  /** Set by a number too large to be a coordinate: the whole path is then refused. */
  let broken = false;
  const code = (k: number) => d.charCodeAt(k);
  const digit = (k: number) => code(k) >= 48 && code(k) <= 57;
  const skip = () => {
    while (i < n && (isSpace(code(i)) || code(i) === 44)) i++;
  };
  const num = (): number | null => {
    skip();
    const start = i;
    if (code(i) === 43 || code(i) === 45) i++;
    let digits = 0;
    while (digit(i)) {
      i++;
      digits++;
    }
    if (code(i) === 46) {
      i++;
      while (digit(i)) {
        i++;
        digits++;
      }
    }
    if (digits === 0) {
      i = start;
      return null;
    }
    if (code(i) === 101 || code(i) === 69) {
      const mark = i;
      i++;
      if (code(i) === 43 || code(i) === 45) i++;
      let exp = 0;
      while (digit(i)) {
        i++;
        exp++;
      }
      if (exp === 0) i = mark;
    }
    const v = Number(d.slice(start, i));
    if (!Number.isFinite(v) || Math.abs(v) > 1_000_000) {
      broken = true;
      return null;
    }
    return v;
  };
  const flag = (): number | null => {
    skip();
    if (code(i) === 48 || code(i) === 49) return code(i++) - 48;
    return null;
  };
  const pts: Pt[] = [];
  let cur: Pt = { x: 0, y: 0 };
  let start: Pt = { x: 0, y: 0 };
  let ctrl: Pt | null = null;
  let last = "";
  let begun = false;
  let segments = 0;
  skip();
  while (i < n) {
    const letter = d[i] as string;
    const upper = letter.toUpperCase();
    if (letter.length !== 1 || !Object.hasOwn(PATH_ARGS, upper) || !/[A-Za-z]/.test(letter)) return null;
    i++;
    if (!begun && upper !== "M") return null;
    begun = true;
    const rel = letter !== upper;
    if (upper === "Z") {
      cur = { ...start };
      pts.push(cur);
      ctrl = null;
      last = "Z";
      skip();
      continue;
    }
    let command = upper;
    for (let round = 0; ; round++) {
      const a: number[] = [];
      const need = PATH_ARGS[command] as number;
      for (let k = 0; k < need; k++) {
        const v = command === "A" && (k === 3 || k === 4) ? flag() : num();
        if (v === null) {
          if (k === 0 && round > 0) break;
          return null;
        }
        a.push(v);
      }
      if (a.length < need) break;
      if (++segments > 4000) return null;
      const at = (x: number, y: number): Pt => (rel ? { x: cur.x + x, y: cur.y + y } : { x, y });
      const g = (k: number) => a[k] as number;
      if (command === "M") {
        cur = at(g(0), g(1));
        start = cur;
        pts.push(cur);
        ctrl = null;
        last = "M";
        command = "L";
        continue;
      }
      if (command === "L") {
        cur = at(g(0), g(1));
        pts.push(cur);
        ctrl = null;
      } else if (command === "H") {
        cur = { x: rel ? cur.x + g(0) : g(0), y: cur.y };
        pts.push(cur);
        ctrl = null;
      } else if (command === "V") {
        cur = { x: cur.x, y: rel ? cur.y + g(0) : g(0) };
        pts.push(cur);
        ctrl = null;
      } else if (command === "C" || command === "S") {
        const smooth = command === "S";
        const c1: Pt = smooth
          ? ctrl && (last === "C" || last === "S")
            ? { x: 2 * cur.x - ctrl.x, y: 2 * cur.y - ctrl.y }
            : cur
          : at(g(0), g(1));
        const c2 = smooth ? at(g(0), g(1)) : at(g(2), g(3));
        const end = smooth ? at(g(2), g(3)) : at(g(4), g(5));
        for (let k = 1; k <= 16; k++) {
          const t = k / 16;
          const u = 1 - t;
          pts.push({
            x: u * u * u * cur.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * end.x,
            y: u * u * u * cur.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * end.y,
          });
        }
        ctrl = c2;
        cur = end;
      } else if (command === "Q" || command === "T") {
        const smooth = command === "T";
        const c1: Pt = smooth
          ? ctrl && (last === "Q" || last === "T")
            ? { x: 2 * cur.x - ctrl.x, y: 2 * cur.y - ctrl.y }
            : cur
          : at(g(0), g(1));
        const end = smooth ? at(g(0), g(1)) : at(g(2), g(3));
        for (let k = 1; k <= 16; k++) {
          const t = k / 16;
          const u = 1 - t;
          pts.push({
            x: u * u * cur.x + 2 * u * t * c1.x + t * t * end.x,
            y: u * u * cur.y + 2 * u * t * c1.y + t * t * end.y,
          });
        }
        ctrl = c1;
        cur = end;
      } else {
        const end = at(g(5), g(6));
        pts.push(...arcPoints(cur, g(0), g(1), g(2), g(3), g(4), end));
        ctrl = null;
        cur = end;
      }
      last = command;
    }
    skip();
  }
  return begun && !broken ? pts : null;
}

/** Checks one attribute's value; returns what is wrong, or null. */
function badValue(tag: Tag, name: string, value: string): ParsedArt | null {
  if (name === "fill" || name === "stroke") {
    if (isColour(value)) return null;
    if (value.toLowerCase().replace(/\s/g, "").includes("url("))
      return refuse(
        `The ${name} points at something else (url).`,
        "Use a plain colour written #rrggbb, or none. Gradients and patterns aren't allowed.",
      );
    return refuse(
      `"${shown(value)}" isn't a colour the picture can use.`,
      'Write every colour as #rrggbb (for example #ffffff, not "white" or #fff), or none.',
    );
  }
  if (name === "stroke-linecap")
    return ["butt", "round", "square"].includes(value)
      ? null
      : refuse("stroke-linecap must be butt, round or square.", "Use one of those three.");
  if (name === "stroke-linejoin")
    return ["miter", "round", "bevel"].includes(value)
      ? null
      : refuse("stroke-linejoin must be miter, round or bevel.", "Use one of those three.");
  if (name === "transform")
    return isTransform(value)
      ? null
      : refuse(
          "A transform isn't written in a way the site can read.",
          "Use translate, scale, rotate, skewX, skewY or matrix with plain numbers, such as translate(10 20) rotate(12).",
        );
  if (name === "d")
    return pathPoints(value)
      ? null
      : refuse(
          "A path's outline (its d) isn't well-formed.",
          "Start it with M and use only the commands M L H V C S Q T A Z with plain numbers.",
        );
  if (name === "points") {
    const list = numberList(value);
    return list && list.length >= 4 && list.length % 2 === 0
      ? null
      : refuse(
          `The points of a <${tag}> aren't pairs of plain numbers.`,
          'Write them as "x,y x,y x,y" with plain numbers.',
        );
  }
  const n = plainNumber(value);
  if (n === null)
    return refuse(
      `"${shown(value)}" isn't a plain number (in ${name}).`,
      "Use plain numbers without units, such as 120 or 37.5.",
    );
  if ((name === "opacity" || name === "fill-opacity") && (n < 0 || n > 1))
    return refuse(`${name} must be between 0 and 1.`, "Use a number such as 0.8.");
  if (["width", "height", "r", "rx", "ry", "stroke-width"].includes(name) && n < 0)
    return refuse(`${name} can't be less than zero.`, "Use zero or more.");
  return null;
}

/**
 * Reads a picture. Anything outside the allowed shapes and attributes is refused with a plain reason and how to
 * fix it: there are no entities, comments, CDATA, processing instructions or text, so nothing can be hidden in it.
 */
export function parseArt(art: unknown, maxChars: number = ICON_LIMITS.chars): ParsedArt {
  if (typeof art !== "string") return refuse("The picture is missing.", "Send the shapes as text.");
  if (art.length > maxChars)
    return refuse(
      `The picture is ${art.length.toLocaleString("en-GB")} characters long; the most allowed is ${maxChars.toLocaleString("en-GB")}.`,
      "Simplify it: fewer shapes, and whole numbers for the measurements.",
    );
  for (let k = 0; k < art.length; k++) {
    const c = art.charCodeAt(k);
    if (c === 38)
      return refuse("The picture contains an entity (&).", "Remove it: write shapes and plain numbers only.");
    if (!(isSpace(c) || (c >= 32 && c <= 126)))
      return refuse(
        "The picture contains a character that isn't plain text.",
        "Use only plain letters, digits and punctuation.",
      );
  }
  const nodes: ArtNode[] = [];
  const stack: ArtNode[] = [];
  let shapes = 0;
  let count = 0;
  let i = 0;
  const n = art.length;
  const skip = () => {
    while (i < n && isSpace(art.charCodeAt(i))) i++;
  };
  for (;;) {
    skip();
    if (i >= n) break;
    if (art[i] !== "<")
      return refuse(
        "The picture has text outside its shapes.",
        "Remove it: an icon has no letters, words or numbers.",
      );
    if (art.startsWith("<!--", i))
      return refuse("The picture contains a comment.", "Remove it: send the shapes only.");
    if (art.startsWith("<![", i))
      return refuse("The picture contains a CDATA section.", "Remove it: send the shapes only.");
    if (art.startsWith("<!", i))
      return refuse("The picture contains a declaration.", "Remove it: send the shapes only.");
    if (art.startsWith("<?", i))
      return refuse("The picture contains a processing instruction.", "Remove it: send the shapes only.");
    i++;
    const closing = art[i] === "/";
    if (closing) i++;
    let name = "";
    while (i < n && isNameChar(art.charCodeAt(i))) name += art[i++];
    if (!name)
      return refuse(
        "A \"<\" isn't followed by a shape's name.",
        "Write each shape as <rect ... />, with no space after the <.",
      );
    if (closing) {
      skip();
      if (art[i] !== ">") return refuse(`The closing </${shown(name)}> isn't finished.`, "End it with >.");
      i++;
      const open = stack.pop();
      if (!open || open.tag !== name)
        return refuse(
          `A closing </${shown(name)}> doesn't match the shape it closes.`,
          "Close each <g> with </g>, and end each shape with />.",
        );
      continue;
    }
    if (name !== "g" && !SHAPE_TAGS.includes(name as ShapeTag)) return refusedTag(name);
    const tag = name as Tag;
    const parent = stack[stack.length - 1];
    if (parent && parent.tag !== "g")
      return refuse(`A <${parent.tag}> has another shape inside it.`, "Only <g> can hold other shapes.");
    if (stack.length >= 8) return refuse("Groups are nested too deeply.", "Use at most eight levels of <g>.");
    if (++count > 400)
      return refuse("The picture has too many parts.", "Simplify it: use fewer shapes and groups.");
    const node: ArtNode = { tag, attrs: {}, children: [] };
    let selfClosed = false;
    for (;;) {
      const before = i;
      skip();
      if (i >= n) return refuse(`A <${tag}> isn't finished.`, "End each shape with />.");
      if (art[i] === ">") {
        i++;
        break;
      }
      if (art[i] === "/") {
        if (art[i + 1] !== ">") return refuse(`A <${tag}> isn't finished.`, "End each shape with />.");
        i += 2;
        selfClosed = true;
        break;
      }
      if (i === before)
        return refuse(`A <${tag}> has attributes run together.`, "Put a space between attributes.");
      let attr = "";
      while (i < n && isNameChar(art.charCodeAt(i))) attr += art[i++];
      if (!attr)
        return refuse(
          `A <${tag}> has something that isn't an attribute.`,
          'Write attributes as name="value".',
        );
      skip();
      if (art[i] !== "=")
        return refuse(`The attribute "${shown(attr)}" has no value.`, 'Write attributes as name="value".');
      i++;
      skip();
      const quote = art[i];
      if (quote !== '"' && quote !== "'")
        return refuse(
          `The value of "${shown(attr)}" isn't in quotation marks.`,
          'Write attributes as name="value".',
        );
      const end = art.indexOf(quote, i + 1);
      if (end < 0)
        return refuse(`The value of "${shown(attr)}" isn't finished.`, "Close the quotation marks.");
      const value = art.slice(i + 1, end).trim();
      i = end + 1;
      if (!GEOMETRY[tag].includes(attr) && !(LOOK as readonly string[]).includes(attr))
        return refusedAttribute(tag, attr);
      if (Object.hasOwn(node.attrs, attr))
        return refuse(`A <${tag}> has "${attr}" twice.`, "Give each attribute once.");
      if (value.includes("<") || value.includes(">"))
        return refuse(`The value of "${attr}" contains < or >.`, "Use plain numbers and colours only.");
      const bad = badValue(tag, attr, value);
      if (bad) return bad;
      node.attrs[attr] = value.replace(/\s+/g, " ");
    }
    if (tag !== "g") shapes++;
    (parent ? parent.children : nodes).push(node);
    if (!selfClosed) stack.push(node);
  }
  const open = stack[stack.length - 1];
  if (open)
    return refuse(`A <${open.tag}> is never closed.`, `Add </${open.tag}> after it, or end it with />.`);
  return { ok: true, nodes, shapes };
}

/** The picture written out again from what was read, so only allowed shapes and attributes are ever drawn. */
export function serialiseArt(nodes: ArtNode[]): string {
  return nodes
    .map((node) => {
      const attrs = Object.entries(node.attrs)
        .map(([k, v]) => ` ${k}="${v}"`)
        .join("");
      return node.tag === "g" ? `<g${attrs}>${serialiseArt(node.children)}</g>` : `<${node.tag}${attrs}/>`;
    })
    .join("");
}

// ---- Colour helpers ----

export const normalColour = (hex: string) => hex.toLowerCase();

/** Hue (0 to 360), saturation and lightness (0 to 1) of a #rrggbb colour. */
export function hsl(hex: string): { h: number; s: number; l: number } {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255) as [
    number,
    number,
    number,
  ];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s, l };
}

/** The shortest way round the colour wheel between two hues, in degrees (0 to 180). */
export function hueDistance(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

/** Below this saturation a colour is a grey, and its hue means nothing. */
const GREY = 0.1;
const NEARLY_WHITE = 0.9;
const NEARLY_BLACK = 0.1;

/** The background's hue: midway between its two colours; null when both are greys. */
export function backgroundHue(from: string, to: string): number | null {
  const a = hsl(from);
  const b = hsl(to);
  if (a.s < GREY && b.s < GREY) return null;
  if (a.s < GREY) return b.h;
  if (b.s < GREY) return a.h;
  const half = hueDistance(a.h, b.h) / 2;
  const up = (a.h + half) % 360;
  return hueDistance(up, b.h) <= half + 0.001 ? up : (a.h - half + 360) % 360;
}

// ---- What the picture shows: its shapes, colours and outline ----

type Box = { x0: number; y0: number; x1: number; y1: number };
type Shape = {
  tag: ShapeTag;
  fill: string;
  stroke: string;
  strokeWidth: number;
  opacity: number;
  transformed: boolean;
  /** Where the shape sits, by its own coordinates (before any transform), with half its stroke added. */
  box: Box | null;
};

const num = (a: Record<string, string>, k: string, fallback = 0) => {
  const v = a[k];
  return v === undefined ? fallback : Number(v);
};

function shapeBox(tag: ShapeTag, a: Record<string, string>): Box | null {
  const around = (pts: Pt[]): Box | null => {
    if (pts.length === 0) return null;
    const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (const p of pts) {
      if (p.x < box.x0) box.x0 = p.x;
      if (p.y < box.y0) box.y0 = p.y;
      if (p.x > box.x1) box.x1 = p.x;
      if (p.y > box.y1) box.y1 = p.y;
    }
    return box;
  };
  if (tag === "rect") {
    const x = num(a, "x");
    const y = num(a, "y");
    return { x0: x, y0: y, x1: x + num(a, "width"), y1: y + num(a, "height") };
  }
  if (tag === "circle") {
    const r = num(a, "r");
    return { x0: num(a, "cx") - r, y0: num(a, "cy") - r, x1: num(a, "cx") + r, y1: num(a, "cy") + r };
  }
  if (tag === "ellipse")
    return {
      x0: num(a, "cx") - num(a, "rx"),
      y0: num(a, "cy") - num(a, "ry"),
      x1: num(a, "cx") + num(a, "rx"),
      y1: num(a, "cy") + num(a, "ry"),
    };
  if (tag === "line")
    return around([
      { x: num(a, "x1"), y: num(a, "y1") },
      { x: num(a, "x2"), y: num(a, "y2") },
    ]);
  if (tag === "polygon" || tag === "polyline") {
    const list = numberList(a.points ?? "") ?? [];
    const pts: Pt[] = [];
    for (let k = 0; k + 1 < list.length; k += 2) pts.push({ x: list[k] as number, y: list[k + 1] as number });
    return around(pts);
  }
  return around(pathPoints(a.d ?? "") ?? []);
}

/**
 * How much a transform made only of moves and even scaling enlarges what is inside it (an uploaded SVG is fitted to
 * the tile this way, decision 0078), so its lines are judged at the width they are drawn. Anything else counts as 1.
 */
function evenScale(transform: string | undefined): number {
  if (!transform) return 1;
  let factor = 1;
  const re = /([A-Za-z]+)\s*\(([^)]*)\)/g;
  for (let m = re.exec(transform); m; m = re.exec(transform)) {
    const args = numberList(m[2] ?? "") ?? [];
    if (m[1] === "translate") continue;
    if (m[1] === "scale" && args.length === 1 && (args[0] ?? 0) > 0) factor *= args[0] as number;
    else return 1;
  }
  return factor;
}

function shapesOf(nodes: ArtNode[]): Shape[] {
  const out: Shape[] = [];
  type Ctx = {
    fill: string;
    stroke: string;
    strokeWidth: number;
    opacity: number;
    fillOpacity: number;
    transformed: boolean;
    scale: number;
  };
  const walk = (list: ArtNode[], ctx: Ctx) => {
    for (const node of list) {
      const a = node.attrs;
      const here: Ctx = {
        fill: a.fill ? normalColour(a.fill) : ctx.fill,
        stroke: a.stroke ? normalColour(a.stroke) : ctx.stroke,
        strokeWidth: a["stroke-width"] !== undefined ? Number(a["stroke-width"]) : ctx.strokeWidth,
        opacity: ctx.opacity * num(a, "opacity", 1),
        fillOpacity: a["fill-opacity"] !== undefined ? Number(a["fill-opacity"]) : ctx.fillOpacity,
        transformed: ctx.transformed || a.transform !== undefined,
        scale: ctx.scale * evenScale(a.transform),
      };
      if (node.tag === "g") {
        walk(node.children, here);
        continue;
      }
      const stroke = here.stroke !== "none" && here.strokeWidth > 0 ? here.stroke : "none";
      const raw = shapeBox(node.tag, a);
      const half = stroke === "none" ? 0 : here.strokeWidth / 2;
      // A straight line has no inside, so its fill is never painted.
      const fill = node.tag === "line" ? "none" : here.fill;
      out.push({
        tag: node.tag,
        fill,
        stroke,
        strokeWidth: Math.round(here.strokeWidth * here.scale * 100) / 100,
        opacity: here.opacity * (fill === "none" ? 1 : here.fillOpacity),
        transformed: here.transformed,
        box: raw && { x0: raw.x0 - half, y0: raw.y0 - half, x1: raw.x1 + half, y1: raw.y1 + half },
      });
    }
  };
  walk(nodes, {
    fill: "#000000",
    stroke: "none",
    strokeWidth: 1,
    opacity: 1,
    fillOpacity: 1,
    transformed: false,
    scale: 1,
  });
  return out;
}

const visible = (s: Shape) => s.fill !== "none" || s.stroke !== "none";
const paint = (s: Shape) => (s.fill !== "none" ? s.fill : s.stroke);
/**
 * Roughly how much of the canvas a shape covers, from its outline: the whole box for a filled shape, the line's
 * own width along the box's sides for one that is only a line. Null when it cannot be told (a shape with a
 * transform, or one whose coordinates give no outline).
 */
function area(s: Shape): number | null {
  if (!s.box || s.transformed) return null;
  const w = Math.max(0, s.box.x1 - s.box.x0);
  const h = Math.max(0, s.box.y1 - s.box.y0);
  if (s.fill !== "none") return w * h;
  const along = s.tag === "line" || s.tag === "polyline" ? Math.hypot(w, h) : 2 * (w + h);
  return Math.min(w * h, along * s.strokeWidth);
}

/**
 * The picture's main colour: the one covering the largest estimated area of the art (the number of shapes
 * decides a tie). When no shape's area can be estimated, the colour most shapes are painted in.
 */
function mainColourOf(shapes: Shape[]): string | null {
  const tally = new Map<string, { count: number; area: number; first: number }>();
  let known = false;
  shapes.filter(visible).forEach((s, i) => {
    const t = tally.get(paint(s)) ?? { count: 0, area: 0, first: i };
    const a = area(s);
    if (a !== null && a > 0) known = true;
    t.count += 1;
    t.area += a ?? 0;
    tally.set(paint(s), t);
  });
  const ranked = [...tally].sort(([, a], [, b]) =>
    known
      ? b.area - a.area || b.count - a.count || a.first - b.first
      : b.count - a.count || a.first - b.first,
  );
  return ranked[0]?.[0] ?? null;
}

function coloursOf(shapes: Shape[]): string[] {
  const set = new Set<string>();
  for (const s of shapes) {
    if (s.fill !== "none") set.add(s.fill);
    if (s.stroke !== "none") set.add(s.stroke);
  }
  return [...set];
}

/** The subject's outline, estimated from the shapes that have no transform; null when there are none. */
function outlineOf(shapes: Shape[]): Box | null {
  const boxes = shapes.filter((s) => visible(s) && !s.transformed && s.box).map((s) => s.box as Box);
  if (boxes.length === 0) return null;
  return boxes.reduce((all, b) => ({
    x0: Math.min(all.x0, b.x0),
    y0: Math.min(all.y0, b.y0),
    x1: Math.max(all.x1, b.x1),
    y1: Math.max(all.y1, b.y1),
  }));
}

const isHex = (v: unknown): v is string => typeof v === "string" && v !== "none" && isColour(v);
const round = (n: number) => Math.round(n * 10) / 10;
const pct = (n: number) => Math.round(n * 100);

/** What the site compares between courses' icons: the picture (as a short fingerprint), the hue and the main colour. */
export type IconFacts = { picture: string; hue: number | null; main: string | null };

export function iconFacts(icon: CourseIconData): IconFacts {
  const parsed = parseArt(icon.art);
  const shapes = parsed.ok ? shapesOf(parsed.nodes) : [];
  const written = parsed.ok ? serialiseArt(parsed.nodes) : "";
  return {
    picture: written ? `${written.length}-${hash(written).toString(36)}` : "",
    hue: isHex(icon.from) && isHex(icon.to) ? backgroundHue(icon.from, icon.to) : null,
    main: mainColourOf(shapes),
  };
}

/**
 * Checks an icon against the rules (docs/features/learner-design.md, section 2, rules 1 to 8). A problem stops it
 * being saved; advice is shown but does not. Every finding says how to fix it.
 */
export function checkIcon(icon: unknown): ArtFinding[] {
  const out: ArtFinding[] = [];
  const problem = (text: string, fix: string) => out.push({ level: "problem", text, fix });
  const advice = (text: string, fix: string) => out.push({ level: "advice", text, fix });
  const it = (icon ?? {}) as Partial<CourseIconData>;
  const colours = isHex(it.from) && isHex(it.to);
  if (!colours)
    problem(
      "The icon needs two background colours, each written #rrggbb.",
      'Give "from" (the top) and "to" (the bottom), such as #2f86ff and #0a5ad8.',
    );
  // A picture the designer uploaded (decision 0078): a square PNG the upload checked, drawn on the colours.
  if (it.imageKey !== undefined) {
    if (typeof it.imageKey !== "string" || !ICON_IMAGE_KEY.test(it.imageKey))
      problem("The uploaded picture isn't one of the course's files.", "Upload the picture again.");
    if (it.art)
      problem(
        "The icon has both an uploaded picture and shapes.",
        "Choose one: upload a picture, or pick or draw one.",
      );
    return out;
  }
  const parsed = parseArt(it.art);
  if (!parsed.ok) {
    problem(parsed.text, parsed.fix);
    return out;
  }
  const shapes = shapesOf(parsed.nodes);
  const seen = shapes.filter(visible);

  // 1. One subject, drawn with few shapes.
  if (seen.length === 0)
    problem("The picture is empty.", "Draw one symbol tied to the course's topic, in white.");
  else if (shapes.length > ICON_LIMITS.shapesProblem)
    problem(
      `The picture has ${shapes.length} shapes; the most allowed is ${ICON_LIMITS.shapesProblem}.`,
      "Show one symbol with fewer shapes: join small details together or leave them out.",
    );
  else if (shapes.length > ICON_LIMITS.shapesAdvice)
    advice(
      `The picture has ${shapes.length} shapes; ${ICON_LIMITS.shapesAdvice} or fewer reads best at small sizes.`,
      "Join small details together or leave them out.",
    );

  // 3. The subject sits whole in the middle.
  const outline = outlineOf(shapes);
  if (outline) {
    const edge = ICON_CANVAS * ICON_LIMITS.edge;
    const w = (outline.x1 - outline.x0) / ICON_CANVAS;
    const h = (outline.y1 - outline.y0) / ICON_CANVAS;
    // 8. No border, gloss or background of its own.
    const whole = seen.some(
      (s) =>
        !s.transformed &&
        s.box &&
        s.box.x1 - s.box.x0 >= ICON_CANVAS * 0.9 &&
        s.box.y1 - s.box.y0 >= ICON_CANVAS * 0.9,
    );
    if (whole)
      problem(
        "A shape covers the whole icon, like a background, a border or a gloss.",
        "Remove it: the site draws the background, the rounded corners and their fine edge itself.",
      );
    else if (
      outline.x0 < edge ||
      outline.y0 < edge ||
      outline.x1 > ICON_CANVAS - edge ||
      outline.y1 > ICON_CANVAS - edge
    )
      advice(
        "The subject reaches too close to the edge of the icon.",
        `Keep every shape between ${edge} and ${ICON_CANVAS - edge} across and down, so the whole object sits in the middle.`,
      );
    if (!whole && Math.max(w, h) < ICON_LIMITS.longSide)
      advice(
        `The subject is small: it covers ${pct(w)}% of the icon's width and ${pct(h)}% of its height.`,
        `Enlarge it until its longer side covers at least ${pct(ICON_LIMITS.longSide)}% of the icon, keeping it inside the middle (about 106 to 406 across and down).`,
      );
  }

  // 4. Solid shapes, or lines of one even weight.
  const widths = seen.filter((s) => s.stroke !== "none").map((s) => s.strokeWidth);
  const thinnest = Math.min(Infinity, ...widths);
  const widest = Math.max(0, ...widths);
  const guide = `Draw every line ${ICON_LIMITS.strokeFrom} to ${ICON_LIMITS.strokeTo} units wide, with round ends and joins`;
  if (thinnest < ICON_LIMITS.strokeProblem)
    problem(
      `A line is ${round(thinnest)} units wide; under ${ICON_LIMITS.strokeProblem} it disappears at small sizes.`,
      `${guide}, or draw that part as a solid shape.`,
    );
  else if (thinnest < ICON_LIMITS.strokeAdvice)
    advice(
      `A line is ${round(thinnest)} units wide; under ${ICON_LIMITS.strokeAdvice} it is faint at small sizes.`,
      `${guide}.`,
    );
  if (widest > ICON_LIMITS.strokeHeavy)
    advice(
      `A line is ${round(widest)} units wide; over ${ICON_LIMITS.strokeHeavy} it looks heavy beside the site's other icons.`,
      `${guide}.`,
    );

  // 5. One colour: white.
  const used = coloursOf(seen);
  const others = used.filter((c) => c !== ICON_LIMITS.colour);
  if (used.length > ICON_LIMITS.coloursProblem)
    problem(
      `The picture uses ${used.length} colours; it should be white only, and the most allowed is ${ICON_LIMITS.coloursProblem}.`,
      `Draw the whole symbol in white (${ICON_LIMITS.colour}), with no second colours or accents.`,
    );
  else if (others.length > 0)
    advice(
      `The picture uses a colour other than white (${others.join(", ")}).`,
      `Draw the whole symbol in white (${ICON_LIMITS.colour}), with no second colours or accents.`,
    );

  // 6. The main colour stands out from the background.
  const main = mainColourOf(shapes);
  if (main && colours) {
    const worst = [it.from as string, it.to as string]
      .map((bg) => ({ bg, ratio: contrastRatio(main, bg) }))
      .sort((a, b) => a.ratio - b.ratio)[0];
    if (worst && worst.ratio < ICON_LIMITS.contrast)
      problem(
        `The picture's main colour (${main}, the one covering most of it) is too close to the background colour ${normalColour(worst.bg)}: ${worst.ratio.toFixed(1)} to 1, and at least ${ICON_LIMITS.contrast} to 1 is needed.`,
        "Draw the symbol in white (#ffffff) on a rich colour, or choose a darker background.",
      );
  }

  // 7. One colour family for the background, neither nearly white nor nearly black.
  if (colours) {
    const pair = [it.from as string, it.to as string];
    for (const bg of new Set(pair)) {
      const { l } = hsl(bg);
      if (l > NEARLY_WHITE)
        problem(
          `The background colour ${normalColour(bg)} is nearly white, so the icon would disappear on a light screen.`,
          "Choose a rich colour that is neither very pale nor very dark.",
        );
      else if (l < NEARLY_BLACK)
        problem(
          `The background colour ${normalColour(bg)} is nearly black, so the icon would disappear on a dark screen.`,
          "Choose a rich colour that is neither very pale nor very dark.",
        );
    }
    const [a, b] = pair.map(hsl) as [ReturnType<typeof hsl>, ReturnType<typeof hsl>];
    const apart = a.s < GREY || b.s < GREY ? 0 : hueDistance(a.h, b.h);
    if (apart > ICON_LIMITS.familyDegrees)
      advice(
        `The two background colours are from different colour families (their hues are ${Math.round(apart)} degrees apart).`,
        `Use a lighter and a darker shade of one colour (hues within ${ICON_LIMITS.familyDegrees} degrees), such as #2f86ff and #0a5ad8.`,
      );
  }

  // 8. No shadow, glow or gloss in the picture.
  if (seen.some((s) => s.opacity < 0.5))
    advice(
      "A shape is mostly see-through, which looks like a shadow, a glow or a gloss.",
      "Use solid white (opacity 0.5 or more) and leave out shadows and glows: the site adds its own faint shadow.",
    );
  return out;
}

/**
 * Rule 9: an icon should be different from the site's other courses' icons. Advice only. `others` are the other
 * courses, each with the facts of the icon it shows (its own, or its automatic one): see `otherIcon`.
 */
export type OtherIcon = { title: string } & IconFacts;
export const otherIcon = (title: string, icon: CourseIconData): OtherIcon => ({ title, ...iconFacts(icon) });

export function checkIconAgainstOthers(icon: CourseIconData, others: readonly OtherIcon[]): ArtFinding[] {
  const mine = iconFacts(icon);
  if (!mine.picture) return [];
  const same: string[] = [];
  const alike: string[] = [];
  for (const other of others) {
    const theirs = other;
    if (!theirs.picture) continue;
    if (theirs.picture === mine.picture) same.push(other.title);
    else if (
      mine.main &&
      mine.main === theirs.main &&
      (mine.hue === null || theirs.hue === null
        ? mine.hue === theirs.hue
        : hueDistance(mine.hue, theirs.hue) <= ICON_LIMITS.alikeDegrees)
    )
      alike.push(other.title);
  }
  const names = (list: string[]) =>
    `${list
      .slice(0, 3)
      .map((t) => `"${t}"`)
      .join(", ")}${list.length > 3 ? ` and ${list.length - 3} more` : ""}`;
  const out: ArtFinding[] = [];
  if (same.length)
    out.push({
      level: "advice",
      text: `Another course has the same picture: ${names(same)}.`,
      fix: "Choose a different picture, so people can tell the courses apart at a glance.",
    });
  if (alike.length)
    out.push({
      level: "advice",
      text: `The background is close in colour to another course's icon, with the same main colour: ${names(alike)}.`,
      fix: `Choose a clearly different background colour (hues more than ${ICON_LIMITS.alikeDegrees} degrees apart).`,
    });
  return out;
}

/**
 * Checks a cover (section 3): the same allowed shapes as an icon, up to 80 of them, in up to 40,000 characters,
 * and advice when it uses more than three colours as well as white.
 */
export function checkCover(cover: unknown): ArtFinding[] {
  const out: ArtFinding[] = [];
  const parsed = parseArt((cover as Partial<CourseCoverData> | null)?.art, COVER_LIMITS.chars);
  if (!parsed.ok)
    return [{ level: "problem", text: parsed.text.replace("picture", "cover"), fix: parsed.fix }];
  const shapes = shapesOf(parsed.nodes);
  if (shapes.filter(visible).length === 0)
    out.push({
      level: "problem",
      text: "The cover is empty.",
      fix: "Draw the course's symbol with simple geometry, or leave the cover out: the site makes one from the icon.",
    });
  if (shapes.length > COVER_LIMITS.shapes)
    out.push({
      level: "problem",
      text: `The cover has ${shapes.length} shapes; the most allowed is ${COVER_LIMITS.shapes}.`,
      fix: "Simplify it: the course's symbol and a few plain shapes are enough.",
    });
  const used = coloursOf(shapes.filter(visible)).filter((c) => c !== ICON_LIMITS.colour);
  if (used.length > COVER_LIMITS.colours)
    out.push({
      level: "advice",
      text: `The cover uses ${used.length} colours as well as white; ${COVER_LIMITS.colours} or fewer keeps it calm.`,
      fix: "Keep to white and shades of the icon's own colour.",
    });
  return out;
}

export const hasProblems = (findings: readonly ArtFinding[]) => findings.some((f) => f.level === "problem");

/** Findings as one line each, for a message. */
export const findingsText = (findings: readonly ArtFinding[]) =>
  findings.map((f) => `${f.text} ${f.fix}`).join(" ");

// ---- The built-in set and the automatic icon ----

export { ICON_BACKGROUNDS, ICON_PICTURES, type IconBackground, type IconPicture };

/**
 * How many backgrounds the automatic icon's colour is chosen from. Backgrounds added to the set later go at the end
 * and this number stays, so a course's automatic colour never changes.
 */
export const DEFAULT_SPREAD = { backgrounds: 11 } as const;

/**
 * The automatic icon's picture: the open book, for learning in general. Every other picture in the set stands for
 * one topic (a box for manual handling, a spoon and fork for food hygiene, a warning triangle for slips and
 * trips), and the automatic icon cannot know a course's topic, so a topic picture chosen for it would often be
 * wrong. The author chooses a picture that fits in Look.
 */
export const AUTOMATIC_PICTURE = "book";

function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  // A final mix, so ids that differ only slightly still spread evenly.
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

export function builtInIcon(pictureId: string, backgroundId: string): CourseIconData | null {
  const picture = ICON_PICTURES.find((p) => p.id === pictureId);
  const background = ICON_BACKGROUNDS.find((b) => b.id === backgroundId);
  return picture && background ? { from: background.from, to: background.to, art: picture.art } : null;
}

/** Backgrounds an organisation's main colour gives to courses with no colour of their own (`courseFamily`). */
export type IconFamily = readonly { from: string; to: string }[];

/**
 * The icon a course has until someone chooses one: the open book (`AUTOMATIC_PICTURE`) on a background chosen by the
 * course's id, so it never changes and neighbouring courses differ in colour. When the organisation has its own
 * main colour, the background comes from that colour and its two neighbours (`family`, from `courseFamily` in
 * app/config/accent.ts) instead of the built-in backgrounds.
 */
export function defaultIcon(courseId: string, family?: IconFamily | null): CourseIconData {
  const picture = ICON_PICTURES.find((p) => p.id === AUTOMATIC_PICTURE) as (typeof ICON_PICTURES)[number];
  const background = family?.length
    ? (family[hash(`${courseId}/background`) % family.length] as IconFamily[number])
    : (ICON_BACKGROUNDS[
        hash(`${courseId}/background`) % DEFAULT_SPREAD.backgrounds
      ] as (typeof ICON_BACKGROUNDS)[number]);
  return { from: background.from, to: background.to, art: picture.art };
}

/** The icon a course shows: its own, or its automatic one (in the organisation's colours when it has them). */
export const iconFor = (
  icon: CourseIconData | null | undefined,
  courseId: string,
  family?: IconFamily | null,
): CourseIconData => icon ?? defaultIcon(courseId, family);

let canonicalSet: Map<string, IconPicture> | null = null;
const canonical = (art: string) => {
  const parsed = parseArt(art);
  return parsed.ok ? serialiseArt(parsed.nodes) : null;
};

/** Which built-in picture an icon uses, if any (an icon drawn for the course uses none). */
export function pictureOf(icon: CourseIconData): IconPicture | null {
  const exact = ICON_PICTURES.find((p) => p.art === icon.art);
  if (exact) return exact;
  canonicalSet ??= new Map(ICON_PICTURES.map((p) => [canonical(p.art) ?? p.art, p]));
  const mine = canonical(icon.art);
  return mine ? (canonicalSet.get(mine) ?? null) : null;
}
export const backgroundOf = (icon: CourseIconData) =>
  ICON_BACKGROUNDS.find(
    (b) => normalColour(b.from) === normalColour(icon.from) && normalColour(b.to) === normalColour(icon.to),
  ) ?? null;

// ---- Drawing ----

/** The corner rounding of an icon: 22.5% of its width. */
export const ICON_ROUNDING = 0.225;
const colourOr = (v: unknown, fallback: string) => (isHex(v) ? normalColour(v) : fallback);
const FALLBACK_COLOURS = { from: "#2f86ff", to: "#0a5ad8" } as const;

/** A stored picture read and made safe to draw; a picture that can't be read gives nothing. */
function safeNodes(art: string, maxChars: number): ArtNode[] {
  const parsed = parseArt(art, maxChars);
  return parsed.ok ? parsed.nodes : [];
}

/** A stored picture written out again from what was read; a picture that can't be read is left out. */
const safeArt = (art: string, maxChars: number) => serialiseArt(safeNodes(art, maxChars));

const FALLBACK_ART = (ICON_PICTURES[ICON_PICTURES.length - 1] as (typeof ICON_PICTURES)[number]).art;

/** The picture with every line made thinner by a share, for drawing it large on a cover. */
function thinned(nodes: ArtNode[], share: number): ArtNode[] {
  return nodes.map((node) => {
    const width = node.attrs["stroke-width"];
    return {
      ...node,
      attrs:
        width === undefined
          ? node.attrs
          : { ...node.attrs, "stroke-width": String(Math.round(Number(width) * share * 10) / 10) },
      children: thinned(node.children, share),
    };
  });
}

/**
 * The finished icon as a complete SVG: the background (the two colours, top to bottom), a soft light from the top
 * left, the picture with one faint shadow, and a fine highlight round the inside edge, all inside the rounded
 * corners. Only ever used as an image.
 */
export function iconSvg(icon: CourseIconData): string {
  const from = colourOr(icon.from, FALLBACK_COLOURS.from);
  const to = colourOr(icon.to, FALLBACK_COLOURS.to);
  // An uploaded picture is drawn over the background by the page itself (CourseIcon), never inside this image.
  const art = icon.imageKey
    ? ""
    : safeArt(icon.art, ICON_LIMITS.chars) || safeArt(FALLBACK_ART, ICON_LIMITS.chars);
  const s = ICON_CANVAS;
  const r = s * ICON_ROUNDING;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s} ${s}" width="${s}" height="${s}">` +
    `<defs><linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient>` +
    '<radialGradient id="l" cx="25%" cy="0%" r="85%"><stop offset="0" stop-color="#ffffff" stop-opacity="0.26"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient>' +
    `<clipPath id="c"><rect width="${s}" height="${s}" rx="${r}"/></clipPath>` +
    `<filter id="s" filterUnits="userSpaceOnUse" x="0" y="0" width="${s}" height="${s}"><feDropShadow dx="0" dy="4" stdDeviation="5.5" flood-color="#000000" flood-opacity="0.2"/></filter></defs>` +
    `<g clip-path="url(#c)"><rect width="${s}" height="${s}" fill="url(#b)"/><rect width="${s}" height="${s}" fill="url(#l)"/>` +
    `<g filter="url(#s)">${art}</g>` +
    `<rect x="1.5" y="1.5" width="${s - 3}" height="${s - 3}" rx="${r - 1.5}" fill="none" stroke="#ffffff" stroke-opacity="0.22" stroke-width="3"/></g></svg>`
  );
}

/**
 * Where the automatic cover puts the course's symbol on the 390 by 470 canvas: right of centre and above the
 * middle, so a title can sit bottom left and a strip along the bottom. `scale` is the size of the picture against
 * the icon's 512 canvas, and `line` the share of their width its lines keep.
 */
export const COVER_SYMBOL = { cx: 262, cy: 178, scale: 0.72, line: 0.675 } as const;
/**
 * The automatic cover is also made in a wide shape, for the top of the course home: there the tall cover would be
 * cropped to a band through the middle of its symbol. The symbol sits whole on the right, below the category in
 * the top corner and clear of the course's icon, which overlaps the bottom left.
 */
export const BANNER_CANVAS = { width: 780, height: 320 };
export const BANNER_SYMBOL = { cx: 600, cy: 190, scale: 0.6, line: 0.675 } as const;
export type CoverShape = "card" | "banner";
/** The faint rings round the symbol: each a radius and how strongly it shows. */
const COVER_RINGS: readonly (readonly [number, number])[] = [
  [78, 0.16],
  [124, 0.12],
  [170, 0.09],
  [216, 0.065],
  [262, 0.045],
  [308, 0.03],
];

/**
 * The cover as a complete SVG, on a 390 by 470 canvas unless it is the automatic cover in its wide shape (780 by
 * 320): the icon's two colours as a soft diagonal field with a light
 * corner (top left) and a darker far corner (bottom right). A course's own cover is drawn over that. Without one,
 * the cover is made from the icon: faint rings, and the icon's picture drawn larger in thinner lines.
 */
export function coverSvg(
  cover: CourseCoverData | null | undefined,
  icon: CourseIconData,
  /** "banner" makes the automatic cover wide; a course's own cover has one shape and is cropped to fit. */
  shape: CoverShape = "card",
): string {
  const from = colourOr(icon.from, FALLBACK_COLOURS.from);
  const to = colourOr(icon.to, FALLBACK_COLOURS.to);
  const own = cover ? safeArt(cover.art, COVER_LIMITS.chars) : "";
  const wide = shape === "banner" && !own;
  const { width: w, height: h } = wide ? BANNER_CANVAS : COVER_CANVAS;
  const { cx, cy, scale, line } = wide ? BANNER_SYMBOL : COVER_SYMBOL;
  const made = () => {
    const nodes = safeNodes(icon.art, ICON_LIMITS.chars);
    // An uploaded picture is not drawn into the cover: the cover is the icon's colours and rings.
    const picture = icon.imageKey
      ? ""
      : serialiseArt(thinned(nodes.length ? nodes : safeNodes(FALLBACK_ART, ICON_LIMITS.chars), line));
    const move = (centre: number) => Math.round((centre - (ICON_CANVAS / 2) * scale) * 100) / 100;
    return (
      `<rect width="${w}" height="${h}" fill="url(#g)"/>` +
      COVER_RINGS.map(
        ([r, o]) =>
          `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#ffffff" stroke-opacity="${o}" stroke-width="1.2"/>`,
      ).join("") +
      `<g transform="translate(${move(cx)} ${move(cy)}) scale(${scale})" filter="url(#s)" opacity="0.96">${picture}</g>`
    );
  };
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid slice">` +
    `<defs><linearGradient id="b" x1="0" y1="0" x2="0.55" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient>` +
    '<radialGradient id="l" cx="12%" cy="4%" r="70%"><stop offset="0" stop-color="#ffffff" stop-opacity="0.34"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient>' +
    '<radialGradient id="d" cx="100%" cy="100%" r="80%"><stop offset="0" stop-color="#000000" stop-opacity="0.34"/><stop offset="1" stop-color="#000000" stop-opacity="0"/></radialGradient>' +
    `<radialGradient id="g" cx="${Math.round((cx / w) * 100)}%" cy="${Math.round((cy / h) * 100)}%" r="34%"><stop offset="0" stop-color="#ffffff" stop-opacity="0.2"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient>` +
    `<clipPath id="c"><rect width="${w}" height="${h}"/></clipPath>` +
    `<filter id="s" filterUnits="userSpaceOnUse" x="0" y="0" width="${ICON_CANVAS}" height="${ICON_CANVAS}"><feDropShadow dx="0" dy="7.5" stdDeviation="11" flood-color="#000000" flood-opacity="0.22"/></filter></defs>` +
    `<g clip-path="url(#c)"><rect width="${w}" height="${h}" fill="url(#b)"/><rect width="${w}" height="${h}" fill="url(#l)"/><rect width="${w}" height="${h}" fill="url(#d)"/>${own || made()}</g></svg>`
  );
}

const cache = new Map<string, string>();
function remembered(key: string, make: () => string): string {
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  if (cache.size > 400) cache.clear();
  const value = make();
  cache.set(key, value);
  return value;
}
const asAddress = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** The finished icon as an image address, for an `<img>`. */
export const iconDataUri = (icon: CourseIconData): string =>
  remembered(`i|${icon.from}|${icon.to}|${icon.imageKey ? "picture" : icon.art}`, () =>
    asAddress(iconSvg(icon)),
  );

/** The cover as an image address, for an `<img>`. */
export const coverDataUri = (
  cover: CourseCoverData | null | undefined,
  icon: CourseIconData,
  shape: CoverShape = "card",
): string =>
  remembered(
    `c|${icon.from}|${icon.to}|${cover ? cover.art : `auto|${shape}|${icon.imageKey ? "picture" : icon.art}`}`,
    () => asAddress(coverSvg(cover, icon, shape)),
  );

// ---- The ring and badges ----

/** The ring's path on a 600 by 600 canvas: a rounded square drawn clockwise from the top centre. */
export const RING_PATH =
  "M300,18 H432 a150,150 0 0 1 150,150 V432 a150,150 0 0 1 -150,150 H168 a150,150 0 0 1 -150,-150 V168 a150,150 0 0 1 150,-150 Z";
/** The ring is the same colour on every course. */
export const RING_COLOURS = {
  from: "#4c97ff",
  to: "#0a66e8",
  track: "#dce1ea",
  trackDark: "#2a3147",
} as const;
/** The ring's line is this wide on its 600 by 600 canvas. */
export const RING_WIDTH = 20;
/** With a ring, the icon takes this share of the whole width. */
export const RING_INSET = 500 / 600;

export type IconBadge = "done" | "overdue" | { dueInDays: number };

/** A whole number from 0 to 100, whatever is passed. */
export const ringPercent = (percent: number) =>
  Number.isFinite(percent) ? Math.max(0, Math.min(100, Math.round(percent))) : 0;

/** What a badge shows (a tick, "!" or the days left) and says to a screen reader. */
export function badgeWords(badge: IconBadge): {
  kind: "done" | "overdue" | "due";
  mark: string;
  text: string;
} {
  if (badge === "done") return { kind: "done", mark: "✓", text: "Finished" };
  if (badge === "overdue") return { kind: "overdue", mark: "!", text: "Overdue" };
  const days = Math.max(0, Math.round(badge.dueInDays));
  return {
    kind: "due",
    mark: `${days}d`,
    text: days === 0 ? "Due today" : days === 1 ? "Due tomorrow" : `Due in ${days} days`,
  };
}

/** The ring and badge in words, for people who cannot see them. */
export function iconStatusText(percent: number | undefined, badge: IconBadge | undefined): string {
  const parts: string[] = [];
  const shownBadge = badge ?? (percent !== undefined && ringPercent(percent) >= 100 ? "done" : undefined);
  if (percent !== undefined && shownBadge !== "done") {
    const p = ringPercent(percent);
    parts.push(p === 0 ? "Not started" : `${p}% done`);
  }
  if (shownBadge) parts.push(badgeWords(shownBadge).text);
  return parts.join(". ");
}
