import { type KeyboardEvent, type MouseEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { Form, Link, useFetcher, useLocation, useNavigate, useNavigation } from "react-router";
import { KIcon, type KIconName } from "~/components/kanati";
import { closeFramePanel, type FramePanel, openFramePanel } from "~/lib/frame";
import { oneChosen, selectionOf, withoutSelection, withSelection } from "~/lib/list-selection";
import { useTerms } from "~/lib/terms";

/**
 * The parts of the list pattern (docs/features/next-gen-look.md, "The list pattern"): a strip showing where
 * everything in the list stands, a row of tools, a dense table whose rows select, and what the frame's right panel
 * holds for the row or rows chosen. People is the page built from them first (app/routes/admin/people.tsx); a page
 * that takes them up fills `frame.panel` in its handle and keeps what is chosen in its address
 * (app/lib/list-selection.ts).
 */

// ---------- what is chosen ----------

/**
 * What is chosen in this list, from the address, and the ways to change it. Each change replaces the address. A
 * tick shows at once and stays shown until the address has caught up, so a tick box never looks as if it missed
 * the click, whatever else the page is fetching at that moment.
 */
export function useSelection(pageIds: string[], total: number) {
  const location = useLocation();
  const navigate = useNavigate();
  const navigation = useNavigation();
  // Where this list's address is going while a change is being fetched.
  const going =
    navigation.state !== "idle" && navigation.location?.pathname === location.pathname
      ? navigation.location.search
      : null;
  // Where the address is going, from the moment of the click until the change is under way or has landed. It is let
  // go of only then: letting go whenever any change landed could clear a tick made just after an earlier one was
  // fetched, and the box showed unticked until its own change came back.
  const [ahead, setAhead] = useState<string | null>(null);
  useEffect(() => {
    if (ahead !== null && (going === ahead || (going === null && location.search === ahead))) setAhead(null);
  }, [ahead, going, location.search]);
  const sel = selectionOf(ahead ?? going ?? location.search, pageIds, total);
  const set = (next: string[] | "all") => {
    const to = withSelection(location.search, next);
    setAhead(to);
    navigate(`${location.pathname}${to}`, { replace: true, preventScrollReset: true });
  };
  return {
    ...sel,
    set,
    /** Shows this row in the panel, in place of whatever was chosen. */
    choose: (id: string) => set([id]),
    /** Ticks or unticks this row, keeping the others. */
    toggle: (id: string) =>
      set(sel.ids.includes(id) ? sel.ids.filter((x) => x !== id) : [...sel.ids.filter((x) => x !== id), id]),
    clear: () => set([]),
  };
}

// ---------- the strip ----------

export type StripSegment = {
  key: string;
  label: string;
  count: number;
  /**
   * Its colour. Status colours where the list has a status (decision 61): "ok" green for up to date or done, "warn"
   * amber for behind or waiting, "bad" red for overdue or failed only, "accent" for a step done that is not yet the
   * last (a course approved, not yet live), and the greys ("mid", "faint", "off") for the rest.
   * "strong" is the ink, for a list whose parts are neither good nor bad.
   */
  tone: "ok" | "warn" | "accent" | "strong" | "mid" | "bad" | "faint" | "off";
};

/**
 * Where everything in the list stands: the figure, a slim bar in segments drawn in the status colours, and under it
 * each count as a chip that shows only its part of the list, and again to show everything. The chips give every
 * count in words, so nothing rests on colour; the bar is a picture of the same counts. It is a form that asks for
 * the page again, so it works before scripts load. `keep` is what the address must go on holding (the search and
 * the other filters).
 */
export function StandingStrip({
  figure,
  noun,
  name,
  param,
  chosen,
  segments,
  keep,
}: {
  figure: number;
  noun: string;
  /** What the chips are, for a screen reader: "Where everyone stands". */
  name: string;
  /** The address's name for the filter. */
  param: string;
  chosen: string;
  segments: StripSegment[];
  keep: Record<string, string | string[]>;
}) {
  return (
    <Form method="get" className="k-strip" preventScrollReset data-strip="">
      {Object.entries(keep).flatMap(([k, v]) =>
        (Array.isArray(v) ? v : [v])
          .filter(Boolean)
          .map((x) => <input key={`${k}-${x}`} type="hidden" name={k} value={x} />),
      )}
      <p className="k-strip-n">
        {figure.toLocaleString("en-GB")}
        <small>{noun}</small>
      </p>
      <div className="k-strip-b">
        <div className="k-strip-bar" aria-hidden="true" data-filtered={chosen ? "" : undefined}>
          {segments
            .filter((s) => s.count > 0)
            .map((s) => (
              <i
                key={s.key}
                data-tone={s.tone}
                data-on={chosen === s.key ? "" : undefined}
                style={{ flexGrow: s.count }}
              />
            ))}
        </div>
        {/* biome-ignore lint/a11y/useSemanticElements: buttons that choose which rows show, not a form's set of fields */}
        <div role="group" aria-label={`${name}. Choose one to show only those ${noun}.`}>
          <ul className="k-strip-key">
            {segments.map((s) => (
              <li key={s.key}>
                {s.count > 0 ? (
                  <button
                    type="submit"
                    // Pressed again, a chip sends nothing, so the address drops the filter.
                    name={chosen === s.key ? undefined : param}
                    value={s.key}
                    aria-pressed={chosen === s.key}
                    aria-label={`${s.label}: ${s.count.toLocaleString("en-GB")}`}
                    className="k-strip-chip"
                  >
                    <i data-tone={s.tone} aria-hidden="true" />
                    {s.label} <b>{s.count.toLocaleString("en-GB")}</b>
                  </button>
                ) : (
                  // Nothing to show: the count is said, with nothing to press.
                  <span className="k-strip-chip" data-none="">
                    <i data-tone={s.tone} aria-hidden="true" />
                    {s.label} <b>0</b>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Form>
  );
}

// ---------- the tools row ----------

/** A segmented "show" control made of links: which part of the list to show. */
export function ShowLinks({
  label = "Show",
  options,
}: {
  label?: string;
  options: { label: string; to: string; current: boolean }[];
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: links that choose which rows show, not a form's set of fields
    <div className="k-seg" role="group" aria-label={label}>
      {options.map((o) => (
        <Link key={o.label} to={o.to} preventScrollReset aria-current={o.current ? "true" : undefined}>
          {o.label}
        </Link>
      ))}
    </div>
  );
}

// ---------- the table ----------

export type ListColumn<Row> = {
  header: string;
  cell: (row: Row) => ReactNode;
  /** The address's name for putting the list in this column's order; left out, the column does not sort. */
  sort?: string;
  /** The cell that names the row: it holds the link that chooses the row. One column has it. */
  main?: boolean;
  /** Kept on a phone, at the right of the row. */
  keep?: boolean;
  /** Left out where there is less room: on tablets, and on a laptop while the panel is open beside the list. */
  wide?: boolean;
  /** Figures, set so their digits line up. */
  num?: boolean;
  /** In the main cell, what follows the row's name on its line (a "(you)", say). */
  after?: (row: Row) => ReactNode;
};

/** Things in a row that have their own job: a click on one of them does not choose the row. */
const OWN = "a, button, input, select, label, summary, details";

/**
 * A dense table whose rows select. Choosing a row (a click anywhere on it, or its name, which is a link) shows it
 * in the panel; ticking rows chooses several. Headings that sort are links. With the keyboard, the up and down
 * arrows move from one row's name to the next and Enter chooses. On a phone each row is two lines and the
 * headings go. With nothing to show it says so, with `empty` (a way to clear the filters).
 */
export function SelectTable<Row extends { id: string; name: string }>({
  caption,
  one,
  rows,
  total,
  columns,
  sort,
  second,
  empty,
  footer,
  pick = true,
}: {
  caption: string;
  /** The word for a single row, such as "person". */
  one: string;
  rows: Row[];
  total: number;
  columns: ListColumn<Row>[];
  /** The order the list is in: a column's `sort`, and whether it is turned round. */
  sort: { by: string; down: boolean };
  /** A row's second line on a phone, under its name. */
  second?: (row: Row) => ReactNode;
  empty: ReactNode;
  /** The list's last row: its pages. */
  footer?: ReactNode;
  /**
   * Whether rows can be ticked, for a list with actions for several at once. Without, a row is chosen to show it
   * in the panel and there is no tick box.
   */
  pick?: boolean;
}) {
  const { t: term } = useTerms();
  const location = useLocation();
  const pageIds = rows.map((r) => r.id);
  const sel = useSelection(pageIds, total);
  // The tick boxes only work once the page's script has loaded; until then they are shown but not clickable, so a
  // click on a slow connection is never silently lost.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const everyTicked = pageIds.length > 0 && pageIds.every((id) => sel.ids.includes(id));
  const chooseTo = (id: string) => `${location.pathname}${withSelection(location.search, [id])}`;
  const sortTo = (key: string) =>
    `${location.pathname}${withoutSelection(location.search, {
      sort: sort.by === key && !sort.down ? `-${key}` : key,
      page: "",
    })}`;

  const onRowClick = (e: MouseEvent<HTMLTableRowElement>, id: string) => {
    if ((e.target as Element).closest(OWN)) return;
    sel.choose(id);
  };
  const onKeys = (e: KeyboardEvent<HTMLTableSectionElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const at = (e.target as Element).closest("[data-row-link]");
    if (!at) return;
    const links = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-row-link]")];
    const next = links[links.indexOf(at as HTMLElement) + (e.key === "ArrowDown" ? 1 : -1)];
    if (!next) return;
    e.preventDefault();
    next.focus();
  };

  if (rows.length === 0)
    return (
      <>
        <div className="k-lnone" data-list-empty="">
          {empty}
        </div>
        {footer}
      </>
    );
  return (
    <>
      <div className="k-ltable-wrap">
        <table className="k-table k-ltable">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              {pick && (
                <th scope="col" className="k-lc0">
                  <label className="k-lpick">
                    <input
                      type="checkbox"
                      aria-label={`Select every ${one} on this page`}
                      checked={everyTicked}
                      disabled={!ready}
                      onChange={() => sel.set(everyTicked ? [] : pageIds)}
                      className="k-check"
                    />
                  </label>
                </th>
              )}
              {columns.map((c) => {
                const on = c.sort !== undefined && sort.by === c.sort;
                return (
                  <th
                    key={c.header}
                    scope="col"
                    aria-sort={on ? (sort.down ? "descending" : "ascending") : undefined}
                    data-wide={c.wide ? "" : undefined}
                  >
                    {c.sort ? (
                      <Link
                        to={sortTo(c.sort)}
                        preventScrollReset
                        className="k-lsort"
                        // The whole spoken name in one place, starting with the heading's own words: read from the
                        // heading and a hidden line together, it was heard with a stray pause, as "Name , in order".
                        aria-label={`${term(c.header)}${
                          on
                            ? sort.down
                              ? ", sorted in reverse order. Choose to sort it in order."
                              : ", sorted in order. Choose to reverse the order."
                            : ". Choose to sort the list by this column."
                        }`}
                      >
                        {term(c.header)}
                        {on && <KIcon name="chev" size={16} />}
                      </Link>
                    ) : (
                      term(c.header)
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody onKeyDown={onKeys}>
            {rows.map((row) => {
              const on = sel.all || sel.ids.includes(row.id);
              return (
                // A click anywhere on the row chooses it; from the keyboard the row's name, a link, does the same.
                <tr
                  key={row.id}
                  aria-selected={on ? "true" : undefined}
                  data-row={row.id}
                  onClick={(e) => onRowClick(e, row.id)}
                >
                  {pick && (
                    <td className="k-lc0">
                      {/* The label around the box is its touch area: 44 pixels square on a phone. */}
                      <label className="k-lpick">
                        <input
                          type="checkbox"
                          aria-label={`Select ${row.name}`}
                          checked={on}
                          disabled={!ready}
                          onChange={() =>
                            sel.all ? sel.set(pageIds.filter((x) => x !== row.id)) : sel.toggle(row.id)
                          }
                          className="k-check"
                        />
                      </label>
                    </td>
                  )}
                  {columns.map((c) => (
                    <td
                      key={c.header}
                      data-main={c.main ? "" : undefined}
                      data-keep={c.keep || c.main ? "" : undefined}
                      data-wide={c.wide ? "" : undefined}
                      data-num={c.num ? "" : undefined}
                    >
                      {c.main ? (
                        <div className="k-lname">
                          {c.cell(row)}
                          <div>
                            <Link
                              to={chooseTo(row.id)}
                              replace
                              preventScrollReset
                              data-row-link=""
                              aria-current={sel.one === row.id ? "true" : undefined}
                            >
                              {row.name}
                            </Link>
                            {c.after?.(row)}
                            {second && <div className="k-l2">{second(row)}</div>}
                          </div>
                        </div>
                      ) : (
                        c.cell(row)
                      )}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {footer}
      {pick && sel.count > 0 && (
        <section aria-label="Selection" className="k-lsel">
          <span aria-live="polite">{sel.count.toLocaleString("en-GB")} selected</span>
          <button type="button" className="k-btn k-btn-sm" onClick={openFramePanel}>
            Actions
          </button>
          <button type="button" className="k-btn k-btn-sm k-lsel-x" onClick={sel.clear}>
            Clear
          </button>
        </section>
      )}
    </>
  );
}

/** How much of something is done, drawn as a small bar and printed beside it. */
export function Progress({ done, of }: { done: number; of: number }) {
  return (
    <span className="k-lprog">
      <i aria-hidden="true">
        <u style={{ width: `${of ? Math.round((done / of) * 100) : 0}%` }} />
      </i>
      {done} of {of}
    </span>
  );
}

// ---------- what the right panel holds ----------

/** The panel's column: what is chosen, then `foot`, its main actions, kept at the bottom. */
export function PanelBody({ children, foot }: { children: ReactNode; foot?: ReactNode }) {
  return (
    <div className="k-sp">
      <div className="k-sp-b">{children}</div>
      {foot && <div className="k-sp-f">{foot}</div>}
    </div>
  );
}

/** Name and value pairs about the thing chosen. */
export function PanelFacts({ facts }: { facts: { name: string; value: ReactNode }[] }) {
  const { t: term } = useTerms();
  return (
    <dl className="k-sp-kv">
      {facts.map((f) => (
        <div key={f.name}>
          <dt>{term(f.name)}</dt>
          <dd>{f.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export type ListAction = {
  key: string;
  label: string;
  icon: KIconName;
  /** A choice the action needs before it can be checked, such as which group. */
  choice?: { label: string; name: string; options?: { value: string; label: string }[]; list?: string };
  /** Downloads a file instead of checking a change. */
  download?: string;
  danger?: boolean;
};

/** What the page's action answers a list action with, as far as the panel reads it. */
export type ListActionResult =
  | {
      stage: "review";
      lines: string[];
      hidden: Record<string, string | string[]>;
      apply: string;
      again?: string;
      op?: string;
    }
  | { stage: "error"; message: string }
  | { stage: string; message?: string };

/** The key of the fetcher a list's actions are sent with: the page reads the same one to show what happened. */
export const LIST_ACTION = "list-action";

/**
 * The check before a list action is made, in the panel: what will happen, then Apply and Cancel ("Check this
 * change before applying it"). It shows a refusal too. What happened once a change is made, and Undo, are shown by
 * the page above its list, which reads the same fetcher. With nothing to check it shows nothing.
 */
export function ListCheck({ action }: { action: string }) {
  const fetcher = useFetcher<ListActionResult>({ key: LIST_ACTION });
  // A check that was cancelled is not shown again.
  const [dropped, setDropped] = useState<unknown>(null);
  const data = fetcher.data && fetcher.data !== dropped ? fetcher.data : undefined;
  // Once a change has been made the panel has done its work: where it lies over the list, it gets out of the way
  // of what the page says happened.
  const seen = useRef<unknown>(null);
  useEffect(() => {
    if (!fetcher.data || fetcher.data === seen.current || fetcher.state !== "idle") return;
    seen.current = fetcher.data;
    if (fetcher.data.stage !== "review" && fetcher.data.stage !== "error") closeFramePanel();
  }, [fetcher.data, fetcher.state]);

  if (data?.stage === "error")
    return (
      <p role="alert" className="k-note k-note-bad mx-3 mt-3">
        {data.message}
      </p>
    );
  if (data?.stage !== "review" || !("lines" in data)) return null;
  return (
    <div role="status" className="k-sp-check">
      <p className="font-semibold">Check this change before applying it:</p>
      <ul>
        {data.lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      <fetcher.Form method="post" action={action} className="grid gap-2">
        <input type="hidden" name="intent" value="apply" />
        {Object.entries(data.hidden).flatMap(([k, v]) =>
          (Array.isArray(v) ? v : [v]).map((x) => (
            <input key={`${k}-${x}`} type="hidden" name={k} value={x} />
          )),
        )}
        {data.again && (
          <label className="flex min-h-8 items-center gap-2">
            <input type="checkbox" name="again" value="1" className="k-check" />
            {data.again}
          </label>
        )}
        <div className="k-sp-go">
          <button type="submit" className="k-btn k-btn-pri" disabled={fetcher.state !== "idle"}>
            {data.apply}
          </button>
          <button type="button" className="k-btn k-btn-alt" onClick={() => setDropped(data)}>
            Cancel
          </button>
        </div>
      </fetcher.Form>
    </div>
  );
}

/** The rows an action is for, as a form's hidden fields: the ticked rows, or every match with the list's filters. */
function SelectionFields({
  ids,
  all,
  filters,
}: {
  ids: string[];
  all: boolean;
  filters: Record<string, string>;
}) {
  return all ? (
    <>
      <input type="hidden" name="all" value="1" />
      {Object.entries(filters).map(([k, v]) => (
        <input key={k} type="hidden" name={`f_${k}`} value={v} />
      ))}
    </>
  ) : (
    ids.map((id) => <input key={id} type="hidden" name="id" value={id} />)
  );
}

/**
 * The actions for the rows chosen, in the panel: one row for each action. An action that needs a choice asks for
 * it in place. Every action is then checked before anything changes (`ListCheck`, which the panel shows above).
 * The forms are sent to the page's own action, so they work before scripts load, when the page shows the check.
 */
export function ListActions({
  action,
  ids,
  all,
  filters,
  actions,
}: {
  /** The page's address, whose action checks and applies. */
  action: string;
  ids: string[];
  /** Every row that matches `filters`, on every page. */
  all: boolean;
  filters: Record<string, string>;
  actions: ListAction[];
}) {
  const fetcher = useFetcher<ListActionResult>({ key: LIST_ACTION });
  const [open, setOpen] = useState<string | null>(null);
  const busy = fetcher.state !== "idle";
  const selection = <SelectionFields ids={ids} all={all} filters={filters} />;
  return (
    <div className="k-bulk">
      {actions.map((a) =>
        a.download ? (
          <Form key={a.key} method="post" action={a.download} reloadDocument>
            {selection}
            <button type="submit" className="k-bi">
              <KIcon name={a.icon} size={16} />
              {a.label}
            </button>
          </Form>
        ) : a.choice ? (
          <div key={a.key}>
            <button
              type="button"
              className="k-bi"
              aria-expanded={open === a.key}
              onClick={() => setOpen(open === a.key ? null : a.key)}
            >
              <KIcon name={a.icon} size={16} />
              {a.label}
            </button>
            {open === a.key && (
              <fetcher.Form method="post" action={action} className="k-bi-form">
                <input type="hidden" name="intent" value="review" />
                <input type="hidden" name="op" value={a.key} />
                {selection}
                <label htmlFor="list-choice" className="k-label">
                  {a.choice.label}
                </label>
                {a.choice.options ? (
                  <select id="list-choice" name={a.choice.name} required className="k-select">
                    {a.choice.options.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id="list-choice"
                    name={a.choice.name}
                    list={a.choice.list}
                    required
                    autoComplete="off"
                    className="k-field"
                  />
                )}
                <button type="submit" className="k-btn k-btn-alt" disabled={busy}>
                  Review: {a.label.toLowerCase()}
                </button>
              </fetcher.Form>
            )}
          </div>
        ) : (
          <fetcher.Form key={a.key} method="post" action={action}>
            <input type="hidden" name="intent" value="review" />
            <input type="hidden" name="op" value={a.key} />
            {selection}
            <button type="submit" className={`k-bi ${a.danger ? "out" : ""}`} disabled={busy}>
              <KIcon name={a.icon} size={16} />
              {a.label}
            </button>
          </fetcher.Form>
        ),
      )}
    </div>
  );
}

/**
 * The panel while several rows are chosen: how many, "Select all N matching" for every page of the list, and
 * their actions.
 */
export function SelectedPanel({
  noun,
  pageIds,
  total,
  children,
}: {
  noun: string;
  pageIds: string[];
  total: number;
  children: (sel: { ids: string[]; all: boolean }) => ReactNode;
}) {
  const sel = useSelection(pageIds, total);
  return (
    <section aria-label="Bulk actions">
      <div className="k-sp-sel">
        <p aria-live="polite">
          {sel.all
            ? `All ${total.toLocaleString("en-GB")} ${noun} selected`
            : `${sel.count.toLocaleString("en-GB")} selected`}
        </p>
        {sel.all ? (
          <button type="button" onClick={sel.clear}>
            Clear selection
          </button>
        ) : (
          <>
            {total > sel.count && (
              <button type="button" onClick={() => sel.set("all")}>
                Select all {total.toLocaleString("en-GB")} matching
              </button>
            )}
            <button type="button" onClick={sel.clear}>
              Clear selection
            </button>
          </>
        )}
      </div>
      {children({ ids: sel.ids, all: sel.all })}
    </section>
  );
}

// ---------- a list whose rows are chosen one at a time ----------

/**
 * The frame's right panel for a list whose rows are chosen one at a time (no tick boxes): `label` names it, and it
 * counts 1 while a row is chosen. It is there only while a row is chosen (decision 61): with nothing chosen the list
 * has the whole width, and there is no empty panel to fold away. On a phone it is a sheet that is up while a row is
 * chosen; its Close goes to `path` with nothing chosen.
 */
export function onePanel({
  label,
  path,
  search,
  content,
  exists,
}: {
  label: string;
  path: string;
  search: URLSearchParams;
  content: ReactNode;
  /**
   * Whether the row chosen is still in the list. Left out, any row chosen counts; given, one that has gone (removed
   * since it was chosen) counts as nothing chosen, so the panel's heading shows no 1 beside an empty list.
   */
  exists?: (id: string) => boolean;
}): FramePanel | undefined {
  const id = oneChosen(search);
  const chosen = Boolean(id) && (!exists || exists(id as string));
  if (!chosen) return undefined;
  return {
    label,
    count: 1,
    // "1" beside the heading says nothing to a person: the count is for the folded panel's button only.
    countInHeading: false,
    countWords: () => "chosen",
    content,
    sheet: { state: "open", closeTo: `${path}${withoutSelection(search.toString())}` },
  };
}

/** Choosing a row opens the panel if it was folded away; on a tablet it slides over the list. */
export function useOpenWhenChosen(id: string | null | undefined) {
  useEffect(() => {
    if (id) openFramePanel();
  }, [id]);
}

/** The heading of what the panel shows: its name and a line under it, with a mark (an icon, say) before them. */
export function PanelHead({ title, sub, lead }: { title: ReactNode; sub?: ReactNode; lead?: ReactNode }) {
  return (
    <div className="k-sp-h">
      {lead}
      <div className="min-w-0">
        <h3>{title}</h3>
        {sub ? <p>{sub}</p> : null}
      </div>
    </div>
  );
}

/** Words in the panel, such as a message in full, kept to the panel's margins. */
export function PanelText({ children }: { children: ReactNode }) {
  return <div className="k-sp-t">{children}</div>;
}

/**
 * What the panel says when what was chosen is not there to show. A list's panel is only there while something is
 * chosen (`onePanel`), so this is rarely seen.
 */
export function PanelNone({ children }: { children: ReactNode }) {
  return <p className="k-sp-none">{children}</p>;
}
