/**
 * Where sites find new versions of Kanati LMS, and the maker's public key that signs the list (decision 27).
 * The matching private key never enters this repository; if it is lost or exposed, a release carries a new public
 * key here.
 */
export const RELEASE_LIST_URL = "https://lms.kanati.ai/releases.json";
export const RELEASE_PUBLIC_KEY = "vVcFzLG+tBXh1O9fcNsuLGDJpDL8o9DCfEHr65yWkYQ=";
/**
 * Where a site finds Kanati's latest copy of its Claude skills for its own version (decision 101), signed with the
 * same key. The address carries the version and nothing else (rule L15).
 */
export const skillsAddress = (version: string) =>
  `https://install.kanati.ai/skills/${encodeURIComponent(version)}.json`;
/** Where sites find the add-ons and skins Kanati has published (decision 28), signed with the same key. */
export const ADDON_LIST_URL = "https://lms.kanati.ai/add-ons/list.json";

/**
 * The catalogue's own repository, where add-ons and skins are sent in and its guide for makers is (decision 29). It
 * opens to the public with the beta; until then only Kanati can read it.
 */
export const ADDON_CATALOGUE_REPO = "https://github.com/kanati-ai/lms-addons";
export const ADDON_CATALOGUE_GUIDE = `${ADDON_CATALOGUE_REPO}#readme`;
