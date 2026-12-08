import { data } from "react-router";
import { auditEvents } from "~/db/schema";
import { recordAccess } from "~/server/access-log.server";
import { requireStaff } from "~/server/admin.server";
import { exportEverything, personRecord, personRecordPdf } from "~/server/person.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/person-file";

/**
 * A person's record (for them, their employer or an auditor) as a file for AI or a PDF, and everything held
 * about them as a file, for a data protection request. Downloading everything is recorded in the audit log.
 */
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { actor, access } = await requireStaff(services, request, "people.manage");
  const kind = new URL(request.url).searchParams.get("kind") ?? "record";
  const day = new Date().toISOString().slice(0, 10);
  const headers = (type: string, name: string) => ({
    "Content-Type": type,
    "Content-Disposition": `attachment; filename="${name}"`,
    "Cache-Control": "private, no-store",
  });
  if (kind === "everything") {
    const all = await exportEverything(services.db, params.userId, services.secret);
    if (!all) throw data("That person could not be found.", { status: 404 });
    await services.db.insert(auditEvents).values({
      actorId: actor.id,
      actorKind: actor.kind,
      action: "person.export",
      target: all.account.name,
      details: { userId: params.userId },
    });
    return new Response(JSON.stringify(all, null, 2), {
      headers: headers("application/json; charset=utf-8", `personal-data-${day}.json`),
    });
  }
  const record = await personRecord(services.db, params.userId, access.custom, new Date(), services.secret);
  if (!record) throw data("That person could not be found.", { status: 404 });
  await recordAccess(services, actor, "access.download", record.person.name, {
    what: kind === "pdf" ? "learning-record-pdf" : "learning-record",
    userId: params.userId,
  });
  if (kind === "pdf") {
    const bytes = await personRecordPdf(record, services.siteName);
    return new Response(bytes as unknown as BodyInit, {
      headers: headers("application/pdf", `learning-record-${day}.pdf`),
    });
  }
  return new Response(JSON.stringify({ site: services.siteName, ...record }, null, 2), {
    headers: {
      ...headers("application/json; charset=utf-8", `learning-record-${day}.json`),
      ...(new URL(request.url).searchParams.has("download") ? {} : { "Content-Disposition": "inline" }),
    },
  });
}
