/**
 * Updating a site the Kanati installer built, from the site itself (one connection for life). Update now opens
 * Kanati's update page in the browser, where the person signs in, connects their hosting again and Kanati updates
 * the site and withdraws its access; no Claude connection is needed. Rule L13: only people who look after settings
 * see it, only on a site the installer built, and its link carries the site's address and nothing else.
 */

export const KANATI_UPDATE_PAGE = "https://install.kanati.ai/update";

/** The link Update now (or, with back, Go back to the previous version) opens: the site's own address only. */
export function updateNowLink(baseURL: string, back = false): string {
  const host = new URL(baseURL).host.toLowerCase();
  return `${KANATI_UPDATE_PAGE}?site=${encodeURIComponent(host)}${back ? "&back=1" : ""}`;
}

/** Rule L13: the link for this person and site, or none when they may not see Update now. */
export function updateNowFor(
  who: { looksAfterSettings: boolean; hosted: boolean; baseURL?: string },
  back = false,
) {
  if (!who.looksAfterSettings || !who.hosted || !who.baseURL) return undefined;
  return updateNowLink(who.baseURL, back);
}
