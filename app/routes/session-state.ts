import { servicesContext } from "~/server/services";
import { currentSession } from "~/server/session.server";
import type { Route } from "./+types/session-state";

/**
 * How long this sign-in has left, for the warning before a timed sign-out (WCAG 2.2 2.2.1;
 * app/components/session-warning.tsx). Asking (GET) is not counted as activity, so a page left open does not keep
 * itself signed in; choosing Stay signed in (POST) is, and moves the end for inactivity on. Nothing about the
 * person is returned, only the two times. Signed out, the answer is 401 and the page goes to sign in.
 */
async function answer(request: Request, services: Parameters<typeof currentSession>[0], touch: boolean) {
  const { result, check, state } = await currentSession(services, request, touch);
  if (!result || check !== "passed" || !state) return Response.json({ signedIn: false }, { status: 401 });
  return Response.json({ signedIn: true, ...state }, { headers: { "Cache-Control": "no-store" } });
}

export async function loader({ request, context }: Route.LoaderArgs) {
  return answer(request, context.get(servicesContext), false);
}

export async function action({ request, context }: Route.ActionArgs) {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  return answer(request, context.get(servicesContext), true);
}
