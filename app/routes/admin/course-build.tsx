import { useState } from "react";
import { data, Link, useRevalidator } from "react-router";
import { ConnectionNote, DraftCard } from "~/components/builder/claude-panel";
import { BuilderFrame, builderUrl, stateWords, useBuilderWay, Work } from "~/components/builder/frame";
import { BIcon } from "~/components/builder/icons";
import { clockOrDay, useClaude } from "~/components/builder/use-claude";
import { demoLock, useVisitorDemo } from "~/components/visitor-demo";
import { CLAUDE_STAGES } from "~/config/course-claude";
import type { FrameHandle } from "~/lib/frame";
import { requireStaff } from "~/server/admin.server";
import { builderFrame } from "~/server/course-builder.server";
import { listDrafts } from "~/server/course-claude.server";
import { getCourse } from "~/server/courses.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/course-build";

type Loaded = Awaited<ReturnType<typeof loader>>;

export const handle: FrameHandle<Loaded> = {
  title: "Course builder",
  guides: ["ADM-CRS-EX-02"],
  // Part of the builder's own workspace: it fills the window and draws its own top bar.
  frame: { focus: true },
};

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `Build with Claude | ${loaderData?.course.title ?? "Course"} | Administration` }];
}

/**
 * Build with Claude (docs/features/course-builder.md, "Build with Claude"): the steps for having Claude draft a
 * whole course in the person's own Claude app, and a list of what has arrived. It shows only what has arrived.
 */
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { user } = await requireStaff(services, request, "courses.manage");
  const course = await getCourse(services.db, params.courseId);
  if (!course) throw data("That course could not be found.", { status: 404 });
  const [frame, all] = await Promise.all([
    builderFrame(services, user, course, request),
    listDrafts(services.db, user, course.id, { status: "all" }),
  ]);
  return {
    ...frame,
    me: user.name || user.email,
    arrived: all
      .filter((d) => d.status !== "discarded")
      .map((d) => ({ id: d.id, stage: d.stage, title: d.title, status: d.status, createdAt: d.createdAt })),
  };
}

const STAGE_OF = {
  brief: "brief",
  outline: "outline",
  content: "content",
  test: "test",
  look: "look",
} as const;

export default function CourseBuild({ loaderData }: Route.ComponentProps) {
  const { course, arrived } = loaderData;
  const [way, setWay] = useBuilderWay(course.id, loaderData.way);
  const visitors = useVisitorDemo();
  const revalidator = useRevalidator();
  // A draft kept here changes what has arrived, so the list is read again.
  const claude = useClaude(course.id, loaderData.claude, {
    live: true,
    afterKeep: () => void revalidator.revalidate(),
  });
  const editable = course.isTemplate || course.state === "draft";
  const [copied, setCopied] = useState<"" | "copied" | "by-hand">("");
  const state = claude.state;
  const connected = state?.connection.state === "connected";
  const request = state?.buildRequest ?? "";
  const building = state?.jobs.find((j) => j.stage === "build");
  // What has arrived: drafts still waiting (fresh from the server each time) and those already kept.
  const waiting = state?.drafts ?? [];
  const kept = arrived.filter((d) => d.status === "kept");
  const stages = CLAUDE_STAGES.filter((s) => s.stage !== "sources");
  const got = stages.filter((s) => [...waiting, ...kept].some((d) => d.stage === s.stage)).length;
  const copy = async () => {
    const reply = await claude.handOver(true);
    if (!reply.ok) return;
    try {
      await navigator.clipboard.writeText(request);
      setCopied("copied");
    } catch {
      setCopied("by-hand");
    }
  };
  return (
    <BuilderFrame
      course={course}
      current="build"
      state={`${stateWords(course)} · Build with Claude`}
      sides={{ left: false, right: true }}
      guides={handle.guides}
      statuses={loaderData.statuses}
      way={way}
      onWay={setWay}
      draftsWaiting={waiting.length}
      next={{ label: "Open Design", to: builderUrl(course.id, "design") }}
    >
      <Work
        panel={
          <aside className="b-panel" aria-label="Arrived from Claude" data-arrived="">
            <div className="b-ph">
              <span className="b-mark">
                <BIcon name="spark" size={16} />
              </span>
              <b>Arrived from Claude</b>
              <span className="b-sub">
                {got} of {stages.length} stages
              </span>
            </div>
            {stages.map((s) => {
              const here = [...waiting, ...kept].filter((d) => d.stage === s.stage);
              const last = here
                .map((d) => d.createdAt)
                .sort()
                .at(-1);
              const stillWaiting = waiting.filter((d) => d.stage === s.stage).length;
              return (
                <div key={s.stage} className="b-build" data-arrived-stage={s.stage}>
                  <BIcon name={here.length ? "tick" : "clock"} />
                  <div className="b-t">
                    <b>{s.label}</b>
                    <span>
                      {here.length === 0
                        ? "Nothing yet"
                        : `${here.length} ${here.length === 1 ? "draft has" : "drafts have"} arrived${
                            last ? `, the latest at ${clockOrDay(last)}` : ""
                          }${stillWaiting ? ` · ${stillWaiting} waiting for you` : ""}`}
                    </span>
                  </div>
                  {here.length > 0 && (
                    <Link
                      className="k-pill"
                      to={builderUrl(course.id, STAGE_OF[s.stage as keyof typeof STAGE_OF])}
                    >
                      Open<span className="sr-only"> {s.label}</span>
                    </Link>
                  )}
                </div>
              );
            })}
            {/* The drafts waiting, with Keep and Discard, here beside the steps rather than on a page of their own;
                the drafts page keeps its address for small screens and for the drafts already decided. */}
            <div className="b-pb" data-build-waiting="">
              <h2 className="b-pt">Waiting for you ({waiting.length})</h2>
              {/* What Keep or Discard did; a refusal shows with the steps, where every refusal here does. */}
              {claude.message && !claude.message.error && (
                <p role="status" className="b-msg-ok">
                  {claude.message.text}
                </p>
              )}
              {waiting.length === 0 ? (
                <p className="b-note">Nothing is waiting. Drafts appear here as Claude sends them.</p>
              ) : (
                <div className="b-thread">
                  {waiting.map((d) => (
                    <DraftCard key={d.id} draft={d} claude={claude} editable={editable} />
                  ))}
                </div>
              )}
            </div>
            <div className="b-pb">
              <p className="b-note">
                This list shows what Claude has sent. To see what it is doing now, look in your Claude app.
              </p>
              <p className="b-note" style={{ marginTop: 8 }}>
                <b>Review and Publish stay with you.</b> Claude drafts the first five stages and stops. It
                never publishes a course.
              </p>
              <div className="b-send">
                <Link className="k-btn k-btn-alt" to={`/admin/courses/${course.id}/drafts`}>
                  See every draft
                </Link>
              </div>
            </div>
          </aside>
        }
      >
        <section className="b-grp b-sec" aria-labelledby="build-h">
          <h2 className="b-h" id="build-h" style={{ fontSize: "1.375rem" }}>
            Build this course in Claude
          </h2>
          <p className="b-p">
            Claude does the drafting in your Claude app. Each stage it finishes arrives here, ready for you to
            open, change and keep.
          </p>
          <div className="b-how">
            <span className="b-n">{connected ? <BIcon name="tick" size={16} /> : 1}</span>
            <div className="b-t">
              <b>{connected ? "Claude is connected" : "Connect your Claude app"}</b>
              {connected ? (
                <span className="b-d" data-claude-connection="connected">
                  Signed in as {loaderData.me}. Manage this in{" "}
                  <Link className="b-lnk" to="/admin/claude">
                    Settings, Integrations, Connect Claude
                  </Link>
                  .
                </span>
              ) : (
                <div className="b-d">
                  <ConnectionNote claude={claude} />
                </div>
              )}
            </div>
          </div>
          <div className="b-how">
            <span className="b-n">2</span>
            <div className="b-t">
              <b>Put your material in Sources</b>
              <span className="b-d">
                Policies, slides and notes go in this course's Sources. Claude reads them from there, and they
                stay with the course for you and your reviewers. There{" "}
                {loaderData.sourceCount === 1 ? "is" : "are"} {loaderData.sourceCount} there now.
              </span>
              <div className="b-send">
                <Link className="k-btn k-btn-alt" to={`/admin/courses/${course.id}/sources`}>
                  Open Sources
                </Link>
              </div>
            </div>
          </div>
          <div className="b-how">
            <span className="b-n">{copied || building ? <BIcon name="tick" size={16} /> : 3}</span>
            <div className="b-t">
              <b>Start it off in Claude</b>
              <div className="b-req">
                <span>What Claude will be asked</span>
                <p id="build-request">{request}</p>
              </div>
              <div className="b-send">
                <button
                  type="button"
                  className="k-btn k-btn-alt"
                  id="build-copy"
                  {...demoLock(visitors, "/admin/claude")}
                  disabled={claude.busy !== ""}
                  onClick={() => void copy()}
                >
                  <BIcon name="copy" size={16} />
                  {copied === "copied" ? "Copied" : "Copy request"}
                </button>
              </div>
              <span className="b-d" role="status" data-build-state="">
                {copied === "copied"
                  ? "Copied. Now paste it into a new conversation in Claude and send it."
                  : copied === "by-hand"
                    ? "Your browser would not copy it: select the request under What Claude will be asked and copy it yourself."
                    : building?.handedOverAt
                      ? `Handed over at ${clockOrDay(building.handedOverAt)}. Paste the request into a new conversation in Claude if you have not yet.`
                      : "Then paste it into a new conversation in Claude. Claude asks what it needs to know before it starts."}
              </span>
              {claude.message?.error && (
                <p role="alert" className="b-msg-bad" style={{ marginTop: 8 }}>
                  {claude.message.text}
                </p>
              )}
            </div>
          </div>
          <div className="b-how">
            <span className="b-n">4</span>
            <div className="b-t">
              <b>Check each stage as it arrives</b>
              <span className="b-d">
                Stages fill in under Arrived from Claude as Claude sends them. Open any of them as soon as it
                is there, and keep or discard each draft. You can carry on manually, or go back to Claude, at
                any point.
              </span>
            </div>
          </div>
        </section>
        <section className="b-grp b-flush" aria-labelledby="build-example-h">
          <div className="b-ctop">
            <div className="b-t">
              <h2 id="build-example-h">What it looks like in Claude</h2>
              <span>An example of the conversation in your Claude app, not this course</span>
            </div>
          </div>
          <div className="b-talk">
            <p className="b-msg vi">
              I have found the course and its two source documents. What should people be able to do
              afterwards, and who is it for?
            </p>
            <p className="b-msg me">
              Supervisors need to run a safe manual handling briefing. Our policy and last year's slides are
              in the course's Sources.
            </p>
            <p className="b-msg vi">
              I have read both. Is it for supervisors only, or their teams too? About how long should it take?
              Should it end in a test with a certificate?
            </p>
            <p className="b-msg me">Supervisors only. 30 minutes. Yes, with a certificate.</p>
            <p className="b-msg vi">
              The brief and the outline are in your course builder now. I will send each page as it is done.
              Nothing is published until you say so.
            </p>
          </div>
        </section>
      </Work>
    </BuilderFrame>
  );
}
