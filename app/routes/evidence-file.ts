import { attachment } from "~/server/download-name";
import { evidenceFileFor } from "~/server/evidence.server";
import { refusedAsNotFound } from "~/server/security-alerts.server";
import { servicesContext } from "~/server/services";
import { requireUser } from "~/server/session.server";
import type { Route } from "./+types/evidence-file";

/**
 * A file a learner added to their evidence (decision 0077): for that learner and the people who mark evidence only.
 * Anyone else is answered as if it did not exist, and the refusal recorded (ASVS 7.2.2). A picture is shown in the
 * page; anything else always downloads, and nothing in it runs.
 */
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  const file = await evidenceFileFor(
    services.db,
    { id: user.id, role: user.role },
    params.fileId,
    services.siteName,
  );
  if (!file) return refusedAsNotFound(services, request, "an evidence file, not theirs");
  const stored = await services.storage.get(file.key);
  if (!stored) return new Response("Not found", { status: 404 });
  const picture = file.contentType.startsWith("image/");
  return new Response(stored.body, {
    headers: {
      "Content-Type": file.contentType,
      "Content-Length": String(stored.size),
      "Content-Disposition": picture ? "inline" : attachment(file.name, file.contentType),
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cache-Control": "private, no-store",
    },
  });
}
