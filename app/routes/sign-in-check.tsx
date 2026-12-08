import { useState } from "react";
import { data, Form, Link, redirect, type ShouldRevalidateFunction, useNavigation } from "react-router";
import { ConnectSteps } from "~/components/connect-claude";
import { PasskeyButton } from "~/components/passkey-button";
import { isOwnPath } from "~/config/next";
import { loadSettings } from "~/config/store.server";
import { qrcode } from "~/lib/outside/qr";
import { checkPasskey, hasPasskey, requestOptions } from "~/server/passkeys.server";
import { servicesContext } from "~/server/services";
import { currentSession, SIGNED_OUT_CLEAR } from "~/server/session.server";
import { checkCode, confirmSetUp, passed, setUpKey } from "~/server/sign-in-check.server";
import { appAddress } from "~/server/totp";
import type { Route } from "./+types/sign-in-check";

/**
 * The second sign-in check (decision 0034; docs/features/sign-in-and-sessions.md): after the emailed link, people
 * of the user types chosen in Settings set up an authenticator app once, then enter its code at each sign-in.
 * Nothing else on the site opens until this is passed.
 */

export const handle = { bareLayout: true };

export function meta() {
  return [{ title: "Multi-factor authentication" }];
}

const nextFrom = (v: string | null) => (v && isOwnPath(v) ? v : "/start");

/**
 * Part-way through connecting Claude (decision 0015): the connection carries on once the check is passed, so the
 * page says so, under the same steps bar as the connection's own two screens.
 */
const WAITING = {
  "set-up": "Claude's connection is waiting until your authenticator app is set up. Then you'll see",
  code: "Claude's connection is waiting for this code. Once it's right, you'll see",
  codes: "Claude's connection is waiting. Once you've kept these codes, continue and you'll see",
} as const;

function Connecting({ next, stage }: { next: string; stage: keyof typeof WAITING }) {
  if (!next.startsWith("/connect/continue")) return null;
  return (
    <>
      <ConnectSteps step={1} />
      <p className="k-note" data-connecting="">
        {WAITING[stage]} what Claude would be allowed to do, and decide.
      </p>
    </>
  );
}

/** The QR code for the app, as an SVG path (dark squares joined into bars along each row). */
function qrPath(text: string): { size: number; path: string } {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const size = qr.getModuleCount();
  let path = "";
  for (let r = 0; r < size; r++)
    for (let c = 0; c < size; c++) {
      if (!qr.isDark(r, c)) continue;
      let w = 1;
      while (c + w < size && qr.isDark(r, c + w)) w++;
      path += `M${c} ${r}h${w}v1h-${w}z`;
      c += w - 1;
    }
  return { size, path };
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { result, check } = await currentSession(services, request);
  if (!result) throw redirect("/");
  const url = new URL(request.url);
  const next = nextFrom(url.searchParams.get("next"));
  if (check === "passed") throw redirect(next);
  const siteName = (await loadSettings(services.db, services.siteName)).site.name;
  // Arriving straight from switching the check on in Settings, Sign-in and sessions.
  const saved = url.searchParams.get("saved") === "sessions";
  // A passkey or security key passes the check in place of a code (ASVS 4.0.3 V2.3.2).
  const passkey = await hasPasskey(services.db, result.user.id);
  if (check === "code") return { stage: "code" as const, next, siteName, saved, passkey };
  const key = await setUpKey(services.db, services.secret, result.user.id);
  if (!key) return { stage: "code" as const, next, siteName, saved, passkey };
  return {
    stage: "set-up" as const,
    next,
    siteName,
    saved,
    passkey,
    key: key.match(/.{1,4}/g)?.join(" ") ?? key,
    qr: qrPath(appAddress(key, siteName, result.user.email)),
  };
}

type Result =
  | { message: string }
  | { backupCodes: string[]; next: string; replaced?: boolean }
  | { passkeyOptions: unknown }
  | { passkeyMessage: string };

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { result } = await currentSession(services, request);
  if (!result) throw redirect("/");
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const next = nextFrom(String(form.get("next") ?? ""));
  if (intent === "sign-out") {
    const { headers } = await services.auth.api.signOut({ headers: request.headers, returnHeaders: true });
    headers.set("Clear-Site-Data", SIGNED_OUT_CLEAR);
    throw redirect("/", { headers });
  }
  const site = { baseURL: services.baseURL, siteName: services.siteName };
  const bound = { purpose: "check" as const, userId: result.user.id, sessionId: result.session.id };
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
    await passed(services.db, result.session.id);
    throw redirect(next);
  }
  const attempt = {
    userId: result.user.id,
    sessionId: result.session.id,
    code: String(form.get("code") ?? ""),
  };
  const r =
    intent === "set-up"
      ? await confirmSetUp(services.db, services.secret, attempt)
      : await checkCode(services.db, services.secret, attempt);
  if (!r.ok) {
    if (r.ended) throw redirect("/?error=check");
    return data<Result>({ message: r.message }, { status: 400 });
  }
  if (r.backupCodes)
    return data<Result>({
      backupCodes: r.backupCodes,
      next,
      ...(intent === "set-up" ? {} : { replaced: true }),
    });
  throw redirect(next);
}

/**
 * Once the app is set up the sign-in is passed, so reloading the page's details would move straight on. The backup
 * codes are shown only once: keep them on screen until the person chooses to continue.
 */
export const shouldRevalidate: ShouldRevalidateFunction = ({ actionResult, defaultShouldRevalidate }) =>
  actionResult && typeof actionResult === "object" && "backupCodes" in actionResult
    ? false
    : defaultShouldRevalidate;

/** Copy the codes, or save them as a text file, so they can go straight into a password manager or a safe place. */
function KeepCodes({ codes, siteName }: { codes: string[]; siteName: string }) {
  const [copied, setCopied] = useState(false);
  const text = `Backup codes for ${siteName}. Each one signs you in once instead of a code from your app.\n\n${codes.join("\n")}\n`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" className="k-btn" onClick={copy}>
        {copied ? "Copied" : "Copy the codes"}
      </button>
      <a
        className="k-btn"
        download="backup-codes.txt"
        href={`data:text/plain;charset=utf-8,${encodeURIComponent(text)}`}
      >
        Download as a text file
      </a>
      <span role="status" className="sr-only">
        {copied ? "The codes are copied." : ""}
      </span>
    </div>
  );
}

function CodeBox({ error }: { error?: string }) {
  return (
    <div className="space-y-1">
      <label htmlFor="code" className="k-label">
        Code
      </label>
      <input
        id="code"
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        // biome-ignore lint/a11y/noAutofocus: the only thing to do on this page is type the code.
        autoFocus
        required
        maxLength={24}
        className="k-field max-w-48 font-mono text-lg tracking-widest"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? "code-error" : "code-help"}
      />
      {error ? (
        <p id="code-error" role="alert" className="k-err">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function SignOut() {
  return (
    <Form method="post" reloadDocument>
      <input type="hidden" name="intent" value="sign-out" />
      <button type="submit" className="k-lnk min-h-11 cursor-pointer">
        Sign out
      </button>
    </Form>
  );
}

export default function SignInCheck({ loaderData, actionData }: Route.ComponentProps) {
  const busy = useNavigation().state !== "idle";
  const result = actionData as Result | undefined;
  const error = result && "message" in result ? result.message : undefined;

  if (result && "backupCodes" in result)
    return (
      <div className="k-plain k-solo">
        <div className="k-solo-card space-y-4">
          <p className="k-solo-brand">{loaderData.siteName}</p>
          <Connecting next={result.next} stage="codes" />
          <h1>Keep your backup codes</h1>
          <p className="k-solo-p">
            {result.replaced
              ? "Your backup codes have been replaced with longer, safer ones, and the old ones no longer work."
              : "Your app is set up, and stays set up even if you leave this page: from now on you sign in with a code from it."}{" "}
            If you ever lose your phone, each of these codes lets you sign in once instead of a code from the
            app. Keep them somewhere safe, such as a password manager. They won't be shown again.
          </p>
          <ul className="grid grid-cols-2 gap-2 font-mono text-base" aria-label="Backup codes">
            {result.backupCodes.map((c) => (
              <li key={c} className="rounded-lg bg-(--fill) px-3 py-2 text-center">
                {c}
              </li>
            ))}
          </ul>
          <KeepCodes codes={result.backupCodes} siteName={loaderData.siteName} />
          <Link to={result.next} className="k-btn k-btn-pri">
            I've kept them, continue
          </Link>
        </div>
      </div>
    );

  if (loaderData.stage === "set-up")
    return (
      <div className="k-plain k-solo">
        <div className="k-solo-card space-y-4">
          <p className="k-solo-brand">{loaderData.siteName}</p>
          <Connecting next={loaderData.next} stage="set-up" />
          <h1>Set up multi-factor authentication</h1>
          {loaderData.saved && (
            <p role="status" className="k-note k-note-ok">
              Sign-in and sessions saved. Multi-factor authentication is now on for you too: set it up here to
              carry on.
            </p>
          )}
          <p className="k-solo-p">
            To keep administration safe, this site asks for a code from an authenticator app each time you
            sign in. You do this once.
          </p>
          <ol className="list-decimal space-y-3 pl-5">
            <li>
              Open an authenticator app on your phone, such as the one built into your phone's passwords or
              any free authenticator app.
            </li>
            <li>
              Add an account, and scan this code:
              <svg
                viewBox={`-4 -4 ${loaderData.qr.size + 8} ${loaderData.qr.size + 8}`}
                className="mt-2 block size-48 rounded-lg bg-white"
                role="img"
                aria-label="QR code for your authenticator app"
              >
                <path d={loaderData.qr.path} fill="#000" />
              </svg>
              <span className="mt-2 block">
                Can't scan it? Type this key instead:{" "}
                <code className="font-mono font-semibold break-all select-all">{loaderData.key}</code>
              </span>
            </li>
            <li>Type the 6-digit code the app shows.</li>
          </ol>
          <Form method="post" className="space-y-3">
            <input type="hidden" name="intent" value="set-up" />
            <input type="hidden" name="next" value={loaderData.next} />
            <CodeBox error={error} />
            <p id="code-help" className="k-hint">
              The code changes every 30 seconds.
            </p>
            <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
              Check the code
            </button>
          </Form>
          {loaderData.passkey && (
            <PasskeyButton
              action="/sign-in/check"
              label="Use a passkey instead"
              extra={{ next: loaderData.next }}
            />
          )}
          <SignOut />
        </div>
      </div>
    );

  return (
    <div className="k-plain k-solo">
      <div className="k-solo-card space-y-4">
        <p className="k-solo-brand">{loaderData.siteName}</p>
        <Connecting next={loaderData.next} stage="code" />
        <h1>Enter your sign-in code</h1>
        {loaderData.saved && (
          <p role="status" className="k-note k-note-ok">
            Sign-in and sessions saved. Multi-factor authentication is now on for you too: enter a code to
            carry on.
          </p>
        )}
        <p className="k-solo-p">
          Open your authenticator app and type the 6-digit code it shows for this site.
        </p>
        <Form method="post" className="space-y-3">
          <input type="hidden" name="intent" value="code" />
          <input type="hidden" name="next" value={loaderData.next} />
          <CodeBox error={error} />
          <p id="code-help" className="k-hint">
            Lost your phone? Type one of your backup codes instead, or ask another administrator to reset your
            multi-factor authentication.
          </p>
          <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
            Sign in
          </button>
        </Form>
        {loaderData.passkey && (
          <PasskeyButton
            action="/sign-in/check"
            label="Use a passkey instead"
            extra={{ next: loaderData.next }}
          />
        )}
        <SignOut />
      </div>
    </div>
  );
}
