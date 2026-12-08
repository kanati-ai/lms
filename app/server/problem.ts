/**
 * Errors for addresses other systems call (decision 42): problem details as RFC 9457 defines them, in JSON with the
 * media type application/problem+json. Each answer names the kind of problem in words a developer can act on, and
 * never echoes what was sent, any secret or anything about the site's people.
 */

export type ProblemOptions = {
  /** Further explanation of this occurrence of the problem. */
  detail?: string;
  /** A URI reference naming the kind of problem; "about:blank" when the status says enough. */
  type?: string;
  /** Extra response headers, such as Allow for 405 or Retry-After for 429 and 503. */
  headers?: Record<string, string>;
  /** Extra members, such as `errors` for a list of invalid fields. */
  extra?: Record<string, unknown>;
};

export function problem(status: number, title: string, options: ProblemOptions = {}): Response {
  const body = {
    type: options.type ?? "about:blank",
    title,
    status,
    ...(options.detail ? { detail: options.detail } : {}),
    ...(options.extra ?? {}),
  };
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/problem+json; charset=utf-8",
      "Cache-Control": "no-store",
      ...(options.headers ?? {}),
    },
  });
}

/** A JSON answer for an address other systems call, never cached. */
export function jsonAnswer(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}
