import type { MiddlewareFunction } from "react-router";
import { API_DISPOSITION, API_PATHS, attachment } from "~/server/download-name";

/**
 * What every answer from the site's pages and addresses carries unless the address sets its own, on every host
 * (ASVS 8.1.1, 8.2.1, 14.4.1): an instruction that neither the browser nor anything in between may keep a copy, and
 * the character set of any text it holds. An address that may be kept (a course picture, a published add-on) says
 * so itself, and that is left as it is.
 */

/** Text types: they name their character set, which is always UTF-8. */
const TEXT =
  /^(text\/[a-z0-9.+-]+|application\/(json|[a-z0-9.+-]*\+json|javascript|xml|[a-z0-9.+-]*\+xml))\s*(;|$)/i;

/**
 * The headers to change on an answer, if any. An interface's answer (for programs, not a page: API_PATHS) is also
 * marked as a download under a fixed name, so a browser never shows it as a page (ASVS 14.4.2).
 */
export function defaultsFor(headers: Headers, path = ""): Record<string, string> {
  const changes: Record<string, string> = {};
  if (!headers.has("Cache-Control")) changes["Cache-Control"] = "no-store";
  const type = headers.get("Content-Type");
  if (type && TEXT.test(type) && !/;\s*charset=/i.test(type))
    changes["Content-Type"] = `${type}; charset=utf-8`;
  if (type && !headers.has("Content-Disposition") && API_PATHS.some((p) => p.test(path))) {
    // JSON on every interface; the record store's documents, which a course stores as any type, too. The sign-in
    // library's own pages (its error page) are pages, so they are shown.
    if (/json/i.test(type)) changes["Content-Disposition"] = API_DISPOSITION;
    else if (/^\/xapi\//.test(path)) changes["Content-Disposition"] = attachment("api", type);
  }
  return changes;
}

/** The answer with the defaults added. Some answers' headers cannot be changed (a redirect's), so those are copied. */
export function withResponseDefaults(response: Response, path = ""): Response {
  const changes = Object.entries(defaultsFor(response.headers, path));
  if (changes.length === 0) return response;
  try {
    for (const [name, value] of changes) response.headers.set(name, value);
    return response;
  } catch {
    const copy = new Response(response.body, response);
    for (const [name, value] of changes) copy.headers.set(name, value);
    return copy;
  }
}

/** Runs round every page, data request and address of the site (app/root.tsx). */
export const responseDefaults: MiddlewareFunction<Response> = async ({ request }, next) =>
  withResponseDefaults(await next(), new URL(request.url).pathname);
