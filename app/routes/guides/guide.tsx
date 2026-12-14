import { data } from "react-router";
import { GuideText } from "~/components/guide-text";
import { GuideVideo } from "~/components/guide-video";
import { RoutePopup, RoutePopupClose } from "~/components/route-popup";
import { KINDS, READER_LABELS, shotPath } from "~/config/guides";
import { videoFor } from "~/config/help-videos";
import { loadSettings } from "~/config/store.server";
import { guidesFor } from "~/server/guides.server";
import { servicesContext } from "~/server/services";
import { requireUser } from "~/server/session.server";
import pkg from "../../../package.json";
import type { Route } from "./+types/guide";

// It sits inside the guides list (app/routes.ts), whose handle names the top bar for both: the list's own for a
// quick answer over it, and the guide's area and title for a guide shown as a page of its own.

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: loaderData?.g.title ?? "Guide" }];
}

/**
 * One guide (docs/features/training-and-guides.md, section 4): a quick answer in the shared pop-up over the guides
 * list, so its address shows the list with it open; any other guide as a page with its steps and pictures, and the
 * version it was checked against. The Help panel reads this loader for a guide it shows.
 */
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  const g = (await guidesFor(services, user)).find((x) => x.id === params.guideId);
  if (!g) throw data("That guide could not be found.", { status: 404 });
  // Its video, if the release lists one and the organisation has Kanati's videos on (rules L16, K23).
  const video = videoFor(g.id, (await loadSettings(services.db, services.siteName)).help.videosOn);
  return { g, version: pkg.version, video };
}

export default function GuidePage({ loaderData: { g, version, video } }: Route.ComponentProps) {
  if (g.kind === "answer")
    return (
      <RoutePopup title={<GuideText text={g.title} />} back="/guides">
        <div className="space-y-3" data-quick-answer={g.id}>
          <p className="k-prose">
            <GuideText text={g.summary} />
          </p>
          {g.paragraphs.map((p) => (
            <p key={p} className="k-prose">
              <GuideText text={p} />
            </p>
          ))}
        </div>
        <div className="k-dlg-f">
          <RoutePopupClose primary>Close</RoutePopupClose>
        </div>
      </RoutePopup>
    );
  return (
    <div className="k-page k-lp k-lguide">
      <div className="k-hello">
        <h1>
          <GuideText text={g.title} />
        </h1>
        <p className="k-lead">
          {KINDS[g.kind]} for {READER_LABELS[g.reader].toLowerCase()} · Checked against version {version}
        </p>
      </div>
      {video && <GuideVideo video={video} />}
      <div className="k-dtile k-gstep mb-3">
        <p className="k-gsum">
          <GuideText text={g.summary} />
        </p>
        {g.paragraphs.map((p) => (
          <p key={p} className="k-prose">
            <GuideText text={p} />
          </p>
        ))}
      </div>
      {g.steps.length > 0 && (
        <ol className="k-stack">
          {g.steps.map((s, i) => (
            <li key={s.say} className="k-dtile k-gstep">
              <p className="k-gstep-say">
                <span className="k-pn" aria-hidden="true">
                  {i + 1}
                </span>
                <span className="min-w-0">
                  <span className="sr-only">Step {i + 1}. </span>
                  <GuideText text={s.say} />
                </span>
              </p>
              {s.shot && (
                <img src={shotPath(g.id, i + 1)} alt={s.shot} width={1280} height={800} loading="lazy" />
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
