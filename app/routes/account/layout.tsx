import { NavLink, Outlet, useMatches } from "react-router";
import { accountSections } from "~/components/shell";
import type { FrameHandle } from "~/lib/frame";
import { servicesContext } from "~/server/services";
import { requireUser } from "~/server/session.server";
import type { Route } from "./+types/layout";

// The person's own pages, with a list of all of them beside the page so they can move between them.
export async function loader({ request, context }: Route.LoaderArgs) {
  await requireUser(context.get(servicesContext), request);
  return null;
}

const shortLabel = (label: string) => (label.startsWith("Language") ? "Language" : label);

/**
 * The account pages (docs/features/learner-design.md, section 9): a quiet list of the account's pages, as plain
 * links, beside the page on a computer and above it on a tablet or a phone.
 */
export default function AccountLayout() {
  // The page's own name, for phones, where the top bar that names it is not shown.
  const title = [...useMatches()].reverse().find((m) => (m.handle as FrameHandle | undefined)?.title)
    ?.handle as FrameHandle | undefined;
  return (
    <div className="k-page k-lp">
      <div className="k-phead">{title?.title && <h1>{title.title}</h1>}</div>
      <div className="k-acc">
        <nav aria-label="Your account" className="k-acc-nav">
          <ul>
            {accountSections.map((s) => (
              <li key={s.to}>
                <NavLink to={s.to} end>
                  {shortLabel(s.label)}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="k-acc-body">
          <Outlet />
        </div>
      </div>
    </div>
  );
}
