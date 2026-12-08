import { PAGE_ROWS, ReportFiles, ReportView } from "~/components/report-view";
import { filtersFrom, isAddonReportKey, REPORTS, type ReportKey, reportKey } from "~/config/reports";
import { loadSettings } from "~/config/store.server";
import type { FrameHandle } from "~/lib/frame";
import { recordAccess } from "~/server/access-log.server";
import { builtAddons } from "~/server/addons/built.server";
import { addonReportTabs, findAddonReport, runAddonReport } from "~/server/addons/reports.server";
import { requireStaff } from "~/server/admin.server";
import { filterChoices, runReport } from "~/server/reports.server";
import { searchWords } from "~/server/search-address.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/reports";

type Loaded = Awaited<ReturnType<typeof loader>>;

// The top bar carries the page's name, which report is showing and the report's two files.
export const handle: FrameHandle<Loaded> = {
  title: "Reports",
  guides: ["ADM-RPT-HT-01", "ADM-RPT-RF-01", "REP-RPT-HT-01", "REP-RPT-EX-01"],
  frame: {
    title: "heading",
    sub: (l) => (l ? l.report.title : null),
    actions: (l) => (l ? <ReportFiles fileBase="/admin/reports/file" reportKey={l.key} /> : null),
  },
};

export function meta() {
  return [{ title: "Reports | Administration" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { user, actor, sessionId } = await requireStaff(services, request, "reports.view");
  const params = new URL(request.url).searchParams;
  // The words are sealed in the address for this sign-in, never in plain text (ASVS 8.3.1).
  const filters = { ...filtersFrom(params), q: await searchWords(services.secret, sessionId, request) };
  // Reports that add-ons add (docs/features/add-ons.md, the `report` place). With none built in, nothing more is read.
  const settings = builtAddons().length ? await loadSettings(services.db, services.siteName) : null;
  const asked = params.get("report");
  const found = settings && isAddonReportKey(asked) ? findAddonReport(settings, asked) : undefined;
  const key = found ? found.key : reportKey(asked);
  await recordAccess(services, actor, "access.report", "Reports", { what: key });
  const [report, choices] = await Promise.all([
    found && settings
      ? runAddonReport(services.db, settings, found, filters, { id: user.id })
      : runReport(services.db, key as ReportKey, filters),
    filterChoices(services.db),
  ]);
  return {
    key,
    filters,
    choices,
    report: { ...report, rows: report.rows.slice(0, PAGE_ROWS) },
    totalRows: report.rows.length,
    addonTabs: settings ? addonReportTabs(settings) : [],
  };
}

export default function Reports({ loaderData }: Route.ComponentProps) {
  return (
    <ReportView
      data={loaderData}
      fileBase="/admin/reports/file"
      title="Reports"
      keys={Object.keys(REPORTS) as ReportKey[]}
      extraTabs={[{ to: "/admin/reports/integrity", label: "Exam integrity" }]}
      addonTabs={loaderData.addonTabs}
      barTitle
    />
  );
}
