import type { Permission } from "./permissions";

/**
 * The administration menu: seven headings, each with its pages, defined once and filtered by permission
 * on the server (decision 0005). Every admin page on the roadmap through phase 2 has its place here;
 * pages marked `later` have no page yet and show greyed out. Settings is long enough to need small headings of its
 * own inside it (decision 47): each of its pages names the one it sits under as its `section`.
 */
export type MenuPage = {
  label: string;
  /** Who may open it: any one of these permissions. Omitted means any staff member. */
  permission?: Permission | Permission[];
  /** Part of the Integrations package (decision 42): shown only while the hosting's release switch is on. */
  integrations?: true;
  /** Add-ons and skins (decision 64): shown only while the hosting's release switch for them is on. */
  addons?: true;
  /** The small heading it sits under inside its heading (Settings' "Your site"). Not a link. */
  section?: string;
  /** The page's own name, when the menu calls it something longer ("Add-ons and skins" opens "Add-ons"). */
  name?: string;
  /** Pages reached from this one rather than listed in the menu: while one of them is open, this entry is current. */
  also?: readonly string[];
} & ({ to: string; later?: never } | { to?: never; later: true });

/** Icons the menu headings use; the shell draws them (kept here so server code needs no screen components). */
export type MenuIcon = "dashboard" | "people" | "courses" | "reports" | "messages" | "settings" | "audit";

export type MenuGroup = { label: string; icon: MenuIcon; pages: MenuPage[] };

/** The Integrations home: everything the site connects to (decision 47). */
export const INTEGRATIONS_HOME = "/admin/integrations";

/**
 * Pages that are not in the menu but reached from the Integrations home (decision 47), each with the permission its
 * page checks and whether it belongs to the Integrations package. The menu marks Integrations as the current page
 * while one of them is open, and their trail runs through it.
 */
export type OffMenuPage = {
  label: string;
  to: string;
  permission?: Permission | Permission[];
  integrations?: true;
};

export const offMenuPages: readonly OffMenuPage[] = [
  { label: "AI", to: "/admin/ai", permission: "settings.manage" },
  // Reviewers connect their own Claude for the reviews they turn it on for (decision 0075).
  {
    label: "Connect Claude",
    to: "/admin/claude",
    permission: ["settings.manage", "courses.manage", "courses.review"],
  },
  { label: "Learning record connections", to: "/admin/xapi-connections", permission: "settings.manage" },
  {
    label: "Organisation sign-in",
    to: "/admin/integrations/sso",
    permission: "settings.manage",
    integrations: true,
  },
  {
    label: "Sell courses",
    to: "/admin/integrations/payments",
    permission: "settings.manage",
    integrations: true,
  },
  {
    label: "Tell other systems",
    to: "/admin/integrations/webhooks",
    permission: "settings.manage",
    integrations: true,
  },
  {
    label: "Let other systems in",
    to: "/admin/integrations/connections",
    permission: "settings.manage",
    integrations: true,
  },
  {
    label: "Hosting costs",
    to: "/admin/integrations/hosting",
    permission: "settings.manage",
    integrations: true,
  },
];

export const adminMenu: MenuGroup[] = [
  { label: "Dashboard", icon: "dashboard", pages: [{ label: "Dashboard", to: "/admin" }] },
  {
    label: "People",
    icon: "people",
    pages: [
      { label: "People", to: "/admin/people", permission: "people.manage" },
      { label: "Groups", to: "/admin/groups", permission: "groups.manage" },
      { label: "Profile fields", to: "/admin/profile-fields", permission: "people.manage" },
      { label: "Progress resets", to: "/admin/progress-resets", permission: "people.manage" },
      { label: "End dates", later: true, permission: "people.manage" },
      { label: "Merge duplicates", later: true, permission: "people.manage" },
    ],
  },
  {
    label: "Courses",
    icon: "courses",
    pages: [
      { label: "Courses", to: "/admin/courses", permission: "courses.manage" },
      { label: "Categories and tags", to: "/admin/categories", permission: "courses.manage" },
      { label: "Reviews", to: "/admin/reviews", permission: "courses.review" },
      // Evidence tasks and live sessions (decision 0077): marking evidence, and who attended.
      { label: "Evidence to mark", to: "/admin/evidence", permission: "courses.manage" },
      { label: "Live sessions", to: "/admin/sessions", permission: "courses.manage" },
      { label: "Enrolment codes", later: true, permission: "courses.manage" },
      { label: "File library", later: true, permission: "courses.manage" },
    ],
  },
  {
    label: "Reports",
    icon: "reports",
    pages: [
      { label: "Reports", to: "/admin/reports", permission: "reports.view" },
      { label: "Learning records", to: "/admin/learning-records", permission: "reports.view" },
      { label: "Purchases", to: "/admin/purchases", permission: "purchases.view", integrations: true },
    ],
  },
  {
    label: "Messages",
    icon: "messages",
    pages: [
      { label: "Help requests", to: "/admin/help-requests", permission: "people.manage" },
      { label: "Notifications and email log", to: "/admin/notifications", permission: "settings.manage" },
      // Any staff member can tell Kanati about a bug, a problem or an idea (decision 35).
      {
        label: "Send feedback to Kanati",
        to: "/admin/feedback",
        permission: [
          "people.manage",
          "groups.manage",
          "courses.manage",
          "courses.review",
          "reports.view",
          "settings.manage",
          "audit.view",
        ],
      },
      { label: "Announcements", later: true, permission: "settings.manage" },
    ],
  },
  {
    label: "Settings",
    icon: "settings",
    // In three small groups, in the order an administrator sets a site up (decision 47).
    pages: [
      {
        label: "Site and branding",
        to: "/admin/settings",
        permission: "settings.manage",
        section: "Your site",
      },
      { label: "Labels", to: "/admin/labels", permission: "settings.manage", section: "Your site" },
      {
        label: "Help and support",
        name: "Help",
        to: "/admin/help",
        permission: "settings.manage",
        section: "Your site",
      },
      // Skins are an add-on in the menu's terms, so they are a tab of the Add-ons pages (/admin/add-ons/skins).
      {
        label: "Add-ons and skins",
        name: "Add-ons",
        to: "/admin/add-ons",
        permission: "settings.manage",
        section: "Your site",
        addons: true,
      },
      // What every course needs before it is published (decision 0075).
      {
        label: "Review and sign-off",
        to: "/admin/review-rules",
        permission: "settings.manage",
        section: "Your site",
      },
      {
        label: "Sign-in and sessions",
        to: "/admin/sign-in",
        permission: "settings.manage",
        section: "Access and privacy",
      },
      {
        label: "Security alerts",
        to: "/admin/security-alerts",
        permission: "settings.manage",
        section: "Access and privacy",
      },
      {
        label: "Terms and privacy",
        to: "/admin/terms",
        permission: "settings.manage",
        section: "Access and privacy",
      },
      {
        label: "Data retention",
        to: "/admin/retention",
        permission: "settings.manage",
        section: "Access and privacy",
      },
      {
        label: "Install statistics",
        to: "/admin/statistics",
        permission: "settings.manage",
        section: "Access and privacy",
      },
      // Always here, with or without the Integrations package. AI, Connect Claude and Learning record connections
      // are reached from it (offMenuPages); course designers see it for Connect Claude.
      {
        label: "Integrations",
        to: INTEGRATIONS_HOME,
        permission: ["settings.manage", "courses.manage"],
        section: "Connected services",
        also: offMenuPages.filter((p) => !p.to.startsWith(`${INTEGRATIONS_HOME}/`)).map((p) => p.to),
      },
    ],
  },
  {
    label: "Records",
    icon: "audit",
    pages: [
      {
        label: "Change history",
        to: "/admin/history",
        permission: ["settings.manage", "people.manage", "groups.manage", "courses.manage"],
      },
      { label: "Audit log", to: "/admin/audit", permission: "audit.view" },
    ],
  },
];

/** What one person's menu holds: the pages they may open (built or later), under headings with at least one built page. */
export type VisiblePage = {
  label: string;
  to: string | null;
  section?: string;
  name?: string;
  also?: readonly string[];
};
export type VisibleGroup = { label: string; icon: MenuIcon; pages: VisiblePage[] };

export function allows(page: Pick<MenuPage, "permission">, held: readonly Permission[]): boolean {
  if (!page.permission) return true;
  const wanted = Array.isArray(page.permission) ? page.permission : [page.permission];
  return wanted.some((p) => held.includes(p));
}

export function adminMenuFor(
  held: readonly Permission[],
  options: { integrations?: boolean; addons?: boolean } = {},
): VisibleGroup[] {
  if (held.length === 0) return [];
  return adminMenu
    .map((g) => ({
      label: g.label,
      icon: g.icon,
      pages: g.pages
        .filter(
          (p) =>
            allows(p, held) &&
            (!p.integrations || options.integrations === true) &&
            (!p.addons || options.addons === true),
        )
        .map((p) => ({
          label: p.label,
          to: p.to ?? null,
          ...(p.section ? { section: p.section } : {}),
          ...(p.name ? { name: p.name } : {}),
          ...(p.also ? { also: p.also } : {}),
        })),
    }))
    .filter((g) => g.pages.some((p) => p.to));
}

/** The permission a built page needs, for its page to check (one source of truth): menu pages, then those off it. */
export function menuPermission(to: string): Permission[] | undefined {
  for (const g of adminMenu)
    for (const p of g.pages)
      if (p.to === to) return p.permission ? ([] as Permission[]).concat(p.permission) : undefined;
  for (const p of offMenuPages)
    if (p.to === to) return p.permission ? ([] as Permission[]).concat(p.permission) : undefined;
  throw new Error(`No menu page for ${to}`);
}

/** The small heading that pages added by add-ons sit under, in a heading whose own pages have small headings. */
export const ADDON_SECTION = "From add-ons";

/**
 * A person's menu with the pages that add-ons add (docs/features/add-ons.md, the `page.admin` place): each goes
 * under the heading it names, after that heading's built pages and before those not built yet. A page whose
 * heading the person does not have is left out: the heading's permission is the page's own. Under a heading with
 * small headings of its own (Settings), they go under one more, "From add-ons".
 */
export function withAddonPages(
  menu: VisibleGroup[],
  pages: readonly { section: string; label: string; to: string }[],
): VisibleGroup[] {
  if (pages.length === 0) return menu;
  return menu.map((g) => {
    const grouped = g.pages.some((p) => p.section);
    const extra = pages
      .filter((p) => p.section === g.label)
      .map((p) => ({ label: p.label, to: p.to, ...(grouped ? { section: ADDON_SECTION } : {}) }));
    if (extra.length === 0) return g;
    const later = g.pages.findIndex((p) => !p.to);
    const at = later < 0 ? g.pages.length : later;
    return { ...g, pages: [...g.pages.slice(0, at), ...extra, ...g.pages.slice(at)] };
  });
}

/** A heading's pages in runs under their small headings, in order; a run without one has a null heading. */
export function sectionsOf<P extends Pick<VisiblePage, "section">>(
  pages: readonly P[],
): { section: string | null; pages: P[] }[] {
  const out: { section: string | null; pages: P[] }[] = [];
  for (const p of pages) {
    const section = p.section ?? null;
    const last = out[out.length - 1];
    if (last && last.section === section) last.pages.push(p);
    else out.push({ section, pages: [p] });
  }
  return out;
}

/** True when the page at `pathname` is reached from this menu page rather than listed (its `also`). */
export const reachedFrom = (page: Pick<VisiblePage, "also">, pathname: string) =>
  (page.also ?? []).some((a) => pathname === a || pathname.startsWith(`${a}/`));
