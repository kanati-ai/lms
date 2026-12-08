import { loadSettings } from "~/config/store.server";
import { addonBlockCheck } from "~/server/addons/run.server";
import "~/builder.css";
import { useRef, useState } from "react";
import { Form, Link, redirect, useNavigation, useSubmit } from "react-router";
import { ConnectClaudeNote } from "~/components/builder/claude-panel";
import { BIcon, type BIconName } from "~/components/builder/icons";
import { holdFiles } from "~/components/builder/pending";
import { addToClaudeLink } from "~/config/claude-link";
import { type CourseState, ITEM_KINDS, SHAPES, type ShapeKey } from "~/config/course-model";
import {
  STAGES,
  stageChecks,
  stageStatuses,
  TOP_STAGES,
  topStageLabel,
  topStageOf,
  topStatuses,
} from "~/config/course-stages";
import { whenWords } from "~/config/when";
import type { FrameHandle } from "~/lib/frame";
import { requireStaff } from "~/server/admin.server";
import { MCP_PATH } from "~/server/auth";
import { connectionStatus } from "~/server/course-claude.server";
import { createCourse, getCourse, listCourses } from "~/server/courses.server";
import { packageHolds } from "~/server/package-checks/packages.server";
import { questionChoices } from "~/server/questions.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/course-start";

export const handle: FrameHandle = {
  title: "New course",
  guides: ["ADM-CRS-HT-02", "ADM-CRS-HT-03", "ADM-CRS-EX-01", "ADM-CRS-EX-02"],
  frame: { title: "heading", sub: () => "Course builder" },
};

export function meta() {
  return [{ title: "New course | Courses | Administration" }];
}

/**
 * Starting a course (docs/features/course-builder.md, "Starting a course"): the drafts to carry on with first, as
 * carrying on is often what is wanted, then the ways in, each leading to the same three stages, then the stages.
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { user } = await requireStaff(services, request, "courses.manage");
  const [rows, templates, connection, banks] = await Promise.all([
    listCourses(services.db, { templates: false }),
    listCourses(services.db, { templates: true }),
    connectionStatus(services.db, services.siteName, user),
    questionChoices(services.db),
  ]);
  const now = new Date();
  const settings = await loadSettings(services.db, services.siteName);
  const addonBlock = addonBlockCheck(settings);
  const drafts = [];
  for (const r of rows
    .filter((x) => x.state === "draft" && !x.archivedAt && x.publishedVersion === null)
    .slice(0, 4)) {
    const course = await getCourse(services.db, r.id);
    if (!course) continue;
    const facts = {
      state: course.state as CourseState,
      publishedVersion: course.publishedVersion,
      isTemplate: false,
      banks,
      openComments: 0,
      lastOutcome: null,
      addonBlock,
      packageHolds: await packageHolds(services.db, course.doc, services.siteName),
    };
    const statuses = stageStatuses(course.doc, facts);
    const checks = stageChecks(course.doc, facts);
    const at = STAGES.find((s) => statuses[s.key] !== "done") ?? STAGES[STAGES.length - 1];
    const items = course.doc.modules.flatMap((m) => m.items);
    const unfinished = new Set(checks.filter((c) => !c.ok && c.fix.item).map((c) => c.fix.item));
    drafts.push({
      id: r.id,
      title: r.title,
      stage: at?.key ?? "brief",
      // Where it has got to, as the top bar says it: Design, Review or Publish (decision 0072).
      stageLabel: topStageLabel(topStageOf(at?.key ?? "brief")),
      line: `${items.length - unfinished.size} of ${items.length} ${items.length === 1 ? "item" : "items"} finished`,
      edited: whenWords(r.updatedAt, now),
      done: TOP_STAGES.map((s) => topStatuses(statuses)[s.key]),
    });
  }
  return {
    drafts,
    draftCount: rows.filter((x) => x.state === "draft" && !x.archivedAt && x.publishedVersion === null)
      .length,
    copyable: rows.filter((x) => x.publishedVersion !== null).map((x) => ({ id: x.id, title: x.title })),
    courses: rows.length,
    templates: templates.map((t) => ({ id: t.id, title: t.title })),
    connected: connection.state === "connected",
    connection: connection.state,
    addToClaude: addToClaudeLink(settings.site.name, `${services.baseURL}${MCP_PATH}`),
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor } = await requireStaff(services, request, "courses.manage");
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const title = String(form.get("title") ?? "");
  if (intent === "scratch") {
    const start = String(form.get("start") ?? "blank");
    const r = await createCourse(services.db, actor, {
      shape: SHAPES.some((s) => s.key === start) ? (start as ShapeKey) : "blank",
      title,
    });
    if (!r.ok) return { message: r.message };
    throw redirect(`/admin/courses/${r.id}?stage=design&open=home`);
  }
  if (intent === "template") {
    // A new draft made from the template chosen: its own course from then on, the template unchanged.
    const r = await createCourse(services.db, actor, {
      copyOf: String(form.get("template") ?? ""),
      asTemplate: false,
    });
    if (!r.ok) return { message: r.message };
    throw redirect(`/admin/courses/${r.id}?stage=design&open=home`);
  }
  if (intent === "import") {
    const r = await createCourse(services.db, actor, { shape: "blank", title });
    if (!r.ok) return { message: r.message };
    throw redirect(`/admin/courses/${r.id}?stage=design&import=1`);
  }
  if (intent === "claude") {
    const r = await createCourse(services.db, actor, { shape: "blank", title });
    if (!r.ok) return { message: r.message };
    throw redirect(`/admin/courses/${r.id}/build`);
  }
  if (intent === "copy") {
    const r = await createCourse(services.db, actor, {
      copyOf: String(form.get("id") ?? ""),
      asTemplate: false,
    });
    if (!r.ok) return { message: r.message };
    throw redirect(`/admin/courses/${r.id}?stage=design&open=home`);
  }
  return { message: "That is not recognised." };
}

/** Each stage's outline icon, in a small tinted tile on the stages band. */
const STAGE_ICON: Record<string, BIconName> = {
  design: "part",
  review: "people",
  publish: "flag",
};

function Way({
  id,
  icon,
  title,
  text,
  chips,
  claude = false,
  children,
}: {
  id: string;
  icon: BIconName;
  title: string;
  text: string;
  chips?: string[];
  claude?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section className={`b-way${claude ? " vi" : ""}`} id={id} aria-labelledby={`${id}-h`}>
      <span className="b-wt">
        <BIcon name={icon} size={24} />
      </span>
      <h2 id={`${id}-h`}>{title}</h2>
      <p>{text}</p>
      {chips && (
        <ul className="b-waychips" aria-label="What it can hold">
          {chips.map((c) => (
            <li key={c} className="b-tag">
              {c}
            </li>
          ))}
        </ul>
      )}
      <div className="b-wayact">{children}</div>
    </section>
  );
}

export default function CourseStart({ loaderData, actionData }: Route.ComponentProps) {
  const d = loaderData;
  const busy = useNavigation().state !== "idle";
  const submit = useSubmit();
  const [over, setOver] = useState(false);
  const [refused, setRefused] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const importFiles = (list: File[]) => {
    const zips = list.filter((f) => f.name.toLowerCase().endsWith(".zip"));
    if (zips.length === 0) {
      setRefused("Choose the .zip files your authoring tool exported.");
      return;
    }
    setRefused("");
    holdFiles(zips);
    const first = (zips[0]?.name ?? "").replace(/\.zip$/i, "").replace(/[-_]+/g, " ");
    void submit({ intent: "import", title: zips.length === 1 ? first : "" }, { method: "post" });
  };
  return (
    <div className="k-page b-start">
      <div className="k-phead">
        <h1>New course</h1>
      </div>
      {d.drafts.length > 0 && (
        <section className="k-band k-band-top" aria-labelledby="drafts-h">
          <div className="k-band-head">
            <span className="k-band-tile" aria-hidden="true">
              <BIcon name="clock" size={20} />
            </span>
            <div>
              <h2 id="drafts-h">Carry on with a draft</h2>
              <p>Pick up where you left off: each opens at the first stage still to finish.</p>
            </div>
            <Link className="k-pill" to="/admin/courses?stand=draft">
              All {d.draftCount} drafts
            </Link>
          </div>
          <ul className="k-band-list">
            {d.drafts.map((c) => (
              <li key={c.id}>
                {/* How far it has got, a mark a stage; on a phone the name has the room instead. */}
                <span className="k-band-prog" aria-hidden="true">
                  <span className="b-prog">
                    {c.done.map((s, i) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: three stages, always in the same order.
                      <i key={i} className={s === "done" ? "d" : s === "warn" ? "c" : ""} />
                    ))}
                  </span>
                </span>
                <div className="k-band-item">
                  <b>{c.title}</b>
                  <span>
                    {c.stageLabel} · {c.line} · edited {c.edited}
                  </span>
                </div>
                <Link className="k-btn k-btn-alt k-btn-sm" to={`/admin/courses/${c.id}?stage=${c.stage}`}>
                  Continue<span className="sr-only"> {c.title}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="b-hero">
        <h2>How would you like to begin?</h2>
        <p>
          Every course goes through the same stages whichever way it starts. Work manually or with Claude, and
          change between the two whenever you like.
        </p>
      </div>
      {actionData?.message && (
        <p role="alert" className="b-msg-bad" style={{ marginBottom: 14 }}>
          {actionData.message}
        </p>
      )}
      <div className="b-ways">
        <Way
          id="way-scratch"
          icon="page"
          title="Start from scratch"
          text="Begin with a short brief and your source documents, then build the course module by module in your own words."
          chips={ITEM_KINDS.map((k) => k.label)}
        >
          <Form method="post" className="b-wayform">
            <input type="hidden" name="intent" value="scratch" />
            <label className="sr-only" htmlFor="start-shape">
              Start from
            </label>
            <select id="start-shape" name="start" className="k-select" defaultValue="blank">
              {SHAPES.filter((s) => s.key !== "scorm").map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>
            <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
              Start from scratch
            </button>
          </Form>
        </Way>
        <Way
          id="way-template"
          icon="folder"
          title="Start from a template"
          text="Begin from one of your organisation's templates: its modules, pages and settings are copied into a new draft of its own, and the template stays as it is."
        >
          {d.templates.length === 0 ? (
            <p className="b-hint">
              Your organisation has no templates yet. To make one, open a course and choose Save as a
              template, or choose New template on{" "}
              <Link className="b-lnk" to="/admin/courses?tab=templates">
                Templates
              </Link>
              .
            </p>
          ) : (
            <Form method="post" className="b-wayform">
              <input type="hidden" name="intent" value="template" />
              <label className="sr-only" htmlFor="template-id">
                Template to start from
              </label>
              <select id="template-id" name="template" className="k-select" required defaultValue="">
                <option value="" disabled>
                  Choose from {d.templates.length} {d.templates.length === 1 ? "template" : "templates"}
                </option>
                {d.templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
              <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
                Use this template
              </button>
            </Form>
          )}
        </Way>
        <Way
          id="way-import"
          icon="scorm"
          title="Import a course"
          text="Bring in one package or several, from other providers or authoring tools. Put them in order, add your own pages or test around them, and try each one before anyone else sees it."
          chips={["SCORM 1.2", "SCORM 2004", "cmi5", "xAPI"]}
        >
          {/* biome-ignore lint/a11y/noStaticElementInteractions: dropping is a mouse shortcut; "choose files" does the same. */}
          <div
            className={`b-drop${over ? " over" : ""}`}
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes("Files")) {
                e.preventDefault();
                setOver(true);
              }
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(false);
              importFiles([...e.dataTransfer.files]);
            }}
          >
            <BIcon name="upload" />
            <span>
              Drop one or more .zip files here, or{" "}
              <label className="b-choose">
                <b>choose files</b>
                <input
                  ref={picker}
                  id="import-files"
                  type="file"
                  multiple
                  accept=".zip,application/zip"
                  className="sr-only"
                  onChange={(e) => importFiles([...(e.target.files ?? [])])}
                />
              </label>
            </span>
          </div>
          {refused && (
            <p role="alert" className="b-hint" style={{ color: "var(--badt)" }}>
              {refused}
            </p>
          )}
        </Way>
        <Way
          id="way-claude"
          icon="spark"
          title="Build with Claude"
          text="Add your source documents, then ask Claude in your Claude app to draft the course from them. Its drafts wait under Back from Claude, on the Design screen's Claude tab, and nothing goes into the course until you keep it."
          claude
        >
          <p
            className={`b-tag ${d.connected ? "ok" : "warn"}`}
            data-claude-connection={d.connected ? "connected" : "none"}
          >
            {d.connected ? "Your Claude app is connected" : "Your Claude app is not connected yet"}
          </p>
          {d.connection !== "connected" && (
            <>
              <ConnectClaudeNote state={d.connection} addToClaude={d.addToClaude} />
              {(d.connection === "not-connected" || d.connection === "lapsed") && (
                <p className="b-hint">You can start the course now and connect before you hand over.</p>
              )}
            </>
          )}
          <Form method="post" className="b-wayform">
            <input type="hidden" name="intent" value="claude" />
            <label className="sr-only" htmlFor="claude-title">
              Course title
            </label>
            <input
              id="claude-title"
              name="title"
              className="k-field"
              maxLength={200}
              required
              placeholder="Course title: Claude is told it by name"
            />
            <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
              Build with Claude
            </button>
          </Form>
        </Way>
        <Way
          id="way-copy"
          icon="copy"
          title="Copy one of yours"
          text="Copy a course you have published, as its draft stands now (changes not yet published included), and change only what is different."
        >
          {d.copyable.length === 0 ? (
            <p className="b-hint">Nothing has been published yet, so there is nothing to copy.</p>
          ) : (
            <Form method="post" className="b-wayform">
              <input type="hidden" name="intent" value="copy" />
              <label className="sr-only" htmlFor="copy-id">
                Course to copy
              </label>
              <select id="copy-id" name="id" className="k-select" required defaultValue="">
                <option value="" disabled>
                  Choose from {d.copyable.length} published {d.copyable.length === 1 ? "course" : "courses"}
                </option>
                {d.copyable.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
              <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
                Copy it
              </button>
            </Form>
          )}
        </Way>
      </div>

      <section className="k-band" aria-labelledby="stages-h">
        <div className="k-band-head">
          <span className="k-band-tile" aria-hidden="true">
            <BIcon name="steps" size={20} />
          </span>
          <div>
            <h2 id="stages-h">Design, Review, Publish</h2>
            <p>
              Every course goes through the same three stages, whichever way it starts. Design it on one
              screen, send it for review, then publish it once it is approved.
            </p>
          </div>
        </div>
        <ol className="k-stages">
          {TOP_STAGES.map((s, i) => (
            <li key={s.key}>
              <span className="k-band-tile k-band-tile-sm" aria-hidden="true">
                <BIcon name={STAGE_ICON[s.key] ?? "check"} size={16} />
              </span>
              <span className="k-stages-name">
                <span className="k-stages-n">{i + 1}</span>
                <b>{s.label}</b>
              </span>
              <span>{s.hint}</span>
            </li>
          ))}
        </ol>
        <p className="k-band-note">
          An imported package is an item like any other. A course can hold several, in any order, alongside
          your own pages, documents and test.
        </p>
      </section>
    </div>
  );
}
