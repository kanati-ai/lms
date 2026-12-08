import { releaseMark } from "~/server/app-version";
import { checkClock } from "~/server/clock.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/health";

/**
 * Reports whether the site and its database are working. Used by hosts and monitoring. It never shows the version
 * (ASVS 14.3.3): administrators see that on the site. When a release has set its key, it adds the release's mark,
 * from which only that release's checks can tell the version (app/server/app-version.ts, releaseMark). It also
 * says whether the database's clock agrees with the server's (ASVS 7.3.4): a clock that has drifted makes sign-in
 * links, sessions and exam time limits expire at the wrong time, so it counts as not working.
 */
export async function loader({ context }: Route.LoaderArgs) {
  const { db, appVersion, releaseCheckKey, installedWith } = context.get(servicesContext);
  let database: "ok" | "unavailable" = "ok";
  let clock: "ok" | "off" | "unknown" = "unknown";
  try {
    clock = (await checkClock(db)).ok ? "ok" : "off";
  } catch {
    database = "unavailable";
  }
  const ok = database === "ok" && clock === "ok";
  return Response.json(
    {
      status: ok ? "ok" : "degraded",
      database,
      clock,
      ...(releaseCheckKey ? { release: await releaseMark(releaseCheckKey, appVersion) } : {}),
      // Until the hosted installer sets its own release key, the sites it built still show the version it reads
      // before and after an update (docs/features/updates.md). Every other site shows none.
      ...(installedWith === "hosted" && !releaseCheckKey ? { version: appVersion } : {}),
    },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
