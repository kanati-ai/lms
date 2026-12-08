/**
 * Reports browser-side errors to the server log, so problems people hit in their own browsers
 * (extensions, older devices) can be diagnosed without asking them to open developer tools.
 * Sends only the error text, the page path and the browser name; never form contents.
 */
let sent = 0;

export function reportClientError(kind: string, error: unknown) {
  if (typeof window === "undefined" || sent >= 10) return;
  sent++;
  const e = error instanceof Error ? error : new Error(String(error));
  const body = JSON.stringify({
    kind,
    message: e.message.slice(0, 500),
    stack: (e.stack ?? "").slice(0, 1500),
    path: window.location.pathname,
    userAgent: navigator.userAgent.slice(0, 200),
  });
  try {
    navigator.sendBeacon?.("/api/client-log", new Blob([body], { type: "application/json" })) ||
      fetch("/api/client-log", {
        method: "POST",
        body,
        headers: { "Content-Type": "application/json" },
        keepalive: true,
      });
  } catch {
    // Reporting must never break the page.
  }
}
