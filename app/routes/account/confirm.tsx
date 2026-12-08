import { data, Form, Link, redirect, useNavigation } from "react-router";
import { PasskeyButton } from "~/components/passkey-button";
import { safeNext } from "~/config/next";
import { loadSettings } from "~/config/store.server";
import { emailConfirmLink, FRESH_MINUTES, takeConfirmLink } from "~/server/fresh-proof.server";
import { checkPasskey, hasPasskey, requestOptions } from "~/server/passkeys.server";
import { servicesContext } from "~/server/services";
import { currentSession, requireUser } from "~/server/session.server";
import { checkCode, hasCheck, proved } from "~/server/sign-in-check.server";
import type { Route } from "./+types/confirm";

/**
 * Confirm it's you (ASVS 4.0.3 V3.3.4 and V4.3.3; app/server/fresh-proof.server.ts): before the riskiest actions the
 * person proves who they are again, with the strongest way they have, and comes back to what they were doing.
 */

export const handle = { bareLayout: true };

export function meta() {
  return [{ title: "Confirm it's you" }];
}

async function signedIn(services: Parameters<typeof requireUser>[0], request: Request) {
  const me = await requireUser(services, request);
  if (me.viewOnly)
    throw data("Nothing can be changed while you view the site as someone else.", { status: 403 });
  const { result } = await currentSession(services, request);
  if (!result) throw redirect("/");
  return { me, sessionId: result.session.id };
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { me, sessionId } = await signedIn(services, request);
  const url = new URL(request.url);
  const token = url.searchParams.get("token");
  const next = safeNext(url.searchParams.get("next"), "/home");
  const siteName = (await loadSettings(services.db, services.siteName)).site.name;
  const ways = { app: await hasCheck(services.db, me.id), passkey: await hasPasskey(services.db, me.id) };
  if (token) {
    const r = await takeConfirmLink(services, token, sessionId);
    if (r.ok) throw redirect(r.next);
    return { siteName, next, ways, problem: r.message, email: me.email, minutes: FRESH_MINUTES };
  }
  return { siteName, next, ways, problem: null as string | null, email: me.email, minutes: FRESH_MINUTES };
}

type Result = { message?: string; sent?: boolean; passkeyOptions?: unknown; passkeyMessage?: string };

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { me, sessionId } = await signedIn(services, request);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const next = safeNext(String(form.get("next") ?? ""), "/home");
  const site = { baseURL: services.baseURL, siteName: services.siteName };
  const bound = { purpose: "confirm" as const, userId: me.id, sessionId };
  if (intent === "code") {
    const r = await checkCode(
      services.db,
      services.secret,
      { userId: me.id, sessionId, code: String(form.get("code") ?? "") },
      { passSession: false },
    );
    if (!r.ok) {
      if (r.ended) throw redirect("/?error=check");
      return data<Result>({ message: r.message }, { status: 400 });
    }
    throw redirect(next);
  }
  if (intent === "passkey-options")
    return data<Result>({ passkeyOptions: await requestOptions(services.db, site, bound) });
  if (intent === "passkey") {
    let credential: unknown = null;
    try {
      credential = JSON.parse(String(form.get("credential") ?? "").slice(0, 20_000));
    } catch {
      // Refused below.
    }
    const r = await checkPasskey(services.db, site, bound, credential);
    if (!r.ok) return data<Result>({ passkeyMessage: r.message }, { status: 400 });
    await proved(services.db, sessionId);
    throw redirect(next);
  }
  if (intent === "email") {
    // Only for people with neither an app nor a passkey: anyone with one proves it with that, the stronger way.
    if ((await hasCheck(services.db, me.id)) || (await hasPasskey(services.db, me.id)))
      return data<Result>({ message: "Use your authenticator app or passkey to confirm." }, { status: 400 });
    await emailConfirmLink(services, me, sessionId, next);
    return data<Result>({ sent: true });
  }
  return data<Result>({ message: "That isn't recognised." }, { status: 400 });
}

export default function Confirm({ loaderData, actionData }: Route.ComponentProps) {
  const busy = useNavigation().state !== "idle";
  const result = actionData as Result | undefined;
  const { ways, next } = loaderData;
  return (
    <div className="k-plain k-solo">
      <div className="k-solo-card space-y-4">
        <p className="k-solo-brand">{loaderData.siteName}</p>
        <h1>Confirm it's you</h1>
        {loaderData.problem && (
          <p role="alert" className="k-err">
            {loaderData.problem}
          </p>
        )}
        <p className="k-solo-p">
          What you are about to do changes how you or others get in, so first show it's still you. You won't
          be asked again for {loaderData.minutes} minutes.
        </p>
        {ways.passkey && (
          <PasskeyButton action="/account/confirm" label="Use your passkey" extra={{ next }} />
        )}
        {ways.app && (
          <Form method="post" className="space-y-3">
            <input type="hidden" name="intent" value="code" />
            <input type="hidden" name="next" value={next} />
            <div className="space-y-1">
              <label htmlFor="code" className="k-label">
                Code from your authenticator app
              </label>
              <input
                id="code"
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                required
                maxLength={24}
                className="k-field max-w-48 font-mono text-lg tracking-widest"
                aria-invalid={result?.message ? true : undefined}
                aria-describedby={result?.message ? "code-error" : undefined}
              />
              {result?.message && (
                <p id="code-error" role="alert" className="k-err">
                  {result.message}
                </p>
              )}
            </div>
            <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
              Confirm
            </button>
          </Form>
        )}
        {!ways.app && !ways.passkey && (
          <Form method="post" className="space-y-3">
            <input type="hidden" name="intent" value="email" />
            <input type="hidden" name="next" value={next} />
            {result?.sent ? (
              <p role="status" className="k-note k-note-ok">
                We've emailed a link to {loaderData.email}. Open it in this browser within 10 minutes to carry
                on.
              </p>
            ) : (
              <>
                <p>We'll email a link to {loaderData.email}. Open it in this browser to carry on.</p>
                <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
                  Email me a link
                </button>
              </>
            )}
            {result?.message && (
              <p role="alert" className="k-err">
                {result.message}
              </p>
            )}
          </Form>
        )}
        <Link to={next} className="k-lnk inline-flex min-h-11 items-center">
          Go back without doing it
        </Link>
      </div>
    </div>
  );
}
