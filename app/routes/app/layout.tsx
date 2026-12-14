import { sql } from "drizzle-orm";
import { type ComponentType, useEffect, useState } from "react";
import { Outlet, redirect, type ShouldRevalidateFunctionArgs, useLocation, useMatches } from "react-router";
import { AddonCourseProvider } from "~/components/addon-course";
import { DemoTours } from "~/components/demo-tours";
import { ScreenToursProvider } from "~/components/screen-tour";
import { SessionWarning } from "~/components/session-warning";
import { AppShell, accountSections, type ShellBar, useFollowDevice } from "~/components/shell";
import { DemoBanner } from "~/components/visitor-demo";
import { adminMenuFor, withAddonPages } from "~/config/admin-menu";
import { readersFor } from "~/config/guides";
import type { HelpPlace } from "~/config/help";
import { relabel, termsFrom } from "~/config/labels";
import { helpPlace, learnerMenuFor } from "~/config/learner-menu";
import { userTypeOf } from "~/config/permissions";
import { returnTo } from "~/config/policies";
import { loadSettings } from "~/config/store.server";
import { type FrameHandle, panelStartsFor, wantsFocus } from "~/lib/frame";
import { useTerms } from "~/lib/terms";
import { buildTrail, type Heading, type Place, parentOf } from "~/lib/trail";
import { addonAdminPages, addonCourseParts, addonLearnerPages } from "~/server/addons/run.server";
import { tourPlaces, visitorKindOf } from "~/server/demo/visitors.server";
import { managedGroups } from "~/server/group-managers.server";
import { siteGuides } from "~/server/guides.server";
import { helpHintsOn } from "~/server/help-hints.server";
import { toursSeen, unreadCount } from "~/server/learner-notifications.server";
import { logError } from "~/server/log";
import { outstanding, privacyPublished } from "~/server/policies.server";
import { missingRequired } from "~/server/profile-fields.server";
import { reviewNotesFor } from "~/server/review-notes/switch";
import { servicesContext } from "~/server/services";
import { requireUser } from "~/server/session.server";
import { needsName } from "~/server/sign-in.server";
import { ensureStarterCourses } from "~/server/starter-courses.server";
import { welcomeDue } from "~/server/welcome.server";
import pkg from "../../../package.json";
import type { Route } from "./+types/layout";

// The signed-in page frame: the side menu, the main pane with its top bar, a right panel a page may fill, the
// account menu and the phone's bars (docs/features/next-gen-look.md). `shell` tells the page around it that the
// frame is in use.
export const handle = { bareLayout: true, shell: true };

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  // The visitor demo (decision 0030) writes nothing as pages open, and asks visitors nothing before the site: they
  // could not answer, as nothing they send is kept.
  const visitors = Boolean(services.demoVisitors);
  const url = new URL(request.url);
  const path = url.pathname;
  // What the checks below need is asked for at the same time, not one after another (each waits on the database);
  // the checks are then made in their order.
  const [, settings, managed, gates] = await Promise.all([
    visitors
      ? null
      : ensureStarterCourses(services.db, services.siteName, false, Boolean(services.addons)).catch((e) =>
          logError("starter-courses", e),
        ),
    loadSettings(services.db, services.siteName),
    managedGroups(services.db, user.id),
    visitors
      ? null
      : Promise.all([
          privacyPublished(services.db),
          welcomeDue(services, user.id),
          outstanding(services.db, user.id),
          path.startsWith("/account") ? false : needsName(services.db, user.id),
          path.startsWith("/account") ? [] : missingRequired(services.db, services.secret, user.id),
        ]),
  ]);
  if (gates) {
    const [privacy, welcome, owed, nameNeeded, missing] = gates;
    // No privacy notice yet: the site is not open to learners, who wait on a page that says so (ASVS 8.3.3). People
    // with administration permissions carry on, to set the site up and publish one.
    if (!privacy && userTypeOf(user.role, settings.userTypes.custom).permissions.length === 0)
      throw redirect("/not-open");
    // A first visit with anything to ask is one welcome screen (docs/features/learner-journey.md, section 1).
    if (welcome) throw redirect(`/welcome?next=${encodeURIComponent(returnTo(url))}`);
    // The terms of use and privacy notice come first, for everyone (docs/features/terms-and-privacy.md).
    if (owed.length > 0) throw redirect(`/consent?next=${encodeURIComponent(returnTo(url))}`);
    // Someone with an empty required field they fill in themselves completes it before going anywhere else.
    if (nameNeeded || missing.length > 0) throw redirect("/account?complete=1");
  }
  const type = userTypeOf(user.role, settings.userTypes.custom);
  // The organisation's own words for the menus (Labels).
  const terms = termsFrom(settings.labels);
  const t = (text: string) => relabel(text, terms);
  // Counts beside menu items only where something waits for this person (decision 61): new help requests they
  // answer, by the address of the page that lists them. A count that needs no action (how many people there are)
  // is not shown.
  const count = async (query: ReturnType<typeof sql>) =>
    Number(((await services.db.execute(query)).rows[0] as { n?: number } | undefined)?.n ?? 0);
  const waiting: Record<string, number> = {};
  const groupNav = (() => {
    const nav = groupNavFor(managed, new URL(request.url).pathname);
    // Group leads answer help requests when the site is set up that way (docs/features/learner-journey.md).
    if (managed.length && settings.help.answeredBy === "groupLeads")
      nav.push({ to: "/help-requests", label: "Help requests" });
    return nav.map((p) => ({ ...p, label: t(p.label) }));
  })();
  // The visitor demo's tours (decision 0031): who the visitor is looking round as, and the places the tours start on.
  const visitor = visitors ? visitorKindOf(user.email) : null;
  // The rest of the frame's lookups, at the same time.
  const [waitingCount, hintsOn, unread, places, seen] = await Promise.all([
    type.permissions.includes("people.manage")
      ? count(sql`select count(*)::int as n from help_requests where status = 'new'`)
      : managed.length && settings.help.answeredBy === "groupLeads"
        ? count(
            sql`select count(*)::int as n from help_requests r
                where r.status = 'new' and r.user_id <> ${user.id}
                  and r.user_id in (select user_id from group_members where group_id in (${sql.join(
                    managed.map((g) => sql`${g.id}`),
                    sql`, `,
                  )}))`,
          )
        : null,
    helpHintsOn(services.db, user.id),
    unreadCount(services.db, user.id),
    visitor ? tourPlaces(services.db, user.id, groupNav[0]?.to ?? null, Boolean(services.addons)) : null,
    visitors ? [] : toursSeen(services.db, user.id),
  ]);
  if (waitingCount !== null)
    waiting[type.permissions.includes("people.manage") ? "/admin/help-requests" : "/help-requests"] =
      waitingCount;
  // The guides this person may read (as Guides lists them), so a help hint offers only those.
  const readers = new Set<string>(readersFor(type.permissions));
  if (managed.length) readers.add("lead");
  const frame = {
    terms,
    waiting,
    // When this sign-in ends, for the warning beforehand (WCAG 2.2.1; app/components/session-warning.tsx).
    session: user.limits ?? null,
    // Help hints (docs/features/context-help.md): whether this person shows them, and the guides they may open.
    hintsOn,
    guideIds: siteGuides(services.integrations, services.addons)
      .filter((g) => readers.has(g.reader))
      .map((g) => g.id),
    // The version that is running, for those who look after the site (ASVS 14.3.3: nobody else is told which
    // version it runs); a development copy says so.
    version: !type.permissions.includes("settings.manage")
      ? ""
      : services.appVersion === "dev"
        ? `${pkg.version} (development)`
        : services.appVersion,
    user: { name: user.name, email: user.email, roleLabel: type.label },
    brand: {
      siteName: settings.site.name,
      logoKey: settings.branding.logoKey,
      logoAlt: settings.branding.logoAlt,
    },
    // The menu's own words follow the organisation's Labels; the pages add-ons add keep their own names. Pages not
    // built yet are left out of the menu (decision 61): it lists only what can be opened.
    adminNav: withAddonPages(
      adminMenuFor(type.permissions, {
        integrations: Boolean(services.integrations),
        addons: Boolean(services.addons),
      }).map((g) => ({
        ...g,
        label: t(g.label),
        pages: g.pages
          .flatMap((p) => (p.to ? [p] : []))
          .map((p) => ({
            ...p,
            label: t(p.label),
            ...(p.name ? { name: t(p.name) } : {}),
            ...(p.section ? { section: t(p.section) } : {}),
          })),
      })),
      addonAdminPages(settings, type.permissions).map((p) => ({ ...p, section: t(p.section) })),
    ),
    addonNav: addonLearnerPages(settings),
    // The kinds of block and parts of the Look stage that add-ons switched on add, for the course builder and view.
    addonCourse: addonCourseParts(settings),
    groupNav,
    unread,
    viewing: user.viewOnly ? { name: user.name, backTo: `/admin/people/${user.id}` } : null,
    // The line at the top of every page of the visitor demo.
    demo: visitors,
    // Review notes (decision 65): only where the hosting switches them on, for administrators, and not while viewing
    // the site as someone else.
    reviewNotes: reviewNotesFor(services, type.key) && !user.viewOnly,
    tours:
      visitor && places
        ? {
            who: visitor,
            places,
          }
        : null,
    learnerNav: learnerMenuFor(type.permissions.length > 0)
      .filter((i) => i.to)
      .map((i) => ({ ...i, label: t(i.label) })),
    // The screen tours (decision 0102): who this person is for them, and which they have already finished, skipped
    // or declined (rules B51, B52, K21, K22).
    screenTours: {
      person: { permissions: [...type.permissions], groupManager: managed.length > 0 },
      seen,
      tourOn: settings.help.tourOn && !user.viewOnly,
      visitorDemo: visitors,
    },
  };
  // A preview of a course shows only what a learner would see (docs/features/course-builder.md, "The course
  // home"): the learner's menu, and no administration, group pages, counts or the designer's own name.
  if (path.startsWith("/learn/") && url.searchParams.has("preview"))
    return {
      ...frame,
      waiting: {},
      version: "",
      user: { name: "Learner", email: "", roleLabel: "Learner" },
      adminNav: [],
      groupNav: [],
      unread: 0,
      reviewNotes: false,
      screenTours: { ...frame.screenTours, tourOn: false },
      learnerNav: learnerMenuFor(false)
        .filter((i) => i.to)
        .map((i) => ({ ...i, label: t(i.label) })),
    };
  return frame;
}

/**
 * Moving between the pages of a course changes only its `?at=` (docs/features/course-view.md), and choosing rows
 * in a list only its `?sel=` (docs/features/next-gen-look.md, "The list pattern"): the frame's figures need not be
 * fetched again for either.
 */
export function shouldRevalidate({
  currentUrl,
  nextUrl,
  formMethod,
  defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs) {
  if (!formMethod && currentUrl.pathname === nextUrl.pathname && currentUrl.href !== nextUrl.href) {
    const a = new URLSearchParams(currentUrl.search);
    const b = new URLSearchParams(nextUrl.search);
    for (const p of [a, b]) for (const k of ["at", "item", "again", "sel"]) p.delete(k);
    if (a.toString() === b.toString()) return false;
  }
  return defaultShouldRevalidate;
}

export default function AppLayout({ loaderData }: Route.ComponentProps) {
  const matches = useMatches();
  // The deepest page that names itself speaks for the top bar (app/lib/frame.ts).
  const page = [...matches].reverse().find((m) => (m.handle as FrameHandle | undefined)?.title);
  const told = page?.handle as FrameHandle | undefined;
  const { t } = useTerms();
  const { pathname, search } = useLocation();
  // Where the page sits: the menu page it is under, what the page adds, then the page (decision 0026). Back in the
  // top bar leads to its parent there (decision 61).
  const { steps, name } = buildTrail({
    pathname,
    places: placesFrom(loaderData),
    title: t(told?.title ?? ""),
    page: told?.frame?.trail?.(page?.loaderData, { search: new URLSearchParams(search), t }) ?? {},
  });
  const back = steps.length ? parentOf(steps, pathname, headingsFrom(loaderData.adminNav)) : null;
  // A page that draws its own frame (the course view) gets none: only the notice while viewing as someone.
  if (wantsFocus(told))
    return (
      <ScreenToursProvider value={loaderData.screenTours}>
        <WithTours tours={loaderData.tours}>
          <AddonCourseProvider parts={loaderData.addonCourse}>
            <FocusFrame viewing={loaderData.viewing} demo={loaderData.demo} />
          </AddonCourseProvider>
          <SessionWarning limits={loaderData.session} />
          <ReviewNotesSlot on={loaderData.reviewNotes} />
        </WithTours>
      </ScreenToursProvider>
    );

  const bar: ShellBar = {
    mode:
      (typeof told?.frame?.title === "function" ? told.frame.title(page?.loaderData) : told?.frame?.title) ??
      "scrolled",
    sub: told?.frame?.sub?.(page?.loaderData),
    actions: told?.frame?.actions?.(page?.loaderData),
    // The page's help: a screen that names its guides gets the Help panel from the top bar, opening on them
    // (app/lib/frame.ts); every page has "Need help?" at its foot (docs/features/context-help.md).
    help: { guides: told?.guides ?? [], label: name, place: helpPlaceFor(pathname) },
  };
  return (
    <ScreenToursProvider value={loaderData.screenTours}>
      <WithTours tours={loaderData.tours}>
        <SessionWarning limits={loaderData.session} />
        <AppShell
          brand={loaderData.brand}
          user={loaderData.user}
          learnerNav={loaderData.learnerNav}
          adminNav={loaderData.adminNav}
          groupNav={loaderData.groupNav}
          addonNav={loaderData.addonNav}
          // A name from the page's own data (an add-on's name) is shown as it is; a fixed title follows the Labels.
          title={told?.frame?.name?.(page?.loaderData) || t(told?.title ?? "")}
          bar={bar}
          waiting={loaderData.waiting}
          version={loaderData.version}
          viewing={loaderData.viewing}
          demo={loaderData.demo}
          back={back}
          panel={told?.frame?.panel?.(page?.loaderData, { search: new URLSearchParams(search), t })}
          panelStarts={panelStartsFor(told, page?.loaderData)}
        >
          <AddonCourseProvider parts={loaderData.addonCourse}>
            <Outlet />
          </AddonCourseProvider>
        </AppShell>
        <ReviewNotesSlot on={loaderData.reviewNotes} />
      </WithTours>
    </ScreenToursProvider>
  );
}

/**
 * Review notes (decision 65), fetched only when they are on for this person: otherwise their code is never loaded and
 * nothing of them is drawn.
 */
function ReviewNotesSlot({ on }: { on: boolean }) {
  const [Notes, setNotes] = useState<ComponentType | null>(null);
  useEffect(() => {
    if (!on) {
      setNotes(null);
      return;
    }
    let live = true;
    import("~/components/review-notes").then((m) => {
      if (live) setNotes(() => m.ReviewNotes);
    });
    return () => {
      live = false;
    };
  }, [on]);
  return on && Notes ? <Notes /> : null;
}

/** The visitor demo's tours around every signed-in page (decision 0031); nothing at all on any other site. */
function WithTours({
  tours,
  children,
}: {
  tours: {
    who: Parameters<typeof DemoTours>[0]["who"];
    places: Parameters<typeof DemoTours>[0]["places"];
  } | null;
  children: React.ReactNode;
}) {
  if (!tours) return <>{children}</>;
  return (
    <DemoTours who={tours.who} places={tours.places}>
      {children}
    </DemoTours>
  );
}

/** Every page the menus hold, with the names they give it: what the trail starts from. */
function placesFrom(d: {
  adminNav: { pages: { label: string; to: string | null; name?: string }[] }[];
  learnerNav: { label: string; to: string | null }[];
  groupNav: { label: string; to: string }[];
  addonNav: { label: string; to: string }[];
}): Place[] {
  const built = (list: { label: string; to: string | null }[]) =>
    list.flatMap((p) => (p.to ? [{ label: p.label, to: p.to }] : []));
  return [
    ...built(d.learnerNav),
    { label: helpPlace.label, to: helpPlace.to },
    { label: "Guides", to: "/guides" },
    ...d.groupNav,
    ...d.addonNav,
    ...accountSections,
    // A menu page the menu calls something longer is named in the trail by its own name ("Add-ons").
    ...d.adminNav.flatMap((g) => built(g.pages.map((p) => ({ label: p.name ?? p.label, to: p.to })))),
  ];
}

/**
 * The headings of the administration menu that stand for their pages as Back's parent (app/lib/trail.ts,
 * `parentOf`): one whose first page shares its name (People, Courses, Reports), and Settings, whose pages have a
 * list of their own beside them (on a phone, that list is a screen by itself: `?list=1`).
 */
function headingsFrom(
  adminNav: { label: string; icon: string; pages: { label: string; to: string | null }[] }[],
) {
  const out: Heading[] = [];
  for (const g of adminNav) {
    const pages = g.pages.flatMap((p) => (p.to ? [p.to] : []));
    const first = g.pages.find((p) => p.to);
    if (!first?.to || pages.length < 2) continue;
    if (g.icon === "settings") out.push({ label: g.label, to: first.to, pages, list: true });
    else if (first.label === g.label) out.push({ label: g.label, to: first.to, pages });
  }
  return out;
}

/** The kind of page, for the Help panel's questions and guides (app/config/help.ts). */
function helpPlaceFor(pathname: string): HelpPlace {
  if (pathname.startsWith("/account")) return "account";
  if (pathname.startsWith("/record") || pathname.startsWith("/certificates")) return "certificates";
  if (pathname.startsWith("/learning") || pathname.startsWith("/learn/") || pathname.startsWith("/catalogue"))
    return "courses";
  return "";
}

/** "Your group" in the menu: the group's pages, or a choice of group for someone who manages several. */
function groupNavFor(list: { id: string; name: string }[], pathname: string) {
  const current = list.length === 1 ? list[0] : list.find((g) => pathname.startsWith(`/manage/${g.id}`));
  if (!current) return list.length ? [{ to: "/manage", label: "Your groups" }] : [];
  const base = `/manage/${current.id}`;
  return [
    { to: base, label: list.length === 1 ? "People" : `${current.name}: people` },
    { to: `${base}/progress`, label: "Courses and progress" },
    { to: `${base}/reports`, label: "Reports" },
  ];
}

/** No frame (`frame.focus`): the page draws its own; it still follows light and dark as the device changes. */
function FocusFrame({ viewing, demo }: { viewing: { name: string; backTo: string } | null; demo: boolean }) {
  useFollowDevice();
  return (
    <div className="cv" data-focus-frame="">
      {demo && (
        <div className="cv-demo">
          <DemoBanner />
        </div>
      )}
      {viewing && (
        <div role="status" className="k-viewing cv-viewing">
          <span className="min-w-0 flex-1">
            Viewing as <strong>{viewing.name}</strong>. Nothing can be changed, and this visit is recorded in
            the audit log.
          </span>
          <a href={viewing.backTo} className="k-btn k-btn-alt k-btn-sm">
            Back to administration
          </a>
        </div>
      )}
      <Outlet />
    </div>
  );
}
