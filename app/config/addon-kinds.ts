/**
 * The kinds the Catalogue tab of Add-ons can narrow to, as in the approved design (docs/features/
 * published-add-ons.md). Kept apart from the server's code, as the page's own screen uses them too.
 */
export const CATALOGUE_KINDS = [
  { key: "skin", label: "Skins" },
  { key: "block", label: "Course blocks" },
  { key: "report", label: "Reports and panels" },
  { key: "connect", label: "Connections" },
  { key: "learner", label: "For learners" },
] as const;
export type CatalogueKind = (typeof CATALOGUE_KINDS)[number]["key"];
