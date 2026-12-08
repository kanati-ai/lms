import { type ReactNode, useEffect, useRef, useState } from "react";
import { Form, Link, NavLink, useFetcher, useLocation, useNavigate } from "react-router";
import { secondaryButton } from "~/components/forms";
import { KIcon, type RowAction, RowMenu } from "~/components/kanati";
import { SEL } from "~/lib/list-selection";
import { useTerms } from "~/lib/terms";

/**
 * The shared layout of the People and Groups screens: a title with Import and Add buttons, two tabs
 * (the list and its settings), and a list with search, filters, tick boxes, bulk actions and pages.
 */

export function AdminHeader({
  title,
  importTo,
  addLabel,
  addOpen,
  tabs,
}: {
  title: string;
  importTo: string;
  addLabel: string;
  addOpen: boolean;
  tabs: { to: string; label: string }[];
}) {
  const location = useLocation();
  const { t: term } = useTerms();
  const params = new URLSearchParams(location.search);
  params.set("add", "1");
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{term(title)}</h1>
        <div className="flex flex-wrap gap-2">
          <Link to={importTo} className="k-btn k-btn-alt">
            <KIcon name="upload" size={16} />
            Import from a spreadsheet
          </Link>
          {!addOpen && (
            <Link to={`${tabs[0]?.to}?${params}`} className="k-btn k-btn-pri">
              <KIcon name="plus" size={16} />
              {term(addLabel)}
            </Link>
          )}
        </div>
      </div>
      <ViewTabs title={title} tabs={tabs} />
    </div>
  );
}

/** The list and its settings, as two places to switch between. */
export function ViewTabs({ title, tabs }: { title: string; tabs: { to: string; label: string }[] }) {
  const { t: term } = useTerms();
  return (
    <nav aria-label={`${term(title)} views`} className="k-seg k-seg-lg">
      {tabs.map((t) => (
        <NavLink key={t.to} to={t.to} end>
          {term(t.label)}
        </NavLink>
      ))}
    </nav>
  );
}

export const statusPill = {
  green: "k-tag-ok",
  amber: "k-tag-warn",
  grey: "",
  red: "k-tag-bad",
  blue: "k-tag-acc",
} as const;

export function Pill({ tone, children }: { tone: keyof typeof statusPill; children: ReactNode }) {
  return <span className={`k-tag ${statusPill[tone]}`}>{children}</span>;
}

/** Remembers the rows-per-page choice on this device, and applies it when the address doesn't say. */
function useRememberedSize(key: string, size: number) {
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    try {
      if (params.has("size")) localStorage.setItem(key, String(size));
      else {
        const saved = localStorage.getItem(key);
        if (saved && saved !== String(size) && ["25", "50", "100"].includes(saved)) {
          params.set("size", saved);
          navigate(`${location.pathname}?${params}`, { replace: true });
        }
      }
    } catch {
      // Storage may be unavailable; the default page size still works.
    }
  }, [key, size, location.pathname, location.search, navigate]);
}

/** The page numbers to offer: the first, the last, and those round the current one; 0 marks a gap. */
export function pageNumbers(page: number, pages: number): number[] {
  const wanted = new Set([1, 2, 3, pages, page - 1, page, page + 1].filter((n) => n >= 1 && n <= pages));
  if (pages <= 7) for (let n = 1; n <= pages; n++) wanted.add(n);
  const out: number[] = [];
  for (const n of [...wanted].sort((a, b) => a - b)) {
    if (out.length && n - (out[out.length - 1] as number) > 1) out.push(0);
    out.push(n);
  }
  return out;
}

export function Pager({
  page,
  pages,
  total,
  size,
  noun,
  one,
  storageKey,
  inCard = false,
}: {
  one: string;
  page: number;
  pages: number;
  total: number;
  size: number;
  noun: string;
  storageKey: string;
  /** Inside the list's own card, as its last row. */
  inCard?: boolean;
}) {
  useRememberedSize(storageKey, size);
  const location = useLocation();
  const navigate = useNavigate();
  const go = (changes: Record<string, string>) => {
    const params = new URLSearchParams(location.search);
    // Another page of a list starts with nothing chosen (app/lib/list-selection.ts).
    params.delete(SEL);
    for (const [k, v] of Object.entries(changes)) params.set(k, v);
    return `${location.pathname}?${params}`;
  };
  const from = total === 0 ? 0 : (page - 1) * size + 1;
  const to = Math.min(total, page * size);
  return (
    <nav
      aria-label={`Pages of ${noun}`}
      className="k-pager"
      style={inCard ? undefined : { borderTop: 0, padding: "0 2px" }}
    >
      <p>
        {total === 0
          ? `No ${noun} match.`
          : `Showing ${from.toLocaleString("en-GB")} to ${to.toLocaleString("en-GB")} of ${total.toLocaleString("en-GB")} ${total === 1 ? one : noun}`}
      </p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="flex items-center gap-2">
          Rows per page
          <select
            value={size}
            // The same page with more or fewer rows: it stays where it is, and focus stays on this list.
            onChange={(e) => navigate(go({ size: e.target.value, page: "1" }), { preventScrollReset: true })}
            className="k-select"
          >
            {[25, 50, 100].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        {pages > 1 && (
          <div className="k-pages">
            {page > 1 ? (
              <Link to={go({ page: String(page - 1) })}>
                Previous<span className="sr-only"> page</span>
              </Link>
            ) : (
              <span aria-disabled="true">Previous</span>
            )}
            {pageNumbers(page, pages).map((n, i) =>
              n === 0 ? (
                // biome-ignore lint/suspicious/noArrayIndexKey: a gap between page numbers has no name of its own
                <span key={`gap-${i}`} aria-hidden="true">
                  …
                </span>
              ) : (
                <Link
                  key={n}
                  to={go({ page: String(n) })}
                  aria-label={`Page ${n}`}
                  aria-current={n === page ? "page" : undefined}
                >
                  {n}
                </Link>
              ),
            )}
            {page < pages ? (
              <Link to={go({ page: String(page + 1) })}>
                Next<span className="sr-only"> page</span>
              </Link>
            ) : (
              <span aria-disabled="true">Next</span>
            )}
          </div>
        )}
      </div>
    </nav>
  );
}

export type BulkAction = {
  key: string;
  label: string;
  /** A choice the action needs before it can be reviewed, such as which group. */
  choice?: { label: string; name: string; options?: { value: string; label: string }[]; list?: string };
  /** Downloads a file instead of reviewing a change. */
  download?: string;
};

export type Column<Row> = {
  header: string;
  cell: (row: Row) => ReactNode;
  className?: string;
  /** The cell that names the row: it takes the spare width, and is always kept on a phone. */
  main?: boolean;
  /** Kept on a phone, where a row shows only its main details. */
  keep?: boolean;
  /** Left out on a narrow tablet. */
  wide?: boolean;
};

/**
 * A table with a tick box on every row, a bar of bulk actions while anything is ticked ("Select all N
 * matching" covers every page), and an actions menu on each row offering the same actions for that row.
 */
export function BulkTable<Row extends { id: string; name: string }>({
  caption,
  noun,
  one,
  rows,
  total,
  columns,
  actions,
  filters,
  rowLinks,
  footer,
}: {
  /** Links at the top of each row's own menu, such as the row's page. */
  rowLinks?: (row: Row) => RowAction[];
  /** The list's last row, inside its card: the pages. */
  footer?: ReactNode;
  caption: string;
  noun: string;
  /** The word for a single row, such as "person". */
  one: string;
  rows: Row[];
  total: number;
  columns: Column<Row>[];
  actions: BulkAction[];
  filters: Record<string, string>;
}) {
  const { t: term } = useTerms();
  const [ticked, setTicked] = useState<string[]>([]);
  const [all, setAll] = useState(false);
  const [chosen, setChosen] = useState<BulkAction | null>(null);
  const location = useLocation();
  // The tick boxes only work once the page's script has loaded; until then they are shown but not
  // clickable, so a click on a slow connection is never silently lost.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  // A new page or filter starts with nothing ticked.
  const lastSearch = useRef(location.search);
  useEffect(() => {
    if (lastSearch.current === location.search) return;
    lastSearch.current = location.search;
    setTicked([]);
    setAll(false);
    setChosen(null);
  }, [location.search]);
  const count = all ? total : ticked.length;
  const pageIds = rows.map((r) => r.id);
  const pageTicked = pageIds.length > 0 && pageIds.every((id) => ticked.includes(id));
  const toggle = (id: string) => {
    setAll(false);
    setTicked((t) => (t.includes(id) ? t.filter((x) => x !== id) : [...t, id]));
  };
  const selectionFields = (ids: string[], everything: boolean) => (
    <>
      {everything ? (
        <>
          <input type="hidden" name="all" value="1" />
          {Object.entries(filters).map(([k, v]) => (
            <input key={k} type="hidden" name={`f_${k}`} value={v} />
          ))}
        </>
      ) : (
        ids.map((id) => <input key={id} type="hidden" name="id" value={id} />)
      )}
    </>
  );

  return (
    <div className="space-y-3">
      {count > 0 && (
        <section
          aria-label="Bulk actions"
          className="sticky top-[calc(var(--k-bar-h)+0.5rem)] z-10 space-y-2 rounded-xl bg-(--tx) p-2 text-(--bg) shadow-(--csh)"
        >
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold" aria-live="polite">
              {all ? `All ${total.toLocaleString("en-GB")} ${noun} selected` : `${count} selected`}
            </p>
            <button
              type="button"
              className="min-h-9 px-2 underline"
              onClick={() => {
                if (all) {
                  setAll(false);
                  setTicked([]);
                } else setAll(true);
              }}
            >
              {all ? "Clear selection" : `Select all ${total.toLocaleString("en-GB")} matching`}
            </button>
            <span className="flex-1" />
            {actions.map((a) =>
              a.download ? (
                <Form key={a.key} method="post" action={a.download} reloadDocument>
                  {selectionFields(ticked, all)}
                  <button type="submit" className="min-h-9 rounded-lg border border-current/40 px-3">
                    {a.label}
                  </button>
                </Form>
              ) : (
                <button
                  key={a.key}
                  type="button"
                  aria-pressed={chosen?.key === a.key}
                  className={`min-h-9 rounded-lg border px-3 ${chosen?.key === a.key ? "border-current bg-current/15" : "border-current/40"}`}
                  onClick={() => setChosen(a)}
                >
                  {a.label}
                </button>
              ),
            )}
          </div>
          {chosen && (
            <Form method="post" className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="intent" value="review" />
              <input type="hidden" name="op" value={chosen.key} />
              {selectionFields(ticked, all)}
              {chosen.choice && (
                <div className="space-y-1">
                  <label htmlFor="bulk-choice" className="block">
                    {chosen.choice.label}
                  </label>
                  {chosen.choice.options ? (
                    <select
                      id="bulk-choice"
                      name={chosen.choice.name}
                      required
                      className="h-9 rounded-lg border border-current/40 bg-(--tx) px-2 text-(--bg)"
                    >
                      {chosen.choice.options.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id="bulk-choice"
                      name={chosen.choice.name}
                      list={chosen.choice.list}
                      required
                      autoComplete="off"
                      className="h-9 w-64 max-w-full rounded-lg border border-current/40 bg-(--tx) px-3 text-(--bg)"
                    />
                  )}
                </div>
              )}
              <button type="submit" className="k-btn k-btn-pri k-btn-sm">
                Review: {chosen.label.toLowerCase()}
              </button>
              <button type="button" className="min-h-9 px-2 underline" onClick={() => setChosen(null)}>
                Cancel
              </button>
            </Form>
          )}
        </section>
      )}
      <div className="k-card k-tablecard">
        <div className="relative overflow-x-auto">
          <table className="k-table">
            <caption className="sr-only">{caption}</caption>
            <thead>
              <tr>
                <th scope="col" style={{ width: "3rem" }}>
                  <input
                    type="checkbox"
                    aria-label={`Select every ${one} on this page`}
                    checked={pageTicked}
                    disabled={!ready}
                    onChange={() => {
                      setAll(false);
                      setTicked(pageTicked ? [] : pageIds);
                    }}
                    className="k-check"
                  />
                </th>
                {columns.map((c) => (
                  <th key={c.header} scope="col" className={c.className} data-wide={c.wide ? "" : undefined}>
                    {term(c.header)}
                  </th>
                ))}
                <th scope="col" className="k-tm">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const on = all || ticked.includes(row.id);
                return (
                  <tr key={row.id} aria-selected={on ? "true" : undefined}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Select ${row.name}`}
                        checked={on}
                        disabled={!ready}
                        onChange={() => toggle(row.id)}
                        className="k-check"
                      />
                    </td>
                    {columns.map((c, i) => (
                      <td
                        key={c.header}
                        className={c.className}
                        data-main={(c.main ?? i === 0) ? "" : undefined}
                        data-keep={(c.keep ?? c.main ?? i === 0) ? "" : undefined}
                        data-wide={c.wide ? "" : undefined}
                      >
                        {c.cell(row)}
                      </td>
                    ))}
                    <td className="k-tm">
                      <RowMenu
                        name={row.name}
                        actions={[
                          ...(rowLinks?.(row) ?? []),
                          ...actions
                            .filter((a) => !a.choice)
                            .map(
                              (a): RowAction => ({
                                kind: "post",
                                label: a.label,
                                action: a.download,
                                reloadDocument: Boolean(a.download),
                                danger: a.key === "deactivate" || a.key === "delete",
                                fields: a.download
                                  ? { id: row.id }
                                  : { intent: "review", op: a.key, id: row.id },
                              }),
                            ),
                        ]}
                        note={
                          actions.some((a) => a.choice)
                            ? `To ${actions
                                .filter((a) => a.choice)
                                .map((a) => a.label.toLowerCase())
                                .join(" or ")}, tick the row and use the bar above the list.`
                            : undefined
                        }
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {footer}
      </div>
    </div>
  );
}

/** The check shown before a bulk action is applied, with Apply and Cancel. */
export function ReviewPanel({
  lines,
  hidden,
  applyLabel,
  cancelTo,
  busy,
  again,
  intent = "apply",
}: {
  intent?: string;
  lines: string[];
  hidden: Record<string, string | string[]>;
  applyLabel: string;
  cancelTo: string;
  busy: boolean;
  again?: { label: string };
}) {
  return (
    <div role="status" className="k-note k-note-warn space-y-3">
      <p className="font-semibold">Check this change before applying it:</p>
      <ul className="list-disc pl-5">
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      <Form method="post" className="flex flex-wrap items-center gap-3">
        <input type="hidden" name="intent" value={intent} />
        {Object.entries(hidden).flatMap(([k, v]) =>
          (Array.isArray(v) ? v : [v]).map((x) => (
            <input key={`${k}-${x}`} type="hidden" name={k} value={x} />
          )),
        )}
        {again && (
          <label className="flex min-h-11 items-center gap-2">
            <input type="checkbox" name="again" value="1" className="k-check" />
            {again.label}
          </label>
        )}
        <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
          {applyLabel}
        </button>
        <Link to={cancelTo} className={`${secondaryButton} no-underline`}>
          Cancel
        </Link>
      </Form>
    </div>
  );
}

/** Progress of a batch of emails: asks every two seconds, which also sends the next few while the page is open. */
export function SendingProgress({ batchId, what }: { batchId: string; what: string }) {
  const fetcher = useFetcher<{
    total: number;
    sent: number;
    queued: number;
    failed: number;
    skipped: number;
    /** Why sending is paused, if it is, and roughly when the rest will have gone (decision 0063). */
    pause?: string;
    finish?: string;
  }>();
  const done = fetcher.data && fetcher.data.queued === 0;
  const load = fetcher.load;
  useEffect(() => {
    if (done) return;
    const tick = () => load(`/admin/email-progress/${batchId}`);
    tick();
    const t = setInterval(tick, 2000);
    return () => clearInterval(t);
  }, [batchId, done, load]);
  const d = fetcher.data;
  return (
    <div className="k-note k-note-ok space-y-2" role="status" aria-live="polite">
      {!d ? (
        <p>Sending {what}…</p>
      ) : done ? (
        <p>
          Sent {what} to {d.sent.toLocaleString("en-GB")} {d.sent === 1 ? "person" : "people"}
          {d.failed ? `; ${d.failed} could not be sent` : ""}
          {d.skipped ? `; ${d.skipped} skipped (deactivated before sending)` : ""}. Each is in the Audit log.
        </p>
      ) : (
        <>
          <p>
            Sending {what}: {d.sent.toLocaleString("en-GB")} of {d.total.toLocaleString("en-GB")} sent,{" "}
            {d.queued.toLocaleString("en-GB")} waiting. You can leave this page; sending carries on.
          </p>
          {(d.pause || d.finish) && (
            <p data-sending-pace="">{[d.pause, d.finish].filter(Boolean).join(" ")}</p>
          )}
          <div className="h-2 overflow-hidden rounded-full bg-(--fill)">
            <div
              className="h-full bg-(--acc)"
              style={{ width: `${d.total ? (d.sent / d.total) * 100 : 0}%` }}
            />
          </div>
        </>
      )}
    </div>
  );
}
