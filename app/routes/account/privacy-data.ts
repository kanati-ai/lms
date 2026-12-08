import { auditEvents } from "~/db/schema";
import { exportEverything } from "~/server/person.server";
import { servicesContext } from "~/server/services";
import { requireUser } from "~/server/session.server";
import type { Route } from "./+types/privacy-data";

/** Everything the site holds about the signed-in person, for them to keep. Their own data only. */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const me = await requireUser(services, request);
  const all = await exportEverything(services.db, me.id, services.secret);
  // Administrators' notes about the person are part of what is held, so they are included.
  await services.db.insert(auditEvents).values({
    actorId: me.id,
    actorKind: "person",
    action: "person.export-self",
    target: me.name,
    details: { userId: me.id },
  });
  return new Response(JSON.stringify(all, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="my-data-${new Date().toISOString().slice(0, 10)}.json"`,
      "Cache-Control": "private, no-store",
    },
  });
}
