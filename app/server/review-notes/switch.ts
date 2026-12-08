/**
 * The Review notes switch (decision 65): a hosting setting, KANATI_REVIEW_NOTES, decides whether Review notes exist on
 * a site at all, in the same way as the Integrations and Add-ons release switches (decisions 42 and 64). Only the
 * exact word "on" (any case, spaces ignored) switches them on; anything else, including "true", "yes" and "1", leaves
 * them off, so a live site never gains them by accident.
 *
 * Read once by each entry point (Node.js and Cloudflare) from the site's environment, in the same way, into the
 * site's services. Nothing on the site, in its settings or in Claude's connection can change it.
 */
export function reviewNotesOn(value: string | undefined | null): boolean {
  return typeof value === "string" && value.trim().toLowerCase() === "on";
}

/** The name of the hosting setting, for messages and documentation. */
export const REVIEW_NOTES_SETTING = "KANATI_REVIEW_NOTES";

/** The one user type that may leave and read review notes: the built-in Administrator. */
export const REVIEW_NOTES_TYPE = "admin";

/**
 * Whether this person has Review notes: the switch is on, their user type (from the permission system) is the
 * built-in Administrator, and the site is not the visitor demo, which keeps nothing anyone sends.
 */
export function reviewNotesFor(
  services: { reviewNotes?: boolean; demoVisitors?: boolean },
  userTypeKey: string,
): boolean {
  return services.reviewNotes === true && !services.demoVisitors && userTypeKey === REVIEW_NOTES_TYPE;
}
