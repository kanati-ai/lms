import { recordAccess } from "~/server/access-log.server";
import { requireStaff } from "~/server/admin.server";
import { exportGroups, resolveGroups } from "~/server/groups-admin.server";
import { selectionFrom } from "~/server/selection.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/groups-export";

// Downloads the selected groups as a CSV file.
export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor } = await requireStaff(services, request, "groups.manage");
  const ids = await resolveGroups(services.db, selectionFrom(await request.formData()));
  const csv = await exportGroups(services.db, ids);
  await recordAccess(services, actor, "access.download", "Groups", { what: "groups", groups: ids.length });
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="groups-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
