import { eq } from "drizzle-orm";
import type { AddonReport, ReportCell, ReportFilter, ReportRow, Viewer } from "~/config/addon-interface";
import type { Settings } from "~/config/model";
import { type AddonReportKey, addonReportKey, type Column, type ReportFilters } from "~/config/reports";
import { groupMembers } from "~/db/schema";
import type { Database } from "~/server/db";
import type { Report } from "~/server/reports.server";
import type { BuiltAddon } from "./built.server";
import { activeAddons, runPart } from "./run.server";

/**
 * Reports that add-ons add to Reports (docs/features/add-ons.md, the `report` place). The add-on's own code gives
 * the columns and the rows, with only the access it asked for; the product draws the report, applies the filters
 * and makes the spreadsheet and the file for AI, exactly as for its own reports. A report that fails, takes too
 * long or gives back something that is not a report is shown as a plain note, and the page carries on.
 */

/** The most rows an add-on's report holds, and the most columns. */
export const MOST_ROWS = 10_000;
const MOST_COLUMNS = 30;
const UNITS = new Set(["number", "percent", "date", "hours", "people", "minutes", "attempts"]);
const COLUMN_KEY = /^[A-Za-z][\w-]{0,39}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const FILTERS: readonly ReportFilter[] = ["course", "group", "dates", "search"];

export type FoundReport = {
  addon: BuiltAddon;
  key: AddonReportKey;
  /** Its key within the add-on. */
  part: string;
  label: string;
  report: AddonReport;
};

/** Every report that add-ons switched on add, in the order of the add-ons' names and their description files. */
export function addonReports(settings: Pick<Settings, "addons">): FoundReport[] {
  return activeAddons(settings).flatMap((addon) =>
    addon.description.adds.flatMap((a) => {
      if (a.place !== "report" || !a.key) return [];
      const reports = addon.server?.reports;
      const report = reports && Object.hasOwn(reports, a.key) ? reports[a.key] : undefined;
      if (!report) return [];
      return [
        {
          addon,
          key: addonReportKey(addon.description.id, a.key),
          part: a.key,
          label: a.label,
          report,
        },
      ];
    }),
  );
}

/** The tabs of Reports that add-ons add. */
export const addonReportTabs = (settings: Pick<Settings, "addons">) =>
  addonReports(settings).map((r) => ({ key: r.key, label: r.label }));

export const findAddonReport = (settings: Pick<Settings, "addons">, key: string) =>
  addonReports(settings).find((r) => r.key === key);

/** The columns as the product shows them: each with a key it can use, a label and a known unit, and no more than 30. */
function columnsOf(report: AddonReport): Column[] {
  const list = Array.isArray(report.columns) ? report.columns : [];
  const seen = new Set<string>();
  const out: Column[] = [];
  for (const c of list) {
    const key = String(c?.key ?? "");
    if (!COLUMN_KEY.test(key) || seen.has(key)) continue;
    seen.add(key);
    const unit = typeof c.unit === "string" && UNITS.has(c.unit) ? c.unit : undefined;
    out.push({
      key,
      label: String(c.label ?? key).slice(0, 60) || key,
      description: String(c.description ?? "").slice(0, 300),
      ...(unit ? { unit } : {}),
    });
    if (out.length === MOST_COLUMNS) break;
  }
  return out;
}

/** The filters a report offers, from the four Reports has. */
export const offeredFilters = (report: AddonReport): ReportFilter[] =>
  FILTERS.filter((f) => Array.isArray(report.filters) && report.filters.includes(f));

const cell = (v: unknown): ReportCell =>
  typeof v === "string"
    ? v.slice(0, 1000)
    : typeof v === "number" && Number.isFinite(v)
      ? v
      : typeof v === "boolean"
        ? v
          ? "yes"
          : "no"
        : null;

/** Runs an add-on's report through its own code, then filters it as Reports filters its own. Never throws. */
export async function runAddonReport(
  db: Database,
  settings: Settings,
  found: FoundReport,
  f: ReportFilters,
  viewer: Viewer,
  now = new Date(),
): Promise<Report & { offers: ReportFilter[] }> {
  const offers = offeredFilters(found.report);
  const columns = columnsOf(found.report);
  const uses = (x: ReportFilter) => offers.includes(x);
  const filters: Record<string, string> = {};
  if (uses("course") && f.courseId) filters.course = f.courseId;
  if (uses("group") && f.groupId) filters.group = f.groupId;
  if (uses("dates") && (f.from || f.to)) filters.between = `${f.from || "the start"} and ${f.to || "today"}`;
  if (uses("search") && f.q) filters.search = f.q;
  const base = {
    key: found.key,
    title: found.label,
    purpose:
      typeof found.report.purpose === "string" && found.report.purpose.trim()
        ? found.report.purpose.trim().slice(0, 300)
        : `A report from ${found.addon.description.name}.`,
    generatedAt: now.toISOString(),
    filters: { ...filters, "added by": found.addon.description.name },
    columns,
    totals: {},
    offers,
  };
  const handed = {
    courseId: uses("course") ? f.courseId : "",
    groupId: uses("group") ? f.groupId : "",
    from: uses("dates") ? f.from : "",
    to: uses("dates") ? f.to : "",
    q: uses("search") ? f.q : "",
  };
  const ran = await runPart(db, found.addon, settings, `its report ${found.label}`, async (site) =>
    found.report.rows(site, { viewer, filters: { ...handed } }),
  );
  if (!ran.ok) return { ...base, rows: [], notes: [ran.message] };
  if (!Array.isArray(ran.value) || columns.length === 0)
    return {
      ...base,
      rows: [],
      notes: [
        `${found.addon.description.name} gave back something that is not a report, so it cannot be shown.`,
      ],
    };
  const notes: string[] = [];
  let given = ran.value as ReportRow[];
  if (given.length > MOST_ROWS) {
    notes.push(
      `${found.addon.description.name} gave more than ${MOST_ROWS.toLocaleString("en-GB")} rows; the first ${MOST_ROWS.toLocaleString("en-GB")} are shown.`,
    );
    given = given.slice(0, MOST_ROWS);
  }
  const members =
    handed.groupId && UUID.test(handed.groupId)
      ? new Set(
          (
            await db
              .select({ id: groupMembers.userId })
              .from(groupMembers)
              .where(eq(groupMembers.groupId, handed.groupId))
          ).map((r) => r.id),
        )
      : null;
  const q = handed.q.trim().toLowerCase();
  const rows: Record<string, ReportCell>[] = [];
  for (const r of given) {
    if (!r || typeof r !== "object") continue;
    if (handed.courseId && r.courseId !== handed.courseId) continue;
    if (handed.groupId && !(members && typeof r.userId === "string" && members.has(r.userId))) continue;
    const day = typeof r.date === "string" ? r.date.slice(0, 10) : "";
    if (handed.from && !(day && day >= handed.from)) continue;
    if (handed.to && !(day && day <= handed.to)) continue;
    const out: Record<string, ReportCell> = {};
    for (const c of columns) out[c.key] = cell((r as Record<string, unknown>)[c.key]);
    if (q && !Object.values(out).some((v) => typeof v === "string" && v.toLowerCase().includes(q))) continue;
    rows.push(out);
  }
  return { ...base, rows, notes };
}
