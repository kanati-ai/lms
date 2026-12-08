import { inArray } from "drizzle-orm";
import { Form, Link, useLocation } from "react-router";
import { KIcon } from "~/components/kanati";
import {
  type ListColumn,
  onePanel,
  PanelBody,
  PanelFacts,
  PanelHead,
  PanelNone,
  SelectTable,
  useOpenWhenChosen,
} from "~/components/list-parts";
import { auditActionLabel } from "~/config/audit-actions";
import { auditDetails, auditTarget, isRecordId } from "~/config/audit-details";
import { user } from "~/db/schema";
import type { FrameHandle } from "~/lib/frame";
import { oneChosen, rowsRevalidate } from "~/lib/list-selection";
import { listSort, sortParam, sortRows } from "~/lib/list-sort";
import { requireStaff } from "~/server/admin.server";
import { listAudit } from "~/server/people.server";
import { searchWords } from "~/server/search-address.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/audit";

type Loaded = Awaited<ReturnType<typeof loader>>;
type Entry = Loaded["events"][number];

const countLine = (l: Loaded) =>
  `${l.events.length.toLocaleString("en-GB")} ${l.events.length === 1 ? "entry" : "entries"}${l.q ? " match" : ", the most recent"}`;

/** The entry chosen in the list, in full. */
function AuditPanel({ d }: { d: Loaded }) {
  const location = useLocation();
  const e = d.events.find((x) => x.id === oneChosen(location.search));
  if (!e)
    return (
      <PanelBody>
        <PanelNone>Choose an entry to see it in full.</PanelNone>
      </PanelBody>
    );
  return (
    <PanelBody>
      <PanelHead title={e.what} sub={full.format(new Date(e.when))} />
      <PanelFacts
        facts={[
          { name: "What it was about", value: e.target || <span className="k-dim">Nothing named</span> },
          ...e.facts,
          { name: "Who", value: e.who },
          { name: "When", value: full.format(new Date(e.when)) },
        ]}
      />
      <p className="k-sp-note">Entries in the audit log cannot be changed or deleted from here.</p>
    </PanelBody>
  );
}

// The top bar carries the page's name and how many entries are shown; the right panel shows the entry chosen.
export const handle: FrameHandle<Loaded> = {
  title: "Audit log",
  guides: ["ADM-SEC-EX-01"],
  frame: {
    title: "heading",
    sub: (l) => (l ? countLine(l) : null),
    panel: (l, at) =>
      l
        ? onePanel({ label: "Entry", path: "/admin/audit", search: at.search, content: <AuditPanel d={l} /> })
        : undefined,
  },
};

export function meta() {
  return [{ title: "Audit log | Administration" }];
}

/** Choosing an entry reads it from the list already loaded: the list is not fetched again. */
export const shouldRevalidate = rowsRevalidate;

const SHOWN = 100;
const SORTS = ["when", "what", "who"] as const;
const NEWEST = { by: "when", down: true };

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { sessionId } = await requireStaff(services, request, "audit.view");
  const url = new URL(request.url);
  // The words are sealed in the address for this sign-in, never in plain text (ASVS 8.3.1).
  const q = (await searchWords(services.secret, sessionId, request)).trim();
  const sort = listSort(url.searchParams.get("sort"), SORTS, NEWEST);
  // A search looks further back than the entries shown, and still shows at most 100 of what it finds.
  const rows = await listAudit(services.db, q ? 2000 : SHOWN);
  // A person kept by their code (the database's own) is shown by name.
  const ids = [...new Set(rows.map((r) => r.target ?? "").filter(isRecordId))];
  const names = new Map(
    ids.length
      ? (
          await services.db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, ids))
        ).map((u) => [u.id, u.name])
      : [],
  );
  const events = rows.map((r) => ({
    id: r.id,
    when: r.occurredAt.toISOString(),
    who:
      r.actorEmail ??
      (r.actorKind === "installer"
        ? "Installer"
        : r.actorKind === "assistant"
          ? "AI assistant"
          : r.actorKind === "system"
            ? "The site, automatically"
            : r.actorKind === "addon"
              ? "An add-on"
              : "Unknown"),
    what: auditActionLabel(r.action),
    target: auditTarget(r.action, r.target ?? "", names),
    facts: auditDetails(r.action, r.target ?? "", r.details),
  }));
  const words = q.toLowerCase();
  const found = words
    ? events.filter((e) => `${e.what} ${e.target} ${e.who}`.toLowerCase().includes(words))
    : events;
  return {
    q,
    sort,
    events: sortRows(found.slice(0, SHOWN), sort, {
      when: (e) => e.when,
      what: (e) => e.what,
      who: (e) => e.who,
    }),
  };
}

const short = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Europe/London",
});
const full = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "full",
  timeStyle: "medium",
  timeZone: "Europe/London",
});

export default function Audit({ loaderData: d }: Route.ComponentProps) {
  const location = useLocation();
  useOpenWhenChosen(oneChosen(location.search));
  const rows = d.events.map((e) => ({ ...e, name: e.what }));
  const columns: ListColumn<Entry & { name: string }>[] = [
    {
      header: "What happened",
      main: true,
      sort: "what",
      cell: () => null,
      after: (e) => (e.target ? <span className="text-(--ink2)"> · {e.target}</span> : null),
    },
    { header: "Who", sort: "who", wide: true, cell: (e) => <span className="wrap-anywhere">{e.who}</span> },
    { header: "When", sort: "when", num: true, cell: (e) => short.format(new Date(e.when)) },
  ];
  const sortValue = sortParam(d.sort);
  return (
    <div className="k-page k-lp">
      <div className="k-lp-notes">
        {/* Phones have no top bar: the page's name and its count are here instead. */}
        <div className="k-phead">
          <h1>Audit log</h1>
          <p className="k-lead">{countLine(d)}</p>
        </div>
      </div>
      <Form
        method="post"
        action="/search-words"
        role="search"
        aria-label="Find entries"
        className="k-ltools"
        preventScrollReset
      >
        {sortValue !== "-when" && <input type="hidden" name="sort" value={sortValue} />}
        <label className="k-search">
          <KIcon name="search" size={16} />
          <span className="sr-only">Search what happened, what it was about or who</span>
          <input name="q" type="search" defaultValue={d.q} placeholder="Search the log" />
        </label>
      </Form>
      <SelectTable
        caption="Audit entries, newest first"
        one="entry"
        rows={rows}
        total={rows.length}
        columns={columns}
        sort={d.sort}
        pick={false}
        second={(e) => `${short.format(new Date(e.when))} · ${e.who}`}
        empty={
          d.q ? (
            <>
              <span>Nothing in the log matches.</span>
              <Link to="/admin/audit" className="k-btn k-btn-alt k-btn-sm">
                Clear the filters
              </Link>
            </>
          ) : (
            <span>Nothing has been recorded yet.</span>
          )
        }
      />
    </div>
  );
}
