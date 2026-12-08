import { data } from "react-router";
import { loadSettings } from "~/config/store.server";
import { servicesContext } from "~/server/services";
import { finishSignIn } from "../flow.server";
import type { Route } from "./+types/return";

/**
 * Where people come back to from their organisation's login service, /sign-in/sso/<connection>/return
 * (decision 44): signed in and sent on, or told plainly what went wrong. "Page not found" while the hosting's
 * Integrations switch is off.
 */

export const handle = { bareLayout: true };

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `Sign-in didn't work | ${loaderData?.siteName ?? "Kanati LMS"}` }];
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const finished = await finishSignIn(services, request, params.slug);
  if (finished.done) throw finished.response;
  const settings = await loadSettings(services.db, services.siteName);
  return data(
    { siteName: settings.site.name, name: finished.name, kind: finished.kind, words: finished.words },
    { status: finished.status, headers: { "Cache-Control": "no-store" } },
  );
}

export default function SignInReturn({ loaderData }: Route.ComponentProps) {
  const { siteName, words } = loaderData;
  return (
    <div className="k-plain flex items-center justify-center px-4 py-10">
      <div className="k-card w-full max-w-[380px] px-8 py-8" data-sso-problem={loaderData.kind}>
        <p className="mb-8 truncate text-base font-semibold tracking-tight">{siteName}</p>
        <h1 className="mb-2 text-2xl font-semibold tracking-[-0.022em]">Sign-in didn't work</h1>
        <p role="alert" className="mb-6 text-sm leading-relaxed text-(--tx2)">
          {words}
        </p>
        <a href="/" className="k-btn k-btn-pri w-full">
          Back to sign-in
        </a>
        <p className="mt-6 text-center text-xs leading-relaxed text-(--tx2)">
          Can't sign in? Ask your administrator.
        </p>
      </div>
    </div>
  );
}
