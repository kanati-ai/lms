import type { FrameHandle } from "~/lib/frame";
import { courseStep } from "~/lib/trail";
import "~/builder.css";
import { data, Link, useRevalidator } from "react-router";
import { DraftCard } from "~/components/builder/claude-panel";
import { clockOrDay, useClaude } from "~/components/builder/use-claude";
import { stageLabel } from "~/config/course-stages";
import { requireStaff } from "~/server/admin.server";
import { builderClaude, listDrafts } from "~/server/course-claude.server";
import { getCourse } from "~/server/courses.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/course-drafts";

export const handle: FrameHandle<{ course: { id: string; title: string } } | undefined> = {
  title: "Drafts from Claude",
  guides: ["AUT-AIS-HT-02"],
  frame: { trail: (l) => (l ? { path: [courseStep(l.course)] } : undefined) },
};

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `Drafts from Claude | ${loaderData?.course.title ?? "Course"} | Administration` }];
}

/**
 * Every draft Claude has sent for one course (docs/features/course-builder.md, "With Claude"): those waiting, with
 * Keep and Discard, and those already decided. Unlike the builder itself this page works at any screen size.
 */
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { user } = await requireStaff(services, request, "courses.manage");
  const course = await getCourse(services.db, params.courseId);
  if (!course) throw data("That course could not be found.", { status: 404 });
  const [claude, all] = await Promise.all([
    builderClaude(services.db, services.siteName, user, course.id, services.baseURL),
    listDrafts(services.db, user, course.id, { status: "all" }),
  ]);
  return {
    course: { id: course.id, title: course.title, editable: course.isTemplate || course.state === "draft" },
    claude,
    decided: all
      .filter((d) => d.status !== "waiting")
      .slice(-30)
      .reverse()
      .map((d) => ({ id: d.id, title: d.title, status: d.status, stage: d.stage, decidedAt: d.decidedAt })),
  };
}

export default function CourseDrafts({ loaderData }: Route.ComponentProps) {
  const { course, decided } = loaderData;
  const revalidator = useRevalidator();
  const claude = useClaude(course.id, loaderData.claude, {
    live: true,
    afterKeep: () => void revalidator.revalidate(),
  });
  const waiting = claude.state?.drafts ?? [];
  return (
    <div className="k-page b-draftspage">
      <p className="b-hint">
        <Link className="b-lnk" to={`/admin/courses/${course.id}`}>
          {course.title || "Untitled course"}
        </Link>
      </p>
      <h1 className="b-dh1">Drafts from Claude</h1>
      <p className="b-p">
        What Claude has sent for this course. Nothing changes in the course until you keep a draft, and every
        kept draft can be undone in Change history.
      </p>
      {claude.message && (
        <p
          role={claude.message.error ? "alert" : "status"}
          className={claude.message.error ? "b-msg-bad" : "b-msg-ok"}
        >
          {claude.message.text}
        </p>
      )}
      <section className="b-grp b-sec" aria-labelledby="drafts-waiting-h">
        <h2 className="b-h" id="drafts-waiting-h">
          Waiting for you ({waiting.length})
        </h2>
        {waiting.length === 0 ? (
          <p className="b-note" style={{ marginTop: 8 }}>
            Nothing is waiting. Drafts appear here as Claude sends them.
          </p>
        ) : (
          <div className="b-thread" style={{ marginTop: 12 }}>
            {waiting.map((d) => (
              <DraftCard key={d.id} draft={d} claude={claude} editable={course.editable} />
            ))}
          </div>
        )}
      </section>
      {decided.length > 0 && (
        <section className="b-grp b-sec" aria-labelledby="drafts-decided-h">
          <h2 className="b-h" id="drafts-decided-h">
            Already decided
          </h2>
          <ul className="b-decided">
            {decided.map((d) => (
              <li key={d.id} className="b-set">
                <div className="b-t">
                  <b>{d.title}</b>
                  <span className="b-d">
                    {d.stage === "build"
                      ? "Build with Claude"
                      : d.stage === "sources"
                        ? "Sources"
                        : stageLabel(d.stage)}
                    {d.decidedAt ? ` · ${clockOrDay(d.decidedAt)}` : ""}
                  </span>
                </div>
                <span className={`b-tag${d.status === "kept" ? " ok" : ""}`}>
                  {d.status === "kept" ? "Kept" : "Discarded"}
                </span>
              </li>
            ))}
          </ul>
          <p className="b-hint" style={{ marginTop: 10 }}>
            Undo of a kept draft is in{" "}
            <Link className="b-lnk" to="/admin/history">
              Change history
            </Link>
            , where it is marked as prepared by Claude.
          </p>
        </section>
      )}
    </div>
  );
}
