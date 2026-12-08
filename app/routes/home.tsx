import { useEffect, useState } from "react";
import { data, Form, redirect, useActionData, useNavigation } from "react-router";
import { ConnectPair, ConnectSteps, connectCard, Reassure } from "~/components/connect-claude";
import { PasskeyButton } from "~/components/passkey-button";
import { VISITOR_ACCOUNTS, type VisitorKind } from "~/config/demo-visitors";
import { safeNext } from "~/config/next";
import { loadSettings } from "~/config/store.server";
import { type SignInChoice, signInButtons, signInChoice } from "~/integrations/sso/points.server";
import { forgetAll } from "~/lib/trail";
import { visitorEntryAction } from "~/server/demo/visitors.server";
import { currentVersion } from "~/server/policies.server";
import { servicesContext } from "~/server/services";
import { getUser } from "~/server/session.server";
import { requestSignInLink, type SignInRequestResult } from "~/server/sign-in.server";
import type { Route } from "./+types/home";

// The landing page is the sign-in screen, shown without the site header.
export const handle = { bareLayout: true };

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `Sign in | ${loaderData?.siteName ?? "Kanati LMS"}` }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const params = new URL(request.url).searchParams;
  // Where they were going before being asked to sign in (docs/features/learner-journey.md, section 4).
  const next = safeNext(params.get("next"), "");
  if (await getUser(services, request)) throw redirect(next || "/start");
  const settings = await loadSettings(services.db, services.siteName);
  const error = params.get("error");
  const after = Number(params.get("after"));
  return {
    next,
    idle: params.get("signedOut") === "idle" ? Math.max(after || 0, 0) : null,
    linkMinutes: settings.sessions.linkMinutes,
    selfSignUp: settings.sessions.selfSignUp,
    siteName: settings.site.name,
    logoKey: settings.branding.logoKey,
    logoAlt: settings.branding.logoAlt,
    // The organisation's picture behind the sign-in card, at its focal point (docs/features/branding.md).
    picture: settings.branding.pictureKey
      ? { key: settings.branding.pictureKey, x: settings.branding.pictureX, y: settings.branding.pictureY }
      : null,
    // The organisation's own welcome (Settings, Site and branding), shown above the sign-in form.
    welcome: settings.welcome,
    linkProblem: error
      ? error === "busy"
        ? ("busy" as const)
        : error === "check"
          ? ("check" as const)
          : error === "failed_to_create_session"
            ? ("sso" as const)
            : ("expired" as const)
      : null,
    // Single sign-on (decision 44): a button for each connection not tied to email domains. Empty while the
    // Integrations package is off.
    ssoButtons: await signInButtons(services),
    // The visitor demo (decision 0030): three ways in instead of an email box.
    visitors: Boolean(services.demoVisitors),
    published: {
      terms: Boolean(await currentVersion(services.db, "terms")),
      privacy: Boolean(await currentVersion(services.db, "privacy")),
    },
  };
}

/** The sign-in page's answer: the emailed link's, or the organisation's own sign-in for the domain typed. */
type HomeResult =
  | SignInRequestResult
  | { sent: false; sso: NonNullable<SignInChoice>; email: string; error: null; status: 200 };

export async function action({ request, context }: Route.ActionArgs) {
  const form = await request.formData();
  const services = context.get(servicesContext);
  // The visitor demo signs no one in by email: only the three ways in, which its rules let through.
  if (services.demoVisitors) {
    const { message } = await visitorEntryAction(services, request, form.get("as"));
    const refused: SignInRequestResult = { sent: false, email: "", error: message, status: 400 };
    return data(refused, { status: 400 });
  }
  const typed = String(form.get("email") ?? "");
  // An address in a domain whose organisation signs its people in itself is offered that sign-in instead
  // (decision 44). Said for the domain, whoever the person is, so it reveals nothing about who has an account; an
  // emailed link is sent only when the connection allows it and the person asks for one.
  const sso = await signInChoice(services, typed);
  if (sso && !(sso.allowLink && form.get("intent") === "link")) {
    const answer: HomeResult = {
      sent: false,
      sso,
      email: typed.trim().toLowerCase(),
      error: null,
      status: 200,
    };
    return data(answer, { status: 200 });
  }
  const result: HomeResult = await requestSignInLink(
    services,
    request,
    typed,
    safeNext(String(form.get("next") ?? ""), "/start"),
  );
  return data(result, { status: result.status });
}

const idleWords = (m: number) =>
  m % 1440 === 0
    ? `${m / 1440} ${m === 1440 ? "day" : "days"}`
    : m % 60 === 0
      ? `${m / 60} ${m === 60 ? "hour" : "hours"}`
      : `${m} minutes`;

// A centred pane on the neutral window (docs/features/learner-design.md, section 9).
const card = "k-so max-w-[380px]";
const muted = "text-(--ink2)";
const secondary = "k-btn k-btn-alt w-full";

/** Seconds before "Send it again" is offered, so a link that is on its way is not replaced at once. */
const RESEND_AFTER = 30;

function useCountdown(from: number, key: unknown) {
  const [left, setLeft] = useState(from);
  // biome-ignore lint/correctness/useExhaustiveDependencies: restart the count for each new email sent
  useEffect(() => {
    setLeft(from);
    const timer = setInterval(() => setLeft((n) => (n > 0 ? n - 1 : 0)), 1000);
    return () => clearInterval(timer);
  }, [from, key]);
  return left;
}

/** The visitor demo's sign-in card: who to look around as, each one button (decision 0030). */
function VisitorWays({ brand, message }: { brand: React.ReactNode; message: string | null }) {
  const going = useNavigation();
  const as = going.formData?.get("as");
  return (
    <div className={card} data-visitor-ways="">
      {brand}
      <h1 className="mb-2">Look around the demo</h1>
      <p className={`mb-6 ${muted}`}>
        Choose who to be. Everyone here is made up, and nothing you do is saved, so try anything.
      </p>
      {message && (
        <p role="alert" className="k-note k-note-warn mb-5">
          {message}
        </p>
      )}
      <ul className="space-y-3">
        {(Object.keys(VISITOR_ACCOUNTS) as VisitorKind[]).map((kind) => {
          const a = VISITOR_ACCOUNTS[kind];
          return (
            <li key={kind}>
              <Form method="post">
                <input type="hidden" name="intent" value="enter" />
                <input type="hidden" name="as" value={kind} />
                <button
                  type="submit"
                  className={`${kind === "admin" ? "k-btn k-btn-pri" : "k-btn k-btn-alt"} w-full`}
                  aria-describedby={`way-${kind}`}
                  disabled={going.state !== "idle"}
                >
                  {as === kind ? "Opening…" : a.label}
                </button>
              </Form>
              <p id={`way-${kind}`} className={`mt-2 text-center text-[0.8125rem] ${muted}`}>
                {a.name}: {a.hint}
              </p>
            </li>
          );
        })}
      </ul>
      <p className={`mt-6 text-center text-xs leading-relaxed ${muted}`}>
        No email or password. Your visit ends when you close the browser, or after two hours.
      </p>
      <p className={`mt-2 text-center text-xs ${muted}`}>
        <a href="/accessibility">Accessibility</a> · <a href="/ai">How this site uses AI</a>
      </p>
    </div>
  );
}

export default function Home({ loaderData }: Route.ComponentProps) {
  const { siteName, logoKey, logoAlt, linkProblem, idle, linkMinutes, selfSignUp, next, welcome, picture } =
    loaderData;
  const result = useActionData<typeof action>() as HomeResult | undefined;
  const sso = result && "sso" in result ? result.sso : null;
  const startWith = (start: string) => (next ? `${start}?next=${encodeURIComponent(next)}` : start);
  const sending = useNavigation().state !== "idle";
  const resendIn = useCountdown(RESEND_AFTER, result);
  // Signing in on the way to connecting Claude: step 1 of the two connection screens (decision 0015).
  const connecting = next.startsWith("/connect/continue");
  const fieldError = result && !result.sent ? result.error : null;
  // This page is only ever shown signed out: whatever a session left in the tab's storage goes (ASVS 8.2.3), whether
  // the person signed out, their session timed out or it was ended elsewhere. Display choices stay.
  useEffect(() => forgetAll(window), []);

  const brand = (
    <div className="mb-8 flex items-center gap-3">
      {logoKey ? (
        <img
          src={`/files/${logoKey}`}
          alt={logoAlt === siteName ? "" : logoAlt}
          className="h-9 w-auto max-w-[45%] object-contain"
        />
      ) : (
        // The Kanati LMS logo files (light and dark), until an organisation uploads its logo.
        <>
          <img
            src="/brand/kanati-mark-ink.svg"
            alt="Kanati LMS"
            width={46}
            height={48}
            className="h-12 w-auto dark:hidden"
          />
          <img
            src="/brand/kanati-mark-paper.svg"
            alt="Kanati LMS"
            width={46}
            height={48}
            className="hidden h-12 w-auto dark:block"
          />
        </>
      )}
      <span className="truncate text-[0.9375rem] font-semibold tracking-tight">{siteName}</span>
    </div>
  );

  // With a picture the card is glass over it (to the left on wide screens, below a band on phones); the picture
  // itself carries no words and is hidden from screen readers.
  const cardClass = picture ? `${card} k-sicard` : card;
  if (loaderData.visitors)
    return (
      <div className="k-plain flex items-center justify-center px-4 py-10">
        <VisitorWays brand={brand} message={result && !result.sent ? result.error : null} />
      </div>
    );
  return (
    <div
      className={picture ? "k-plain k-signin-pic" : "k-plain flex items-center justify-center px-4 py-10"}
      data-signin-picture={picture ? "" : undefined}
    >
      {picture && (
        <div
          className="k-sipic"
          aria-hidden="true"
          style={{
            backgroundImage: `url("/files/${picture.key}")`,
            backgroundPosition: `${picture.x}% ${picture.y}%`,
          }}
        />
      )}
      {result?.sent ? (
        <div className={cardClass}>
          {brand}
          {connecting && (
            <>
              <ConnectSteps step={1} />
              <p className="k-note mb-4" data-connecting="">
                Claude's connection is waiting. After you open the link (and type your authenticator code, if
                asked), you'll see what Claude would be allowed to do, and decide.
              </p>
            </>
          )}
          <h1 className="mb-2">Check your email</h1>
          <p className={`mb-6 ${muted}`}>
            {selfSignUp
              ? `If ${result.email} can use this site, we've sent it a sign-in link. New here? The link creates your account; you'll be asked your name. It works once and expires in ${linkMinutes} minutes.`
              : `If ${result.email} has an account, we've sent it a sign-in link. It works once and expires in ${linkMinutes} minutes.`}
          </p>
          <div className="mb-4 grid grid-cols-2 gap-3">
            <a
              href="https://mail.google.com/mail/u/0/#inbox"
              target="_blank"
              rel="noreferrer"
              className={secondary}
            >
              Open Gmail<span className="sr-only"> (opens in a new tab)</span>
            </a>
            <a href="https://outlook.office.com/mail/" target="_blank" rel="noreferrer" className={secondary}>
              Open Outlook<span className="sr-only"> (opens in a new tab)</span>
            </a>
          </div>
          <p className={`mb-5 ${muted}`}>
            Nothing after a couple of minutes? Look in your spam or junk folder. The email comes from{" "}
            {siteName}.
          </p>
          <Form method="post" className="mb-3">
            <input type="hidden" name="email" value={result.email} />
            {next && <input type="hidden" name="next" value={next} />}
            <button type="submit" disabled={sending || resendIn > 0} className={secondary}>
              {sending ? "Sending…" : resendIn > 0 ? `Send it again (in ${resendIn}s)` : "Send it again"}
            </button>
          </Form>
          <a href={next ? `/?next=${encodeURIComponent(next)}` : "/"} className={secondary}>
            Use a different email
          </a>
        </div>
      ) : (
        <div className={connecting ? `${connectCard}${picture ? " k-sicard" : ""}` : cardClass}>
          {brand}
          {connecting && <ConnectSteps step={1} />}
          {!connecting && (welcome.heading || welcome.body) && (
            <section aria-label="Welcome" className="mb-6 border-b border-(--hair) pb-5">
              {welcome.heading && <p className="text-base font-semibold tracking-tight">{welcome.heading}</p>}
              {welcome.body && <p className={`mt-2 whitespace-pre-wrap ${muted}`}>{welcome.body}</p>}
            </section>
          )}
          {connecting ? (
            <>
              <h1 className="mb-2 text-2xl font-semibold tracking-[-0.022em]">
                Connect Claude to {siteName}
              </h1>
              <p className="mb-5 text-sm leading-relaxed text-(--tx2g)">
                Your Claude app has asked to connect to your account here. First we check it's really you.
              </p>
              <ConnectPair siteName={siteName} logoKey={logoKey} />
              <Reassure
                title="What's happening"
                items={[
                  "You started this from Claude. If you didn't, close this page and nothing happens.",
                  "We'll email you a sign-in link. There's no password, and Claude never sees how you sign in.",
                  "If you use an authenticator app to sign in here, you'll be asked for its code too.",
                  "Next you'll see exactly what Claude would be allowed to do, and decide.",
                ]}
              />
            </>
          ) : (
            <>
              <h1 className="mb-2">Sign in</h1>
              <p className={`mb-6 ${muted}`}>We'll email you a link that signs you in. No password needed.</p>
            </>
          )}
          {next && !connecting && idle === null && !linkProblem && (
            <p role="status" className="k-note mb-5">
              Sign in to carry on where you left off.
            </p>
          )}
          {idle !== null && !linkProblem && (
            <p role="status" className="k-note mb-5">
              You were signed out after {idle ? idleWords(idle) : "a period"} without activity. Sign in again
              to carry on.
            </p>
          )}
          {linkProblem && (
            <p role="alert" className="k-note k-note-warn mb-5">
              {linkProblem === "busy"
                ? "Too many people on your network are signing in at once. Wait a minute, then use your link again."
                : linkProblem === "check"
                  ? "Too many wrong codes, so that sign-in ended. Ask for a new sign-in link below to try again."
                  : linkProblem === "sso"
                    ? "Your organisation signs you in through its own sign-in, so that link can't be used. Enter your email address below to continue."
                    : "That sign-in link has expired or has already been used. Ask for a new one below."}
            </p>
          )}
          {!sso && loaderData.ssoButtons.length > 0 && (
            <div className="mb-5 space-y-3" data-sso-buttons="">
              {loaderData.ssoButtons.map((b) => (
                <a key={b.start} href={startWith(b.start)} className="k-btn k-btn-alt w-full">
                  Sign in with {b.name}
                </a>
              ))}
              <p className={`text-center text-[0.8125rem] ${muted}`}>Or sign in with your email address</p>
            </div>
          )}
          <Form method="post" className="space-y-4" noValidate>
            {next && <input type="hidden" name="next" value={next} />}
            <div>
              <label htmlFor="email" className="k-label mb-2">
                Email address
              </label>
              <input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                required
                placeholder="name@example.com"
                defaultValue={result?.email ?? ""}
                aria-invalid={fieldError ? true : undefined}
                aria-describedby={fieldError ? "email-error" : sso ? "sso-help" : undefined}
                className="k-field"
              />
              {fieldError && (
                <p id="email-error" role="alert" className="mt-2 font-semibold text-(--badt)">
                  {fieldError}
                </p>
              )}
            </div>
            {sso ? (
              <>
                <div className="k-note" id="sso-help" role="status" data-sso-choice="">
                  <strong className="font-semibold">{sso.name} uses its own sign-in.</strong> You'll sign in
                  with your {sso.name} account, then come straight back here.
                </div>
                <a href={startWith(sso.start)} className="k-btn k-btn-pri w-full">
                  Continue to {sso.name}'s sign-in
                </a>
                {sso.allowLink && (
                  <button type="submit" name="intent" value="link" disabled={sending} className={secondary}>
                    {sending ? "Sending…" : "Email me a sign-in link instead"}
                  </button>
                )}
              </>
            ) : (
              <button type="submit" disabled={sending} className="k-btn k-btn-pri w-full">
                {sending ? "Sending…" : "Email me a sign-in link"}
              </button>
            )}
          </Form>
          {!sso && (
            // A passkey or security key signs in without waiting for an email (ASVS 4.0.3 V2.3.2), for anyone who
            // has added one in Account settings. Shown only in browsers that can use passkeys.
            <div className="mt-3">
              <PasskeyButton
                action="/sign-in/passkey"
                optionsIntent="options"
                answerIntent="verify"
                label="Sign in with a passkey"
                extra={next ? { next } : {}}
                className={secondary}
              />
            </div>
          )}
          {sso && (
            <p className="mt-3 text-center">
              <a
                className="k-lnk inline-flex min-h-10 items-center"
                href={next ? `/?next=${encodeURIComponent(next)}` : "/"}
              >
                Use a different email
              </a>
            </p>
          )}
          {connecting && (
            <p className={`mt-4 text-[0.8125rem] ${muted}`}>
              After you open the link (and type your authenticator code, if asked), this continues by itself.
            </p>
          )}
          <p className={`mt-6 text-center text-xs leading-relaxed ${muted}`}>
            Can't sign in? Ask your administrator.
          </p>
          <p className={`mt-2 text-center text-xs ${muted}`}>
            {loaderData.published.terms && (
              <>
                <a href="/terms">Terms of use</a> ·{" "}
              </>
            )}
            {loaderData.published.privacy && (
              <>
                <a href="/privacy">Privacy notice</a> ·{" "}
              </>
            )}
            <a href="/accessibility">Accessibility</a> · <a href="/ai">How this site uses AI</a>
          </p>
        </div>
      )}
    </div>
  );
}
