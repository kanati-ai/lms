import { contrastRatio } from "./contrast";
import { isStandardColour } from "./standard-colour";

/**
 * The accent worked out from an organisation's own main colour (docs/features/next-gen-look.md, "The colours", and
 * docs/features/branding.md). One colour cannot serve every job: a button's fill takes it as it is (its text colour
 * is checked against it in Site and branding), but icons, marks and accent-coloured words also sit on the page's own
 * grounds, light and dark, and must be readable there. So each theme gets its own shade for marks (at least 3 to 1)
 * and for words (at least 4.5 to 1). Courses with no colour of their own take the main colour and two neighbours
 * (`courseFamily`).
 *
 * In the next-gen look the frame is neutral and this colour is the accent only (decision 50), so nothing here
 * tints the menu, the bar or the page.
 */

type Rgb = [number, number, number];

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const parse = (hex: string): Rgb =>
  [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as unknown as Rgb;
const hex = (c: Rgb) =>
  `#${c
    .map((v) =>
      Math.round(clamp(v, 0, 255))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const over = (top: Rgb, alpha: number, under: Rgb) => mix(under, top, alpha);
const rgbList = (c: Rgb) => c.map((v) => Math.round(clamp(v, 0, 255))).join(", ");
const rgba = (c: Rgb, a: number) => `rgba(${rgbList(c)}, ${a})`;
const lin = (v: number) => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const lum = (c: Rgb) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
const ratio = (a: Rgb, b: Rgb) => {
  const [x, y] = [lum(a), lum(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

function fromHsl(h: number, s: number, l: number): Rgb {
  const hue = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] =
    hue < 60
      ? [c, x, 0]
      : hue < 120
        ? [x, c, 0]
        : hue < 180
          ? [0, c, x]
          : hue < 240
            ? [0, x, c]
            : hue < 300
              ? [x, 0, c]
              : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

function toHsl(c: Rgb): [number, number, number] {
  const [r, g, b] = c.map((v) => v / 255) as Rgb;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  const d = mx - mn;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = mx === r ? 60 * (((g - b) / d) % 6) : mx === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
  return [(h + 360) % 360, s, l];
}

/** A near-grey main colour keeps its greyness: its hue means nothing, so it is not made colourful. */
const NEAR_GREY = 0.12;
const saturation = (s: number, least: number, most: number) => (s < NEAR_GREY ? s : clamp(s, least, most));

const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];

/**
 * The grounds accent marks and words sit on: the lightest and darkest of each theme, then the hardest shades of the
 * next-gen look's neutral base (app/app.css): in light the side menu and the row you are on in it, in dark the tile
 * and a chosen row on it.
 */
export const GROUNDS = {
  light: ["#ffffff", "#f5f5f7", "#e6eeff", "#ededf1", "#dfdfe3"],
  dark: ["#131316", "#1e1e22", "#33406d", "#242429", "#37373b"],
} as const;

/** The first shade, moving the colour step by step towards `to`, that passes `ok`. */
function shade(from: Rgb, to: Rgb, ok: (c: Rgb) => boolean): Rgb {
  for (let t = 0; t <= 1.0001; t += 0.02) {
    const c = mix(from, to, t);
    if (ok(c)) return c;
  }
  return to;
}

// ---- Courses with no colour of their own ----

/** One background for course icons and covers: top colour, bottom colour, and a deeper shade for words. */
export type CourseShade = { from: string; to: string; deep: string };
export type CourseFamily = readonly [CourseShade, CourseShade, CourseShade];

/**
 * The main colour and two neighbours, for course icons and covers that have no colour of their own. White pictures
 * on them keep at least 3 to 1 at the top and 3.6 to 1 at the bottom, as the built-in backgrounds do.
 */
export function courseFamily(primary: string): CourseFamily {
  const [h, sat, l] = toHsl(parse(primary.toLowerCase()));
  const s = saturation(sat, 0.35, 0.9);
  return [0, -28, 32].map((off) => {
    const hue = h + off;
    const from = shade(fromHsl(hue, s, clamp(l + 0.12, 0.2, 0.62)), BLACK, (c) => ratio(c, WHITE) >= 3.05);
    const to = shade(fromHsl(hue, s, clamp(l, 0.16, 0.5)), BLACK, (c) => ratio(c, WHITE) >= 3.65);
    const deep = shade(fromHsl(hue, s, clamp(l - 0.1, 0.12, 0.4)), BLACK, (c) => ratio(c, WHITE) >= 6.05);
    return { from: hex(from), to: hex(to), deep: hex(deep) };
  }) as unknown as CourseFamily;
}

// ---- Everything together ----

export type AccentTokens = Record<
  | "--k-accf"
  | "--k-accon"
  | "--k-accsh"
  | "--k-acc-l"
  | "--k-acct-l"
  | "--k-accs-l"
  | "--k-focus-l"
  | "--k-acc-d"
  | "--k-acct-d"
  | "--k-accs-d"
  | "--k-focus-d",
  string
>;

export type BrandTokens = AccentTokens &
  Record<
    "--k-accf-d" | "--k-ring1-l" | "--k-ring2-l" | "--k-ring1-d" | "--k-ring2-d" | "--k-cgo" | "--k-cin",
    string
  >;

/**
 * How the colour reads where the site uses it, as contrast ratios (shown on the Site and branding page). The frame
 * is neutral (decision 50), so only what the colour itself draws is checked: nothing else changes with it.
 */
export type BrandChecks = {
  /** Words on buttons and other filled marks. */
  button: number;
  /** Links and accent-coloured words, the worse of light and dark. */
  links: number;
  /** Icons and marks, the worse of light and dark. */
  icons: number;
};

export type Brand = { tokens: BrandTokens; family: CourseFamily; checks: BrandChecks };

/** Strength of the dark layer behind white words on the carry-on banner (as COVER_SHADE.strip). */
const STRIP = 0.64;

/**
 * Everything the site needs for an organisation's main colour and the text colour chosen for it (both #rrggbb,
 * already checked to contrast with each other by at least 4.5 to 1): the accent's shades for marks and words in
 * each theme, worked out on the neutral base's grounds and on a skin's own grounds when it gives them (`grounds`,
 * app/config/skins.ts), the courses' colours and the carry-on banner's.
 */
export function brandFrame(
  primary: string,
  onPrimary: string,
  options: { grounds?: { light: string[]; dark: string[] } } = {},
): Brand {
  const base = parse(primary.toLowerCase());
  const onC = parse(onPrimary.toLowerCase());
  const passes = (gs: Rgb[], least: number, tint?: { of: Rgb; alpha: number }) => (c: Rgb) =>
    gs.every((g) => ratio(c, tint ? over(tint.of, tint.alpha, g) : g) >= least);

  const groundsLight = [
    ...GROUNDS.light.map(parse),
    ...(options.grounds?.light ?? []).map((c) => parse(c.toLowerCase())),
  ];
  const groundsDark = [
    ...GROUNDS.dark.map(parse),
    ...(options.grounds?.dark ?? []).map((c) => parse(c.toLowerCase())),
  ];
  // Words also sit on the soft accent tint (a pill, the current place), so they are checked on it too.
  const markLight = shade(base, BLACK, passes(groundsLight, 3.05));
  const wordLight = shade(
    markLight,
    BLACK,
    (c) => passes(groundsLight, 4.6)(c) && passes(groundsLight, 4.6, { of: markLight, alpha: 0.12 })(c),
  );
  const markDark = shade(base, WHITE, passes(groundsDark, 3.05));
  const wordDark = shade(
    markDark,
    WHITE,
    (c) => passes(groundsDark, 4.6)(c) && passes(groundsDark, 4.6, { of: markDark, alpha: 0.2 })(c),
  );
  // In dark mode a very dark main colour would vanish on the dark panes, so its fill is lifted until it stands out,
  // as long as its words still pass.
  let fillDark = shade(base, WHITE, (c) => ratio(c, parse("#2a2b32")) >= 1.9 || ratio(c, onC) < 4.6);
  if (ratio(fillDark, onC) < 4.5) fillDark = base;

  const family = courseFamily(primary);
  // The carry-on banner's glass panel: the family's deepest shade, darkened until white words on it pass even
  // where the cover under it is white.
  const ink = shade(parse(family[0].deep), BLACK, (c) => ratio(WHITE, over(c, STRIP, WHITE)) >= 4.6);

  const worst = (word: Rgb, gs: Rgb[]) => Math.min(...gs.map((g) => ratio(word, g)));
  const tokens: BrandTokens = {
    "--k-accf": primary,
    "--k-accon": onPrimary,
    "--k-accsh": rgba(base, 0.34),
    "--k-acc-l": hex(markLight),
    "--k-acct-l": hex(wordLight),
    "--k-accs-l": rgba(markLight, 0.12),
    "--k-focus-l": hex(markLight),
    "--k-acc-d": hex(markDark),
    "--k-acct-d": hex(wordDark),
    "--k-accs-d": rgba(markDark, 0.2),
    "--k-focus-d": hex(wordDark),
    "--k-accf-d": hex(fillDark),
    "--k-ring1-l": hex(mix(markLight, WHITE, 0.25)),
    "--k-ring2-l": hex(markLight),
    "--k-ring1-d": hex(mix(markDark, WHITE, 0.2)),
    "--k-ring2-d": hex(markDark),
    // The Continue button on the carry-on banner is white in both themes, so its words take the light word shade.
    "--k-cgo": hex(wordLight),
    "--k-cin": rgba(ink, STRIP),
  };
  return {
    tokens,
    family,
    checks: {
      button: ratio(base, onC),
      links: Math.min(worst(wordLight, groundsLight), worst(wordDark, groundsDark)),
      icons: Math.min(worst(markLight, groundsLight), worst(markDark, groundsDark)),
    },
  };
}

/** The accent tokens alone, for an organisation's main colour and the text colour chosen for it. */
export function accentTokens(primary: string, onPrimary: string): AccentTokens {
  const t = brandFrame(primary, onPrimary).tokens;
  return {
    "--k-accf": t["--k-accf"],
    "--k-accon": t["--k-accon"],
    "--k-accsh": t["--k-accsh"],
    "--k-acc-l": t["--k-acc-l"],
    "--k-acct-l": t["--k-acct-l"],
    "--k-accs-l": t["--k-accs-l"],
    "--k-focus-l": t["--k-focus-l"],
    "--k-acc-d": t["--k-acc-d"],
    "--k-acct-d": t["--k-acct-d"],
    "--k-accs-d": t["--k-accs-d"],
    "--k-focus-d": t["--k-focus-d"],
  };
}

/**
 * The text colour for buttons on a main colour: white when it gives 4.5 to 1, otherwise near-black when that does;
 * `ok` is false when neither does, and the colour cannot be used.
 */
export function textOn(primary: string): {
  colour: string;
  name: "White" | "Near-black";
  ratio: number;
  ok: boolean;
} {
  const w = contrastRatio(primary, "#ffffff");
  const k = contrastRatio(primary, "#1d1d1f");
  if (w >= 4.5) return { colour: "#ffffff", name: "White", ratio: w, ok: true };
  if (k >= 4.5) return { colour: "#1d1d1f", name: "Near-black", ratio: k, ok: true };
  return w >= k
    ? { colour: "#ffffff", name: "White", ratio: w, ok: false }
    : { colour: "#1d1d1f", name: "Near-black", ratio: k, ok: false };
}

/**
 * The certificate's colours: the band in the main colour (the Kanati blue with the standard colours), and the
 * site's name and the course in the shade of it that reads on white paper (at least 4.5 to 1).
 */
export function certificateColours(site: { primaryColour: string; primaryTextColour: string }) {
  if (isStandardColour(site.primaryColour)) return { band: "#0a66e8", words: "#0a5bd0" };
  return {
    band: site.primaryColour,
    words: brandFrame(site.primaryColour, site.primaryTextColour).tokens["--k-acct-l"],
  };
}
