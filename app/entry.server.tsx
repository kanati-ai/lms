// Web-standard server rendering, so the same entry works on Node.js and on Cloudflare Workers.

import { renderToReadableStream } from "react-dom/server";
import type { EntryContext, RouterContextProvider } from "react-router";
import { isRouteErrorResponse, ServerRouter } from "react-router";
import { isbot } from "~/lib/outside/bots";
import { logError, safePath } from "~/server/log";
import { nonceContext, PageNonce } from "~/server/nonce";

export const streamTimeout = 5_000;

/**
 * Every error a page or action did not deal with, before the site's error page is shown: recorded in the site's log
 * format (docs/it/logs-and-alerts.md), with the path only. A request the visitor gave up on, and an address with
 * no page, are not errors.
 */
export function handleError(error: unknown, { request }: { request: Request }) {
  if (request.signal.aborted) return;
  // A page that does not exist, or a refusal, is an answer the site meant to give, not an error.
  if (isRouteErrorResponse(error) && error.status < 500) return;
  logError("error.page", error, { method: request.method, path: safePath(request.url) });
}

export default async function handleRequest(
  request: Request,
  responseStatusCode: number,
  responseHeaders: Headers,
  routerContext: EntryContext,
  loadContext: RouterContextProvider,
) {
  // https://httpwg.org/specs/rfc9110.html#HEAD
  if (request.method.toUpperCase() === "HEAD") {
    return new Response(null, {
      status: responseStatusCode,
      headers: responseHeaders,
    });
  }

  let shellRendered = false;
  const userAgent = request.headers.get("user-agent");

  // The one-off code the host gave this answer's content security policy: every script the page holds carries it.
  const nonce = loadContext.get(nonceContext) ?? undefined;
  const body = await renderToReadableStream(
    <PageNonce.Provider value={nonce}>
      <ServerRouter context={routerContext} url={request.url} nonce={nonce} />
    </PageNonce.Provider>,
    {
      nonce,
      signal: AbortSignal.timeout(streamTimeout + 1000),
      onError(error: unknown) {
        responseStatusCode = 500;
        // Log streaming rendering errors from inside the shell. Don't log
        // errors encountered during initial shell rendering since they'll
        // reject and get logged in handleDocumentRequest.
        if (shellRendered) {
          logError("error.render", error, { path: safePath(request.url) });
        }
      },
    },
  );
  shellRendered = true;

  // Ensure requests from bots and SPA Mode renders wait for all content to load before responding
  // https://react.dev/reference/react-dom/server/renderToPipeableStream#waiting-for-all-content-to-load-for-crawlers-and-static-generation
  if ((userAgent && isbot(userAgent)) || routerContext.isSpaMode) {
    await body.allReady;
  }

  // The character set is named in the header as well as in the page, on every host (ASVS 14.4.1).
  responseHeaders.set("Content-Type", "text/html; charset=utf-8");
  return new Response(body, {
    headers: responseHeaders,
    status: responseStatusCode,
  });
}
