/**
 * The Add-ons and skins release switch (decision 64): a hosting setting, KANATI_ADDONS, decides whether add-ons and
 * skins exist on a site at all, in the same way as the Integrations release switch (decision 42). Only the exact word
 * "on" (any case, spaces ignored) switches them on; anything else, including "true", "yes" and "1", leaves them off,
 * so a site never gains them by accident.
 *
 * Read once by each entry point (Node.js and Cloudflare) from the site's environment, in the same way, into the
 * site's services. Nothing on the site, in its settings or in Claude's connection can change it. Switching it off
 * deletes nothing: add-ons switched on, their settings and records, and the skin chosen are kept, and come back as
 * they were when it is switched on again.
 */
export function addonsOn(value: string | undefined | null): boolean {
  return typeof value === "string" && value.trim().toLowerCase() === "on";
}

/** The name of the hosting setting, for messages and documentation. */
export const ADDONS_SETTING = "KANATI_ADDONS";
