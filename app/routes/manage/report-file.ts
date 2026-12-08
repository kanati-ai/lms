import { reportKey } from "~/config/reports";
import { recordAccess } from "~/server/access-log.server";
import { attachment } from "~/server/download-name";
import { groupFilters, requireGroupManager } from "~/server/group-managers.server";
import { runReport } from "~/server/reports.server";
import { searchWords } from "~/server/search-address.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/report-file";

/** A report on the manager's group as a structured file, for AI assistants and the spreadsheet export. */
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { group, actor, me } = await requireGroupManager(services, request, params.groupId);
  const url = new URL(request.url);
  const report = await runReport(
    services.db,
    reportKey(url.searchParams.get("report")),
    // The words are sealed in the address for this sign-in, never in plain text (ASVS 8.3.1).
    {
      ...groupFilters(url.searchParams, group.id),
      q: await searchWords(services.secret, me.sessionId ?? "", request),
    },
  );
  await recordAccess(services, actor, "access.download", group.name, {
    what: "report",
    report: report.key,
    groupId: group.id,
  });
  const body = {
    about: `A report on the group ${group.name} from a Kanati LMS site. Every column is described in 'columns'; percentages are 0 to 100; dates are ISO 8601.`,
    site: services.siteName,
    group: group.name,
    ...report,
  };
  const headers: Record<string, string> = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "private, no-store",
  };
  if (url.searchParams.has("download"))
    headers["Content-Disposition"] = attachment(
      `report-${report.key}-${report.generatedAt.slice(0, 10)}.json`,
      "application/json",
    );
  return new Response(JSON.stringify(body, null, 2), { headers });
}
