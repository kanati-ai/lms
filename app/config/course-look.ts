import { brandFrame, textOn } from "./accent";
import { contrastRatio } from "./contrast";

/**
 * A course's own look (docs/features/course-builder.md, section 34; decision 0089): a colour scheme for its pages,
 * chosen from the ready-made ones here or made by the designer. A scheme is two colours, each #rrggbb: the main
 * colour (buttons, links, progress, the mark beside a key point) and the heading colour. The shades learners see
 * are worked out from them for the light look and the dark look, by the method the site's own main colour uses
 * (app/config/accent.ts), so marks keep at least 3 to 1 and words at least 4.5 to 1 on every ground. Nothing here
 * reads or writes anything.
 */

export type CourseScheme = { name: string; main: string; heading: string };

/** A course's logo: the stored picture, its description, and whether learners are shown it. */
export type CourseLogo = { imageKey: string; alt: string; show: boolean };

/** The logo learners are shown: the course's, when it has one and it is switched on. */
export const shownLogo = (theme: { logo?: CourseLogo | null } | null | undefined): CourseLogo | null =>
  theme?.logo?.show && theme.logo.imageKey ? theme.logo : null;

/**
 * A course's background: a soft tint of the main colour, or a picture under a veil of the page's own colour so
 * words stay readable, used on the whole course or on the modules and pages chosen. A module chosen takes in every
 * page in it, those added later too.
 */
export type CourseBackground = {
  kind: "colour" | "picture";
  /** The stored picture; "" for a colour, and for a picture not uploaded yet. */
  imageKey: string;
  on: "all" | "some";
  moduleIds: string[];
  itemIds: string[];
};

/** How much of the page's own colour lies over a background picture: enough for every word to keep its contrast. */
export const BACKGROUND_VEIL = 0.9;

/**
 * The background a page of the course is drawn on, or null for none: `where` is the page's module and item, or
 * null for a screen that belongs to no module (the end of the course), which takes only a whole-course background.
 */
export function backgroundFor(
  theme: { background?: CourseBackground | null } | null | undefined,
  where: { moduleId: string; itemId?: string } | null,
): CourseBackground | null {
  const bg = theme?.background;
  if (!bg || (bg.kind === "picture" && !bg.imageKey)) return null;
  if (bg.on === "all") return bg;
  if (!where) return null;
  return bg.moduleIds.includes(where.moduleId) || (where.itemId && bg.itemIds.includes(where.itemId))
    ? bg
    : null;
}

/** What the page area takes for a background: its class, and the picture's address as a custom property. */
export function backgroundProps(bg: CourseBackground | null): {
  className: string;
  style: Record<string, string>;
} {
  if (!bg) return { className: "", style: {} };
  return bg.kind === "picture"
    ? { className: "cv-bgp", style: { "--cv-bgimg": `url("/files/${bg.imageKey}")` } }
    : { className: "cv-bgc", style: {} };
}

/** In a few words, where a background is used: for the line under the choice and for what changed. */
export function backgroundWords(bg: CourseBackground | null | undefined): string {
  if (!bg) return "None";
  const kind = bg.kind === "picture" ? "Picture" : "Colour";
  if (bg.on === "all") return `${kind}, on the whole course`;
  const m = bg.moduleIds.length;
  const i = bg.itemIds.length;
  const parts = [
    m ? `${m} ${m === 1 ? "module" : "modules"}` : "",
    i ? `${i} ${i === 1 ? "page" : "pages"}` : "",
  ].filter(Boolean);
  return parts.length ? `${kind}, on ${parts.join(" and ")}` : `${kind}, on no pages yet`;
}

/** The ready-made schemes, in the order they are offered. A course with none uses the site's colours. */
export const READY_SCHEMES: readonly CourseScheme[] = [
  { name: "Harbour", main: "#1f6f8b", heading: "#13294b" },
  { name: "Ember", main: "#b5421a", heading: "#3a1c12" },
  { name: "Fern", main: "#2f7d32", heading: "#16321a" },
  { name: "Plum", main: "#7a2f8f", heading: "#2c1436" },
  { name: "Slate", main: "#3d4f66", heading: "#1b2430" },
  { name: "Sand", main: "#8a5a12", heading: "#33270f" },
  { name: "Signal", main: "#c21f3a", heading: "#1d1d1f" },
];

/** The name shown for a course with no scheme of its own. */
export const SITE_SCHEME_NAME = "Site colours";
/** The name a scheme takes when the designer makes their own. */
export const OWN_SCHEME_NAME = "Your own";

const HEX = /^#[0-9a-f]{6}$/i;

export const sameScheme = (a: CourseScheme | null | undefined, b: CourseScheme | null | undefined) =>
  Boolean(a && b) &&
  a?.main.toLowerCase() === b?.main.toLowerCase() &&
  a?.heading.toLowerCase() === b?.heading.toLowerCase();

/** The ready-made scheme with these colours, if there is one. */
export const readyScheme = (s: CourseScheme | null | undefined) =>
  READY_SCHEMES.find((r) => sameScheme(r, s)) ?? null;

/** What the Course look line says is chosen. */
export const schemeName = (s: CourseScheme | null | undefined) =>
  !s ? SITE_SCHEME_NAME : (readyScheme(s)?.name ?? (s.name.trim() || OWN_SCHEME_NAME));

/**
 * Why a scheme cannot be used, in a sentence, or "" when it can. A button takes the main colour as it is with
 * white or near-black words on it, so a main colour that gives neither 4.5 to 1 is refused; every other shade is
 * worked out, so no other colour is refused.
 */
export function schemeProblem(s: CourseScheme): string {
  if (!HEX.test(s.main) || !HEX.test(s.heading)) return "Colours are written #rrggbb.";
  if (!textOn(s.main).ok)
    return "Main colour: button text cannot be read on this colour. Choose a darker or a lighter colour.";
  return "";
}

/** The custom properties a themed course page takes (`.cv-themed` in app/course-view.css reads them). */
export type SchemeTokens = Record<
  | "--ct-acc-l"
  | "--ct-acct-l"
  | "--ct-accs-l"
  | "--ct-focus-l"
  | "--ct-head-l"
  | "--ct-acc-d"
  | "--ct-acct-d"
  | "--ct-accs-d"
  | "--ct-focus-d"
  | "--ct-head-d"
  | "--ct-accf-l"
  | "--ct-accf-d"
  | "--ct-accon"
  | "--ct-accsh",
  string
>;

/** The shades of a scheme for both looks; null for a scheme that cannot be used (`schemeProblem`). */
export function schemeTokens(s: CourseScheme | null | undefined): SchemeTokens | null {
  if (!s || schemeProblem(s)) return null;
  const on = textOn(s.main).colour;
  const main = brandFrame(s.main, on).tokens;
  // A heading is words: the shade of the heading colour that reads on the page in each look.
  const head = brandFrame(s.heading, textOn(s.heading).colour).tokens;
  return {
    "--ct-acc-l": main["--k-acc-l"],
    "--ct-acct-l": main["--k-acct-l"],
    "--ct-accs-l": main["--k-accs-l"],
    "--ct-focus-l": main["--k-focus-l"],
    "--ct-head-l": head["--k-acct-l"],
    "--ct-acc-d": main["--k-acc-d"],
    "--ct-acct-d": main["--k-acct-d"],
    "--ct-accs-d": main["--k-accs-d"],
    "--ct-focus-d": main["--k-focus-d"],
    "--ct-head-d": head["--k-acct-d"],
    "--ct-accf-l": main["--k-accf"],
    "--ct-accf-d": main["--k-accf-d"],
    "--ct-accon": main["--k-accon"],
    "--ct-accsh": main["--k-accsh"],
  };
}

/** The page grounds a heading and a link are read on, light then dark, for the checks shown beside a scheme. */
const PAGE = { light: "#ffffff", dark: "#1b1b1f" } as const;

/** How a scheme reads, as the worst contrast of its words in each look: shown beside a scheme the designer makes. */
export function schemeChecks(s: CourseScheme): { button: number; words: number; headings: number } | null {
  const t = schemeTokens(s);
  if (!t) return null;
  return {
    button: contrastRatio(s.main, t["--ct-accon"]),
    words: Math.min(contrastRatio(t["--ct-acct-l"], PAGE.light), contrastRatio(t["--ct-acct-d"], PAGE.dark)),
    headings: Math.min(
      contrastRatio(t["--ct-head-l"], PAGE.light),
      contrastRatio(t["--ct-head-d"], PAGE.dark),
    ),
  };
}

/**
 * What a course page's outer element takes for the course's look: the class that switches the scheme on and its
 * shades as custom properties; nothing for a course with the site's colours.
 */
export function lookProps(theme: { scheme?: CourseScheme | null } | null | undefined): {
  className: string;
  style: Record<string, string>;
} {
  const tokens = schemeTokens(theme?.scheme);
  return tokens ? { className: "cv-themed", style: tokens } : { className: "", style: {} };
}
