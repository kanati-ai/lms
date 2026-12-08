/**
 * The names of the sign-in library's cookies, in one place, so whatever reads them (the request limits, which count
 * each signed-in session on its own) always reads the names the site actually sets.
 *
 * On https every cookie of the sign-in library carries the "__Host-" prefix (ASVS 4.0.3 V3.4.4, set in auth.ts);
 * over plain http (a site on a computer of its own, the tests) the library's own default prefix is used.
 */
export const HTTPS_COOKIE_PREFIX = "__Host-kanati";
const HTTP_COOKIE_PREFIX = "better-auth";

/** The session cookie's name on https first, then over http. */
export const SESSION_COOKIES = [
  `${HTTPS_COOKIE_PREFIX}.session_token`,
  `${HTTP_COOKIE_PREFIX}.session_token`,
];
