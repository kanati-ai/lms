// The two modules the build generates from the help hint registry, docs/hints (scripts/hints-plugin.ts).

declare module "virtual:kanati-hints" {
  /** The core product's hints. */
  export const hints: import("../config/hints").Hint[];
}

declare module "virtual:kanati-hints/integrations" {
  /** The Integrations package's hints, for the package's own pages only. */
  export const hints: import("../config/hints").Hint[];
}
