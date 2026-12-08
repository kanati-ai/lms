import { clientLogShape } from "~/config/request-shapes";
import { logWarning } from "~/server/log";
import { clientAddress, withinLimit } from "~/server/rate-limit.server";
import { textWithin } from "~/server/request-body";
import { servicesContext } from "~/server/services";
import { noteBrowserError } from "~/server/statistics-samples.server";
import type { Route } from "./+types/api.client-log";

/** A browser error report is a few lines; anything larger is not one, and is not read (security review M7). */
const MAX_REPORT_BYTES = 16_000;

/** Receives browser error reports and writes them to the server log. Limited and size-capped. */
export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  // Counted before anything is read, so a flood costs one database update each.
  if (!(await withinLimit(services.db, `client-log:${clientAddress(request)}`, 30, 60 * 60)))
    return new Response(null, { status: 204 });
  const text = await textWithin(request, MAX_REPORT_BYTES);
  if (text === undefined) return new Response(null, { status: 204 });
  try {
    // Only a report of the right shape is written to the log (app/config/request-shapes.ts).
    const parsed = clientLogShape.safeParse(JSON.parse(text));
    if (!parsed.success) return new Response(null, { status: 204 });
    const report = { ...parsed.data, message: parsed.data.message.slice(0, 4000) };
    logWarning("browser.error", { report });
    // Counted for Share more (decision 32); its words stay in the server log only.
    noteBrowserError();
  } catch {
    // Ignore anything that is not a report.
  }
  return new Response(null, { status: 204 });
}
