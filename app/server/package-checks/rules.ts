import type { Category, Finding } from "./findings";

/**
 * The short guide behind each rule an uploaded package is checked against (docs/features/package-checks.md), shown
 * on the Package check rules page and linked from every finding.
 */

export type Rule = {
  id: string;
  name: string;
  category: Category;
  /** What the rule asks for. */
  what: string;
  why: string;
  /** How to meet it, in the tool that made the package. */
  how: string;
  /** Findings this rule covers, by their title. */
  match: RegExp;
};

export const RULES: Rule[] = [
  {
    id: "test-run",
    name: "The package reports to the site",
    category: "SCORM",
    what: "When it runs, the package tells the site where the learner is, when they have finished, and their score if it has one, using values the site accepts.",
    why: "If it doesn't, learners' progress isn't recorded: they may have to start again, and their completion never reaches reports or certificates.",
    how: "Export the package again from the tool that made it with tracking turned on (completion, and score if it has a test), as SCORM 1.2 or 2004, cmi5 or xAPI, and run a test run on its Package checks page.",
    match: /test run|didn't report|refused|reported/i,
  },
  {
    id: "outside-content",
    name: "Nothing loaded from other websites",
    category: "Safety",
    what: "Every picture, video, font and script is inside the package, and every link is secure (https).",
    why: "Anything loaded from elsewhere can track learners, and can change or disappear without warning.",
    how: "Include every picture, video and font inside the package and refer to it there. In the tool that made the package, turn off analytics, web fonts and hosted players before exporting.",
    match: /another website|outside site|isn't secure/i,
  },
  {
    id: "code-in-images",
    name: "No code hidden in pictures",
    category: "Safety",
    what: "SVG pictures contain only drawing, with no scripts.",
    why: "A script inside a picture can run in learners' browsers.",
    how: "Export the picture again as a plain SVG, or as a PNG.",
    match: /contains code/i,
  },
  {
    id: "image-descriptions",
    name: "A description for every picture",
    category: "Accessibility",
    what: "Every picture that carries meaning has a short description; purely decorative ones are marked as decorative.",
    why: "People using screen readers hear the description instead of seeing the picture.",
    how: "In the tool that made the package, fill in each image's alternative text (alt text), keeping it under about 150 characters, or mark the image as decorative.",
    match: /description/i,
  },
  {
    id: "captions-transcripts",
    name: "Captions for every video",
    category: "Accessibility",
    what: "Each video has captions, and ideally a written transcript beside it.",
    why: "People who can't hear the audio need captions; a transcript also helps people who prefer reading or can't play video.",
    how: "In the tool that made the package, add a captions track to each video. Most video tools export captions, and Claude can write them from a transcript.",
    match: /caption|transcript/i,
  },
  {
    id: "language",
    name: "The page's language is set",
    category: "Accessibility",
    what: "Each page says what language it is in.",
    why: "Screen readers use it to pronounce the words correctly.",
    how: "In the tool that made the package, set the course language to English (United Kingdom) before exporting.",
    match: /language/i,
  },
  {
    id: "headings",
    name: "Headings in order",
    category: "Accessibility",
    what: "Heading levels go in order, without skipping one (a main heading, then sections, then sub-sections).",
    why: "Screen reader users move around a page by its headings; a skipped level looks as if part of the page is missing.",
    how: "In the tool that made the package, use its heading styles in order rather than choosing them for their size.",
    match: /headings skip/i,
  },
  {
    id: "keyboard",
    name: "Everything works by keyboard",
    category: "Accessibility",
    what: "Anything that can be clicked can also be reached and used with the keyboard, in the order of the page.",
    why: "Many people use a keyboard, a switch or voice control instead of a mouse.",
    how: "In the tool that made the package, use its button and link features rather than making shapes or text clickable, and don't change the tab order.",
    match: /keyboard/i,
  },
  {
    id: "flashing",
    name: "Nothing flashes",
    category: "Accessibility",
    what: "Nothing flashes more than three times a second, and no text blinks or scrolls by itself.",
    why: "Fast flashing can cause seizures; moving text is hard to read and distracting.",
    how: "Remove flashing or blinking effects, or slow them right down and let learners pause them.",
    match: /flashes|blinks/i,
  },
  {
    id: "zoom",
    name: "Text can be enlarged",
    category: "Accessibility",
    what: "Learners can zoom in to at least twice the size on phones and tablets.",
    why: "People with low vision need to enlarge text to read it.",
    how: "In the tool that made the package, turn off any setting that stops zooming (it appears in the page as user-scalable=no or a maximum-scale below 2).",
    match: /enlarged/i,
  },
];

export const RULES_PATH = "/admin/courses/package-rules";

/** The rule a finding comes under, by its title (and its category when nothing more specific matches). */
export function ruleOf(f: Pick<Finding, "title" | "category">): string | undefined {
  const byTitle = RULES.find((r) => r.match.test(f.title));
  if (byTitle) return byTitle.id;
  return f.category === "Safety" ? "outside-content" : undefined;
}

export const ruleById = (id: string) => RULES.find((r) => r.id === id);
