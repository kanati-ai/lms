import { menuPermission } from "~/config/admin-menu";
import { recordAccess } from "~/server/access-log.server";
import { requireStaff } from "~/server/admin.server";
import { filtersFrom, logCsv } from "~/server/email-log.server";
import { searchWords } from "~/server/search-address.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/notifications-file";

/** The email log, as filtered on the page, as a spreadsheet (CSV). */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { actor, sessionId } = await requireStaff(services, request, menuPermission("/admin/notifications"));
  await recordAccess(services, actor, "access.download", "Email log", { what: "email-log" });
  // The log's search comes sealed in the address, as the page keeps it (ASVS 8.3.1).
  const filters = {
    ...filtersFrom(new URL(request.url).searchParams),
    q: await searchWords(services.secret, sessionId, request),
  };
  const csv = await logCsv(services.db, filters);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="email-log-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
