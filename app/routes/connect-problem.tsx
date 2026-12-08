import { data } from "react-router";
import { connectCard, SiteMark } from "~/components/connect-claude";
import { loadSettings } from "~/config/store.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/connect-problem";

export const handle = { bareLayout: true };

/**
 * The page is never kept by the browser: its answer depends on what has happened since (an approval already given,
 * say), so going Back to it asks the site again. A loader's own headers reach only the page's data, not the page
 * itself, so they are set here too.
 */
export function headers() {
  return { "Cache-Control": "no-store" };
}

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `Claude couldn't start connecting | ${loaderData?.siteName ?? "Kanati LMS"}` }];
}

/**
 * Where a connection that could not start ends up (decision 0015): the sign-in library sends the browser to its own
 * error address when the app asking is not one the site knows, or asks to send the answer somewhere it may not
 * (app/routes/api.auth.ts sends that here). The reason is said in plain words, with what to do next and a way back
 * to the site; nothing here links outside it.
 */
type Why = "unknown-app" | "elsewhere" | "expired" | "other";

/** The library's codes, in the cases a person can do something about. */
function problemOf(code: string | null): Why {
  if (code === "invalid_client" || code === "client_disabled" || code === "unauthorized_client")
    return "unknown-app";
  if (code === "invalid_redirect") return "elsewhere";
  // The site's own: the approval page found the request had run out of time.
  if (code === "expired") return "expired";
  return "other";
}

const WORDS: Record<Why, { said: string; next: string[] }> = {
  "unknown-app": {
    said: "This site doesn't know the app that asked to connect. Its details may have been cleared, for example after it was left unapproved for a day.",
    next: [
      "In Claude, remove this site's connector and add it again with the same address, then connect.",
      "If you didn't start this from Claude, close this page. Nothing has been connected.",
    ],
  },
  elsewhere: {
    said: "The app asked for the answer to go somewhere other than Claude or your own computer, so the site stopped it.",
    next: [
      "If you started this from Claude, remove this site's connector in Claude and add it again, then connect.",
      "If you didn't, close this page. Nothing has been connected.",
    ],
  },
  expired: {
    said: "This request to connect has run out of time, so nothing was connected.",
    next: [
      "Start connecting again from Claude.",
      "If you didn't start this from Claude, close this page. Nothing has been connected.",
    ],
  },
  other: {
    said: "Something in the request from the app wasn't right, so the site stopped it.",
    next: [
      "Start connecting again from Claude. If it keeps happening, remove this site's connector in Claude and add it again.",
      "If you didn't start this from Claude, close this page. Nothing has been connected.",
    ],
  },
};

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const settings = await loadSettings(services.db, services.siteName);
  const why = problemOf(new URL(request.url).searchParams.get("error"));
  return data(
    { siteName: settings.site.name, logoKey: settings.branding.logoKey, why },
    { status: 400, headers: { "Cache-Control": "no-store" } },
  );
}

export default function ConnectProblem({ loaderData }: Route.ComponentProps) {
  const { siteName, logoKey, why } = loaderData;
  const words = WORDS[why];
  return (
    <div className="k-plain flex items-center justify-center px-4 py-10">
      <div className={connectCard}>
        <div className="mb-6 flex items-center gap-3">
          <SiteMark logoKey={logoKey} className="h-11" />
          <span className="truncate text-base font-semibold tracking-tight">{siteName}</span>
        </div>
        <h1 className="mb-2 text-2xl font-semibold tracking-[-0.022em]">Claude couldn't start connecting</h1>
        <p className="k-note k-note-bad mb-5 mt-4" data-problem={why}>
          {words.said}
        </p>
        <h2 className="mb-2 text-sm font-semibold">What you can do</h2>
        <ul className="mb-5 list-disc space-y-1 pl-5 text-sm text-(--tx2g)">
          {words.next.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
        <a href="/" className="k-btn k-btn-alt w-full">
          Go to {siteName}
        </a>
      </div>
    </div>
  );
}
