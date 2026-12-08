import { RouterContextProvider } from "react-router";
import { type AppServices, servicesContext } from "~/server/services";

/**
 * Calls one of the site's pages directly, as the router would after its checks of the request itself: the page's
 * loader (reading) or action (changing), with the site's services in its context. Whatever the page answers or
 * throws (a redirect, "not found", a refusal) comes back in one shape, so a test can say what a person would get.
 */

export type Answer = { status: number; location: string | null; body: unknown };

type Page = {
  loader?: (args: never) => unknown;
  action?: (args: never) => unknown;
};

async function settle(value: unknown): Promise<Answer> {
  if (value instanceof Response) {
    const text = await value.text().catch(() => "");
    let body: unknown = text;
    try {
      body = JSON.parse(text);
    } catch {
      // Not JSON: kept as text.
    }
    return { status: value.status, location: value.headers.get("location"), body };
  }
  // React Router's data(): a value with its own status.
  const d = value as {
    type?: string;
    data?: unknown;
    init?: { status?: number; headers?: HeadersInit };
  } | null;
  if (d && d.type === "DataWithResponseInit") {
    const headers = new Headers(d.init?.headers);
    return { status: d.init?.status ?? 200, location: headers.get("location"), body: d.data };
  }
  return { status: 200, location: null, body: value };
}

async function call(
  page: Page,
  which: "loader" | "action",
  services: AppServices,
  request: Request,
  params: Record<string, string>,
) {
  const fn = page[which] as ((args: unknown) => unknown) | undefined;
  if (!fn) throw new Error(`The page has no ${which}.`);
  const context = new RouterContextProvider();
  context.set(servicesContext, services);
  try {
    return await settle(await fn({ request, params, context }));
  } catch (thrown) {
    return settle(thrown);
  }
}

/** Reads a page: its loader. */
export const load = (
  page: Page,
  services: AppServices,
  request: Request,
  params: Record<string, string> = {},
) => call(page, "loader", services, request, params);

/** Sends a page a change: its action. */
export const act = (
  page: Page,
  services: AppServices,
  request: Request,
  params: Record<string, string> = {},
) => call(page, "action", services, request, params);

/** A form, as a browser sends one, from the site's own page. */
export function form(
  request: (path: string, init?: RequestInit) => Request,
  path: string,
  fields: Record<string, string>,
) {
  return request(path, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", origin: "http://localhost:3999" },
    body: new URLSearchParams(fields).toString(),
  });
}

/** A JSON body, as the site's own pages send one. */
export function json(request: (path: string, init?: RequestInit) => Request, path: string, value: unknown) {
  return request(path, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost:3999" },
    body: JSON.stringify(value),
  });
}

/** Whether an answer refused the person: signed out sent to sign in, refused, or not found. */
export const refused = (a: Answer) =>
  a.status === 401 ||
  a.status === 403 ||
  a.status === 404 ||
  (a.status >= 300 && a.status < 400 && (a.location ?? "").startsWith("/?"));
