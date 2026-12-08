import { type ReactNode, useEffect, useSyncExternalStore } from "react";
import { Form, Link, useSearchParams } from "react-router";
import { DetailPage } from "~/components/detail-parts";
import { FigureStrip } from "~/components/figure-strip";
import { HelpHint } from "~/components/help-hint";
import { PhoneHead } from "~/components/kanati";
import { Term } from "~/components/term";
import type { ReportFilter } from "~/config/addon-interface";
import type { AddonReportKey, filtersFrom } from "~/config/reports";
import { fileSafe, REPORTS, type ReportKey } from "~/config/reports";
import { saveSpreadsheet } from "~/lib/outside/sheets";
import type { Cell, filterChoices, Report } from "~/server/reports.server";

/** A report on screen, with its filters, spreadsheet export and file for AI (docs/features/reports.md). */

export const PAGE_ROWS = 200;

/**
 * A table of figures in a card: the look of the shared table, but every column stays on a phone and the
 * table scrolls sideways inside its card instead, so no figure is ever hidden.
 */
export const wideTable = {
  wrap: "relative overflow-x-auto",
  table: "w-full border-collapse text-[0.8125rem]",
  th: "px-3 pt-[13px] pb-2 text-left text-xs font-semibold whitespace-nowrap text-(--tx2) first:pl-[18px] last:pr-[18px]",
  tr: "transition-colors hover:bg-(--hover)",
  td: "border-t-[0.5px] border-(--sep) px-3 py-2 align-middle first:pl-[18px] last:pr-[18px]",
} as const;

/**
 * Where a wide table scrolls sideways inside its card. It can take focus, so it can be scrolled by keyboard
 * when it is wider than the card.
 */
export function ScrollBox({
  label,
  className = "",
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a region that scrolls must take focus to be scrolled by keyboard
    <section aria-label={label} tabIndex={0} className={`${wideTable.wrap} ${className}`}>
      {children}
    </section>
  );
}

export type ReportViewData = {
  key: ReportKey | AddonReportKey;
  filters: ReturnType<typeof filtersFrom>;
  choices: Awaited<ReturnType<typeof filterChoices>>;
  /** An add-on's report also says which filters it offers (docs/features/add-ons.md, the `report` place). */
  report: Report & { offers?: ReportFilter[] };
  totalRows: number;
};

const unitText = (c: Cell, unit?: string) =>
  c === null || c === "" ? "–" : unit === "percent" ? `${c}%` : String(c);
const shortDate = (v: Cell) =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v)
    ? new Date(v).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "Europe/London",
      })
    : v;

/** A topic cell's colour, from how far above or below the pass mark it is. The number is always shown. */
function heat(v: Cell, pass: number) {
  if (typeof v !== "number") return "";
  if (v >= pass + 15) return "bg-[color-mix(in_srgb,var(--ok)_11%,var(--card))] text-(--ok)";
  if (v >= pass) return "bg-[color-mix(in_srgb,var(--ok)_5%,var(--card))] text-(--ok)";
  if (v >= pass - 15) return "bg-(--warnbg) text-(--warn)";
  if (v >= pass - 30) return "bg-[color-mix(in_srgb,var(--bad)_10%,var(--card))] text-(--badt)";
  return "bg-[color-mix(in_srgb,var(--bad)_20%,var(--card))] text-(--badt)";
}

/**
 * What making a spreadsheet last said, read by the report on the page: the buttons that make it sit in the top bar
 * (or a phone's own heading), outside the page, and the report says what happened under its own title.
 */
let exportNote = "";
const noteListeners = new Set<() => void>();
const setExportNote = (text: string) => {
  exportNote = text;
  for (const l of noteListeners) l();
};
function useExportNote() {
  return useSyncExternalStore(
    (l) => {
      noteListeners.add(l);
      return () => noteListeners.delete(l);
    },
    () => exportNote,
    () => "",
  );
}

/**
 * A report's two files, Export to spreadsheet and Download for AI, for the top bar and a phone's own heading
 * (docs/features/next-gen-look.md, "Detail pages"). Both follow the filters in the page's address.
 */
export function ReportFiles({
  fileBase,
  reportKey,
}: {
  fileBase: string;
  reportKey: ReportKey | AddonReportKey;
}) {
  const [params] = useSearchParams();
  const fileUrl = `${fileBase}?${new URLSearchParams({ ...Object.fromEntries(params), report: reportKey }).toString()}`;

  async function exportSheet() {
    setExportNote("Making the spreadsheet…");
    try {
      const res = await fetch(fileUrl);
      const full = (await res.json()) as {
        columns: { key: string; label: string; unit?: string }[];
        rows: Record<string, Cell>[];
        totals: Record<string, Cell>;
      };
      const header = full.columns.map((c) => ({
        value: c.unit === "percent" ? `${c.label} (%)` : c.label,
        fontWeight: "bold" as const,
      }));
      const body = full.rows.map((r) => full.columns.map((c) => ({ value: r[c.key] ?? null })));
      const totals =
        reportKey === "overview"
          ? [full.columns.map((c) => ({ value: full.totals[c.key] ?? null, fontWeight: "bold" as const }))]
          : [];
      await saveSpreadsheet(
        [header, ...totals, ...body],
        `report-${fileSafe(reportKey)}-${new Date().toISOString().slice(0, 10)}.xlsx`,
      );
      setExportNote(`Spreadsheet made with ${full.rows.length} row${full.rows.length === 1 ? "" : "s"}.`);
    } catch {
      setExportNote("The spreadsheet could not be made. Try again.");
    }
  }

  return (
    <>
      <button type="button" className="k-btn k-btn-alt" onClick={() => void exportSheet()}>
        Export to spreadsheet
      </button>
      <a href={`${fileUrl}&download=1`} className="k-btn k-btn-alt">
        Download for AI
      </a>
      <HelpHint id="reports.downloads" />
    </>
  );
}

export function ReportView({
  data: { key, filters, choices, report, totalRows },
  fileBase,
  title,
  keys,
  fixedGroup = false,
  extraTabs = [],
  addonTabs = [],
  barTitle = false,
}: {
  data: ReportViewData;
  /** Where the structured file for this report is served. */
  fileBase: string;
  title: string;
  /** The reports offered as tabs; one report shows no tabs. */
  keys: ReportKey[];
  /** For a group manager: the group is fixed, so it is not offered as a filter. */
  fixedGroup?: boolean;
  /** Further tabs that are pages of their own, such as Exam integrity. */
  extraTabs?: { to: string; label: string }[];
  /** Reports that add-ons add, after the product's own. */
  addonTabs?: { key: AddonReportKey; label: string }[];
  /**
   * The page's route names it in the top bar (`frame.title: "heading"`), so the title is shown here for
   * phones only. Without it the page shows the title as its own main heading.
   */
  barTitle?: boolean;
}) {
  const [params] = useSearchParams();
  const exporting = useExportNote();
  const query = (k: ReportKey | AddonReportKey) => {
    const p = new URLSearchParams(params);
    p.set("report", k);
    return `?${p.toString()}`;
  };
  const passMark = Number(String(report.filters["pass mark"] ?? "70").replace("%", "")) || 70;
  // What making a spreadsheet said is about the report it was made from: another report starts without it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: forgets the note whenever the report or its filters change
  useEffect(() => setExportNote(""), [key, params]);

  const select = (
    name: string,
    label: string,
    value: string,
    options: { value: string; label: string }[],
    all?: string,
  ) => (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={`f-${name}`} className="k-label">
        {label}
      </label>
      <select id={`f-${name}`} name={name} defaultValue={value} className="k-select min-w-0">
        {all !== undefined && <option value="">{all}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
  const date = (name: string, label: string, value: string) => (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={`f-${name}`} className="k-label">
        {label}
      </label>
      <input id={`f-${name}`} name={name} type="date" defaultValue={value} className="k-field min-w-0" />
    </div>
  );

  return (
    <DetailPage wide>
      {barTitle ? (
        <PhoneHead title={title} sub={report.title}>
          <ReportFiles fileBase={fileBase} reportKey={key} />
        </PhoneHead>
      ) : (
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      )}
      {keys.length + extraTabs.length + addonTabs.length > 1 && (
        <nav aria-label="Reports" className="k-seg flex-wrap">
          {keys.map((k) => (
            <Link key={k} to={query(k)} aria-current={k === key ? "page" : undefined}>
              {REPORTS[k].title}
            </Link>
          ))}
          {extraTabs.map((t) => (
            <Link key={t.to} to={t.to}>
              {t.label}
            </Link>
          ))}
          {addonTabs.map((t) => (
            <Link
              key={t.key}
              to={query(t.key)}
              aria-current={t.key === key ? "page" : undefined}
              data-addon-report={t.key}
            >
              {t.label}
            </Link>
          ))}
        </nav>
      )}
      {!(report.offers && report.offers.length === 0) && (
        <Form
          method="post"
          action="/search-words"
          aria-label="Choose what the report shows"
          className="k-dp-sec"
        >
          <input type="hidden" name="report" value={key} />
          {/* An even grid: every filter gets the same width, so a long course name or a device's own date box
            cannot squeeze its neighbours (docs/testing/layout-review.md). */}
          <div className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] items-end gap-3 px-(--dp-in) pt-3 pb-2">
            {report.offers ? (
              <>
                {report.offers.includes("course") &&
                  select(
                    "course",
                    "Course",
                    filters.courseId,
                    choices.courses.map((c) => ({ value: c.id, label: c.title })),
                    "All courses",
                  )}
                {report.offers.includes("group") &&
                  !fixedGroup &&
                  select(
                    "group",
                    "Group",
                    filters.groupId,
                    choices.groups.map((g) => ({ value: g.id, label: g.name })),
                    "All groups",
                  )}
                {report.offers.includes("dates") && date("from", "From", filters.from)}
                {report.offers.includes("dates") && date("to", "To", filters.to)}
                {report.offers.includes("search") && (
                  <div className="flex min-w-0 flex-col gap-1">
                    <label htmlFor="f-q" className="k-label">
                      Search
                    </label>
                    <input id="f-q" name="q" defaultValue={filters.q} className="k-field min-w-0" />
                  </div>
                )}
              </>
            ) : key === "topics" ? (
              <>
                {select("exam", "Exam", filters.exam, choices.exams, "Choose an exam")}
                {!fixedGroup &&
                  select(
                    "group",
                    "Group",
                    filters.groupId,
                    choices.groups.map((g) => ({ value: g.id, label: g.name })),
                    "All groups",
                  )}
                {!fixedGroup &&
                  select("compare", "Compare", filters.compare, [
                    { value: "group", label: "By group" },
                    { value: "learner", label: "By learner" },
                    ...choices.fields
                      .filter((x) => x.choice)
                      .map((x) => ({ value: x.key, label: `By ${x.label}` })),
                  ])}
                {select("by", "Show by", filters.by, [
                  { value: "topic", label: "Topic" },
                  { value: "outcome", label: "Learning outcome" },
                ])}
                {select("attempts", "Attempts", filters.attempts, [
                  { value: "latest", label: "Each person's latest" },
                  { value: "best", label: "Each person's best" },
                  { value: "all", label: "Every attempt" },
                ])}
              </>
            ) : (
              <>
                {select(
                  "course",
                  "Course",
                  filters.courseId,
                  choices.courses.map((c) => ({ value: c.id, label: c.title })),
                  "All courses",
                )}
                {!fixedGroup &&
                  select(
                    "group",
                    "Group",
                    filters.groupId,
                    choices.groups.map((g) => ({ value: g.id, label: g.name })),
                    "All groups",
                  )}
                {date("from", "From", filters.from)}
                {date("to", "To", filters.to)}
                {key !== "exams" &&
                  select("dates", "Dates are", filters.dates, [
                    { value: "enrolled", label: "Enrolled between" },
                    { value: "completed", label: "Completed between" },
                  ])}
                {key !== "overview" && choices.fields.length > 0 && (
                  <>
                    {select(
                      "field",
                      "Profile field",
                      filters.field,
                      choices.fields.map((x) => ({ value: x.key, label: x.label })),
                      "Any",
                    )}
                    {select("fop", "Condition", filters.fop, [
                      { value: "filled", label: "is filled in" },
                      { value: "empty", label: "is empty" },
                      { value: "equals", label: "equals" },
                    ])}
                    <div className="flex min-w-0 flex-col gap-1">
                      <label htmlFor="f-fval" className="k-label">
                        Value
                      </label>
                      <input
                        id="f-fval"
                        name="fval"
                        defaultValue={filters.fval}
                        className="k-field min-w-0"
                      />
                    </div>
                  </>
                )}
                {key === "learners" &&
                  select(
                    "status",
                    "Status",
                    filters.status,
                    ["Not started", "In progress", "Due soon", "Overdue", "Complete", "Left"].map((s) => ({
                      value: s,
                      label: s,
                    })),
                    "Everyone",
                  )}
                {key !== "overview" && (
                  <div className="flex min-w-0 flex-col gap-1">
                    <label htmlFor="f-q" className="k-label">
                      Search
                    </label>
                    <input
                      id="f-q"
                      name="q"
                      defaultValue={filters.q}
                      placeholder="Name or email"
                      className="k-field min-w-0"
                    />
                  </div>
                )}
              </>
            )}
            <div className="flex items-center gap-1">
              <button type="submit" className="k-btn k-btn-pri">
                Apply
              </button>
              <HelpHint id="reports.filters" />
            </div>
          </div>
        </Form>
      )}

      <section aria-labelledby="report-h" className="k-dp-sec">
        <div className="k-dp-sh">
          <h2 id="report-h" className="k-dp-st">
            {report.title}
          </h2>
        </div>
        <p className="k-dp-p">{report.purpose}</p>
        {exporting && (
          <p role="status" className="k-dp-p k-dp-ink pt-1">
            {exporting}
          </p>
        )}

        {key === "overview" && (
          // The totals in one strip, each a plain number: the same kind of figure is drawn the same way.
          <div className="k-dp-pad pt-3">
            <FigureStrip
              label="Totals"
              figures={[
                { label: "Enrolled", value: unitText(report.totals.enrolled) },
                { label: "In progress", value: unitText(report.totals.inProgress) },
                { label: "Completed", value: unitText(report.totals.completed) },
                {
                  label: "Overdue",
                  value: unitText(report.totals.overdue),
                  bad: Number(report.totals.overdue) > 0,
                },
                { label: "Completion rate", value: unitText(report.totals.completionRate, "percent") },
                { label: "Average exam score", value: unitText(report.totals.averageScore, "percent") },
              ]}
            />
          </div>
        )}

        {report.notes.length > 0 && (
          <div className="k-dp-pad space-y-1 pt-3">
            {report.notes.map((n) => (
              <p key={n} className="text-sm font-semibold">
                {n}
              </p>
            ))}
          </div>
        )}

        {report.rows.length > 0 && (
          <ScrollBox label={`${report.title} table`} className="mt-3">
            <table className={`${wideTable.table} min-w-[720px]`}>
              <caption className="sr-only">{report.title}</caption>
              <thead>
                <tr>
                  {report.columns.map((c) => (
                    <th key={c.key} scope="col" className={wideTable.th} title={c.description}>
                      <Term text={c.label} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {report.rows.map((r, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: report rows have no other identity.
                  <tr key={i} className={wideTable.tr}>
                    {report.columns.map((c, j) => {
                      const v = r[c.key] ?? null;
                      const topic = key === "topics" && j > 1;
                      return (
                        <td
                          key={c.key}
                          className={`${wideTable.td} ${c.unit === "date" || c.unit === "percent" ? "whitespace-nowrap" : ""} ${topic ? `text-center font-semibold ${heat(v, passMark)}` : ""} ${i === 0 && key === "topics" ? "font-semibold" : ""}`}
                        >
                          {c.unit === "date" ? (shortDate(v) ?? "–") : unitText(v, c.unit)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollBox>
        )}
        {report.rows.length === 0 && report.notes.length === 0 && (
          <p className="k-empty">Nothing matches these filters.</p>
        )}
        {(totalRows > report.rows.length || (key === "topics" && report.rows.length > 0)) && (
          <div className="k-pager">
            {totalRows > report.rows.length && (
              <p>
                Showing {report.rows.length} of {totalRows} rows. The spreadsheet and the file for AI have
                every row.
              </p>
            )}
            {key === "topics" && report.rows.length > 0 && (
              <p>
                Each cell is the points scored as a share of points available in that{" "}
                {filters.by === "outcome" ? "learning outcome" : "topic"}. Colour shows how far above or below
                the {passMark}% pass mark it is.
              </p>
            )}
          </div>
        )}
        {report.rows.length === 0 && report.notes.length > 0 && <div className="h-4" />}
      </section>
    </DetailPage>
  );
}
