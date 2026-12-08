import { menuPermission } from "~/config/admin-menu";
import { recordAccess } from "~/server/access-log.server";
import { requireStaff } from "~/server/admin.server";
import { resetFiltersFrom, resetsCsv } from "~/server/resets.server";
import { searchWords } from "~/server/search-address.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/progress-resets-file";

// Downloads the Progress resets list, with the page's filters, as a CSV file.
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { actor, sessionId } = await requireStaff(
    services,
    request,
    menuPermission("/admin/progress-resets"),
  );
  await recordAccess(services, actor, "access.download", "Progress resets", { what: "progress-resets" });
  // The list's search comes sealed in the address, as the page keeps it (ASVS 8.3.1).
  const filters = {
    ...resetFiltersFrom(new URL(request.url).searchParams),
    q: await searchWords(services.secret, sessionId, request),
  };
  const csv = await resetsCsv(services.db, filters);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="progress-resets-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
