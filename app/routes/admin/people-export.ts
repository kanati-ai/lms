import { loadSettings } from "~/config/store.server";
import { recordAccess } from "~/server/access-log.server";
import { requireStaff } from "~/server/admin.server";
import { openSearch } from "~/server/crypto.server";
import { exportPeople, resolvePeople } from "~/server/people-admin.server";
import { selectionFrom } from "~/server/selection.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/people-export";

// Downloads the selected people as a CSV file.
export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { user, actor, access } = await requireStaff(services, request, "people.manage");
  const selection = selectionFrom(await request.formData());
  // "All matching" carries the list's search sealed, as its address does (ASVS 8.3.1).
  if (selection.filters.q)
    selection.filters.q = await openSearch(services.secret, user.sessionId, selection.filters.q);
  const ids = await resolvePeople(services.db, selection);
  const csv = await exportPeople(services.db, access.custom, ids, {
    secret: services.secret,
    fields: (await loadSettings(services.db, services.siteName)).profileFields.fields,
  });
  await recordAccess(services, actor, "access.download", "People", { what: "people", people: ids.length });
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="people-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
