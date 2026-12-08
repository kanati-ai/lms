import { eq } from "drizzle-orm";
import { useEffect } from "react";
import { data, Form, redirect, useNavigation } from "react-router";
import { ConnectPair, ConnectSteps, connectCard, Reassure, SiteMark } from "~/components/connect-claude";
import { userTypeOf } from "~/config/permissions";
import { loadSettings } from "~/config/store.server";
import { oauthClient } from "~/db/schema";
import { claudePerson, refusalWords } from "~/server/claude.server";
import {
  recordConnection,
  recordRefusal,
  requestAnswered,
  requestFingerprint,
} from "~/server/claude-connect.server";
import { servicesContext } from "~/server/services";
import { requireUser } from "~/server/session.server";
import type { Route } from "./+types/connect-approve";

export const handle = { bareLayout: true };

/**
 * The page is never kept by the browser: its answer depends on what has happened since (an approval already given,
 * say), so going Back to it asks the site again. A loader's own headers reach only the page's data, not the page
 * itself, so they are set here too.
 */
export function headers() {
  return { "Cache-Control": "no-store" };
}

export function meta() {
  return [{ title: "Connect Claude" }];
}

/**
 * Approving Claude's connection (decision 0015). The sign-in library sends the person here with its signed request;
 * approving or refusing hands that request back to it, which then returns to Claude.
 */
function hostOf(uri: string | null): string | null {
  try {
    return uri ? new URL(uri).host : null;
  } catch {
    return null;
  }
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const me = await requireUser(services, request);
  const params = new URL(request.url).searchParams;
  const [client] = await services.db
    .select({ name: oauthClient.name })
    .from(oauthClient)
    .where(eq(oauthClient.clientId, params.get("client_id") ?? ""));
  const who = await claudePerson(services, me.id);
  const settings = await loadSettings(services.db, services.siteName);
  // Back to this page after Allow or Don't allow: the request has been answered, so it says how and offers nothing
  // to press.
  const answered = await requestAnswered(services.db, me.id, await requestFingerprint(params));
  return data(
    {
      answered,
      siteName: settings.site.name,
      logoKey: settings.branding.logoKey,
      clientName: client?.name || "Claude",
      // Where approving returns to, so the person can see it is Claude (security review S6).
      returnsTo: hostOf(params.get("redirect_uri")),
      name: me.name,
      userType: userTypeOf(me.role, settings.userTypes.custom).label,
      refusal: who.refusal ? refusalWords(who.refusal, settings.userTypes.custom) : null,
      canSettings: who.person?.access.permissions.includes("settings.manage") ?? false,
    },
    // Never kept by the browser, so Back asks again and finds the request already answered.
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const me = await requireUser(services, request);
  const form = await request.formData();
  const who = await claudePerson(services, me.id);
  const params = new URL(request.url).searchParams;
  const fingerprint = await requestFingerprint(params);
  // A request already answered, either way, is not answered again: no code for Claude, no notice.
  if (await requestAnswered(services.db, me.id, fingerprint))
    throw redirect(`/connect/approve?${params.toString()}`);
  // Anyone who may not connect can only refuse.
  const accept = form.get("decision") === "allow" && who.person !== null;
  // Through the sign-in library's own endpoint, as a browser would call it: it needs the full request.
  const response = await services.auth.handler(
    new Request(`${services.baseURL}/api/auth/oauth2/consent`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        cookie: request.headers.get("cookie") ?? "",
        origin: services.baseURL,
      },
      body: JSON.stringify({ accept, oauth_query: new URL(request.url).search.slice(1) }),
    }),
  );
  const result = (await response.json().catch(() => ({}))) as { url?: string };
  if (!response.ok || !result?.url) throw redirect("/connect/problem?error=expired");
  const [client] = await services.db
    .select({ name: oauthClient.name })
    .from(oauthClient)
    .where(eq(oauthClient.clientId, params.get("client_id") ?? ""));
  const app = client?.name || "Claude";
  const returnsTo = hostOf(params.get("redirect_uri"));
  if (accept)
    await recordConnection(services.db, me, {
      app,
      returnsTo,
      clientId: params.get("client_id") ?? undefined,
      request: fingerprint,
    });
  else await recordRefusal(services.db, me, { app, returnsTo, request: fingerprint });
  throw redirect(result.url);
}

export default function ConnectApprove({ loaderData }: Route.ComponentProps) {
  const { siteName, logoKey, clientName, name, userType, refusal, canSettings, returnsTo, answered } =
    loaderData;
  const busy = useNavigation().state !== "idle";
  const button = "k-btn w-full";
  // A browser may still show the page as it was left when Back is pressed (its back-forward cache), with Allow
  // live after the request was answered: it is asked for afresh instead, so it says how the request was answered.
  useEffect(() => {
    const again = (e: PageTransitionEvent) => {
      if (e.persisted) window.location.reload();
    };
    window.addEventListener("pageshow", again);
    return () => window.removeEventListener("pageshow", again);
  }, []);
  if (answered)
    return (
      <div className="k-plain flex items-center justify-center px-4 py-10">
        <div className={connectCard}>
          <div className="mb-6 flex items-center gap-3">
            <SiteMark logoKey={logoKey} className="h-11" />
            <span className="truncate text-base font-semibold tracking-tight">{siteName}</span>
          </div>
          <ConnectSteps step={2} />
          <h1 className="mb-2 text-2xl font-semibold tracking-[-0.022em]">
            {answered === "allowed" ? `You've already allowed ${clientName}` : "You refused this connection"}
          </h1>
          <p className="mb-4 text-sm">
            Signed in as <strong>{name}</strong>, {userType.toLowerCase()}.
          </p>
          <ConnectPair siteName={siteName} logoKey={logoKey} />
          {answered === "allowed" ? (
            <p className="k-note k-note-ok mb-5" data-already-allowed="">
              You allowed this connection, so there's nothing more to do here. Close this page and go back to
              Claude.
            </p>
          ) : (
            <p className="k-note mb-5" data-already-refused="">
              You didn't allow this request, so {clientName} was given nothing. To connect after all, start
              connecting again from Claude. Otherwise close this page.
            </p>
          )}
          <a href="/home" className={`${button} k-btn-alt`}>
            Go to {siteName}
          </a>
        </div>
      </div>
    );
  return (
    <div className="k-plain flex items-center justify-center px-4 py-10">
      <div className={connectCard}>
        <div className="mb-6 flex items-center gap-3">
          <SiteMark logoKey={logoKey} className="h-11" />
          <span className="truncate text-base font-semibold tracking-tight">{siteName}</span>
        </div>
        <ConnectSteps step={2} />
        <h1 className="mb-2 text-2xl font-semibold tracking-[-0.022em]">
          {refusal ? `${clientName} can't connect for you` : `Allow ${clientName} to work for you here?`}
        </h1>
        <p className="mb-4 text-sm">
          Signed in as <strong>{name}</strong>, {userType.toLowerCase()}.
          {returnsTo ? (
            <>
              {" "}
              Afterwards you go back to <strong data-returns-to="">{returnsTo}</strong>.
            </>
          ) : null}
        </p>
        <ConnectPair siteName={siteName} logoKey={logoKey} />
        {refusal ? (
          <p role="alert" className="k-note k-note-bad mb-5">
            {refusal}
          </p>
        ) : (
          <>
            <p className="mb-2 text-sm font-semibold">If you allow it, {clientName} can:</p>
            <ul className="mb-5 list-disc space-y-1 pl-5 text-sm text-(--tx2g)">
              <li>look up courses, groups, people, progress{canSettings ? " and settings" : ""}</li>
              <li>prepare changes, such as enrolments{canSettings ? " or settings" : ""}</li>
            </ul>
            <Reassure
              title="You stay in control"
              items={[
                `${clientName} can only see and do what you can.`,
                "Nothing changes until you check and save it here, and every saved change can be undone.",
                "Disconnect any time in Settings, Integrations, Connect Claude. It also ends by itself after 90 days unused.",
              ]}
            />
          </>
        )}
        <Form method="post" className="space-y-2">
          {!refusal && (
            <button
              type="submit"
              name="decision"
              value="allow"
              className={`${button} k-btn-pri`}
              disabled={busy}
            >
              Allow
            </button>
          )}
          <button
            type="submit"
            name="decision"
            value="deny"
            className={`${button} k-btn-alt`}
            disabled={busy}
          >
            {refusal ? "Back to Claude" : "Don't allow"}
          </button>
        </Form>
      </div>
    </div>
  );
}
