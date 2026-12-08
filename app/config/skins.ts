/**
 * Skins (docs/features/skins.md, decision 27): a skin changes how the whole site looks and holds no code. It gives
 * the colours of the page in light and dark, whether the menu and top bar are glass or solid, the corners, the
 * shadows and the fonts. The site's own main colour, logo and wording always stay on top of it.
 *
 * Three skins are built in; an organisation can add its own from a skin description file (app/config/addons.ts).
 * Before a skin can be chosen it is checked for readable words with the site's own colour, in light and dark
 * (`readability`). `siteLook` turns the chosen skin and the site's colour into what app/root.tsx puts on the page:
 * attributes for the panels, corners, shadows and fonts, and tokens for the two sets of colours, which app/app.css
 * reads ("skins").
 */
import { brandFrame, type CourseFamily } from "./accent";
import { type Skin, skinFileSchema } from "./addons";
import { contrastRatio } from "./contrast";
import { isStandardColour } from "./standard-colour";

export type Palette = Skin["light"];

/**
 * What a skin changes. A built-in skin may leave parts out, and those stay exactly as the product draws them; a
 * skin from a file always gives every part.
 */
export type SkinLook = {
  light?: Palette;
  dark?: Palette;
  panels?: Skin["panels"];
  corners?: Skin["corners"];
  shadows?: Skin["shadows"];
  headings?: string;
  text?: string;
};

/** A skin as the Skins page lists it. */
export type SkinEntry = {
  id: string;
  name: string;
  maker: string;
  summary: string;
  builtIn: boolean;
  look: SkinLook;
};

/** A skin an organisation has added: its whole description file, already checked. */
export type CustomSkin = ReturnType<typeof skinFileSchema.parse>;

/** The skin section of the configuration model. */
export type SkinSettings = { chosen: string; custom: CustomSkin[] };

export const STANDARD_SKIN = "kanati/glass";
export const MOST_CUSTOM_SKINS = 10;

export const BUILT_IN_SKINS: readonly SkinEntry[] = [
  {
    id: STANDARD_SKIN,
    name: "Kanati Glass",
    maker: "Kanati",
    summary: "Neutral panes edge to edge, with a see-through top bar. The standard look.",
    builtIn: true,
    // The product exactly as it is drawn with no skin at all.
    look: {},
  },
  {
    id: "kanati/solid",
    name: "Kanati Solid",
    maker: "Kanati",
    summary: "The same layout with solid panels. Calmer, and lighter work for older computers.",
    builtIn: true,
    look: { panels: "solid" },
  },
  {
    id: "kanati/high-contrast",
    name: "High contrast",
    maker: "Kanati",
    summary: "Firm edges, darker words and no shadows, for people who find soft contrast hard to read.",
    builtIn: true,
    look: {
      light: { ground: "#ffffff", card: "#ffffff", ink: "#000000", muted: "#1d1d1f", line: "#000000" },
      dark: { ground: "#000000", card: "#000000", ink: "#ffffff", muted: "#f2f2f2", line: "#ffffff" },
      panels: "solid",
      corners: "soft",
      shadows: "flat",
      headings: "system",
      text: "system",
    },
  },
];

const READY_FONTS = ["system", "serif", "rounded"] as const;
type ReadyFont = (typeof READY_FONTS)[number];
const readyFont = (f: string | undefined): ReadyFont | undefined =>
  READY_FONTS.includes(f as ReadyFont) ? (f as ReadyFont) : undefined;

export function defaultSkin(): SkinSettings {
  return { chosen: STANDARD_SKIN, custom: [] };
}

const entryOf = (c: CustomSkin): SkinEntry => ({
  id: c.id,
  name: c.name,
  maker: c.author.name,
  summary: c.summary,
  builtIn: false,
  look: c.skin,
});

/** Every skin a site can choose: the built-in ones, then its own. */
export function allSkins(settings: SkinSettings): SkinEntry[] {
  return [...BUILT_IN_SKINS, ...settings.custom.map(entryOf)];
}

/** The chosen skin, or the standard one if the chosen one is no longer there. */
export function chosenSkin(settings: SkinSettings): SkinEntry {
  return allSkins(settings).find((s) => s.id === settings.chosen) ?? (BUILT_IN_SKINS[0] as SkinEntry);
}

// ---- Colour sums ----

type Rgb = [number, number, number];
const parse = (hex: string): Rgb =>
  [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as unknown as Rgb;
const hex = (c: Rgb) =>
  `#${c
    .map((v) =>
      Math.round(Math.max(0, Math.min(255, v)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
const mix = (a: string, b: string, t: number) => {
  const [x, y] = [parse(a), parse(b)];
  return hex([0, 1, 2].map((i) => (x[i] as number) + ((y[i] as number) - (x[i] as number)) * t) as Rgb);
};
const rgba = (c: string, a: number) => `rgba(${parse(c).join(", ")}, ${a})`;
const worst = (word: string, grounds: string[]) => Math.min(...grounds.map((g) => contrastRatio(word, g)));
/** The first shade, moving a colour step by step towards another, that reads on every ground. */
function shadeTo(from: string, to: string, grounds: string[], least: number): string {
  for (let t = 0; t <= 1.0001; t += 0.02) {
    const c = mix(from, to, t);
    if (worst(c, grounds) >= least) return c;
  }
  return to;
}

/** How much of a glass panel is its own colour, when a skin gives the colours: the rest is the page behind it. */
const GLASS_ALPHA = 0.72;

export type Theme = "light" | "dark";
/** One theme's colours as the checks need them: where words sit, the words, and the edge of a field or button. */
export type SkinColours = {
  ground: string;
  card: string;
  /** The menu and top bar. */
  panel: string;
  /** The inside of a field: the grey fill over a card. */
  field: string;
  ink: string;
  muted: string;
  edge: string;
  /** The track under tabs and segmented controls (`--sel` in app/app.css), on the page and on a card. */
  tracks: string[];
};

/**
 * The track under tabs and segmented controls: a skin's words at 8 per cent over where it sits (app/app.css,
 * "skins"), or, with the product's own colours, black at 6 per cent in light and white at 8.5 in dark.
 */
const TRACK = {
  skin: 0.08,
  light: { over: "#000000", by: 0.06 },
  dark: { over: "#ffffff", by: 0.085 },
} as const;

/** The grey fill inside fields and quiet buttons (`--fill` in app/app.css), laid over a card. */
const FILL = { colour: "#767680", light: 0.12, dark: 0.26 } as const;
const fieldOn = (card: string, theme: Theme) => mix(card, FILL.colour, FILL[theme]);

/**
 * The product's own colours where a skin gives none: the neutral base of the next-gen look (app/app.css, ":root"
 * and the dark theme). The panel is the side menu, the darkest ground
 * words sit on in light and the lightest in dark being the tile.
 */
export const KANATI_COLOURS = {
  light: {
    ground: "#ffffff",
    card: "#ffffff",
    panel: "#ededf1",
    tile: "#f4f4f7",
    ink: "#1d1d1f",
    muted: "#62626b",
    edge: "#86868b",
  },
  dark: {
    ground: "#1b1b1f",
    card: "#242429",
    panel: "#141417",
    tile: "#242429",
    ink: "#f5f5f7",
    muted: "#a6a6b0",
    edge: "#77777f",
  },
} as const;

/**
 * The edge of fields and buttons for a skin's colours: its line colour if that already stands out from the card
 * and the page by 3 to 1, otherwise the first shade from the line towards the words that does.
 */
export function fieldEdge(p: Palette): string {
  return shadeTo(p.line, p.ink, [p.ground, p.card], 3.05);
}

/** Where menu and top bar words sit: the card colour when solid, the card colour over the page when glass. */
const panelOf = (p: Palette, panels: Skin["panels"] | undefined) =>
  panels === "glass" ? mix(p.ground, p.card, GLASS_ALPHA) : p.card;

/** The site's colours a skin is checked with. */
export type SiteColours = { primaryColour: string; primaryTextColour: string };

/** The colour buttons are filled with and the words on them: the Kanati blue with the standard colours. */
function accentOf(site: SiteColours) {
  return isStandardColour(site.primaryColour)
    ? { fill: "#0a66e8", on: "#ffffff", own: false }
    : { fill: site.primaryColour, on: site.primaryTextColour, own: true };
}

/** One theme's colours for a skin on a site: the skin's own, or the product's where it gives none. */
export function skinColours(look: SkinLook, theme: Theme): SkinColours {
  const p = look[theme];
  if (p) {
    return {
      ground: p.ground,
      card: p.card,
      panel: panelOf(p, look.panels),
      field: fieldOn(p.card, theme),
      ink: p.ink,
      muted: p.muted,
      edge: fieldEdge(p),
      tracks: [p.ground, p.card].map((g) => mix(g, p.ink, TRACK.skin)),
    };
  }
  // The neutral base is the same whatever the site's colour: that colour is the accent only.
  const k = KANATI_COLOURS[theme];
  return {
    ground: k.ground,
    card: k.card,
    panel: k.panel,
    field: fieldOn(k.tile, theme),
    ink: k.ink,
    muted: k.muted,
    edge: k.edge,
    tracks: [k.ground, k.card, k.tile].map((g) => mix(g, TRACK[theme].over, TRACK[theme].by)),
  };
}

// ---- Readability ----

export type CheckKey = "button" | "words" | "grey" | "edges";
export type Check = { key: CheckKey; text: string; least: number; ratio: number; ok: boolean };

const CHECKS: Record<CheckKey, { text: string; least: number }> = {
  button: { text: "Words on buttons and the current menu item", least: 4.5 },
  words: { text: "Words on cards and the page, light and dark", least: 4.5 },
  grey: { text: "Grey words, light and dark", least: 4.5 },
  edges: { text: "Edges of fields and buttons", least: 3 },
};

/**
 * How a skin reads with the site's own colour, as contrast ratios (WCAG 2.2 AA): each figure is the lowest found
 * in light and dark, on the page, on cards, on the menu and top bar, and inside fields. Grey words are read on the
 * track of tabs and segmented controls too, where a choice not chosen is written in grey.
 */
export function readability(look: SkinLook, site: SiteColours): Check[] {
  const a = accentOf(site);
  const themes = (["light", "dark"] as const).map((t) => skinColours(look, t));
  const lowest = (of: (g: SkinColours) => number) => Math.min(...themes.map(of));
  const ratios: Record<CheckKey, number> = {
    button: contrastRatio(a.fill, a.on),
    words: lowest((g) => worst(g.ink, [g.ground, g.card, g.panel, g.field])),
    grey: lowest((g) => worst(g.muted, [g.ground, g.card, g.panel, g.field, ...g.tracks])),
    edges: lowest((g) => worst(g.edge, [g.ground, g.card])),
  };
  return (Object.keys(CHECKS) as CheckKey[]).map((key) => ({
    key,
    ...CHECKS[key],
    ratio: ratios[key],
    ok: ratios[key] >= CHECKS[key].least,
  }));
}

/** A ratio as it is shown: one decimal place, rounded down so a figure that fails never reads as a pass. */
export const shownRatio = (ratio: number) => `${(Math.floor(ratio * 10) / 10).toFixed(1)} to 1`;

/** Why a skin cannot be used, naming each check it fails, or null when it passes them all. */
export function readabilityProblem(checks: Check[]): string | null {
  const failed = checks.filter((c) => !c.ok);
  if (failed.length === 0) return null;
  return `This skin can't be used, because it fails ${failed.length === 1 ? "a readability check" : "readability checks"}: ${failed
    .map((c) => `${c.text} (${shownRatio(c.ratio)}, and it needs ${c.least} to 1)`)
    .join("; ")}.`;
}

const luminanceOrder = (dark: string, light: string) =>
  contrastRatio(dark, "#000000") < contrastRatio(light, "#000000");

/**
 * What is wrong with a skin's own colours and fonts, whatever the site's colour, or null. The same rules are part
 * of the configuration model, so no skin that breaks them can be saved by any route.
 */
export function skinProblem(skin: Skin): string | null {
  const file = [skin.headings, skin.text].find((f) => !readyFont(f));
  if (file)
    return `This skin names a font file (${file}). Font files in skins are not supported yet: use system, serif or rounded.`;
  const { light: l, dark: d } = skin;
  if (!luminanceOrder(l.ink, l.ground) || !luminanceOrder(l.ink, l.card))
    return "The light colours need dark words on a light page and light cards.";
  if (!luminanceOrder(d.ground, d.ink) || !luminanceOrder(d.card, d.ink))
    return "The dark colours need light words on a dark page and dark cards.";
  // The button check belongs to the site's colour, not the skin, so it is left out here.
  const standard: SiteColours = { primaryColour: "#B5D4F4", primaryTextColour: "#0C447C" };
  return readabilityProblem(readability(skin, standard).filter((c) => c.key !== "button"));
}

// ---- Skin files ----

export type SkinFileResult = { ok: true; skin: CustomSkin } | { ok: false; errors: string[] };

/** Checks the text of a skin description file someone wants to add to the site. */
export function checkSkinFile(text: string, site: SiteColours): SkinFileResult {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, errors: ["That file isn't a skin description file: it could not be read as JSON."] };
  }
  if (json && typeof json === "object" && (json as { kind?: unknown }).kind === "add-on")
    return {
      ok: false,
      errors: ["That file describes an add-on, not a skin. Add-ons are built into the site, not added here."],
    };
  const parsed = skinFileSchema.safeParse(json);
  if (!parsed.success)
    return {
      ok: false,
      errors: parsed.error.issues.map((i) => {
        const field = i.path.join(".") || "The file";
        return i.code === "unrecognized_keys"
          ? `${field}: not a field of a skin description file: ${(i as { keys: string[] }).keys.join(", ")}.`
          : `${field}: ${i.message}`;
      }),
    };
  const skin = parsed.data;
  if (BUILT_IN_SKINS.some((b) => b.id === skin.id) || skin.id.startsWith("kanati/"))
    return {
      ok: false,
      errors: ["Ids starting kanati/ are kept for the built-in skins. Give this skin its own id."],
    };
  const problem = skinProblem(skin.skin) ?? readabilityProblem(readability(skin.skin, site));
  return problem ? { ok: false, errors: [problem] } : { ok: true, skin };
}

/** The example in the Skins page's guide: a whole skin description file, ready to copy and change. */
export const EXAMPLE_SKIN_FILE = JSON.stringify(
  {
    id: "your-organisation/paper",
    name: "Paper",
    version: "1.0.0",
    kind: "skin",
    summary: "A warm paper page, serif headings and flat cards.",
    author: { name: "Your organisation" },
    licence: "MIT",
    worksWith: ">=0.6.0",
    skin: {
      light: { ground: "#f3efe6", card: "#fffdf8", ink: "#2b2a27", muted: "#676056", line: "#e2dccf" },
      dark: { ground: "#1b1916", card: "#25221d", ink: "#efe9de", muted: "#b4ab9b", line: "#3a352d" },
      panels: "solid",
      corners: "soft",
      shadows: "flat",
      headings: "serif",
      text: "system",
    },
  },
  null,
  2,
);

// ---- Change history ----

/** A change to the skin section, in words, for the change history and Claude's previews. */
export function describeSkinChange(before: SkinSettings, after: SkinSettings): string[] {
  const lines: string[] = [];
  const name = (s: SkinSettings) => chosenSkin(s).name;
  if (before.chosen !== after.chosen) lines.push(`Skin: ${name(before)} → ${name(after)}`);
  for (const c of after.custom) {
    const old = before.custom.find((b) => b.id === c.id);
    if (!old) lines.push(`Added the skin ${c.name}`);
    else if (JSON.stringify(old) !== JSON.stringify(c)) lines.push(`Replaced the skin ${c.name}`);
  }
  for (const b of before.custom)
    if (!after.custom.some((c) => c.id === b.id)) lines.push(`Removed the skin ${b.name}`);
  return lines;
}

// ---- What the page is given ----

export type SkinAttributes = {
  "data-k-colours"?: "";
  "data-k-panels"?: "solid";
  "data-k-corners"?: "soft" | "square";
  "data-k-shadows"?: "flat";
  "data-k-headings"?: "system" | "serif" | "rounded";
  "data-k-text"?: "serif" | "rounded";
};

/** The site's own status colours (app/app.css), which a skin's colours may need a deeper or paler shade of. */
const STATUS = {
  light: { ok: "#167a41", bad: "#d9382b", badt: "#b8261b", warn: "#8a4a06" },
  dark: { ok: "#5be08f", bad: "#ff6b5e", badt: "#ff8a7f", warn: "#ffb866" },
} as const;

/** The tokens for one theme's colours (app/app.css reads them under "skins"). */
function paletteTokens(look: SkinLook, theme: Theme): Record<string, string> {
  const p = look[theme] as Palette;
  const t = theme === "light" ? "l" : "d";
  const panel = panelOf(p, look.panels);
  const grounds = [p.ground, p.card, panel];
  const status = STATUS[theme];
  const glass = (alpha: number) => (look.panels === "glass" ? rgba(p.card, alpha) : p.card);
  return {
    [`--k-sk-bg-${t}`]: p.ground,
    [`--k-sk-bgt-${t}`]: rgba(p.ground, 0.8),
    [`--k-sk-card-${t}`]: p.card,
    [`--k-sk-tx-${t}`]: p.ink,
    [`--k-sk-tx2-${t}`]: p.muted,
    [`--k-sk-sep-${t}`]: p.line,
    [`--k-sk-fline-${t}`]: fieldEdge(p),
    // Green, amber and red words keep their colour, moved towards the skin's words only as far as they must be read.
    [`--k-sk-ok-${t}`]: shadeTo(status.ok, p.ink, grounds, 4.6),
    [`--k-sk-bad-${t}`]: shadeTo(status.bad, p.ink, grounds, 3.05),
    [`--k-sk-badt-${t}`]: shadeTo(status.badt, p.ink, grounds, 4.6),
    [`--k-sk-warn-${t}`]: shadeTo(status.warn, p.ink, grounds, 4.6),
    [`--k-sk-glass-${t}`]: glass(GLASS_ALPHA),
    // Panels that float over the page's words, and the phone's bottom bar, carry more of their own colour.
    [`--k-sk-glasst-${t}`]: glass(0.94),
  };
}

export type SiteLook = {
  attributes: SkinAttributes;
  tokens: Record<string, string>;
  /** Colours for courses with none of their own, or null for the Kanati ones. */
  family: CourseFamily | null;
};

/**
 * Everything the page needs to be drawn in a skin with the site's own colour. With the standard skin and the
 * standard colours it is empty, and the product is drawn exactly as its style sheet says.
 */
export function siteLook(look: SkinLook, site: SiteColours): SiteLook {
  const a = accentOf(site);
  const own = Boolean(look.light && look.dark);
  const attributes: SkinAttributes = {};
  const tokens: Record<string, string> = {};
  if (own) {
    attributes["data-k-colours"] = "";
    Object.assign(tokens, paletteTokens(look, "light"), paletteTokens(look, "dark"));
  }
  if (look.panels === "solid") attributes["data-k-panels"] = "solid";
  if (look.corners === "soft" || look.corners === "square") attributes["data-k-corners"] = look.corners;
  if (look.shadows === "flat") attributes["data-k-shadows"] = "flat";
  const headings = readyFont(look.headings);
  const text = readyFont(look.text);
  if (text === "serif" || text === "rounded") attributes["data-k-text"] = text;
  // Headings follow the text unless they are told otherwise, so system headings over other text are named.
  if (headings === "serif" || headings === "rounded" || (headings === "system" && attributes["data-k-text"]))
    attributes["data-k-headings"] = headings;

  // The accent: marks and words in the site's colour are checked on the skin's own grounds too.
  const grounds = own
    ? {
        light: [
          (look.light as Palette).ground,
          (look.light as Palette).card,
          panelOf(look.light as Palette, look.panels),
        ],
        dark: [
          (look.dark as Palette).ground,
          (look.dark as Palette).card,
          panelOf(look.dark as Palette, look.panels),
        ],
      }
    : undefined;
  let family: CourseFamily | null = null;
  if (a.own) {
    // The site's colour is the accent only: the frame is neutral, or the skin's own colours, and never tinted.
    const brand = brandFrame(a.fill, a.on, grounds ? { grounds } : {});
    Object.assign(tokens, brand.tokens);
    family = brand.family;
  } else if (grounds) {
    const t = brandFrame(a.fill, a.on, { grounds }).tokens;
    for (const k of ["acc", "acct", "accs", "focus", "ring1", "ring2"] as const)
      for (const th of ["l", "d"] as const) tokens[`--k-${k}-${th}`] = t[`--k-${k}-${th}`];
  }
  return { attributes, tokens, family };
}
