import { menuPermission } from "~/config/admin-menu";
import { requireIntegrations } from "~/integrations/guard.server";
import { requireStaff } from "~/server/admin.server";
import { toCsv } from "~/server/people-admin.server";
import { searchWords } from "~/server/search-address.server";
import { servicesContext } from "~/server/services";
import { filtersFrom, purchasesSheet } from "../list.server";
import type { Route } from "./+types/purchases-file";

/** The purchases list, with the page's filters, as a spreadsheet (CSV), for people who can see purchases. */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  requireIntegrations(services);
  const { actor, sessionId } = await requireStaff(services, request, menuPermission("/admin/purchases"));
  // The person searched for is sealed in the address for this sign-in, never in plain text (ASVS 8.3.1).
  const filters = {
    ...filtersFrom(new URL(request.url).searchParams),
    person: await searchWords(services.secret, sessionId, request, "person"),
  };
  const rows = await purchasesSheet(services.db, actor, filters);
  return new Response(toCsv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="purchases-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
