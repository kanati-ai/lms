/**
 * The standard main colour: the Kanati blue (and the pale blue sites were given before it), with which the site keeps
 * the Kanati look instead of working one out (app/config/accent.ts).
 */
export const STANDARD_COLOURS = ["#0a66e8", "#b5d4f4"] as const;
export const isStandardColour = (colour: string) =>
  (STANDARD_COLOURS as readonly string[]).includes(colour.toLowerCase());
