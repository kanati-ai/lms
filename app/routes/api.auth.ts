import { redirect } from "react-router";
import { loadSettings } from "~/config/store.server";
import { authPathOpen, registrationWithoutLogoutAddress } from "~/server/auth-paths";
import { claudePerson } from "~/server/claude.server";
import { pruneUnapprovedApps } from "~/server/claude-connect.server";
import { type AppServices, servicesContext } from "~/server/services";
import { currentSession, requireUser } from "~/server/session.server";
import type { Route } from "./+types/api.auth";

// Only the sign-in library's addresses the site uses are passed to it (app/server/auth-paths.ts). Sign-in emails
// are requested only through the sign-in page, which applies its own limits, so that address is not among them.
function blocked(request: Request): boolean {
  return !authPathOpen(new URL(request.url).pathname);
}

/** People follow sign-in links in a browser, so a refusal becomes a readable page, never raw data. */
function friendly(request: Request, response: Response): Response {
  if (response.status === 429 && new URL(request.url).pathname.endsWith("/magic-link/verify")) {
    throw redirect("/?error=busy");
  }
  return response;
}

/**
 * Claude's connection asks the sign-in library for an approval code here. Where the person has approved before, the
 * library gives the code at once, without the approval page, and its own check knows nothing of the site's rules.
 * So a person who is signed in must first pass the site's own: the session within the site's limits, the second
 * sign-in check where their user type needs it (ASVS 4.0.3 V3.7.1), and being allowed to connect Claude at all.
 * Someone not signed in goes on to the library, which sends them to sign in.
 */
async function siteChecksFirst(services: AppServices, request: Request): Promise<Response | null> {
  if (!new URL(request.url).pathname.endsWith("/oauth2/authorize")) return null;
  if (!(await services.auth.api.getSession({ headers: request.headers }))) return null;
  let me: Awaited<ReturnType<typeof requireUser>>;
  try {
    me = await requireUser(services, request);
  } catch (refusal) {
    // Not yet past the site's checks: the site's own continue page sends them to sign in or to the second check,
    // and back here once they have passed it.
    if (refusal instanceof Response) throw redirect(`/connect/continue?${new URL(request.url).searchParams}`);
    throw refusal;
  }
  // Someone who may not connect Claude is told why on a page of the site's own, and no code is given.
  if ((await claudePerson(services, me.id)).person === null) throw redirect("/connect/refused");
  return null;
}

/**
 * The sign-in library sends a browser to its own error page when Claude's connection cannot start (an app the site
 * doesn't know, or one asking to send the answer elsewhere). That page is the library's, with a link to its own
 * website, so the site's own page says what happened instead. Only the library's short error code is passed on.
 */
function errorPage(request: Request): Response | null {
  const url = new URL(request.url);
  if (url.pathname.replace(/\/+$/, "") !== "/api/auth/error") return null;
  const code = (url.searchParams.get("error") ?? "").replace(/[^a-z_]/g, "").slice(0, 40);
  throw redirect(`/connect/problem${code ? `?error=${code}` : ""}`);
}

/**
 * The site's limits on a session (how long it lasts, how long it may sit idle) hold at the sign-in library's own
 * addresses too (ASVS 4.0.3 V3.3.1): a session past them is ended here before the library sees the request.
 */
async function siteLimitsFirst(services: AppServices, request: Request) {
  if (/session_token=/.test(request.headers.get("cookie") ?? "")) await currentSession(services, request);
}

export async function loader({ request, context }: Route.LoaderArgs) {
  if (blocked(request)) return new Response("Not found", { status: 404 });
  errorPage(request);
  const services = context.get(servicesContext);
  await siteLimitsFirst(services, request);
  const refused = await siteChecksFirst(services, request);
  if (refused) return refused;
  return friendly(request, await services.auth.handler(request));
}

export async function action({ request, context }: Route.ActionArgs) {
  if (blocked(request)) return new Response("Not found", { status: 404 });
  const services = context.get(servicesContext);
  await siteLimitsFirst(services, request);
  const refused = await siteChecksFirst(services, request);
  if (refused) return refused;
  // Apps can register for Claude's connection only while an administrator has it switched on (security review S6).
  if (new URL(request.url).pathname.endsWith("/oauth2/register")) {
    const settings = await loadSettings(services.db, services.siteName);
    if (!settings.claude.on) return new Response("Not found", { status: 404 });
    await pruneUnapprovedApps(services.db);
    // The app's sign-out notification address is dropped (app/server/auth-paths.ts).
    const text = await request.text();
    let body = text;
    try {
      body = JSON.stringify(registrationWithoutLogoutAddress(JSON.parse(text)));
    } catch {
      // Not JSON: passed on as it came, for the library to refuse.
    }
    const headers = new Headers(request.headers);
    headers.delete("content-length");
    return services.auth.handler(new Request(request.url, { method: "POST", headers, body }));
  }
  return services.auth.handler(request);
}
