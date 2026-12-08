import { data, redirect } from "react-router";
import { safeNext } from "~/config/next";
import { checkPasskey, requestOptions } from "~/server/passkeys.server";
import { servicesContext } from "~/server/services";
import { passed } from "~/server/sign-in-check.server";
import type { Route } from "./+types/sign-in-passkey";

/**
 * Signing in with a passkey or security key (ASVS 4.0.3 V2.3.2; docs/features/sign-in-and-sessions.md), offered on
 * the sign-in page beside the emailed link. The key checks it is the person (a PIN, fingerprint or face) as well as
 * being something they hold, so a sign-in with it also passes the second sign-in check.
 */

export async function loader() {
  throw redirect("/");
}

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  if (services.demoVisitors)
    return data({ passkeyMessage: "Passkeys aren't used on this demonstration." }, 404);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const site = { baseURL: services.baseURL, siteName: services.siteName };
  if (intent === "options")
    return data({ passkeyOptions: await requestOptions(services.db, site, { purpose: "sign-in" }) });
  if (intent !== "verify" && intent !== "passkey") return data({ passkeyMessage: "Not recognised." }, 400);
  let credential: unknown = null;
  try {
    credential = JSON.parse(String(form.get("credential") ?? "").slice(0, 20_000));
  } catch {
    // Refused below as not a passkey's answer.
  }
  const r = await checkPasskey(services.db, site, { purpose: "sign-in" }, credential);
  if (!r.ok) return data({ passkeyMessage: r.message }, 400);
  let entered: { headers: Headers; response: { sessionId: string } };
  try {
    entered = await services.auth.api.enterWithPasskey({
      body: { userId: r.userId },
      headers: request.headers,
      returnHeaders: true,
    });
  } catch {
    // A deactivated person, or one whose organisation signs them in through its own login service.
    return data({ passkeyMessage: "You can't sign in here with a passkey. Ask your administrator." }, 403);
  }
  await passed(services.db, entered.response.sessionId);
  throw redirect(safeNext(String(form.get("next") ?? ""), "/start"), { headers: entered.headers });
}
