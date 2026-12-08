import { ICON_CANVAS, ICON_LIMITS, parseArt, serialiseArt } from "./course-icon";
import { PICTURE_COLOUR } from "./course-icon-set";

/**
 * An SVG file uploaded as a course's icon (decision 0078), made into the icon's own picture on the server. Only the
 * allowed shapes and their measurements are taken from it: anything else (scripts, styles, links, images, text,
 * filters, gradients, definitions, metadata) is left behind with everything inside it, and a file that declares
 * entities or a document type is refused outright. Every colour becomes the icon's one picture colour, the picture
 * is fitted to the middle half of the tile, and the result is read again by the icon's own reader
 * (`parseArt`), so what is saved is exactly what that reader allows.
 */

/** The largest SVG file taken as an icon. */
export const ICON_SVG_BYTES = 200 * 1024;
/** The picture is fitted to this share of the tile, centred: about half, as the icon guidelines ask. */
const FIT = 0.5;

const SHAPES = new Set(["path", "rect", "circle", "ellipse", "polygon", "polyline", "line"]);
const GEOMETRY: Record<string, readonly string[]> = {
  g: [],
  path: ["d"],
  rect: ["x", "y", "width", "height", "rx", "ry"],
  circle: ["cx", "cy", "r"],
  ellipse: ["cx", "cy", "rx", "ry"],
  polygon: ["points"],
  polyline: ["points"],
  line: ["x1", "y1", "x2", "y2"],
};
const LOOK = ["stroke-width", "stroke-linecap", "stroke-linejoin", "opacity", "fill-opacity", "transform"];

export type IconFromSvg = { ok: true; art: string } | { ok: false; message: string };

const refuse = (message: string): IconFromSvg => ({ ok: false, message });

/** A measurement without its unit ("12px" is 12); anything that is not a plain number is left as it is. */
const unitless = (v: string) => v.trim().replace(/^(-?\d*\.?\d+)px$/, "$1");
const round = (n: number) => Math.round(n * 1000) / 1000;

/** The attributes of a tag, by name (lower case), from its source. */
function attributesOf(source: string): Map<string, string> {
  const out = new Map<string, string>();
  const re = /([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  for (let m = re.exec(source); m; m = re.exec(source)) {
    const name = (m[1] ?? "").toLowerCase();
    if (!out.has(name)) out.set(name, (m[2] ?? m[3] ?? "").trim());
  }
  return out;
}

/** The colour declarations in a style attribute that matter here: fill, stroke and the stroke's width. */
function fromStyle(style: string | undefined): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of (style ?? "").split(";")) {
    const [k, v] = part.split(":").map((x) => x?.trim() ?? "");
    if (
      k &&
      v &&
      ["fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "opacity"].includes(k)
    )
      out.set(k, v);
  }
  return out;
}

type Paint = { fill: boolean; stroke: boolean };
const painted = (v: string | undefined, inherited: boolean) =>
  v === undefined || v === "" || v === "inherit" ? inherited : v.toLowerCase() !== "none";

/**
 * Reads an uploaded SVG file's text and makes the icon's picture from it, or says plainly why it cannot be used.
 */
export function iconArtFromSvg(text: string): IconFromSvg {
  if (text.length > ICON_SVG_BYTES) return refuse("The SVG file must be 200 KB or smaller.");
  if (/<!DOCTYPE|<!ENTITY/i.test(text))
    return refuse(
      "This SVG file has extra set-up lines at its start that an icon can't use. Save it again as a plain SVG and upload that.",
    );
  // Comments, the XML declaration and processing instructions carry nothing a picture needs.
  const src = text.replace(/<!--[\s\S]*?-->/g, "").replace(/<\?[\s\S]*?\?>/g, "");
  if (/<!\[CDATA\[/i.test(src))
    return refuse(
      "This SVG file has hidden text sections that an icon can't use. Save it again as a plain SVG.",
    );
  const root = /<svg\b([^>]*)>/i.exec(src);
  if (!root) return refuse("That file isn't an SVG picture.");
  const rootAttrs = attributesOf(root[1] ?? "");
  const box = (rootAttrs.get("viewbox") ?? "")
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(Number);
  let [minX, minY, width, height] = box.length === 4 && box.every(Number.isFinite) ? box : [0, 0, NaN, NaN];
  if (!(width && height && width > 0 && height > 0)) {
    width = Number(unitless(rootAttrs.get("width") ?? ""));
    height = Number(unitless(rootAttrs.get("height") ?? ""));
    minX = 0;
    minY = 0;
  }
  if (!(width && height && width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height)))
    return refuse("The SVG file doesn't say how big it is. Give it a viewBox and export it again.");

  // Walk the tags inside the root, keeping the shapes and groups, and leaving behind everything else.
  const body = src.slice(root.index + root[0].length);
  const tag = /<(\/?)([A-Za-z][\w:.-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g;
  const out: string[] = [];
  /** Per open element: whether it is kept (a group written out) and the paint it hands on. */
  const stack: { name: string; kept: boolean; paint: Paint }[] = [];
  let dropping = 0;
  let shapes = 0;
  const paintNow = (): Paint => stack[stack.length - 1]?.paint ?? { fill: true, stroke: false };
  for (let m = tag.exec(body); m; m = tag.exec(body)) {
    const closing = m[1] === "/";
    const name = (m[2] ?? "").toLowerCase();
    const selfClosed = m[4] === "/";
    if (closing) {
      if (name === "svg" && stack.length === 0) break;
      const open = stack.pop();
      if (!open) continue;
      if (!open.kept) dropping = Math.max(0, dropping - 1);
      else if (open.name === "g") out.push("</g>");
      continue;
    }
    const kept = dropping === 0 && (name === "g" || SHAPES.has(name));
    if (!kept) {
      // Everything inside an element that is not a shape or a group is left behind with it.
      if (!selfClosed) {
        stack.push({ name, kept: false, paint: paintNow() });
        dropping++;
      }
      continue;
    }
    const attrs = attributesOf(m[3] ?? "");
    const style = fromStyle(attrs.get("style"));
    const look = (k: string) => style.get(k) ?? attrs.get(k);
    const parent = paintNow();
    const paint = {
      fill: painted(look("fill"), parent.fill),
      stroke: painted(look("stroke"), parent.stroke),
    };
    const keep: string[] = [];
    for (const a of GEOMETRY[name] ?? []) {
      const v = attrs.get(a);
      if (v !== undefined)
        keep.push(`${a}="${a === "d" || a === "points" ? v.replace(/\s+/g, " ") : unitless(v)}"`);
    }
    for (const a of LOOK) {
      const v = look(a);
      if (v !== undefined) keep.push(`${a}="${unitless(v)}"`);
    }
    if (name === "g") {
      out.push(`<g${keep.length ? ` ${keep.join(" ")}` : ""}>`);
      if (!selfClosed) stack.push({ name, kept: true, paint });
      else out.push("</g>");
      continue;
    }
    shapes++;
    // One colour for the whole picture: whatever was painted is painted in the icon's colour.
    keep.push(`fill="${paint.fill ? PICTURE_COLOUR : "none"}"`);
    if (paint.stroke) keep.push(`stroke="${PICTURE_COLOUR}"`);
    out.push(`<${name} ${keep.join(" ")}/>`);
    if (!selfClosed) stack.push({ name, kept: true, paint });
  }
  if (shapes === 0)
    return refuse("The SVG file has no shapes the icon can use (paths, rectangles, circles, lines).");
  // Fitted to the middle half of the tile, keeping its proportions.
  const exact = (ICON_CANVAS * FIT) / Math.max(width, height);
  const scale = round(exact);
  const tx = round((ICON_CANVAS - width * exact) / 2 - minX * exact);
  const ty = round((ICON_CANVAS - height * exact) / 2 - minY * exact);
  const art = `<g transform="translate(${tx} ${ty}) scale(${scale})">${out.join("")}</g>`;
  const parsed = parseArt(art, ICON_LIMITS.chars);
  if (!parsed.ok) return refuse(`The SVG file can't be used as it is. ${parsed.text} ${parsed.fix}`);
  return { ok: true, art: serialiseArt(parsed.nodes) };
}
