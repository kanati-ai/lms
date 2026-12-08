import { Link } from "react-router";
import { KIcon } from "~/components/kanati";
import { SearchBox } from "~/components/search-box";
import { MIN_LETTERS, type SearchResults, searchLinks } from "~/config/search";
import type { FrameHandle } from "~/lib/frame";
import { searchFor } from "~/server/search.server";
import { servicesContext } from "~/server/services";
import { readOnly, requireUser } from "~/server/session.server";
import type { Route } from "./+types/search";

const subOf = (q: string) => (q ? `Results for “${q}”` : "Courses, help and guides");

export const handle: FrameHandle<{ q: string } | undefined> = {
  title: "Search",
  frame: { title: "heading", sub: (d) => subOf(d?.q ?? "") },
};

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: loaderData?.q ? `Search: ${loaderData.q}` : "Search" }];
}

/** Search results, and the suggestions under the search box (docs/features/learner-journey.md, section 2). */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  const params = new URL(request.url).searchParams;
  const suggest = params.get("suggest") === "1";
  return searchFor(services, user, params.get("q") ?? "", suggest ? 5 : 50, readOnly(user));
}

function ResultGroups({ r }: { r: SearchResults }) {
  const links = searchLinks(r);
  const groups = [...new Set(links.map((l) => l.group))];
  return (
    <div className="k-stack">
      {groups.map((g) => (
        <section key={g} aria-labelledby={`results-${g.replace(/\W+/g, "-")}`} className="k-pane">
          <div className="k-sech">
            <h2 id={`results-${g.replace(/\W+/g, "-")}`}>{g}</h2>
          </div>
          <ul className="k-list">
            {links
              .filter((l) => l.group === g)
              .map((it) => (
                <li key={it.to}>
                  <Link to={it.to} className="k-li">
                    <span className="k-lt">{it.label}</span>
                    {it.note && <span className="k-lv">{it.note}</span>}
                    <span className="k-chev">
                      <KIcon name="chev" size={16} />
                    </span>
                  </Link>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export default function SearchPage({ loaderData: r }: Route.ComponentProps) {
  const none =
    r.q.length >= MIN_LETTERS && !r.mine.length && !r.join.length && !r.help.length && !r.guides.length;
  return (
    <div className="k-page k-lp k-lsearch">
      <div className="k-phead">
        <h1>Search</h1>
        <p className="k-lead">{subOf(r.q)}</p>
      </div>
      <div className="k-tools">
        <SearchBox key={r.q} initial={r.q} className="flex w-full" autoFocus={!r.q} />
      </div>
      {r.q.length > 0 && r.q.length < MIN_LETTERS && (
        <p role="status" className="k-note mb-3">
          Type at least {MIN_LETTERS} letters.
        </p>
      )}
      {none && (
        <p role="status" className="k-note mb-3">
          Nothing matches “{r.q}”. Try fewer letters, or{" "}
          <Link to="/help" className="k-lnk">
            see Help
          </Link>
          .
        </p>
      )}
      <ResultGroups r={r} />
    </div>
  );
}
