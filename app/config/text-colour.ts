import { contrastRatio } from "./contrast";
import type { Course } from "./course-model";
import { type AnyColour, isHexColour } from "./markup";

/**
 * Text colour beyond the site's six (docs/features/course-builder.md, section 36; decision 0091): any colour, used
 * exactly as picked in the light look and the dark look. A colour that learners will struggle to read is still
 * used; the picker says so when it is chosen, and Checks lists it. The site's own six colours have a shade for each
 * look and are always readable (app/config/markup.ts).
 */

/** The standard colours the picker offers, each #rrggbb: ten that read on a light page, ten on a dark one. */
export const STANDARD_COLOURS: readonly { name: string; value: `#${string}` }[] = [
  { name: "Black", value: "#1d1d1f" },
  { name: "Dark grey", value: "#55555c" },
  { name: "Dark red", value: "#a61b1b" },
  { name: "Brown", value: "#8a4b12" },
  { name: "Olive", value: "#5c6b12" },
  { name: "Dark green", value: "#1b6e37" },
  { name: "Dark teal", value: "#0a6a64" },
  { name: "Navy", value: "#13294b" },
  { name: "Dark blue", value: "#1a56b0" },
  { name: "Dark purple", value: "#6236b5" },
  { name: "White", value: "#ffffff" },
  { name: "Light grey", value: "#c7c7cf" },
  { name: "Light red", value: "#ffa29a" },
  { name: "Light orange", value: "#ffb27e" },
  { name: "Yellow", value: "#ffd84d" },
  { name: "Light green", value: "#86dc9f" },
  { name: "Light teal", value: "#5fd6cd" },
  { name: "Sky blue", value: "#8ecbff" },
  { name: "Light blue", value: "#9cc2ff" },
  { name: "Light purple", value: "#c9b2ff" },
];

/** The page a learner reads on, in each look (app/app.css). */
const PAGE = { light: "#ffffff", dark: "#1b1b1f" } as const;
/** The least contrast body text needs (WCAG 1.4.3). */
const LEAST = 4.5;

export type ColourVerdict = { light: boolean; dark: boolean; where: string };

/**
 * How a picked colour reads as text: whether it has enough contrast on a light page and on a dark one, and in a few
 * words where it does not ("on a light page", "on a dark page", "on a light page and on a dark page", or "").
 */
export function colourVerdict(colour: string): ColourVerdict {
  const light = contrastRatio(colour, PAGE.light) >= LEAST;
  const dark = contrastRatio(colour, PAGE.dark) >= LEAST;
  const where = [light ? "" : "on a light page", dark ? "" : "on a dark page"].filter(Boolean).join(" and ");
  return { light, dark, where };
}

/** What the picker says once a colour is chosen that is hard to read; "" for one that reads in both looks. */
export function colourWarning(colour: string): string {
  const { where } = colourVerdict(colour);
  return where ? `${colour} is hard to read ${where}. It is used as picked, and listed under Checks.` : "";
}

const USED = /\{(#[0-9a-f]{6})\}/g;

/** The picked colours in a piece of the course, in the order they first appear, each once. */
export function coloursIn(part: unknown): AnyColour[] {
  const found = new Set<AnyColour>();
  for (const m of JSON.stringify(part ?? "").matchAll(USED)) if (isHexColour(m[1])) found.add(m[1]);
  return [...found];
}

/** The picked colours used anywhere in the course: the picker's "Used in this course". */
export const coloursUsed = (doc: Course): AnyColour[] => coloursIn(doc.modules);

/**
 * The warning in what the builder has just said about a colour, for showing above the page: the sentences after
 * "Coloured #rrggbb.", or "" when the last thing said was not a colour that is hard to read.
 */
export const warningIn = (notice: string): string => /^Coloured #[0-9a-f]{6}\. (.+)$/.exec(notice)?.[1] ?? "";
