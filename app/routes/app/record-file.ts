import { loadSettings } from "~/config/store.server";
import { personRecord, personRecordPdf } from "~/server/person.server";
import { recordCsv } from "~/server/record-export.server";
import { servicesContext } from "~/server/services";
import { requireUser } from "~/server/session.server";
import type { Route } from "./+types/record-file";

/**
 * The signed-in learner's own record as a PDF or a spreadsheet (docs/features/learner-completion.md, section 3).
 * No secret is passed, so administrator-only profile fields never appear.
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  const settings = await loadSettings(services.db, services.siteName);
  const record = await personRecord(services.db, user.id, settings.userTypes.custom);
  if (!record) return new Response("Not found", { status: 404 });
  const day = new Date().toISOString().slice(0, 10);
  const headers = (type: string, name: string) => ({
    "Content-Type": type,
    "Content-Disposition": `attachment; filename="${name}"`,
    "Cache-Control": "private, no-store",
  });
  if (new URL(request.url).searchParams.get("format") === "csv")
    return new Response(recordCsv(record), {
      headers: headers("text/csv; charset=utf-8", `my-learning-record-${day}.csv`),
    });
  const bytes = await personRecordPdf(record, settings.site.name, settings.branding.primaryColour);
  return new Response(bytes as unknown as BodyInit, {
    headers: headers("application/pdf", `my-learning-record-${day}.pdf`),
  });
}
