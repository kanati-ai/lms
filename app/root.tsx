import "~/lib/same-dates";
import { useEffect, useMemo } from "react";
import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useMatches,
  useRouteError,
  useRouteLoaderData,
} from "react-router";
import { IconFamilyContext } from "~/components/brand-context";
import { VisitorLocks } from "~/components/visitor-demo";
import { DEMO_REFUSAL_START } from "~/config/demo";
import { LOCKED_WORDS } from "~/config/demo-visitors";
import { defaultSettings } from "~/config/model";
import { chosenSkin, defaultSkin, type SkinLook, siteLook } from "~/config/skins";
import { loadSettings } from "~/config/store.server";
import { wantsFoldedPanel } from "~/lib/frame";
import { useSkinPreview } from "~/lib/skin-preview";
import { visitorDemoMiddleware } from "~/server/demo/visitors.server";
import { formStamp } from "~/server/form-timing";
import { usePageNonce } from "~/server/nonce";
import { requestChecks } from "~/server/request-checks";
import { requestLimits } from "~/server/request-limits";
import { responseDefaults } from "~/server/response-defaults";
import { servicesContext } from "~/server/services";

import type { Route } from "./+types/root";
import "./app.css";
import "./learner.css";
import "./course-view.css";
import "./settings.css";
import "./detail.css";
import "./pages.css";

// Runs before the page is drawn, so nothing flashes: the theme, the accessibility choices, whether the side
// menu and the right panel are open at this width (each remembered for each band of screen width; a panel its page
// asks to start folded is folded), whether a
// course's Contents was folded on a computer (docs/features/course-view.md, section 4), and which keyboard hint
// to show.
const PREFERENCES_SCRIPT = `(function(){var d=document.documentElement;try{var s=localStorage;var t=s.getItem("oslms.theme");if(t!=="light"&&t!=="dark"){t=window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}d.dataset.theme=t;var z=s.getItem("oslms.textSize");if(z==="large"||z==="larger"){d.dataset.textSize=z}if(s.getItem("oslms.reduceMotion")==="1"){d.dataset.motion="reduce"}var w=window.innerWidth||d.clientWidth||1280,b=w>=1024?"wide":w>=700?"mid":"phone",m=s.getItem("oslms.menu."+b);if(!m&&b==="wide"&&s.getItem("oslms.rail.collapsed")==="1"){m="closed"}d.dataset.kMenu=m?m==="closed"?"closed":"open":b==="wide"?"open":"closed";var p=d.dataset.kPanelStarts==="folded"?"closed":s.getItem("oslms.panel."+b);d.dataset.kPanel=p?p==="closed"?"closed":"open":b==="wide"?"open":"closed";if(s.getItem("oslms.course.contents")==="closed"){d.dataset.cvContents="closed"}}catch(e){d.dataset.theme=window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";d.dataset.kMenu=(window.innerWidth||1280)>=1024?"open":"closed";d.dataset.kPanel=(window.innerWidth||1280)>=1024&&d.dataset.kPanelStarts!=="folded"?"open":"closed"}if(/Mac|iP(hone|ad|od)/.test(navigator.platform||navigator.userAgent||"")){d.dataset.kKeys="cmd"}})();`;

/**
 * The browser tab and home-screen icon: the organisation's own (a square PNG uploaded in Site and branding), or its
 * logo when it asks for that and has no icon, or the Kanati "K".
 */
function TabIcons({ branding }: { branding: ReturnType<typeof defaultSettings>["branding"] }) {
  const own = branding.faviconKey || (branding.faviconFromLogo ? branding.logoKey : "");
  if (own) {
    const type = own.endsWith(".png") ? "image/png" : own.endsWith(".jpg") ? "image/jpeg" : "image/webp";
    return (
      <>
        <link rel="icon" href={`/files/${own}`} type={type} />
        <link rel="apple-touch-icon" href={`/files/${own}`} />
      </>
    );
  }
  return (
    <>
      <link rel="icon" href="/favicon.ico?v=2" sizes="any" />
      <link rel="icon" href="/favicon.svg?v=2" type="image/svg+xml" />
      <link rel="apple-touch-icon" href="/apple-touch-icon.png?v=2" />
    </>
  );
}

// Round every page, form and address of the site, on every host: the defaults each answer carries (no copies kept,
// the character set), then the checks each request meets (the request types and content types each address takes),
// then how much one network, session or person may ask in a short time, then the visitor demo's rules (decision
// 0030).
export const middleware: Route.MiddlewareFunction[] = [
  responseDefaults,
  requestChecks,
  requestLimits,
  visitorDemoMiddleware,
];

export async function loader({ context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const settings = await loadSettings(services.db, services.siteName);
  // The chosen skin's look (docs/features/skins.md): the whole site is drawn in it. While the hosting has add-ons and
  // skins off (decision 64) the standard look is drawn instead, and the skin chosen is kept for when they are on.
  return {
    branding: settings.branding,
    siteName: settings.site.name,
    skin: chosenSkin(services.addons ? settings.skin : defaultSkin()).look,
    visitors: Boolean(services.demoVisitors),
    // When this page was drawn, signed: forms that must come at a person's speed send it back (form-timing.ts).
    formStamp: await formStamp(services.secret),
  };
}

const NO_SKIN: SkinLook = {};

export function Layout({ children }: { children: React.ReactNode }) {
  // Marks the page as ready once its scripts have taken over (after hydration, or after the page has been drawn
  // afresh in the browser if the server's version did not match). It is set here rather than in App so that error
  // pages (403, 404, 500) are marked too. Browser tests wait for it after each page load, so a click is never made
  // while the page cannot yet respond (tests-e2e/ready.ts).
  useEffect(() => {
    document.documentElement.dataset.hydrated = "";
  }, []);
  const root = useRouteLoaderData<typeof loader>("root");
  const nonce = usePageNonce();
  // Pages such as the landing sign-in screen show their own branding and no site header.
  const matches = useMatches();
  // The error page (ErrorBoundary below) draws its own card, so it has no site header either.
  const failed = useRouteError() !== undefined;
  const bare = failed || matches.some((m) => (m.handle as { bareLayout?: boolean } | undefined)?.bareLayout);
  const branding = root?.branding ?? defaultSettings().branding;
  // An organisation's own main colour is the accent of the whole site and the colour of courses with none of
  // their own (app/config/accent.ts); with the standard colours the product's blue is used. The chosen skin fills
  // the neutral base and sets the shapes, type and shadows under that colour (app/config/skins.ts); the Skins page
  // can show another skin across the page before it is saved.
  const preview = useSkinPreview();
  const skin = preview ?? root?.skin ?? NO_SKIN;
  const look = useMemo(
    () =>
      siteLook(skin, {
        primaryColour: branding.primaryColour,
        primaryTextColour: branding.primaryTextColour,
      }),
    [skin, branding.primaryColour, branding.primaryTextColour],
  );
  const shell = matches.some((m) => (m.handle as { shell?: boolean } | undefined)?.shell);
  // A page whose right panel is only wanted now and then asks for it to start folded away (app/lib/frame.ts);
  // the script below reads this before the page is drawn.
  const panelStarts = shell && wantsFoldedPanel(matches) ? "folded" : undefined;
  const style = {
    "--brand": branding.primaryColour,
    "--brand-text": branding.primaryTextColour,
    ...look.tokens,
  } as React.CSSProperties;
  return (
    <html
      lang="en-GB"
      style={style}
      data-k-panel-starts={panelStarts}
      data-app=""
      {...look.attributes}
      suppressHydrationWarning
    >
      <head>
        <script
          // The page's one-off code, so the content security policy lets this script run (app/server/nonce.ts). The
          // browser hides it once it has read the page, so the page's own copy differs from the server's.
          nonce={nonce}
          suppressHydrationWarning
          // Applies the theme and accessibility choices before the page is drawn, so it never flashes.
          // biome-ignore lint/security/noDangerouslySetInnerHtml: fixed script with no user input
          dangerouslySetInnerHTML={{ __html: PREFERENCES_SCRIPT }}
        />
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <Meta />
        <TabIcons branding={branding} />
        {/* Style sheets need no one-off code (the policy allows the site's own), and given one on the server but
            none in the browser they would not match when the page takes over; an empty one is the same on both. */}
        <Links nonce="" />
      </head>
      <body>
        {/* Inside the page frame the link goes past the menu and the top bar, to the page itself. */}
        <a href={shell ? "#content" : "#main"} className="k-skip">
          Skip to main content
        </a>
        {bare ? null : (
          <header className="border-b border-(--sep)">
            <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-3">
              <a href="/" className="flex min-w-0 items-center gap-3 no-underline">
                {branding.logoKey ? (
                  <img
                    src={`/files/${branding.logoKey}`}
                    alt={branding.logoAlt === root?.siteName ? "" : branding.logoAlt}
                    className="h-10 w-auto max-w-[45vw] object-contain"
                  />
                ) : null}
                <span className="truncate font-semibold">{root?.siteName ?? "Kanati LMS"}</span>
              </a>
            </div>
          </header>
        )}
        <main id="main" tabIndex={-1} className="outline-none">
          <IconFamilyContext.Provider value={look.family}>{children}</IconFamilyContext.Provider>
        </main>
        {root?.visitors && <VisitorLocks />}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  return <Outlet />;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const siteName = useRouteLoaderData<typeof loader>("root")?.siteName ?? "Kanati LMS";
  let message = "Something went wrong";
  let details =
    "The page couldn't be shown. Try again in a moment; if it keeps happening, tell your administrator.";
  let stack: string | undefined;

  if (isRouteErrorResponse(error)) {
    if (error.status === 404) {
      message = "Page not found";
      details = "The page you asked for doesn't exist, or has moved.";
    } else if (error.status === 403) {
      // A refusal: say plainly why, in the words the site gave, and offer a way back.
      message =
        typeof error.data === "string" && error.data.startsWith(DEMO_REFUSAL_START)
          ? "Not on the demonstration site"
          : typeof error.data === "string" && error.data.startsWith(LOCKED_WORDS)
            ? LOCKED_WORDS
            : "You can't open this page";
      details =
        typeof error.data === "string" && error.data
          ? error.data
          : "Your user type doesn't include this page. Ask an administrator if you need it.";
    } else if (typeof error.data === "string" && error.data && error.status < 500) {
      details = error.data;
    }
  } else if (import.meta.env.DEV && error && error instanceof Error) {
    details = error.message;
    stack = error.stack;
  }

  // In the next-gen look (docs/features/next-gen-look.md, "Detail pages"): one neutral pane on the window, the site's
  // name, what happened in a few plain words, and the way on as the one main button.
  return (
    <div className="k-plain k-page flex flex-col items-center justify-center gap-4 px-4 py-10">
      <title>{message}</title>
      <div className="k-dp-err">
        <p className="k-dp-err-site">{siteName}</p>
        <h1>{message}</h1>
        <p className="k-dp-err-why">{details}</p>
        <div className="k-dp-err-acts">
          <a href="/home" className="k-btn k-btn-pri">
            Go to your home page
          </a>
          <button type="button" className="k-btn k-btn-alt" onClick={() => window.history.back()}>
            Go back
          </button>
        </div>
      </div>
      {stack && (
        <pre className="k-dp-err w-full max-w-3xl overflow-x-auto p-4 text-xs">
          <code>{stack}</code>
        </pre>
      )}
    </div>
  );
}
