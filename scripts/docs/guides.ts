import { guides } from "~/guides";
import { integrationGuides } from "~/integrations/guides";
import type { GuideLite } from "./sources.ts";

/**
 * Every guide the documentation knows: the core guides (app/guides), and the Integrations package's
 * (app/integrations/guides.ts), marked as the package's so the checks and the help site hold them back.
 */
export const docGuides: GuideLite[] = [
  ...guides,
  ...integrationGuides.map((g) => ({ ...g, integrations: true })),
];
