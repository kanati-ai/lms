/**
 * What the checks on an uploaded course package find (docs/features/package-checks.md). Every finding says what is
 * wrong, where, why we check it and how to fix it in the tool that made the package, in plain words.
 */

export type Category = "SCORM" | "Accessibility" | "Safety";

export type Finding = {
  category: Category;
  title: string;
  where: string;
  why: string;
  fix: string;
  /** The rule it comes under, with a short guide on the Package check rules page (rules.ts). */
  rule?: string;
};
