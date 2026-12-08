import { redirect } from "react-router";
import { isSealedSearch, openSearch, sealSearch } from "./crypto.server";

/**
 * The words of a search kept out of a page's address (ASVS 8.3.1): a search box posts to /search-words, which sends the
 * browser back to the page with the words sealed for this sign-in (`sealSearch`), so the host's request log and the
 * browser's history hold no name or email address. A page reads them back here; an address with them in plain text
 * (an old link, a bookmark) is sealed straight away.
 */
export async function searchWords(
  secret: string,
  sessionId: string,
  request: Request,
  key = "q",
): Promise<string> {
  const url = new URL(request.url);
  const value = url.searchParams.get(key) ?? "";
  if (!value) return "";
  if (!isSealedSearch(value)) {
    url.searchParams.set(key, await sealSearch(secret, sessionId, value));
    throw redirect(`${url.pathname}?${url.searchParams}`);
  }
  return openSearch(secret, sessionId, value);
}
