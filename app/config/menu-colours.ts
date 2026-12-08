/**
 * The colours an administrator could once choose for the menu panel. The side menu is glass in the Kanati
 * style and takes no colour of its own (decision 0018), so nothing draws these now; the list stays so that a
 * site's stored choice still reads as valid.
 */
export const menuColours = {
  blue: { label: "Soft blue", swatch: ["#DCEAFA", "#1C2738"] },
  sage: { label: "Sage", swatch: ["#DCEEE3", "#1A2A24"] },
  lavender: { label: "Lavender", swatch: ["#E5E0F7", "#221F33"] },
  peach: { label: "Peach", swatch: ["#FBE5D6", "#2E2219"] },
  sand: { label: "Sand", swatch: ["#F1EBDD", "#2A261C"] },
  plain: { label: "Plain", swatch: ["#FFFFFF", "#111827"] },
} as const;

export type MenuColour = keyof typeof menuColours;
export const menuColourKeys = Object.keys(menuColours) as [MenuColour, ...MenuColour[]];
