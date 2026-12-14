import {
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  Form,
  Link,
  NavLink,
  UNSAFE_DataRouterStateContext as RouterStateContext,
  useLocation,
  useNavigate,
  useNavigation,
  useNavigationType,
  useRouteLoaderData,
} from "react-router";
import { HelpProvider, NeedHelp, TopHelpButton } from "~/components/help-panel";
import { useScreenTour } from "~/components/screen-tour";
import { SearchBox } from "~/components/search-box";
import { Term } from "~/components/term";
import { DemoBanner } from "~/components/visitor-demo";
import { reachedFrom, sectionsOf, type VisibleGroup, type VisiblePage } from "~/config/admin-menu";
import type { HelpPlace } from "~/config/help";
import { accountExtras, helpPlace, type VisibleLearnerItem } from "~/config/learner-menu";
import { phoneBarFor } from "~/config/phone-bar";
import { tourForScreen } from "~/config/role-tours";
import { type FramePanel, FramePanelContext, type FramePanelControl, onFramePanel } from "~/lib/frame";
import { scrollsItself } from "~/lib/page-scroll";
import { savedTheme, setTheme, type Theme } from "~/lib/preferences";
import { useScrollRoom } from "~/lib/scroll-room";
import { useTableRoles } from "~/lib/table-roles";
import { isUnder, type Parent } from "~/lib/trail";
import { Icon, type IconName } from "./icons";
import { KIcon, type KIconName } from "./k-icons";
import { initials } from "./kanati";

/**
 * The page frame of the next-gen look (docs/features/next-gen-look.md, decision 50): three columns that fill the
 * window and meet edge to edge, the side menu, the main pane and a right panel a page may fill. The window never
 * scrolls; the main pane and the right panel scroll inside themselves. On a phone it is one column and the page
 * scrolls, with a top row and a bottom bar.
 *
 * The side menu folds without anything in it moving: the same rows are drawn in both states, the column narrows
 * over them and their words fade. Whether it is open is kept on <html data-k-menu>, and whether the right panel is
 * on <html data-k-panel> (both set before first paint by the script in root.tsx), each remembered for each band of
 * screen width.
 */

export { Icon, type IconName };
export type NavItem = { to: string; label: string; icon: IconName };
export type ShellUser = { name: string; email: string; roleLabel: string };
export type ShellBrand = { siteName: string; logoKey: string; logoAlt: string };
/**
 * Counts beside menu items, by the address of the page they belong to: only where something waits for the person
 * (new help requests to answer), never a total that needs nothing doing (decision 61).
 */
export type ShellWaiting = Record<string, number>;
/** What the page says about itself in the top bar (app/lib/frame.ts). */
export type ShellBar = {
  mode: "heading" | "label" | "scrolled";
  sub?: ReactNode;
  actions?: ReactNode;
  /**
   * The page's help (docs/features/context-help.md): its name, the kind of page for the Help panel's questions and
   * the screen's own guides. On a screen with guides Help in the top bar opens the panel on them
   * (docs/features/documentation.md); "Need help?" at the foot of every page opens it too.
   */
  help?: { guides: readonly string[]; label: string; place?: HelpPlace };
};
/** Where Back in the top bar leads: the page's parent (app/lib/trail.ts, `parentOf`). */
export type ShellBack = Parent;
/**
 * The right panel a page fills (`frame.panel`, app/lib/frame.ts): its name, the count its button carries while it is
 * folded away, and what it holds.
 */
export type ShellPanel = FramePanel;

/** The organisation's logo, or Kanati's own (light and dark) until one is uploaded. */
export function BrandMark({ brand, size = 32 }: { brand: ShellBrand; size?: number }) {
  if (brand.logoKey) {
    return (
      <img
        src={`/files/${brand.logoKey}`}
        alt={brand.logoAlt === brand.siteName ? "" : brand.logoAlt}
        style={{ height: size }}
        className="w-auto max-w-[120px] object-contain object-left"
      />
    );
  }
  // The Kanati K on its own, on a transparent background: dark on light pages, light on dark ones.
  const width = Math.round((size * 72) / 76);
  return (
    <>
      <img
        src="/brand/kanati-mark-ink.svg"
        alt="Kanati LMS"
        width={width}
        height={size}
        style={{ width, height: size }}
        className="dark:hidden"
      />
      <img
        src="/brand/kanati-mark-paper.svg"
        alt="Kanati LMS"
        width={width}
        height={size}
        style={{ width, height: size }}
        className="hidden dark:block"
      />
    </>
  );
}

/** The solid icon for each place in the menus. */
const SOLID: Partial<Record<IconName, KIconName>> = {
  home: "home",
  learning: "learning",
  certificate: "record",
  record: "record",
  catalogue: "catalogue",
  help: "help",
  courses: "courses",
  manage: "manage",
  people: "people",
  reports: "reports",
  dashboard: "dashboard",
  messages: "messages",
  settings: "settings",
  audit: "audit",
  records: "audit",
};
const solid = (icon: IconName): KIconName => SOLID[icon] ?? "catalogue";

// ---- Open or closed, remembered for each band of screen width ----

type Band = "wide" | "mid" | "phone";
const band = (): Band => (window.innerWidth >= 1024 ? "wide" : window.innerWidth >= 700 ? "mid" : "phone");
const MENU_KEY = (b: Band) => `oslms.menu.${b}`;

/** What this band was last left as; wide screens start open, tablets as the rail. */
function wantClosed(): boolean {
  const b = band();
  try {
    const saved = window.localStorage.getItem(MENU_KEY(b));
    if (saved) return saved === "closed";
    // The choice made before the menu was remembered per band.
    if (b === "wide" && window.localStorage.getItem("oslms.rail.collapsed") === "1") return true;
  } catch {
    // Storage unavailable: the starting state for this band.
  }
  return b !== "wide";
}

function useMenuState() {
  const [closed, setClosedState] = useState(false);
  const [where, setWhere] = useState<Band>("wide");
  const apply = useCallback((next: boolean, remember: boolean) => {
    document.documentElement.dataset.kMenu = next ? "closed" : "open";
    setClosedState(next);
    if (!remember) return;
    try {
      window.localStorage.setItem(MENU_KEY(band()), next ? "closed" : "open");
    } catch {
      // Not remembered, which is fine.
    }
  }, []);
  useEffect(() => {
    // The state is on <html> from before first paint. Should the page ever have to be drawn again from
    // scratch in the browser, the attribute goes with it: put it back from what is remembered.
    if (!document.documentElement.dataset.kMenu) apply(wantClosed(), false);
    setClosedState(document.documentElement.dataset.kMenu === "closed");
    let last = band();
    setWhere(last);
    const onResize = () => {
      const b = band();
      if (b === last) return;
      last = b;
      setWhere(b);
      apply(wantClosed(), false);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [apply]);
  return [closed, apply, where] as const;
}

// ---- The right panel: open or folded away, remembered for each band of screen width ----

const PANEL_KEY = (b: Band) => `oslms.panel.${b}`;

/**
 * What this band was last left as; wide screens start with the panel open, tablets with it folded away. A panel
 * its page asks to start folded (`frame.panelStarts`, app/lib/frame.ts) is folded whatever was left.
 */
function wantPanelClosed(folded: boolean): boolean {
  if (folded) return true;
  const b = band();
  try {
    const saved = window.localStorage.getItem(PANEL_KEY(b));
    if (saved) return saved === "closed";
  } catch {
    // Storage unavailable: the starting state for this band.
  }
  return b !== "wide";
}

function usePanelState(folded: boolean, pathname: string) {
  const [closed, setClosedState] = useState(false);
  const foldedRef = useRef(folded);
  foldedRef.current = folded;
  const apply = useCallback((next: boolean, remember: boolean) => {
    document.documentElement.dataset.kPanel = next ? "closed" : "open";
    setClosedState(next);
    // A panel that starts folded on its page keeps no memory: it is folded again the next time.
    if (!remember || foldedRef.current) return;
    try {
      window.localStorage.setItem(PANEL_KEY(band()), next ? "closed" : "open");
    } catch {
      // Not remembered, which is fine.
    }
  }, []);
  useEffect(() => {
    // As the menu's: on <html> from before first paint, and put back if the page is drawn again from scratch.
    if (!document.documentElement.dataset.kPanel) apply(wantPanelClosed(foldedRef.current), false);
    setClosedState(document.documentElement.dataset.kPanel === "closed");
    let last = band();
    const onResize = () => {
      const b = band();
      if (b === last) return;
      last = b;
      apply(wantPanelClosed(foldedRef.current), false);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [apply]);
  // Arriving at a page whose panel starts folded, or leaving one for a page whose panel is as it was left. (On the
  // first page the script in root.tsx has already set it, before the page was drawn.)
  const was = useRef({ folded, pathname });
  useEffect(() => {
    const before = was.current;
    was.current = { folded, pathname };
    if (before.folded === folded && (!folded || before.pathname === pathname)) return;
    apply(wantPanelClosed(folded), false);
  }, [folded, pathname, apply]);
  return [closed, apply] as const;
}

// ---- The main pane's own place ----

/** Where the tab keeps the main pane's places while a page is loaded afresh, as the router keeps the window's. */
const PANE_STORE = "oslms.pane.places";
/** How many visits' places are kept. */
const PANE_KEPT = 100;
let paneKept: Map<string, number> | null = null;

/**
 * Where each visit left the main pane, by the visit, for this tab. It is read from the tab's own storage the first
 * time, so a reload, or coming back to a page that had to be loaded afresh, returns to the same place.
 */
function panePlaces(): Map<string, number> {
  if (paneKept) return paneKept;
  paneKept = new Map();
  try {
    const kept: unknown = JSON.parse(window.sessionStorage.getItem(PANE_STORE) ?? "{}");
    if (kept && typeof kept === "object")
      for (const [visit, top] of Object.entries(kept)) if (typeof top === "number") paneKept.set(visit, top);
  } catch {
    // Nothing kept, or the browser keeps nothing (a private window): places last until the page is loaded again.
  }
  return paneKept;
}

function keepPanePlaces() {
  try {
    const latest = [...panePlaces()].slice(-PANE_KEPT);
    window.sessionStorage.setItem(PANE_STORE, JSON.stringify(Object.fromEntries(latest)));
  } catch {
    // The browser keeps nothing: see above.
  }
}

/** True when the page was loaded by Reload, Back or Forward, and not by going to it anew. */
function cameBack() {
  const [load] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  return load?.type === "reload" || load?.type === "back_forward";
}
/** The visit this tab's page was loaded for, while that visit was gone to anew; null once it is not, or left. */
let arrivedAnewAt: string | null | undefined;

/**
 * The window no longer scrolls, so the main pane keeps its own place: a new page starts at the top, going back
 * returns to where that page was, a reload stays where it was, and a link or form that asks to stay put
 * (`preventScrollReset`) stays put. On a phone the page itself scrolls and the router looks after it.
 */
function usePanePlace(pane: RefObject<HTMLElement | null>) {
  const { key, hash, pathname } = useLocation();
  const kind = useNavigationType();
  const stay = useContext(RouterStateContext)?.preventScrollReset === true;
  // A visit is known by its key; the first page a tab loads has the same key whatever the page, so the address
  // is part of it.
  const visit = `${key} ${pathname}`;
  const at = useRef(visit);
  at.current = visit;
  useEffect(() => {
    const el = pane.current;
    if (!el) return;
    const onScroll = () => {
      // Set again at the end, so the places kept are the latest ones.
      panePlaces().delete(at.current);
      panePlaces().set(at.current, el.scrollTop);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pagehide", keepPanePlaces);
    return () => {
      el.removeEventListener("scroll", onScroll);
      window.removeEventListener("pagehide", keepPanePlaces);
    };
  }, [pane]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once for each visit, not when its details change
  useLayoutEffect(() => {
    const el = pane.current;
    // A page loaded afresh returns to its place only when it was reloaded or come back to, not when it was gone
    // to anew (its address typed, or a link that loads the whole page): that visit starts at the top.
    if (arrivedAnewAt === undefined) arrivedAnewAt = cameBack() ? null : visit;
    else if (arrivedAnewAt !== visit) arrivedAnewAt = null;
    if (!el || !scrollsItself(el)) return;
    const was = arrivedAnewAt === visit ? undefined : panePlaces().get(visit);
    if (kind === "POP" && was !== undefined) el.scrollTop = was;
    else if (stay) return;
    else if (hash.length > 1) document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView();
    else el.scrollTop = 0;
  }, [key]);
}

// ---- Menu rows ----

/** How many wait at a page, as a mark in the accent with its meaning for screen readers; nothing when none do. */
function Waiting({ count }: { count?: number }) {
  if (!count) return null;
  return (
    <span className="k-bdg">
      {count.toLocaleString("en-GB")}
      <span className="sr-only"> waiting</span>
    </span>
  );
}

function Row({
  icon,
  label,
  waiting,
  chevron,
}: {
  icon: KIconName;
  label: ReactNode;
  waiting?: number;
  chevron?: boolean;
}) {
  return (
    <span className="k-it-in">
      <span className="k-gl">
        <KIcon name={icon} size={16} />
      </span>
      <span className="k-lb" data-label>
        {label}
      </span>
      <Waiting count={waiting} />
      {chevron && (
        <span className="k-chv">
          <KIcon name="chev" size={16} />
        </span>
      )}
    </span>
  );
}

/**
 * Where the person is going: while the next page loads, its address; otherwise the page shown. The menu marks it
 * at once when something is pressed (decision 61), so a slow connection never looks as if the press was missed.
 */
function useGoingTo(): string {
  const { pathname } = useLocation();
  const navigation = useNavigation();
  return navigation.state === "loading" ? navigation.location.pathname : pathname;
}

function MenuLink({
  item,
  closed,
  end,
  icon,
  waiting,
}: {
  item: NavItem;
  closed: boolean;
  end?: boolean;
  icon?: KIconName;
  waiting?: number;
}) {
  const { pathname } = useLocation();
  // Pressed, the item takes the mark at once; the page being left gives it up until the new one has loaded.
  const leaving = useGoingTo() !== pathname;
  return (
    <NavLink
      to={item.to}
      end={end}
      title={closed ? item.label : undefined}
      className={({ isActive, isPending }) => `k-it ${isPending || (isActive && !leaving) ? "on" : ""}`}
    >
      <Row icon={icon ?? solid(item.icon)} label={item.label} waiting={waiting} />
    </NavLink>
  );
}

type Flyout = { label: string; top: number; left: number };

/** The closed menu's heading that opened a side panel, to return focus to it. */
const headingFor = (label: string) =>
  document.querySelector<HTMLElement>(`[data-flyout-heading="${CSS.escape(label)}"]`);

/** How many wait at a heading's pages together. */
const waitingIn = (group: VisibleGroup, waiting: ShellWaiting) =>
  group.pages.reduce((n, p) => n + (p.to ? (waiting[p.to] ?? 0) : 0), 0);

/**
 * The administration menu (decision 0005). Headings with several pages are native disclosure controls, so
 * they open in place before scripts load. With the menu closed to its icon rail, a heading opens its pages
 * in a panel beside it instead. Settings is one item (decision 61): its pages are listed once, in the column
 * beside each Settings page (app/components/settings-column.tsx), and on a phone that list is a screen by itself.
 */
function AdminMenu({
  groups,
  closed,
  flyout,
  openFlyout,
  waiting,
  inPanel = false,
}: {
  groups: VisibleGroup[];
  closed: boolean;
  flyout: Flyout | null;
  openFlyout: (label: string | null, from?: HTMLElement, focusFirst?: boolean) => void;
  waiting: ShellWaiting;
  /** Inside the phone's account panel: always open, never a side panel. */
  inPanel?: boolean;
}) {
  const { pathname } = useLocation();
  const going = useGoingTo();
  const activeGroup = groups.find((g) => currentPage(g, going))?.label;
  const rail = closed && !inPanel;
  return (
    <ul>
      {groups.map((g) => {
        const built = g.pages.filter((p): p is { label: string; to: string } => p.to !== null);
        const first = built[0];
        if (!first) return null;
        if (built.length === 1)
          return (
            <li key={g.label}>
              <MenuLink
                item={{ to: first.to, label: first.label, icon: g.icon }}
                closed={rail}
                end={first.to === "/admin"}
                waiting={waiting[first.to]}
              />
            </li>
          );
        const active = g.label === activeGroup;
        if (g.icon === "settings")
          return (
            <li key={g.label}>
              <Link
                to={inPanel ? `${first.to}?list=1` : first.to}
                title={rail ? g.label : undefined}
                className={`k-it ${active ? "on" : ""}`}
                aria-current={currentPage(g, pathname) ? "page" : undefined}
              >
                <Row icon={solid(g.icon)} label={g.label} waiting={waitingIn(g, waiting)} />
              </Link>
            </li>
          );
        const open = rail && flyout?.label === g.label;
        return (
          <li key={g.label}>
            <details open={active}>
              {/* biome-ignore lint/a11y/noStaticElementInteractions: a disclosure's summary is a control in its own right */}
              {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: with the menu closed it opens a side panel, and says so */}
              <summary
                className={`k-it ${active ? "par" : ""}`}
                data-flyout-heading={inPanel ? undefined : g.label}
                title={rail ? g.label : undefined}
                aria-haspopup={rail ? "true" : undefined}
                aria-expanded={rail ? open : undefined}
                aria-controls={open ? "menu-flyout" : undefined}
                onClick={(e) => {
                  if (!rail) return;
                  e.preventDefault();
                  openFlyout(open ? null : g.label, e.currentTarget);
                }}
                onKeyDown={(e) => {
                  if (!rail) return;
                  if (e.key === "ArrowRight" || e.key === " " || e.key === "Enter") {
                    e.preventDefault();
                    openFlyout(g.label, e.currentTarget, true);
                  }
                }}
                onKeyUp={(e) => {
                  // The space bar opens a disclosure when it is let go; closed, the side panel is opened instead.
                  if (rail && e.key === " ") e.preventDefault();
                }}
              >
                <Row icon={solid(g.icon)} label={g.label} chevron waiting={waitingIn(g, waiting)} />
              </summary>
              <SubPages group={g} waiting={waiting} />
            </details>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The pages under a heading. Only one is current: the one whose address is the closest match, so a page whose
 * address starts with another's is current on its own pages, and the shorter one is not. The one being gone to is
 * marked at once, before its page has loaded.
 */
function SubPages({
  group,
  waiting,
  onChoose,
}: {
  group: VisibleGroup;
  waiting: ShellWaiting;
  onChoose?: () => void;
}) {
  const { pathname } = useLocation();
  const id = useId();
  const current = currentPage(group, pathname);
  const marked = currentPage(group, useGoingTo());
  const item = (p: VisiblePage) =>
    p.to ? (
      // By its address: a page an add-on adds may share a name with one of the product's own.
      <li key={p.to}>
        <Link
          to={p.to}
          onClick={onChoose}
          className={`k-sr ${p.to === marked ? "on" : ""}`}
          aria-current={p.to === current ? "page" : undefined}
        >
          <span data-label>{p.label}</span>
          <Waiting count={waiting[p.to]} />
        </Link>
      </li>
    ) : null;
  // A heading with small headings of its own (decision 47): each run of pages is a list named by its small heading,
  // which is plain words, not a link, so a screen reader announces "Your site, list, 4 items".
  return (
    <ul className="k-sub">
      {sectionsOf(group.pages).map((s, i) =>
        s.section ? (
          <li key={s.section} className="k-subg">
            <span id={`${id}-${i}`} className="k-mg">
              {s.section}
            </span>
            <ul className="k-subl" aria-labelledby={`${id}-${i}`}>
              {s.pages.map(item)}
            </ul>
          </li>
        ) : (
          s.pages.map(item)
        ),
      )}
    </ul>
  );
}

/**
 * The page of a heading that is current: the one whose address is the closest match, so a page whose address starts
 * with another's is current on its own pages; failing that, the one the page is reached from (Integrations, on AI).
 */
export function currentPage(group: VisibleGroup, pathname: string): string | undefined {
  const built = group.pages.filter((p): p is VisiblePage & { to: string } => !!p.to);
  return (
    built.filter((p) => isUnder(pathname, p.to)).sort((a, b) => b.to.length - a.to.length)[0]?.to ??
    built.find((p) => reachedFrom(p, pathname))?.to
  );
}

// ---- Appearance: light, match this device, dark ----

type Choice = Theme | "device";

/** The person's choice of light, dark or their device's own setting, remembered on this device. */
function useTheme(): [Choice, (t: Choice) => void] {
  const [choice, setLocal] = useState<Choice>("device");
  useEffect(() => {
    setLocal(savedTheme());
    const sync = () => setLocal(savedTheme());
    window.addEventListener("oslms-theme", sync);
    return () => window.removeEventListener("oslms-theme", sync);
  }, []);
  return [
    choice,
    (t) => {
      setTheme(t);
      setLocal(t);
    },
  ];
}

const CHOICES: { key: Choice; label: string; word: string; icon: KIconName }[] = [
  { key: "light", label: "Light mode", word: "Light", icon: "sun" },
  { key: "device", label: "Match this device", word: "Auto", icon: "auto" },
  { key: "dark", label: "Dark mode", word: "Dark", icon: "moon" },
];

/** A three-way switch, shown as icons with their names for screen readers and on hover. */
/**
 * "Match this device" follows the device's own setting as it changes, not only when the page loads. Used by the
 * page frame and by pages that draw their own frame (the course view, decision 0022).
 */
export function useFollowDevice() {
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const follow = () => {
      if (savedTheme() === "device") setTheme("device");
    };
    // The device's setting may have changed after the page first showed and before its scripts started;
    // a change in that gap sends no event, so the page catches up once here.
    follow();
    media.addEventListener("change", follow);
    return () => media.removeEventListener("change", follow);
  }, []);
}

/**
 * Light, dark or match this device: in the account menu, the phone's account panel and the course view's Contents.
 * With `words` each choice is written (Light, Auto, Dark); otherwise it is an icon. Either way a screen reader hears
 * the full name, which holds the word shown.
 */
export function ThemeSwitch({ words = false }: { words?: boolean }) {
  const [choice, choose] = useTheme();
  return (
    <fieldset className="k-theme">
      <legend className="sr-only">Light, dark or match this device</legend>
      <span className="k-tlab" aria-hidden="true">
        Appearance
      </span>
      <span className="k-seg3">
        {CHOICES.map((c) => (
          <button
            key={c.key}
            type="button"
            aria-pressed={choice === c.key}
            aria-label={words && c.key === "device" ? `${c.word}: match this device` : c.label}
            title={c.label}
            onClick={() => choose(c.key)}
          >
            {words ? c.word : <KIcon name={c.icon} size={16} />}
          </button>
        ))}
      </span>
    </fieldset>
  );
}

// ---- The account ----

export const accountSections = [
  { to: "/account", label: "My profile" },
  { to: "/account/settings", label: "Account settings" },
  { to: "/account/notifications", label: "Notification preferences" },
  { to: "/account/language", label: "Language: English (UK)" },
  { to: "/account/accessibility", label: "Accessibility settings" },
  { to: "/account/privacy", label: "Privacy and my data" },
];

function WhoAmI({ user }: { user: ShellUser }) {
  return (
    <div className="k-pi">
      <p>
        <b>{user.name}</b>
      </p>
      <p>
        <span>{user.email}</span>
      </p>
      <p>
        <span>{user.roleLabel}</span>
      </p>
    </div>
  );
}

function AccountLinks({ groupLink }: { groupLink?: string }) {
  return (
    <ul>
      {[
        ...(groupLink ? [{ to: groupLink, label: "Your group" }] : []),
        ...accountSections,
        ...accountExtras,
      ].map((item) => (
        <li key={item.to}>
          <a href={item.to} className="k-pr">
            {item.label}
          </a>
        </li>
      ))}
    </ul>
  );
}

/**
 * Signing out loads a fresh page (rule I11): the page signed out from goes, with the data it was first given (the
 * person's name and email address). While the site answers, the button says it is working.
 */
function SignOut() {
  const [leaving, setLeaving] = useState(false);
  return (
    <Form method="post" action="/account" reloadDocument onSubmit={() => setLeaving(true)}>
      <input type="hidden" name="intent" value="sign-out" />
      <button type="submit" className="k-pr out" disabled={leaving} aria-busy={leaving || undefined}>
        {leaving ? "Signing out…" : "Sign out"}
      </button>
    </Form>
  );
}

/** A person's initials in the frame: neutral, as the frame keeps colour for what needs attention. */
function Initials({ name }: { name: string }) {
  return (
    <span aria-hidden="true" className="k-avt k-avt-n">
      {initials(name)}
    </span>
  );
}

/**
 * Who you are, your account pages, Appearance and Sign out, in a menu that opens upwards from the bottom left. It
 * is wider than the folded menu and opens from it as it is.
 */
function AccountMenu({ user, groupLink, closed }: { user: ShellUser; groupLink?: string; closed: boolean }) {
  return (
    <details data-k-pop>
      <summary className="k-acct" title={closed ? user.name : undefined}>
        <span className="k-acct-in">
          <Initials name={user.name} />
          <span className="k-acct-who" aria-hidden="true">
            <span className="k-an">{user.name}</span>
            <span className="k-ar">{user.roleLabel}</span>
          </span>
          <span className="k-ud">
            <KIcon name="updown" size={16} />
          </span>
          <span className="sr-only">Account menu for {user.name}</span>
        </span>
      </summary>
      <div className="k-pop">
        <WhoAmI user={user} />
        <div className="k-psep" />
        <AccountLinks groupLink={groupLink} />
        <div className="k-psep" />
        <ThemeSwitch words />
        <div className="k-psep" />
        <SignOut />
      </div>
    </details>
  );
}

function NotificationsLink({ phone = false }: { phone?: boolean }) {
  // How many notifications are new (docs/features/learner-completion.md, section 1), from the signed-in layout.
  const unread = (useRouteLoaderData("routes/app/layout") as { unread?: number } | undefined)?.unread ?? 0;
  return (
    <NavLink to="/notifications" title="Notifications" className={phone ? "k-rb" : "k-gb"}>
      <KIcon name="bell" size={phone ? 20 : 17} />
      {unread > 0 && <i className="k-dot" aria-hidden="true" />}
      <span className="sr-only">Notifications{unread > 0 ? `, ${unread} new` : ""}</span>
    </NavLink>
  );
}

/**
 * True once the page has scrolled past its heading. Only the parts that change use it, so scrolling
 * never redraws the page itself (a course's package must not be disturbed while it saves).
 */
function useScrolled(pane: RefObject<HTMLElement | null>) {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    // The main pane scrolls; on a phone the page itself does.
    const el = pane.current;
    const onScroll = () => setScrolled(Math.max(window.scrollY, el?.scrollTop ?? 0) > 72);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    el?.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      el?.removeEventListener("scroll", onScroll);
    };
  }, [pane]);
  return scrolled;
}

/**
 * The page's name in the top bar, with Back to its parent before it (decision 61): "‹ Settings / Security alerts".
 * The name is the page's main heading, a label beside the page's own, or shown once the page's own heading has
 * scrolled away; Back is always there when the page has a parent. Back is a landmark of its own, "Breadcrumb", as it
 * says where the page sits.
 */
function BarTitle({
  title,
  bar,
  pane,
  back,
}: {
  title: ReactNode;
  bar: ShellBar;
  pane: RefObject<HTMLElement | null>;
  back: ShellBack | null;
}) {
  const scrolled = useScrolled(pane);
  const up = back && !back.phone ? back : null;
  const own = bar.mode === "scrolled";
  // A line under the name that only says where the page sits ("Settings") is said by Back already.
  const sub = up && bar.sub === up.label ? null : bar.sub;
  return (
    <div className="k-bt" data-up={up ? "" : undefined}>
      {up && (
        <nav aria-label="Breadcrumb" className="k-up" data-trail="">
          <BackLink back={up} />
        </nav>
      )}
      <div className="k-bw" data-own={own ? "scrolled" : undefined} data-shown={own ? scrolled : undefined}>
        {up && (
          <span aria-hidden="true" className="k-bsep">
            /
          </span>
        )}
        {bar.mode === "heading" ? (
          <h1 className="k-t1">{title}</h1>
        ) : (
          <p className="k-t1" aria-hidden={own ? "true" : undefined}>
            {title}
          </p>
        )}
        {sub && <p className="k-t2">{sub}</p>}
      </div>
    </div>
  );
}

/** Back to the page's parent: its name after a back arrow, heard as "Back to" the name. */
function BackLink({ back, phone = false }: { back: ShellBack; phone?: boolean }) {
  return (
    <Link to={(phone && back.phoneTo) || back.to} className="k-backl" data-trail-back="">
      <KIcon name="back" size={16} />
      <span className="sr-only">Back to </span>
      <span>{back.label}</span>
    </Link>
  );
}

/**
 * Back on a phone, where the top bar is not shown: one row above the page, naming the parent only (the page names
 * itself in its own heading below it). Hidden on wider screens, where Back is in the top bar.
 */
function PhoneBack({ back }: { back: ShellBack | null }) {
  if (!back) return null;
  return (
    <nav aria-label="Breadcrumb" className="k-pup" data-trail="">
      <BackLink back={back} phone />
    </nav>
  );
}

/**
 * A thin line along the foot of the top bar while the next page loads (decision 61), so a press is seen to have been
 * taken on a slow connection. It shows only once loading has taken a moment, and runs still where motion is turned
 * off. Decoration: the menu's mark has already moved to where the person is going.
 */
function LoadingLine() {
  const busy = useNavigation().state !== "idle";
  return <span className="k-load" aria-hidden="true" data-on={busy ? "" : undefined} />;
}

export function AppShell({
  brand,
  user,
  learnerNav,
  adminNav,
  groupNav = [],
  addonNav = [],
  title,
  bar = { mode: "scrolled" },
  waiting = {},
  version = "",
  viewing = null,
  demo = false,
  back = null,
  panel: toldPanel,
  panelStarts,
  children,
}: {
  brand: ShellBrand;
  user: ShellUser;
  learnerNav: VisibleLearnerItem[];
  adminNav: VisibleGroup[];
  /** For group managers: their group's pages. */
  groupNav?: { to: string; label: string }[];
  /** The pages add-ons add for learners (docs/features/add-ons.md): after the learner pages, never in the phone's bar. */
  addonNav?: { to: string; label: string }[];
  title: ReactNode;
  bar?: ShellBar;
  waiting?: ShellWaiting;
  /** The version of the product that is running, shown small at the foot of every page. */
  version?: string;
  /** While an administrator views the site as a learner: whom, and where Back goes. */
  viewing?: { name: string; backTo: string } | null;
  /** The visitor demo (decision 0030): its line at the top of every page. */
  demo?: boolean;
  /** Where Back in the top bar leads: the page's parent (decision 61). */
  back?: ShellBack | null;
  /** The right panel, when the page fills one (`frame.panel`). */
  panel?: ShellPanel;
  /** "folded" when the page asks for its panel to start folded away (`frame.panelStarts`). */
  panelStarts?: "folded";
  children: ReactNode;
}) {
  const { pathname } = useLocation();
  const [closed, setClosed, where] = useMenuState();
  const [panelClosed, setPanelClosed] = usePanelState(
    Boolean(toldPanel) && panelStarts === "folded",
    pathname,
  );
  // A page may give its panel a count that changes as the page is used (app/lib/frame.ts, `useFramePanel`).
  const [liveCount, setLiveCount] = useState<number | undefined>(undefined);
  const panel = toldPanel && liveCount !== undefined ? { ...toldPanel, count: liveCount } : toldPanel;
  // A panel for what is chosen in a list is a sheet on a phone: up while something is chosen, or once the page
  // asks for it, and down again when nothing is chosen any more.
  const [sheetAsked, setSheetAsked] = useState(false);
  const sheet = panel?.sheet;
  const sheetUp = sheet ? sheet.state === "open" || (sheet.state === "ready" && sheetAsked) : undefined;
  useEffect(() => {
    if (sheet?.state === "none") setSheetAsked(false);
  }, [sheet?.state]);
  const sheetRef = useRef(sheet);
  sheetRef.current = sheet;
  const navigate = useNavigate();
  // On a tablet the open menu lies over the page: the page behind is out of reach until the menu closes, so
  // nothing that has focus is ever hidden under the menu. The right panel does the same from the other side.
  const over = where === "mid" && !closed;
  const panelOver = where === "mid" && Boolean(panel) && !panelClosed;
  // On a phone the panel follows the page and is always there, unless it is a sheet, which is there while up.
  const panelShown = where === "phone" ? sheetUp !== false : !panelClosed;
  const paneRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const panelToggleRef = useRef<HTMLButtonElement>(null);
  usePanePlace(paneRef);
  useScrollRoom();
  useTableRoles();
  const [flyout, setFlyout] = useState<Flyout | null>(null);
  const flyoutRef = useRef<HTMLElement>(null);
  const menuRef = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);

  useFollowDevice();

  /** Closes every open floating panel (the account menus, row menus); `back` returns focus to what opened it. */
  const closePanels = useCallback((back = false, except?: Element | null) => {
    let closedOne = false;
    for (const d of document.querySelectorAll<HTMLDetailsElement>("details[data-k-pop][open]")) {
      if (except && d.contains(except)) continue;
      d.open = false;
      closedOne = true;
      if (back) d.querySelector<HTMLElement>("summary")?.focus();
    }
    return closedOne;
  }, []);

  // Choosing a page, or going anywhere else, closes whatever was floating. On a tablet, where the open menu
  // lies over the page, it folds away as well (and stays folded, as after a click outside it).
  const wasAt = useRef(pathname);
  useEffect(() => {
    if (wasAt.current === pathname) return;
    wasAt.current = pathname;
    setFlyout(null);
    closePanels();
    if (band() === "mid" && document.documentElement.dataset.kMenu !== "closed") setClosed(true, true);
    if (band() === "mid" && document.documentElement.dataset.kPanel === "open") setPanelClosed(true, true);
  }, [pathname, closePanels, setClosed, setPanelClosed]);
  // Keep the page you are on in view in the menu, even when the menu is longer than the screen.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on every change of page
  useEffect(() => {
    menuRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
  }, [pathname, closed]);

  const openFlyout = useCallback((label: string | null, from?: HTMLElement, focusFirst = false) => {
    if (!label || !from) return setFlyout(null);
    const r = from.getBoundingClientRect();
    const right = menuRef.current?.getBoundingClientRect().right ?? r.right;
    setFlyout({ label, top: r.top - 12, left: right + 10 });
    if (focusFirst)
      requestAnimationFrame(() => flyoutRef.current?.querySelector<HTMLElement>("a[href]")?.focus());
  }, []);
  // The side panel never runs off the bottom of the screen.
  useEffect(() => {
    const el = flyoutRef.current;
    if (!el || !flyout) return;
    const top = Math.max(12, Math.min(flyout.top, window.innerHeight - el.offsetHeight - 12));
    el.style.top = `${top}px`;
  }, [flyout]);

  // One place for "choose outside" and Escape.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const t = e.target as Element;
      closePanels(false, t);
      if (flyout && !flyoutRef.current?.contains(t) && !headingFor(flyout.label)?.contains(t))
        setFlyout(null);
      if (
        band() === "mid" &&
        document.documentElement.dataset.kMenu !== "closed" &&
        !menuRef.current?.contains(t) &&
        !toggleRef.current?.contains(t) &&
        !flyoutRef.current?.contains(t)
      )
        setClosed(true, true);
      if (
        band() === "mid" &&
        panelRef.current &&
        document.documentElement.dataset.kPanel === "open" &&
        !panelRef.current.contains(t) &&
        !panelToggleRef.current?.contains(t)
      )
        setPanelClosed(true, true);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (flyout) {
        e.preventDefault();
        const heading = headingFor(flyout.label);
        setFlyout(null);
        heading?.focus();
      } else if (closePanels(true)) e.preventDefault();
      else if (band() === "mid" && document.documentElement.dataset.kMenu !== "closed") {
        e.preventDefault();
        setClosed(true, true);
        // Once the page behind is back in reach.
        setTimeout(() => toggleRef.current?.focus(), 50);
      } else if (band() === "mid" && panelRef.current && document.documentElement.dataset.kPanel === "open") {
        e.preventDefault();
        setPanelClosed(true, true);
        setTimeout(() => panelToggleRef.current?.focus(), 50);
      }
    };
    const onFocusOut = (e: FocusEvent) => {
      const to = e.relatedTarget as Element | null;
      if (!to) return;
      // On a tablet or phone, a tap on a link inside an open panel first moves focus to the nearest focusable
      // container that holds the panel (the menu). Closing the panel then would make the tap's click fall
      // through to whatever is behind it, so focus moving to a container of an open panel leaves it open.
      for (const d of document.querySelectorAll("details[data-k-pop][open]")) if (to.contains(d)) return;
      closePanels(false, to);
    };
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);
    document.addEventListener("focusout", onFocusOut);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("focusout", onFocusOut);
    };
  }, [flyout, closePanels, setClosed, setPanelClosed]);

  // A page can ask for its panel: to open it when a row is chosen, and to put it away once it has done its work
  // where it lies over the page. Neither changes what is remembered for this width of screen.
  useEffect(
    () =>
      onFramePanel((what) => {
        if (what === "open") {
          setSheetAsked(true);
          if (document.documentElement.dataset.kPanel !== "open") setPanelClosed(false, false);
          // Over the page, on a tablet or as a phone's sheet, focus goes into it; beside the page it stays put.
          if (band() !== "wide")
            setTimeout(() => panelRef.current?.querySelector<HTMLElement>("button, a[href]")?.focus(), 80);
        } else if (band() === "mid") setPanelClosed(true, false);
        else if (band() === "phone") {
          // A sheet that is up because a row is chosen goes down by letting go of the row.
          setSheetAsked(false);
          const open = sheetRef.current;
          if (open?.state === "open") navigate(open.closeTo, { replace: true, preventScrollReset: true });
        }
      }),
    [setPanelClosed, navigate],
  );

  // The search shortcut: Command and K where the keyboard has that key, Ctrl and K elsewhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || (e.key !== "k" && e.key !== "K")) return;
      const input = document.querySelector<HTMLInputElement>("#topbar input[type=search]");
      if (!input || input.closest("#topbar")?.getClientRects().length === 0) return;
      e.preventDefault();
      input.focus();
      input.select();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  function toggle() {
    setFlyout(null);
    if (!closed) closePanels();
    setClosed(!closed, true);
    // Opened over the page on a tablet, focus goes into the menu, as the button is now behind it.
    if (closed && band() === "mid")
      setTimeout(() => menuRef.current?.querySelector<HTMLElement>("a[href]")?.focus(), 50);
  }

  /** Folds the right panel away or opens it. Opened over the page on a tablet, focus goes into it. */
  function togglePanel() {
    const opening = panelClosed;
    setPanelClosed(!panelClosed, true);
    if (band() !== "mid") return;
    if (opening)
      setTimeout(() => panelRef.current?.querySelector<HTMLElement>("button, a[href]")?.focus(), 50);
    else setTimeout(() => panelToggleRef.current?.focus(), 50);
  }

  /** What the page may ask of its panel: to show it or fold it away, and to count what is in it as it is used. */
  const panelControl: FramePanelControl = {
    showing: where === "phone" || !panelClosed,
    show: () => {
      if (band() === "phone") panelRef.current?.scrollIntoView({ block: "start" });
      // Once the click that asked for it is over: on a tablet that click is one outside the panel, which folds it.
      else
        setTimeout(() => {
          if (document.documentElement.dataset.kPanel === "closed") setPanelClosed(false, false);
        }, 0);
    },
    hide: () => {
      if (band() !== "phone" && document.documentElement.dataset.kPanel === "open")
        setPanelClosed(true, false);
    },
    setCount: setLiveCount,
  };

  // A learner's bar: the same places, names and order as the menu, then Help. Staff have Home, their main
  // administration pages and More (rule B48). The account and notifications are in the top row.
  const { bar: tabs, more: moreTabs } = phoneBarFor<IconName>(learnerNav, adminNav);
  const flyoutGroup = flyout ? adminNav.find((g) => g.label === flyout.label) : undefined;
  const groupIcons: KIconName[] = ["manage", "people", "reports"];
  // The screen's tour (decision 0102): offered once, and started from Help at any time.
  const screenTour = useScreenTour(tourForScreen(pathname));
  const pageHelp = {
    place: bar.help?.place ?? "",
    where: { path: pathname, label: bar.help?.label ?? "", courseId: null, itemId: null },
    backLabel: bar.help?.label || "the page",
    screenGuides: bar.help?.guides ?? [],
    tour: screenTour.available ? { name: screenTour.name, start: screenTour.start } : undefined,
  };

  return (
    <HelpProvider page={pageHelp}>
      {screenTour.node}
      <div className="k-app" data-panel={panel ? "" : undefined}>
        <nav aria-label="Main" ref={menuRef} id="menu" className="k-side">
          <a href="/home" className="k-brand" title={closed ? brand.siteName : undefined}>
            <span className="k-brand-in">
              <BrandMark brand={brand} size={24} />
              <span className="k-brand-name">{brand.siteName}</span>
            </span>
          </a>
          <div className="k-nav">
            <p aria-hidden="true" className="k-lab">
              Learning
            </p>
            {/* Only what is built: an item planned for later has no place in the menu (decision 61). */}
            {learnerNav.map((item) =>
              item.to ? (
                <MenuLink
                  key={item.label}
                  item={{ to: item.to, label: item.label, icon: item.icon }}
                  closed={closed}
                />
              ) : null,
            )}
            {addonNav.map((item) => (
              <MenuLink
                key={item.to}
                item={{ to: item.to, label: item.label, icon: "catalogue" }}
                icon="addon"
                closed={closed}
              />
            ))}
            <p aria-hidden="true" className="k-lab">
              Support
            </p>
            <MenuLink item={{ ...helpPlace }} closed={closed} />
            <MenuLink
              item={{ to: "/guides", label: "Guides", icon: "courses" }}
              closed={closed}
              icon="guides"
            />
            {groupNav.length > 0 && (
              <div>
                <p aria-hidden="true" className="k-lab">
                  <Term text="Your group" />
                </p>
                <nav aria-label="Your group">
                  {groupNav.map((item, i) => (
                    <MenuLink
                      key={item.to}
                      item={{ to: item.to, label: item.label, icon: "manage" }}
                      icon={groupIcons[i % 3]}
                      closed={closed}
                      end
                      waiting={waiting[item.to]}
                    />
                  ))}
                </nav>
              </div>
            )}
            {adminNav.length > 0 && (
              <div>
                <p aria-hidden="true" className="k-lab">
                  Administration
                </p>
                <nav aria-label="Administration">
                  <AdminMenu
                    groups={adminNav}
                    closed={closed}
                    flyout={flyout}
                    openFlyout={openFlyout}
                    waiting={waiting}
                  />
                </nav>
              </div>
            )}
          </div>
          <div className="k-foot">
            <AccountMenu user={user} groupLink={groupNav[0]?.to} closed={closed} />
          </div>
        </nav>

        {closed && flyout && flyoutGroup && (
          <nav
            id="menu-flyout"
            ref={flyoutRef}
            aria-label={`${flyoutGroup.label} pages`}
            style={{ top: flyout.top, left: flyout.left }}
            onKeyDown={(e) => {
              const links = [...(flyoutRef.current?.querySelectorAll<HTMLElement>("a[href]") ?? [])];
              const at = links.indexOf(document.activeElement as HTMLElement);
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                const next = links[(at + (e.key === "ArrowDown" ? 1 : -1) + links.length) % links.length];
                next?.focus();
              } else if (e.key === "ArrowLeft") {
                e.preventDefault();
                const heading = headingFor(flyout.label);
                setFlyout(null);
                heading?.focus();
              }
            }}
            onBlur={(e) => {
              const to = e.relatedTarget as Node | null;
              if (to && !flyoutRef.current?.contains(to) && !headingFor(flyout.label)?.contains(to))
                setFlyout(null);
            }}
            className="k-fly k-glass"
          >
            <p className="k-fh">{flyoutGroup.label}</p>
            <SubPages group={flyoutGroup} waiting={waiting} onChoose={() => setFlyout(null)} />
          </nav>
        )}
        <div className="k-scrim" aria-hidden="true" />

        <div className="k-main" ref={paneRef} inert={over || panelOver}>
          <header className="k-bar" id="topbar">
            <button
              type="button"
              ref={toggleRef}
              className="k-tgl"
              aria-label="Show or hide the menu"
              title="Show or hide the menu"
              aria-controls="menu"
              aria-expanded={!closed}
              onClick={toggle}
            >
              <KIcon name="side" />
            </button>
            <BarTitle title={title} bar={bar} pane={paneRef} back={back} />
            <SearchBox variant="bar" />
            <div className="k-grp">
              <NotificationsLink />
              {bar.help?.guides.length ? (
                <TopHelpButton />
              ) : (
                <NavLink to="/help" className="k-gb" title="Help and support">
                  <KIcon name="help" />
                  <span className="sr-only">Help and support</span>
                </NavLink>
              )}
            </div>
            {bar.actions && <div className="k-acts">{bar.actions}</div>}
            {panel && (
              <button
                type="button"
                ref={panelToggleRef}
                className="k-gb k-ptgl"
                aria-label={`Show or hide ${panel.label}${
                  panelClosed && panel.count
                    ? `, ${panel.count.toLocaleString("en-GB")} ${panel.countWords?.(panel.count) ?? "inside"}`
                    : ""
                }`}
                title={`Show or hide ${panel.label}`}
                aria-controls="side-panel"
                aria-expanded={!panelClosed}
                onClick={togglePanel}
              >
                <KIcon name="side" />
                {panelClosed && panel.count ? (
                  <span className="k-bd" aria-hidden="true">
                    {panel.count.toLocaleString("en-GB")}
                  </span>
                ) : null}
              </button>
            )}
            <LoadingLine />
          </header>

          <header className="k-ptop">
            <a href="/home" className="k-pbrand">
              <BrandMark brand={brand} size={24} />
              <span className="k-site">{brand.siteName}</span>
            </a>
            <NotificationsLink phone />
            <details className="k-pacct" data-k-pop>
              <summary className="k-pav">
                <Initials name={user.name} />
                <span className="sr-only">Account menu for {user.name}</span>
              </summary>
              <div className="k-ppop k-glass">
                <WhoAmI user={user} />
                <div className="k-psep" />
                {/* As in the account menu on a computer: light, dark or the device's own setting. */}
                <ThemeSwitch words />
                <div className="k-psep" />
                <a href="/search" className="k-pr">
                  Search
                </a>
                <AccountLinks groupLink={groupNav[0]?.to} />
                {addonNav.length > 0 && (
                  <>
                    <div className="k-psep" />
                    {/* The phone's bottom bar holds five places, so pages that add-ons add are listed here. */}
                    <p className="k-ph">More</p>
                    <ul>
                      {addonNav.map((item) => (
                        <li key={item.to}>
                          <a href={item.to} className="k-pr">
                            {item.label}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {groupNav.length > 0 && (
                  <>
                    <div className="k-psep" />
                    <p className="k-ph">
                      <Term text="Your group" />
                    </p>
                    <ul>
                      {groupNav.map((item) => (
                        <li key={item.to}>
                          <a href={item.to} className="k-pr">
                            {item.label}
                            <Waiting count={waiting[item.to]} />
                          </a>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {adminNav.length > 0 && (
                  <>
                    <div className="k-psep" />
                    <p className="k-ph">Administration</p>
                    <AdminMenu
                      groups={adminNav}
                      closed={false}
                      flyout={null}
                      openFlyout={() => undefined}
                      waiting={waiting}
                      inPanel
                    />
                  </>
                )}
                <div className="k-psep" />
                <SignOut />
              </div>
            </details>
            <LoadingLine />
          </header>

          <div className="k-content" id="content" tabIndex={-1}>
            <PhoneBack back={back} />
            {demo && <DemoBanner />}
            {viewing && (
              <div role="status" className="k-viewing">
                <span className="min-w-0 flex-1">
                  Viewing as <strong>{viewing.name}</strong>. Nothing can be changed, and this visit is
                  recorded in the audit log.
                </span>
                <a href={viewing.backTo} className="k-btn k-btn-alt k-btn-sm">
                  Back to administration
                </a>
              </div>
            )}
            <FramePanelContext.Provider value={panelControl}>{children}</FramePanelContext.Provider>
          </div>
          {/* After the page's content, which grows to fill the pane, so it sits at the pane's foot (context-help.md). */}
          <NeedHelp />
          <footer className="k-ver">Kanati LMS{version ? ` ${version}` : ""}</footer>
        </div>

        {panel && (
          <aside
            id="side-panel"
            ref={panelRef}
            aria-labelledby="side-panel-name"
            className="k-rp"
            data-sheet={sheetUp === undefined ? undefined : sheetUp ? "up" : "down"}
            inert={over || !panelShown}
          >
            <div className="k-rp-in">
              <div className="k-rph">
                <h2 id="side-panel-name">{panel.label}</h2>
                {panel.count !== undefined && panel.countInHeading !== false && (
                  <span className="k-rpn">
                    {panel.count.toLocaleString("en-GB")}
                    <span className="sr-only"> {panel.countWords?.(panel.count) ?? "inside"}</span>
                  </span>
                )}
                {sheet && where === "phone" ? (
                  <Link
                    to={sheet.closeTo}
                    replace
                    preventScrollReset
                    className="k-gb k-rpx"
                    aria-label={`Close ${panel.label}`}
                    title={`Close ${panel.label}`}
                    onClick={() => setSheetAsked(false)}
                  >
                    <KIcon name="x" size={16} />
                  </Link>
                ) : (
                  <button
                    type="button"
                    className="k-gb k-rpx"
                    aria-label={`Hide ${panel.label}`}
                    title={`Hide ${panel.label}`}
                    onClick={togglePanel}
                  >
                    <KIcon name="x" size={16} />
                  </button>
                )}
              </div>
              {/* It scrolls by itself, so the keyboard can reach it even when nothing inside takes focus. */}
              {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must be reachable by keyboard */}
              <div className="k-rpb" tabIndex={0}>
                {panel.content}
              </div>
            </div>
          </aside>
        )}

        <nav aria-label="Tabs" className="k-tabs">
          {tabs.map((t) => (
            <NavLink
              key={t.to}
              to={t.to}
              // The Dashboard's address begins every administration page's: it is the place only on itself.
              end={t.to === "/admin"}
              className={({ isPending }) => `k-tab${isPending ? " pend" : ""}`}
            >
              <KIcon name={solid(t.icon as IconName)} size={24} />
              <span>{t.label}</span>
            </NavLink>
          ))}
          {moreTabs.length > 0 && (
            // Everything else this person can open, in a list that opens upwards over the bar.
            <details
              className={`k-tab k-tabmore${moreTabs.some((t) => isUnder(pathname, t.to)) ? " here" : ""}`}
              data-k-pop
              data-phone-more=""
            >
              <summary className="k-tabmore-s">
                <KIcon name="more" size={24} />
                <span>More</span>
              </summary>
              <div className="k-ppop k-pmore k-glass">
                <ul>
                  {moreTabs.map((t) => (
                    <li key={t.to}>
                      <NavLink to={t.to} className="k-pr">
                        {t.label}
                      </NavLink>
                    </li>
                  ))}
                </ul>
              </div>
            </details>
          )}
        </nav>
      </div>
    </HelpProvider>
  );
}
