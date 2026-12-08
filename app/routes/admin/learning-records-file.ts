import { filtersFromParams } from "~/config/xapi-records";
import { recordAccess } from "~/server/access-log.server";
import { requireStaff } from "~/server/admin.server";
import { searchWords } from "~/server/search-address.server";
import { servicesContext } from "~/server/services";
import { listRecords } from "~/server/xapi/admin.server";
import type { Route } from "./+types/learning-records-file";

const MAX = 50_000;
const cell = (v: string) =>
  /[",\n]/.test(v) || /^[=+\-@]/.test(v) ? `"${v.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"` : v;

/** Learning records as a spreadsheet (CSV) or, for AI, the full statements as JSON (decision 0016). */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { actor, sessionId } = await requireStaff(services, request, "reports.view");
  const params = new URL(request.url).searchParams;
  // The person searched for comes sealed in the address, as the page keeps it (ASVS 8.3.1).
  const filters = {
    ...filtersFromParams(params),
    person: await searchWords(services.secret, sessionId, request, "person"),
  };
  const { rows, total } = await listRecords(services.db, services.baseURL, filters, MAX);
  await recordAccess(services, actor, "access.download", "Learning records", {
    what: "learning-records",
    records: rows.length,
  });
  const date = new Date().toISOString().slice(0, 10);
  if (params.get("format") === "json")
    return new Response(
      JSON.stringify(
        {
          about:
            "xAPI statements from this site's record store, newest first. Each is a full xAPI statement.",
          exported: new Date().toISOString(),
          total,
          included: rows.length,
          statements: rows.map((r) => r.statement),
        },
        null,
        2,
      ),
      {
        headers: {
          "Content-Type": "application/json",
          "Content-Disposition": `attachment; filename="learning-records-${date}.json"`,
          "Cache-Control": "no-store",
        },
      },
    );
  const lines = [
    ["When", "Who", "What happened", "To what", "Result", "From", "Statement id"].join(","),
    ...rows.map((r) => [r.stored, r.person, r.verb, r.object, r.result, r.source, r.id].map(cell).join(",")),
  ];
  return new Response(`﻿${lines.join("\r\n")}\r\n`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="learning-records-${date}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
