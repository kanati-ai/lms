import { hints as core } from "virtual:kanati-hints";
import type { Hint } from "~/config/hints";

/**
 * The help hints the screens can show (docs/features/context-help.md): the core product's, built in from the
 * registry, and the Integrations package's, which its own pages add (app/integrations/hints.ts) so they are never
 * part of the core screens.
 */
const byId = new Map<string, Hint>(core.map((h) => [h.id, h]));

/** Adds hints to those the screens can show: the Integrations package's own, from its pages. */
export function addHints(list: readonly Hint[]) {
  for (const h of list) byId.set(h.id, h);
}

export const hintById = (id: string): Hint | undefined => byId.get(id);
