import { PAGE_ROWS, ReportFiles, ReportView } from "~/components/report-view";
import type { ReportKey } from "~/config/reports";
import type { FrameHandle } from "~/lib/frame";
import { groupFilters, requireGroupManager } from "~/server/group-managers.server";
import { filterChoices, runReport } from "~/server/reports.server";
import { searchWords } from "~/server/search-address.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/progress";

type Loaded = Awaited<ReturnType<typeof loader>>;

// The top bar names the page and the group, with the report's two files; on phones the report shows its own heading.
export const handle: FrameHandle<Loaded> = {
  title: "Courses and progress",
  frame: {
    title: "heading",
    sub: (l) => l?.group.name,
    actions: (l) =>
      l ? <ReportFiles fileBase={`/manage/${l.group.id}/reports/file`} reportKey={l.data.key} /> : null,
  },
};

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `Courses and progress | ${loaderData?.group.name ?? "Your group"}` }];
}

const KEYS: ReportKey[] = ["overview"];

/** Courses and progress: the overview report, limited to the manager's group. */
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { group, me } = await requireGroupManager(services, request, params.groupId);
  const url = new URL(request.url);
  const key: ReportKey = "overview";
  // The words are sealed in the address for this sign-in, never in plain text (ASVS 8.3.1).
  const filters = {
    ...groupFilters(url.searchParams, group.id),
    q: await searchWords(services.secret, me.sessionId ?? "", request),
  };
  const report = await runReport(services.db, key, filters);
  const choices = await filterChoices(services.db);
  return {
    group,
    data: {
      key,
      filters,
      choices: { ...choices, groups: [{ id: group.id, name: group.name }] },
      report: { ...report, rows: report.rows.slice(0, PAGE_ROWS) },
      totalRows: report.rows.length,
    },
  };
}

export default function ManageProgress({ loaderData }: Route.ComponentProps) {
  return (
    <ReportView
      data={loaderData.data}
      fileBase={`/manage/${loaderData.group.id}/reports/file`}
      title={`Courses and progress for ${loaderData.group.name}`}
      keys={KEYS}
      fixedGroup
      barTitle
    />
  );
}
