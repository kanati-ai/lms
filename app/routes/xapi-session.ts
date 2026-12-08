import { eq } from "drizzle-orm";
import { xapiSessions } from "~/db/schema";
import { refusedAsNotFound } from "~/server/security-alerts.server";
import { servicesContext } from "~/server/services";
import { requireUser } from "~/server/session.server";
import { UUID } from "~/server/xapi/statements";
import type { Route } from "./+types/xapi-session";

/**
 * What a cmi5 or xAPI launch has reported so far, for the page that launched it (the course home, the preview and
 * test runs): read by the person who launched it only.
 */
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  if (!UUID.test(params.sessionId)) return Response.json({ ok: false }, { status: 404 });
  const [s] = await services.db
    .select()
    .from(xapiSessions)
    .where(eq(xapiSessions.id, params.sessionId))
    .limit(1);
  // Another person's session, or none: answered as not found, and recorded as a refused access (ASVS 7.2.2).
  if (!s || s.userId !== user.id) {
    await refusedAsNotFound(
      services,
      request,
      s ? "another person's course session" : "a course session not found",
    );
    return Response.json({ ok: false }, { status: 404 });
  }
  return Response.json(
    {
      ok: true,
      data: s.data,
      statements: s.statements,
      initialized: Boolean(s.initializedAt),
      terminated: Boolean(s.terminatedAt),
      abandoned: Boolean(s.abandonedAt),
      satisfied: Boolean(s.satisfiedAt),
      refused: s.refused,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
