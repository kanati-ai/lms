import { menuPermission } from "~/config/admin-menu";
import { recordAccess } from "~/server/access-log.server";
import { requireStaff } from "~/server/admin.server";
import { toCsv } from "~/server/people-admin.server";
import { acceptanceLog } from "~/server/policies.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/terms-acceptances";

/** Who accepted which version of the terms and privacy notice, and when: as a spreadsheet or a file for AI. */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { actor } = await requireStaff(services, request, menuPermission("/admin/terms"));
  const rows = await acceptanceLog(services.db);
  await recordAccess(services, actor, "access.download", "Terms and privacy", {
    what: "terms-acceptances",
    rows: rows.length,
  });
  const day = new Date().toISOString().slice(0, 10);
  if (new URL(request.url).searchParams.get("format") === "csv")
    return new Response(
      toCsv([
        ["Name", "Email", "Document", "Version", "Accepted"],
        ...rows.map((r) => [r.name, r.email, r.document, String(r.version), r.accepted]),
      ]),
      {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="terms-acceptances-${day}.csv"`,
          "Cache-Control": "private, no-store",
        },
      },
    );
  return new Response(
    JSON.stringify(
      {
        about:
          "Who accepted which version of the terms of use, and who confirmed reading which version of the privacy notice, on a Kanati LMS site. Dates are ISO 8601.",
        site: services.siteName,
        generatedAt: new Date().toISOString(),
        columns: [
          { key: "name", label: "Name", description: "The person's name." },
          { key: "email", label: "Email", description: "The person's email address." },
          { key: "document", label: "Document", description: "Terms of use or Privacy notice." },
          { key: "version", label: "Version", description: "The version accepted or confirmed." },
          { key: "accepted", label: "Accepted", description: "When." },
        ],
        rows,
      },
      null,
      2,
    ),
    {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="terms-acceptances-${day}.json"`,
        "Cache-Control": "private, no-store",
      },
    },
  );
}
