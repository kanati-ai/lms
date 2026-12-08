import { data } from "react-router";
import { loadSettings } from "~/config/store.server";
import { requireStaff } from "~/server/admin.server";
import { sendingStatus } from "~/server/email-pace.server";
import { batchProgress, processEmailQueue, sentToday } from "~/server/email-queue.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/email-progress";

// How far a batch of welcome emails has got. Each check also sends the next few, so sending moves
// along while an administrator watches, as well as on the host's schedule. While some still wait, it says why
// sending is paused, if it is, and roughly when they will all have gone (decision 0063).
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  await requireStaff(services, request, ["people.manage", "groups.manage"]);
  await processEmailQueue(services, 10);
  const progress = await batchProgress(services.db, params.batchId);
  if (!progress) throw data("Not found.", { status: 404 });
  const status =
    progress.queued > 0
      ? await sendingStatus(services.db, {
          perDay: (await loadSettings(services.db, services.siteName)).emailLimit.perDay,
          sentToday: await sentToday(services.db),
        })
      : null;
  return Response.json(
    { ...progress, pause: status?.pause ?? "", finish: status?.finish ?? "" },
    { headers: { "Cache-Control": "no-store" } },
  );
}
