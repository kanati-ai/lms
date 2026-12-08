import { data, Form, Link } from "react-router";
import { CourseIcon } from "~/components/course-art";
import { HelpHint } from "~/components/help-hint";
import { KIcon } from "~/components/kanati";
import { ExampleNotice } from "~/components/learning";
import { Term } from "~/components/term";
import type { CourseIconData } from "~/config/course-icon";
import {
  cpdText,
  earnedLine,
  examText,
  fullDay,
  type RecordSummary,
  recordLine,
  recordSummary,
} from "~/config/learner-pages";
import { loadSettings } from "~/config/store.server";
import { exampleCertificates } from "~/lib/examples";
import type { FrameHandle } from "~/lib/frame";
import { builtAddons } from "~/server/addons/built.server";
import { addonRecordActions, runRecordAction } from "~/server/addons/run.server";
import { anyPublishedCourse, myRecord } from "~/server/learning.server";
import { servicesContext } from "~/server/services";
import { requireUser } from "~/server/session.server";
import type { Route } from "./+types/record";

/** The summary line: from the record itself, or the example's until the site has a published course. */
const exampleSummary = () =>
  recordSummary(exampleCertificates.map((c) => ({ completed: true, cpdHours: c.cpdHours, certificate: c })));

export const handle: FrameHandle<{ real: boolean; summary?: RecordSummary } | undefined> = {
  title: "Record",
  frame: {
    title: "heading",
    sub: (d) =>
      d ? (
        <span data-record-summary="">
          <Term text={recordLine(d.real && d.summary ? d.summary : exampleSummary())} />
        </span>
      ) : null,
  },
};

export function meta(_: Route.MetaArgs) {
  return [{ title: "Record" }];
}

/**
 * Record (docs/features/learner-design.md, sections 5 and 9): what was completed and what was earned, each
 * certificate beside its course, newest first, as dense rows; then every other course the person has been on, and
 * the whole record to keep.
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  const now = new Date().toISOString();
  if (!(await anyPublishedCourse(services.db))) return { real: false as const, now };
  // Buttons that add-ons put on each finished course (docs/features/add-ons.md, the `record.action` place).
  const actions = builtAddons().length
    ? addonRecordActions(await loadSettings(services.db, services.siteName))
    : [];
  return { real: true as const, now, actions, ...(await myRecord(services.db, user.id)) };
}

/** An add-on's button on a finished course: run through the add-on's own code, for the learner's own course only. */
export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  const form = await request.formData();
  const courseId = String(form.get("courseId") ?? "");
  const addon = String(form.get("addon") ?? "");
  const key = String(form.get("key") ?? "") || undefined;
  const refuse = (message: string, status: number) =>
    data({ said: { ok: false, message, courseId, addon } as Said }, { status });
  if (form.get("intent") !== "addon") return refuse("That could not be done.", 400);
  const finished = (await myRecord(services.db, user.id)).completed.some((r) => r.courseId === courseId);
  if (!finished) return refuse("That is for courses you have finished.", 403);
  const result = await runRecordAction(
    services.db,
    await loadSettings(services.db, services.siteName),
    addon,
    {
      viewer: { id: user.id },
      courseId,
    },
    key,
  );
  return data({ said: { ...result, courseId, addon } as Said }, { status: result.ok ? 200 : 400 });
}

/** What an add-on's button said, and which course and add-on it was for. */
type Said = {
  ok: boolean;
  message: string;
  link?: { label: string; href: string };
  courseId: string;
  addon: string;
};

const statusText: Record<string, string> = {
  active: "In progress",
  completed: "Completed",
  left: "Left",
  removed: "Removed by an administrator",
};

/** One completed course: its icon, when it was completed, what it earned and its certificate. */
function CompletedRow({
  courseId,
  icon,
  title,
  completed,
  earned,
  exam,
  certificate,
  actions = [],
}: {
  courseId: string;
  icon: CourseIconData | null;
  title: string;
  completed: string;
  earned: string;
  exam?: string;
  certificate?: { id: string; number: string } | null;
  /** Buttons add-ons put on a finished course. */
  actions?: { id: string; label: string; key?: string }[];
}) {
  return (
    <li className="k-rr" data-record-row="">
      <CourseIcon icon={icon} courseId={courseId} size={28} />
      <div className="k-rtx">
        <h3>{title}</h3>
        <p className="k-rdone">
          <span className="k-okt">
            <KIcon name="tick" size={16} className="mr-0.5 inline align-[-1px]" />
            Completed
          </span>{" "}
          {completed}
          {earned && (
            <>
              {" · "}
              <span data-earned="">{earned}</span>
            </>
          )}
        </p>
        {(exam || certificate) && (
          <p>
            {exam}
            {exam && certificate ? " · " : ""}
            {certificate && `Certificate number ${certificate.number}`}
          </p>
        )}
      </div>
      <div className="k-rbtns">
        {/* A finished course can be opened again, to look back through it. */}
        <Link
          to={`/learn/${courseId}/about`}
          className="k-btn k-btn-alt k-btn-sm"
          // One run of words for the name: a hidden ": title" was read with a gap before its colon.
          aria-label={`Open course: ${title}`}
        >
          Open course
        </Link>
        {certificate && (
          <a href={`/certificates/${certificate.id}`} className="k-btn k-btn-alt k-btn-sm">
            <KIcon name="download" size={16} />
            Certificate<span className="sr-only"> for {title} (PDF)</span>
          </a>
        )}
        {actions.map((a) => (
          <Form method="post" key={`${a.id}:${a.key ?? ""}`} data-addon-action={a.id}>
            <input type="hidden" name="intent" value="addon" />
            <input type="hidden" name="addon" value={a.id} />
            {a.key && <input type="hidden" name="key" value={a.key} />}
            <input type="hidden" name="courseId" value={courseId} />
            <button type="submit" className="k-btn k-btn-alt k-btn-sm">
              {a.label}
              <span className="sr-only">: {title}</span>
            </button>
          </Form>
        ))}
      </div>
    </li>
  );
}

/** The whole record to keep: as a PDF or a spreadsheet. */
function TakeItWithYou() {
  return (
    <section aria-labelledby="download-h" className="k-pane">
      <div className="k-sech">
        <h2 id="download-h">Take it with you</h2>
      </div>
      <ul className="k-list">
        {(
          [
            ["pdf", "Download PDF", "Your whole record, ready to print or send"],
            ["csv", "Download spreadsheet", "Every course, result and certificate, for CPD evidence"],
          ] as const
        ).map(([format, label, note]) => (
          <li key={format} className="k-li k-hov">
            <span className="k-lr-mark k-lr-sym" aria-hidden="true">
              <KIcon name="download" size={16} />
            </span>
            <span className="k-lt">
              {/* The whole row opens the download; the link's name is its label alone. */}
              <a
                href={`/record/file?format=${format}`}
                download
                className="font-semibold text-(--ink) after:absolute after:inset-0"
              >
                {label}
              </a>
              <small>
                <Term text={note} />
              </small>
            </span>
            <span className="k-chev">
              <KIcon name="chev" size={16} />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Phones have no top bar: the page's name and its summary are here instead. */
function PhoneHead({ summary }: { summary: RecordSummary }) {
  return (
    <div className="k-phead">
      <h1>Record</h1>
      <p data-record-summary="" className="k-lead">
        <Term text={recordLine(summary)} />
      </p>
    </div>
  );
}

export default function RecordPage({ loaderData, actionData }: Route.ComponentProps) {
  const now = new Date(loaderData.now);
  const said = actionData?.said;
  if (!loaderData.real) {
    // Shown until the site has its first published course, labelled as an example.
    return (
      <div className="k-page k-lp">
        <PhoneHead summary={exampleSummary()} />
        <div className="mb-3">
          <ExampleNotice />
        </div>
        <div className="k-lcols">
          <section aria-labelledby="completed-h" className="k-pane">
            <div className="k-sech k-wide-only">
              <h2 id="completed-h">Completed courses</h2>
            </div>
            <ul aria-label="Completed courses" className="k-list">
              {exampleCertificates.map((c) => (
                <CompletedRow
                  key={c.id}
                  courseId={c.id}
                  icon={null}
                  title={c.title}
                  completed={c.issued}
                  earned={[
                    c.cpdHours ? cpdText(c.cpdHours) : "",
                    c.expires === "No expiry" ? "does not expire" : `valid to ${c.expires}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")
                    .replace(/^./, (x) => x.toUpperCase())}
                />
              ))}
            </ul>
          </section>
        </div>
      </div>
    );
  }
  const { completed, summary } = loaderData;
  // Courses still to do are on Learning; one is listed here only when it has something to show for it.
  const others = loaderData.others.filter((r) => r.status !== "active" || r.lastExam || r.certificate);
  return (
    <div className="k-page k-lp">
      <PhoneHead summary={summary} />
      {said && (
        <p
          role={said.ok ? "status" : "alert"}
          className={`k-note mb-3 ${said.ok ? "k-note-ok" : "k-note-bad"}`}
          data-addon-said=""
        >
          {said.message}
          {said.link && (
            <>
              {" "}
              <a href={said.link.href} className="k-lnk">
                {said.link.label}
              </a>
            </>
          )}
        </p>
      )}
      <div className="k-lcols">
        <div className="k-stack">
          <section aria-labelledby="completed-h" className="k-pane">
            <div className="k-sech k-wide-only">
              <span className="flex items-center gap-1">
                <h2 id="completed-h">Completed courses</h2>
                <HelpHint id="record.completed" />
              </span>
            </div>
            {completed.length === 0 ? (
              <div className="k-pbody">
                <p className="font-semibold">
                  <Term text={"Nothing completed yet."} />
                </p>
                <p className="k-n2 mb-2 mt-1">
                  <Term
                    text={
                      "A course appears here when you complete it, with its certificate when it gives one. What you have left to do is on Learning."
                    }
                  />
                </p>
                <Link to="/learning" className="k-lnk">
                  Go to Learning
                </Link>
              </div>
            ) : (
              <ul aria-label="Completed courses" className="k-list">
                {completed.map((r) => (
                  <CompletedRow
                    key={r.courseId}
                    courseId={r.courseId}
                    icon={r.icon}
                    title={r.title}
                    completed={r.completedAt ? fullDay(r.completedAt) : ""}
                    earned={earnedLine(r.cpdHours, r.certificate, now)}
                    exam={r.lastExam ? `Latest exam: ${examText(r.lastExam)}` : undefined}
                    certificate={r.certificate}
                    actions={loaderData.actions}
                  />
                ))}
              </ul>
            )}
          </section>
          {others.length > 0 && (
            <section aria-labelledby="others-h" className="k-pane">
              <div className="k-sech">
                <span className="flex items-center gap-1">
                  <h2 id="others-h">
                    <Term text={"Other courses"} />
                  </h2>
                  <HelpHint id="record.others" />
                </span>
              </div>
              <p className="k-rnote">
                <Term
                  text={
                    "Courses you left or were taken off, and exam results on courses you have not finished."
                  }
                />
              </p>
              <ul aria-labelledby="others-h" className="k-list">
                {others.map((r) => (
                  <li key={r.courseId} className="k-li flex-wrap">
                    <div className="k-lt basis-56">
                      <p className="k-n1">
                        {r.status === "active" ? (
                          <Link to={`/learn/${r.courseId}`} className="text-(--acct) hover:underline">
                            {r.title}
                          </Link>
                        ) : (
                          r.title
                        )}
                      </p>
                      <p className="k-n2">
                        {[
                          statusText[r.status] ?? r.status,
                          r.lastExam ? `Latest exam: ${examText(r.lastExam)}` : "",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                    {r.certificate && (
                      <a href={`/certificates/${r.certificate.id}`} className="k-btn k-btn-alt k-btn-sm">
                        <KIcon name="download" size={16} />
                        Certificate<span className="sr-only"> for {r.title}</span> (PDF)
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
        <TakeItWithYou />
      </div>
    </div>
  );
}
