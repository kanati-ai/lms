import type { ReactNode } from "react";
import { Link, useLocation, useRouteLoaderData, useSearchParams } from "react-router";
import { currentPage } from "~/components/shell";
import { sectionsOf, type VisibleGroup, type VisiblePage } from "~/config/admin-menu";

/**
 * Settings' own list of pages, beside the page (docs/features/next-gen-look.md, "A settings form"). It is the only
 * list of them (decision 61): the main menu holds Settings as one item. It lists the pages the administration menu
 * holds under Settings, in the same small groups and for the same person, so it can never offer a page the menu
 * would not. Each is an ordinary link to the page's own address.
 *
 * On a phone there is room for one or the other: the page, with Back to "Settings" above it (the frame's, as for
 * every page with a parent), or the list.
 * Which is in the address (`?list=1`), so it works before scripts load and Back returns to the page. On a tablet
 * or a computer the address makes no difference: both are always there.
 */

/** The Settings heading of this person's menu and the page of it being shown, when the page is one of its pages. */
function useSettingsPages(): { group: VisibleGroup; current: string } | null {
  const layout = useRouteLoaderData("routes/app/layout") as { adminNav?: VisibleGroup[] } | undefined;
  const { pathname } = useLocation();
  const group = layout?.adminNav?.find((g) => g.icon === "settings");
  const current = group ? currentPage(group, pathname) : undefined;
  return group && current ? { group, current } : null;
}

/** One small group's pages, named by its heading when it has one. */
function Pages({ pages, current, named }: { pages: VisiblePage[]; current: string; named?: string }) {
  return (
    <ul aria-labelledby={named}>
      {pages.map((p) =>
        p.to ? (
          <li key={p.to}>
            <Link to={p.to} className="st-pg" aria-current={p.to === current ? "page" : undefined}>
              {p.label}
            </Link>
          </li>
        ) : null,
      )}
    </ul>
  );
}

/** A Settings page with the list of Settings pages beside it; any other page as it is. */
export function WithSettingsColumn({ children }: { children: ReactNode }) {
  const found = useSettingsPages();
  const [search] = useSearchParams();
  if (!found) return <>{children}</>;
  const { group, current } = found;
  const list = search.get("list") === "1";
  return (
    <div className="st" data-settings={list ? "list" : "page"}>
      {/* Named "Settings": the menu's own side panel, for the folded menu, is "Settings pages". */}
      <nav className="st-col" aria-label={group.label}>
        <div className="st-col-in">
          {/* The list's own heading, for the phone, where the list is a screen by itself. */}
          {list && <h1 className="st-col-h">{group.label}</h1>}
          {sectionsOf(group.pages).map((s, i) => (
            <div key={s.section ?? `run-${s.pages[0]?.label}`} className="st-col-g">
              {s.section && (
                <p id={`st-col-${i}`} className="st-col-l">
                  {s.section}
                </p>
              )}
              <Pages pages={s.pages} current={current} named={s.section ? `st-col-${i}` : undefined} />
            </div>
          ))}
        </div>
      </nav>
      <div className="st-pane">{children}</div>
    </div>
  );
}
