import { data } from "react-router";
import { recordAccess } from "~/server/access-log.server";
import { requireGroupPerson } from "~/server/group-managers.server";
import { personRecord, personRecordPdf } from "~/server/person.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/person-file";

/** A person's record, for their group manager, as a PDF or a file for AI. Data protection exports stay with administrators. */
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { actor } = await requireGroupPerson(services, request, params.groupId, params.userId);
  const url = new URL(request.url);
  const kind = url.searchParams.get("kind") ?? "record";
  if (kind !== "record" && kind !== "pdf")
    throw data("A group manager cannot download that.", { status: 403 });
  const record = await personRecord(services.db, params.userId, [], new Date(), services.secret);
  if (!record) throw data("That person could not be found.", { status: 404 });
  await recordAccess(services, actor, "access.download", record.person.name, {
    what: kind === "pdf" ? "learning-record-pdf" : "learning-record",
    userId: params.userId,
    groupId: params.groupId,
  });
  const day = new Date().toISOString().slice(0, 10);
  if (kind === "pdf")
    return new Response((await personRecordPdf(record, services.siteName)) as unknown as BodyInit, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="learning-record-${day}.pdf"`,
        "Cache-Control": "private, no-store",
      },
    });
  return new Response(JSON.stringify({ site: services.siteName, ...record }, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": url.searchParams.has("download")
        ? `attachment; filename="learning-record-${day}.json"`
        : "inline",
      "Cache-Control": "private, no-store",
    },
  });
}
