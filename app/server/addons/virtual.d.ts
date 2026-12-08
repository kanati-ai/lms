// The two modules the build generates from the site's add-ons folder (scripts/addons-plugin.ts).

declare module "virtual:kanati-addons/server" {
  /** Every add-on built into the site: its folder, its checked description file and its server code. */
  export const addons: import("./built.server").BuiltAddon[];
}

declare module "virtual:kanati-addons/screens" {
  /** Each add-on's screens, by the add-on's id. */
  export const screens: Record<string, import("../../config/addon-interface").AddonScreens | undefined>;
}
