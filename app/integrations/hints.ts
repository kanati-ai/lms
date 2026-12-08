import { hints } from "virtual:kanati-hints/integrations";
import { addHints } from "~/lib/hints";

/**
 * The Integrations package's help hints (docs/hints, files marked `integrations: true`). Only the package's own
 * pages import this file, so the hints are built into those pages alone: on a site with the package switched off
 * those pages answer "Page not found" and none of the hints is shown.
 */
addHints(hints);
