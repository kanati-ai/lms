import { data, redirect } from "react-router";
import { ConnectPair, connectCard, SiteMark } from "~/components/connect-claude";
import { userTypeOf } from "~/config/permissions";
import { loadSettings } from "~/config/store.server";
import { claudePerson, refusalWords } from "~/server/claude.server";
import { servicesContext } from "~/server/services";
import { requireUser } from "~/server/session.server";
import type { Route } from "./+types/connect-refused";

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
  return [{ title: `Claude can't connect | ${loaderData?.siteName ?? "Kanati LMS"}` }];
}

/**
 * Where Claude's connection stops for someone signed in who may not connect it (decision 0015): their user type
 * doesn't include it, or connections are switched off. The reason is worked out again here from who is signed in,
 * never taken from the address, and nothing is handed back to Claude. Someone who can switch connections on is
 * given the way straight to the switch.
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const me = await requireUser(services, request);
  const who = await claudePerson(services, me.id);
  if (!who.refusal) throw redirect("/admin/claude");
  const settings = await loadSettings(services.db, services.siteName);
  const type = userTypeOf(me.role, settings.userTypes.custom);
  return data(
    {
      siteName: settings.site.name,
      logoKey: settings.branding.logoKey,
      name: me.name,
      userType: type.label,
      refusal: refusalWords(who.refusal, settings.userTypes.custom),
      canSwitchOn: who.refusal === "switched-off" && type.permissions.includes("settings.manage"),
    },
    { status: 403, headers: { "Cache-Control": "no-store" } },
  );
}

export default function ConnectRefused({ loaderData }: Route.ComponentProps) {
  const { siteName, logoKey, name, userType, refusal, canSwitchOn } = loaderData;
  return (
    <div className="k-plain flex items-center justify-center px-4 py-10">
      <div className={connectCard}>
        <div className="mb-6 flex items-center gap-3">
          <SiteMark logoKey={logoKey} className="h-11" />
          <span className="truncate text-base font-semibold tracking-tight">{siteName}</span>
        </div>
        <h1 className="mb-2 text-2xl font-semibold tracking-[-0.022em]">Claude can't connect for you</h1>
        <p className="mb-4 text-sm">
          Signed in as <strong>{name}</strong>, {userType.toLowerCase()}.
        </p>
        <ConnectPair siteName={siteName} logoKey={logoKey} />
        <p className="k-note k-note-bad mb-5" data-refusal="">
          {canSwitchOn ? "Claude connections are switched off on this site." : refusal}
        </p>
        <h2 className="mb-2 text-sm font-semibold">What you can do</h2>
        <ul className="mb-5 list-disc space-y-1 pl-5 text-sm text-(--tx2g)">
          {canSwitchOn ? (
            <li>
              As an administrator you can switch them on in Connect Claude, then start connecting again from
              Claude.
            </li>
          ) : (
            <li>If you need Claude to work with this site, ask one of its administrators.</li>
          )}
          <li>Otherwise close this page and go back to Claude. Nothing has been connected.</li>
        </ul>
        {canSwitchOn ? (
          <a href="/admin/claude" className="k-btn k-btn-pri w-full">
            Open Connect Claude
          </a>
        ) : (
          <a href="/home" className="k-btn k-btn-alt w-full">
            Go to {siteName}
          </a>
        )}
      </div>
    </div>
  );
}
