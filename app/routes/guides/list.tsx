import { useState } from "react";
import { Link, Outlet, useSearchParams } from "react-router";
import { GuideText } from "~/components/guide-text";
import { KIcon } from "~/components/kanati";
import { AREAS, guideSearchText, KINDS, READER_LABELS } from "~/config/guides";
import { lengthWords, videosFor } from "~/config/help-videos";
import { loadSettings } from "~/config/store.server";
import type { FrameHandle } from "~/lib/frame";
import { guidesFor } from "~/server/guides.server";
import { servicesContext } from "~/server/services";
import { requireUser } from "~/server/session.server";
import type { Route } from "./+types/list";

const SUB = "Step-by-step help, checked against the site as it is now";

type Loaded = Awaited<ReturnType<typeof loader>>;

// The list names itself in the top bar. A guide opened as a page of its own (every kind but a quick answer, which
// opens over the list) keeps its own title as its heading, and the bar names the kind of page and the guide's area.
export const handle: FrameHandle<Loaded | undefined> = {
  title: "Guides",
  frame: {
    title: (d) => (d?.page ? "label" : "heading"),
    sub: (d) => (d?.page ? AREAS[d.page.area] : SUB),
    trail: (d) => (d?.page ? { name: d.page.title } : undefined),
  },
};

export function meta() {
  return [{ title: "Guides" }];
}

/**
 * The guides for what the person can do, by reader and area (docs/features/training-and-guides.md, section 4). At
 * a guide's own address the guide is drawn by app/routes/guides/guide.tsx: a quick answer in a pop-up over this list,
 * any other guide as a page of its own, in place of the list.
 */
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  const all = await guidesFor(services, user);
  const open = params.guideId ? all.find((g) => g.id === params.guideId) : undefined;
  if (open && open.kind !== "answer")
    return { guides: [], videos: null, page: { title: open.title, area: open.area } };
  // The Videos tab: the video of each guide this person may see, or none at all while videos are off (rule L17).
  const videosOn = (await loadSettings(services.db, services.siteName)).help.videosOn;
  const videos = videosFor(all, videosOn)?.map(({ guide, video }) => ({
    id: guide.id,
    reader: guide.reader,
    area: guide.area,
    title: video.title.replace(/ \| Kanati LMS$/, ""),
    seconds: video.seconds,
  }));
  return {
    videos: videos ?? null,
    guides: all.map((g) => ({
      id: g.id,
      title: g.title,
      reader: g.reader,
      area: g.area,
      kind: g.kind,
      summary: g.summary,
      text: guideSearchText(g),
    })),
    page: null,
  };
}

export default function Guides({ loaderData: { guides, videos, page } }: Route.ComponentProps) {
  const [q, setQ] = useState("");
  const [params] = useSearchParams();
  // A guide that is a page of its own is shown in place of the list.
  if (page) return <Outlet />;
  const onVideos = videos !== null && params.get("show") === "videos";
  const words = q.trim().toLocaleLowerCase("en-GB");
  // Searches each guide's title, summary and everything inside it (docs/features/training-and-guides.md); the
  // Videos tab searches the videos' titles.
  const shown = words ? guides.filter((g) => g.text.includes(words)) : guides;
  const shownVideos = (videos ?? []).filter(
    (v) => !words || v.title.toLocaleLowerCase("en-GB").includes(words),
  );
  const readers = [...new Set((onVideos ? shownVideos : shown).map((g) => g.reader))];
  const what = onVideos ? "video" : "guide";
  return (
    <div className="k-page k-lp k-lstack">
      <div className="k-phead">
        <h1>Guides</h1>
        <p className="k-lead">{SUB}</p>
      </div>
      <div className="k-tools">
        {videos !== null && (
          <nav aria-label="Guides or videos" className="k-seg k-seg-lg">
            <Link to="?" preventScrollReset aria-current={onVideos ? undefined : "page"}>
              Guides
            </Link>
            <Link to="?show=videos" preventScrollReset aria-current={onVideos ? "page" : undefined}>
              Videos ({videos.length})
            </Link>
          </nav>
        )}
        <label className="k-search">
          <KIcon name="search" size={16} />
          <span className="sr-only">Find a {what}</span>
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={`Find a ${what}`}
          />
        </label>
      </div>
      {(onVideos ? shownVideos : shown).length === 0 && (
        <p role="status" className="k-note">
          {q ? `No ${what} matches “${q}”.` : "No videos yet."}
        </p>
      )}
      {onVideos &&
        readers.map((reader) => (
          <section key={reader} aria-labelledby={`vreader-${reader}`} className="k-lsect">
            <div className="k-lsech">
              <h2 id={`vreader-${reader}`}>For {READER_LABELS[reader].toLowerCase()}</h2>
            </div>
            <div className="k-stack">
              {[...new Set(shownVideos.filter((v) => v.reader === reader).map((v) => v.area))].map((area) => (
                <div key={area} className="k-pane">
                  <div className="k-sech">
                    <h3>{AREAS[area]}</h3>
                  </div>
                  <ul className="k-list">
                    {shownVideos
                      .filter((v) => v.reader === reader && v.area === area)
                      .map((v) => (
                        <li key={v.id} className="k-li k-hov">
                          <span className="k-gvideo-icon" aria-hidden="true">
                            <KIcon name="video" size={20} />
                          </span>
                          <div className="k-lt">
                            <Link
                              to={`/guides/${v.id}`}
                              className="k-n1 text-(--ink) after:absolute after:inset-0"
                            >
                              {v.title}
                            </Link>
                            <p className="k-n2">{lengthWords(v.seconds)}, with captions</p>
                          </div>
                          <span className="k-chev">
                            <KIcon name="chev" size={16} />
                          </span>
                        </li>
                      ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        ))}
      {!onVideos &&
        readers.map((reader) => (
          <section key={reader} aria-labelledby={`reader-${reader}`} className="k-lsect">
            <div className="k-lsech">
              <h2 id={`reader-${reader}`}>For {READER_LABELS[reader].toLowerCase()}</h2>
            </div>
            <div className="k-stack">
              {[...new Set(shown.filter((g) => g.reader === reader).map((g) => g.area))].map((area) => (
                <div key={area} className="k-pane">
                  <div className="k-sech">
                    <h3>{AREAS[area]}</h3>
                  </div>
                  <ul className="k-list">
                    {shown
                      .filter((g) => g.reader === reader && g.area === area)
                      .map((g) => (
                        <li key={g.id} className="k-li k-hov">
                          <div className="k-lt">
                            {/* A quick answer opens over the list, which stays where it was scrolled to. */}
                            <Link
                              to={`/guides/${g.id}`}
                              preventScrollReset={g.kind === "answer"}
                              className="k-n1 text-(--ink) after:absolute after:inset-0"
                            >
                              <GuideText text={g.title} />
                            </Link>
                            <p className="k-n2">
                              <GuideText text={g.summary} />
                            </p>
                          </div>
                          <span className="k-tag">{KINDS[g.kind]}</span>
                          <span className="k-chev">
                            <KIcon name="chev" size={16} />
                          </span>
                        </li>
                      ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        ))}
      <Outlet />
    </div>
  );
}
