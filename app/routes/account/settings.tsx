import { useState } from "react";
import { Form, useActionData, useNavigation } from "react-router";
import { secondaryButton } from "~/components/forms";
import { accountTile } from "~/components/learner-tiles";
import { PasskeyButton } from "~/components/passkey-button";
import { loadSettings } from "~/config/store.server";
import type { FrameHandle } from "~/lib/frame";
import { signedInDevices, signOutAllDevices, signOutDevice } from "~/server/devices.server";
import { requireFreshProof } from "~/server/fresh-proof.server";
import { helpHintsOn, setHelpHints } from "~/server/help-hints.server";
import { addPasskey, listPasskeys, registrationOptions, removePasskey } from "~/server/passkeys.server";
import { servicesContext } from "~/server/services";
import { currentSession, readOnly, requireUser } from "~/server/session.server";
import type { Route } from "./+types/settings";

export const handle: FrameHandle = { title: "Account settings", frame: { title: "heading" } };

export function meta() {
  return [{ title: "Account settings" }];
}

async function me(services: Parameters<typeof requireUser>[0], request: Request) {
  const user = await requireUser(services, request);
  const { result } = await currentSession(services, request);
  return { user, sessionId: result?.session.id ?? null };
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { user, sessionId } = await me(services, request);
  return {
    email: user.email,
    linkMinutes: (await loadSettings(services.db, services.siteName)).sessions.linkMinutes,
    devices: await signedInDevices(services.db, user.id, sessionId),
    hintsOn: await helpHintsOn(services.db, user.id),
    passkeys: (await listPasskeys(services.db, user.id)).map((k) => ({
      id: k.id,
      name: k.name,
      added: k.createdAt.toISOString(),
      used: k.lastUsedAt?.toISOString() ?? null,
    })),
  };
}

/**
 * Signing out other devices, and adding or removing a passkey, change how the person's account is reached: each asks
 * for fresh proof that it is them first (ASVS 4.0.3 V3.3.4, V2.5.x), on the confirm page, which brings them back.
 */
const PROVE_FIRST = new Set(["one", "others", "passkey-options", "passkey-add", "passkey-remove"]);

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { user, sessionId } = await me(services, request);
  const actor = { id: user.id, kind: "person" as const };
  const form = await request.formData();
  // Help hints (docs/features/context-help.md): the person's own choice, for every page they see.
  if (form.get("intent") === "hints") {
    if (readOnly(user)) return { hints: "Nothing can be changed here." };
    const on = form.get("hints") === "on";
    await setHelpHints(services.db, user.id, on);
    return {
      hints: on
        ? "Saved. Help hints are shown beside the trickier parts of pages."
        : "Saved. Help hints are hidden; Need help? stays at the foot of every page.",
    };
  }
  const intent = String(form.get("intent") ?? "others");
  if (readOnly(user)) return { message: "Nothing can be changed here." };
  if (PROVE_FIRST.has(intent)) await requireFreshProof(services, request, "/account/settings");
  if (!sessionId) return { message: "Sign in again to do that." };
  const site = { baseURL: services.baseURL, siteName: services.siteName };
  if (intent === "passkey-options")
    return { passkeyOptions: await registrationOptions(services.db, site, user, sessionId) };
  if (intent === "passkey-add") {
    let credential: unknown = null;
    try {
      credential = JSON.parse(String(form.get("credential") ?? "").slice(0, 20_000));
    } catch {
      // Refused as not a passkey's answer.
    }
    const r = await addPasskey(
      services.db,
      site,
      user,
      sessionId,
      credential,
      String(form.get("name") ?? ""),
    );
    return r.ok ? { passkeyDone: r.message } : { passkeyMessage: r.message };
  }
  if (intent === "passkey-remove") {
    const r = await removePasskey(services.db, actor, user.id, String(form.get("passkeyId") ?? ""));
    return { keys: r.message };
  }
  if (intent === "one") {
    const id = String(form.get("sessionId") ?? "");
    if (id === sessionId) return { message: "To sign out of this device, use Sign out." };
    return { message: (await signOutDevice(services.db, actor, "self", user.id, id)).message };
  }
  const r = await signOutAllDevices(services.db, actor, "self", user.id, sessionId);
  return { message: `${r.message} You're still signed in here.` };
}

const TZ = "Europe/London";
function lastActive(iso: string, current: boolean) {
  if (current) return "Now";
  const d = new Date(iso);
  const minutes = Math.round((Date.now() - d.getTime()) / 60_000);
  if (minutes < 60) return minutes <= 1 ? "A minute ago" : `${minutes} minutes ago`;
  const date = d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: TZ });
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: TZ });
  return `${date}, ${time}`;
}

export default function AccountSettings({ loaderData }: Route.ComponentProps) {
  const result = useActionData<typeof action>() as
    | { message?: string; hints?: string; keys?: string }
    | undefined;
  const busy = useNavigation().state !== "idle";
  const others = loaderData.devices.filter((d) => !d.current);
  return (
    <>
      <section aria-labelledby="email-heading" className={accountTile}>
        <h2 id="email-heading" className="k-dth">
          Email address
        </h2>
        <p>{loaderData.email}</p>
        <p className="k-acc-small">
          To change it, ask your administrator. It's also where your sign-in links are sent.
        </p>
      </section>
      <section aria-labelledby="hints-heading" className={accountTile}>
        <h2 id="hints-heading" className="k-dth">
          Help hints
        </h2>
        <Form method="post" className="k-acc-form" key={String(loaderData.hintsOn)}>
          <input type="hidden" name="intent" value="hints" />
          <div className="k-acc-row">
            <span>
              <label htmlFor="hints" className="block font-semibold">
                Show help hints
              </label>
              <span id="hints-about" className="k-acc-small block">
                Small help icons beside the trickier parts of a page, each with a short explanation. Need
                help? at the foot of every page stays either way.
              </span>
            </span>
            <input
              id="hints"
              type="checkbox"
              name="hints"
              value="on"
              defaultChecked={loaderData.hintsOn}
              aria-describedby="hints-about"
              className="k-switch flex-none"
            />
          </div>
          <p>
            <button type="submit" disabled={busy} className={secondaryButton}>
              Save
            </button>
          </p>
          {result?.hints && (
            <p role="status" className="k-acc-saved">
              {result.hints}
            </p>
          )}
        </Form>
      </section>
      <Passkeys keys={loaderData.passkeys} said={result?.keys} busy={busy} />
      <section aria-labelledby="signin-heading" className={accountTile}>
        <h2 id="signin-heading" className="k-dth">
          Where you're signed in
        </h2>
        <p>
          You sign in with a link emailed to your address. Each link works once and expires after{" "}
          {loaderData.linkMinutes} minutes. There's no password to remember or reset.
        </p>
        <div className="relative overflow-x-auto">
          <table className="k-acc-table">
            <caption className="sr-only">Devices you're signed in on</caption>
            <thead>
              <tr>
                <th scope="col">Device and browser</th>
                <th scope="col">Last active</th>
                <th scope="col">
                  <span className="sr-only">Action</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {loaderData.devices.map((d) => (
                <tr key={d.id}>
                  <td>
                    {d.device}
                    {d.current && <span className="k-tag ml-2">This device</span>}
                  </td>
                  <td>{lastActive(d.lastActive, d.current)}</td>
                  <td className="text-right">
                    {!d.current && (
                      <Form method="post">
                        <input type="hidden" name="intent" value="one" />
                        <input type="hidden" name="sessionId" value={d.id} />
                        <button
                          type="submit"
                          disabled={busy}
                          aria-label={`Sign out: ${d.device}`}
                          className="k-acc-out"
                        >
                          Sign out
                        </button>
                      </Form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {others.length > 0 && (
          <Form method="post">
            <input type="hidden" name="intent" value="others" />
            <button type="submit" disabled={busy} className={secondaryButton}>
              Sign out of all other devices
            </button>
          </Form>
        )}
        {result?.message && (
          <p role="status" className="k-acc-saved">
            {result.message}
          </p>
        )}
        <p className="k-acc-small">
          If you see a device you don't recognise, sign it out and tell your administrator.
        </p>
      </section>
    </>
  );
}

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: TZ,
  });

/** Passkeys and security keys (ASVS 4.0.3 V2.3.2): add one to sign in without an emailed link, or remove one. */
function Passkeys({
  keys,
  said,
  busy,
}: {
  keys: { id: string; name: string; added: string; used: string | null }[];
  said?: string;
  busy: boolean;
}) {
  const [name, setName] = useState("");
  return (
    <section aria-labelledby="passkeys-heading" className={accountTile}>
      <h2 id="passkeys-heading" className="k-dth">
        Passkeys and security keys
      </h2>
      <p>
        A passkey signs you in without waiting for an email: your phone, computer or security key checks it's
        you with your fingerprint, face or PIN. It also counts as multi-factor authentication.
      </p>
      {keys.length > 0 && (
        <ul className="space-y-2" aria-label="Your passkeys">
          {keys.map((k) => (
            <li key={k.id} className="k-acc-row">
              <span>
                <span className="block font-semibold">{k.name}</span>
                <span className="k-acc-small block">
                  Added {day(k.added)}
                  {k.used ? `, last used ${day(k.used)}` : ", not used yet"}
                </span>
              </span>
              <Form method="post">
                <input type="hidden" name="intent" value="passkey-remove" />
                <input type="hidden" name="passkeyId" value={k.id} />
                <button type="submit" disabled={busy} aria-label={`Remove: ${k.name}`} className="k-acc-out">
                  Remove
                </button>
              </Form>
            </li>
          ))}
        </ul>
      )}
      <div className="space-y-1">
        <label htmlFor="passkey-name" className="k-label">
          Name for a new passkey
        </label>
        <input
          id="passkey-name"
          className="k-field"
          maxLength={60}
          placeholder="My phone"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <PasskeyButton
        action="/account/settings"
        label="Add a passkey"
        make
        answerIntent="passkey-add"
        extra={{ name }}
        className={secondaryButton}
      />
      {said && (
        <p role="status" className="k-acc-saved">
          {said}
        </p>
      )}
    </section>
  );
}
