import { fileSafe, filtersFrom, isAddonReportKey, reportKey } from "~/config/reports";
import { loadSettings } from "~/config/store.server";
import { recordAccess } from "~/server/access-log.server";
import { builtAddons } from "~/server/addons/built.server";
import { findAddonReport, runAddonReport } from "~/server/addons/reports.server";
import { requireStaff } from "~/server/admin.server";
import { runReport } from "~/server/reports.server";
import { searchWords } from "~/server/search-address.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/report-file";

/**
 * A report as a structured file: its name and purpose, the filters, when it was made, what every column means,
 * the totals and every row. Read by AI assistants, and by the Reports page to build the spreadsheet. A report an
 * add-on adds is served the same way (docs/features/add-ons.md, the `report` place).
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { user, actor, sessionId } = await requireStaff(services, request, "reports.view");
  const params = new URL(request.url).searchParams;
  // The words are sealed in the address for this sign-in, never in plain text (ASVS 8.3.1).
  const filters = { ...filtersFrom(params), q: await searchWords(services.secret, sessionId, request) };
  const asked = params.get("report");
  const settings =
    builtAddons().length && isAddonReportKey(asked)
      ? await loadSettings(services.db, services.siteName)
      : null;
  const found = settings && asked ? findAddonReport(settings, asked) : undefined;
  const report =
    found && settings
      ? await runAddonReport(services.db, settings, found, filters, { id: user.id })
      : await runReport(services.db, reportKey(asked), filters);
  await recordAccess(services, actor, "access.download", "Reports", { what: "report", report: report.key });
  const body = {
    about:
      "A report from a Kanati LMS site. Every column is described in 'columns'; percentages are 0 to 100; dates are ISO 8601.",
    site: services.siteName,
    ...report,
  };
  const headers: Record<string, string> = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "private, no-store",
  };
  if (params.has("download"))
    headers["Content-Disposition"] =
      `attachment; filename="report-${fileSafe(report.key)}-${report.generatedAt.slice(0, 10)}.json"`;
  return new Response(JSON.stringify(body, null, 2), { headers });
}
