/**
 * If a request arrives at any address other than the site's own (for example an old or temporary
 * address), returns a permanent redirect to the same page at the site's address. Otherwise null.
 */
export function canonicalRedirect(request: Request, baseURL: string): Response | null {
  const url = new URL(request.url);
  const base = new URL(baseURL);
  if (url.host === base.host) return null;
  // Copy only the path and query onto the site's address; never resolve the path as a URL,
  // which would let a path such as "//other.example" send visitors to another site.
  const target = new URL(base.origin);
  target.pathname = url.pathname;
  target.search = url.search;
  return new Response(null, { status: 301, headers: { Location: target.toString() } });
}
