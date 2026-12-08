import { useState } from "react";
import { data, Form, useFetcher, useNavigation } from "react-router";
import { offersFor, ownPlace } from "~/components/builder/claude-jobs";
import { ClaudePanel } from "~/components/builder/claude-panel";
import {
  BuilderFrame,
  builderUrl,
  Inspector,
  Message,
  stateWords,
  useBuilderWay,
  Work,
} from "~/components/builder/frame";
import { BIcon } from "~/components/builder/icons";
import { useClaude } from "~/components/builder/use-claude";
import { Term } from "~/components/term";
import { SOURCE_USES, sourceUseLabel } from "~/config/review-model";
import type { FrameHandle } from "~/lib/frame";
import { requireCourseAccess, requireStaff } from "~/server/admin.server";
import { builderFrame } from "~/server/course-builder.server";
import { readSourceText, sourcesForClaude } from "~/server/course-source-text.server";
import { getCourse } from "~/server/courses.server";
import { scanProblem } from "~/server/file-scan";
import { readWithin } from "~/server/request-body";
import { listSources, rounds, SOURCE_MAX_BYTES, updateSource, uploadSource } from "~/server/reviews.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/course-sources";

type Loaded = Awaited<ReturnType<typeof loader>>;

export const handle: FrameHandle<Loaded> = {
  title: "Course builder",
  guides: ["ADM-CRS-HT-04"],
  // Part of the builder's own workspace: it fills the window and draws its own top bar.
  frame: { focus: true },
};

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `Sources | ${loaderData?.course.title ?? "Course"} | Administration` }];
}

/**
 * Sources (docs/features/course-builder.md, "Sources"; docs/features/course-reviews.md, section 1): everything
 * a course is built from, one click away on every stage. Learners never see them. Each source says whether
 * Claude can read it, with the reason when it cannot.
 */
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { user } = await requireCourseAccess(services, request, params.courseId);
  const course = await getCourse(services.db, params.courseId);
  if (!course) throw data("That course could not be found.", { status: 404 });
  const [frame, sources, allRounds, forClaude] = await Promise.all([
    builderFrame(services, user, course, request),
    listSources(services.db, course.id),
    rounds(services.db, course.id),
    sourcesForClaude(services.db, course.id),
  ]);
  const latest = allRounds[0];
  return {
    ...frame,
    sources: sources.map((s) => {
      const c = forClaude.find((x) => x.id === s.id);
      return {
        ...s,
        claude: c
          ? {
              canRead: c.canRead,
              reason: c.reason,
              units: c.units,
              unitName: c.unitName,
              sections: c.sections,
            }
          : null,
      };
    }),
    builtFrom: latest
      ? { round: latest.number, sources: latest.sources as { title: string; version: number }[] }
      : null,
    canManage: user.permissions.includes("courses.manage"),
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor } = await requireStaff(services, request, "courses.manage");
  const form = await readWithin(request, SOURCE_MAX_BYTES + 1024 * 1024, (r) => r.formData());
  if (!form) return { message: "That file is larger than 50 MB.", error: true };
  const intent = String(form.get("intent") ?? "");
  if (intent === "read") {
    // Reads the file now, so the page can say what Claude will find in it.
    const r = await readSourceText(
      services.db,
      services.storage,
      params.courseId,
      String(form.get("sourceId") ?? ""),
    );
    return r.ok
      ? {
          message: `Claude can read “${r.title}”${r.units ? `: ${r.units} ${r.units === 1 ? r.unitName : `${r.unitName}s`} of text` : ""}.`,
          error: false,
        }
      : { message: `Claude cannot read this one. ${r.reason}`, error: true };
  }
  if (intent === "upload") {
    const files = form.getAll("file").filter((f): f is File => f instanceof File && f.size > 0);
    if (files.length === 0) return { message: "Choose a file to upload.", error: true };
    const messages: string[] = [];
    let error = false;
    for (const file of files) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      // Scanned for viruses when the hosting has chosen a scanner (ASVS 12.4.2, app/server/file-scan.ts).
      const infected = await scanProblem(services.fileScan, { bytes, name: file.name });
      if (infected) {
        messages.push(`${file.name}: ${infected}`);
        error = true;
        continue;
      }
      const r = await uploadSource(services.db, services.storage, actor, params.courseId, {
        sourceId: String(form.get("sourceId") ?? "") || undefined,
        use: String(form.get("use") ?? "lms"),
        fileName: file.name,
        bytes,
      });
      messages.push(r.message);
      if (!r.ok) error = true;
    }
    return { message: messages.join(" "), error };
  }
  const r = await updateSource(services.db, actor, params.courseId, String(form.get("sourceId") ?? ""), {
    title: form.has("title") ? String(form.get("title")) : undefined,
    use: form.has("use") ? String(form.get("use")) : undefined,
    remove: intent === "remove",
  });
  return { message: r.message, error: !r.ok };
}

const size = (n: number) =>
  n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
const when = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Europe/London",
  });
const KINDS = [
  { key: "document", label: "Documents", tile: "DOC", ext: ["pdf", "doc", "docx", "txt"] },
  { key: "slides", label: "Slides", tile: "PPT", ext: ["ppt", "pptx"] },
  { key: "sheet", label: "Spreadsheets", tile: "XLS", ext: ["xls", "xlsx", "csv"] },
  { key: "video", label: "Video", tile: "VID", ext: ["mp4", "webm"] },
  {
    key: "picture",
    label: "Pictures",
    tile: "IMG",
    ext: ["png", "jpg", "jpeg", "webp", "gif"],
  },
] as const;
const kindOf = (name: string) => {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  const k = KINDS.find((x) => (x.ext as readonly string[]).includes(ext)) ?? KINDS[0];
  return ext === "pdf" ? { ...k, tile: "PDF" } : k;
};

type Source = Loaded["sources"][number];

/** Whether Claude can read a source, in a few words, with the reason when it cannot. */
function ClaudeReads({ source, long = false }: { source: Source; long?: boolean }) {
  const c = source.claude;
  if (!c) return null;
  if (c.canRead === "no")
    return (
      <span className="b-tag warn" title={c.reason} data-claude-reads="no">
        {long ? `Claude cannot read this. ${c.reason}` : "Claude cannot read this"}
      </span>
    );
  if (c.canRead === "yes" && c.units)
    return (
      <span className="b-tag ok" data-claude-reads="yes">
        Claude can read this: {c.units} {c.units === 1 ? c.unitName : `${c.unitName}s`} of text
      </span>
    );
  return (
    <span className="b-tag" data-claude-reads={c.canRead}>
      {c.canRead === "yes" ? "Claude can read this" : "Claude can read this kind of file"}
    </span>
  );
}

export default function CourseSources({ loaderData, actionData }: Route.ComponentProps) {
  const { course, sources, builtFrom, canManage } = loaderData;
  const busy = useNavigation().state !== "idle";
  const [way, setWay] = useBuilderWay(course.id, loaderData.way);
  const claude = useClaude(course.id, loaderData.claude, { live: way === "claude" });
  const [q, setQ] = useState("");
  const [use, setUse] = useState("");
  const [kind, setKind] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const shown = sources.filter(
    (s) =>
      (!use || s.use === use) &&
      (!kind || kindOf(s.fileName).key === kind) &&
      (!q || `${s.title} ${s.fileName}`.toLowerCase().includes(q.toLowerCase())),
  );
  const selected = sources.find((s) => s.id === picked) ?? null;
  const base = `/admin/courses/${course.id}`;
  return (
    <BuilderFrame
      course={course}
      current="sources"
      state={`${stateWords(course)} · Sources`}
      guides={handle.guides}
      statuses={loaderData.statuses}
      leftName="Kinds of source"
      way={way}
      onWay={setWay}
      draftsWaiting={claude.state?.drafts.length ?? 0}
      next={{ label: "Back to Design", to: builderUrl(course.id, "design") }}
      notes={
        <div className="b-notes">
          {actionData?.message && <Message text={actionData.message} error={actionData.error} />}
        </div>
      }
    >
      <Work
        railLabel="Kinds of source"
        rail={
          <>
            <div className="b-rh">
              Sources <span>{sources.length}</span>
            </div>
            <button
              type="button"
              className={`b-ri${kind === "" ? " on" : ""}`}
              aria-pressed={kind === ""}
              onClick={() => setKind("")}
            >
              <span className="b-t">Everything</span>
            </button>
            {KINDS.map((k) => {
              const n = sources.filter((s) => kindOf(s.fileName).key === k.key).length;
              return n === 0 ? null : (
                <button
                  key={k.key}
                  type="button"
                  className={`b-ri${kind === k.key ? " on" : ""}`}
                  aria-pressed={kind === k.key}
                  onClick={() => setKind(k.key)}
                >
                  <span className="b-t">
                    {k.label} · {n}
                  </span>
                </button>
              );
            })}
            <div className="b-rsep" />
            <div className="b-rh">Built from</div>
            <p className="b-hint b-railnote" data-built-from="">
              {builtFrom ? (
                <>
                  Round {builtFrom.round} was built from:{" "}
                  {builtFrom.sources.length
                    ? builtFrom.sources.map((s) => `${s.title} version ${s.version}`).join(", ")
                    : "no sources"}
                  .
                </>
              ) : (
                <Term text={"Recorded each time the course is sent for review."} />
              )}
            </p>
          </>
        }
        panel={
          way === "claude" ? (
            <ClaudePanel
              claude={claude}
              stage="sources"
              offers={offersFor({ place: "sources" })}
              own={ownPlace({ place: "sources" })}
              editable={canManage}
            />
          ) : selected ? (
            <Inspector title={selected.title} sub={`Version ${selected.version}`}>
              <div className="b-pb">
                <p className="b-note">
                  {selected.fileName} · {size(selected.size)} · {selected.uploadedBy || "Someone"},{" "}
                  {when(selected.uploadedAt)}
                </p>
                <p style={{ marginTop: 8 }}>
                  <ClaudeReads source={selected} long />
                </p>
                <div className="b-send">
                  <a className="k-btn k-btn-alt" href={`${base}/sources/${selected.id}/download`}>
                    Download
                  </a>
                  {canManage && selected.claude?.canRead !== "no" && (
                    <Form method="post">
                      <input type="hidden" name="intent" value="read" />
                      <input type="hidden" name="sourceId" value={selected.id} />
                      <button type="submit" className="k-btn k-btn-alt" disabled={busy}>
                        Check what Claude can read
                      </button>
                    </Form>
                  )}
                </div>
                {selected.earlier.map((v) => (
                  <p key={v.version} className="b-hint" style={{ marginTop: 6 }}>
                    <a
                      className="b-lnk"
                      href={`${base}/sources/${selected.id}/download?version=${v.version}`}
                    >
                      Download version {v.version} ({v.fileName})
                    </a>
                  </p>
                ))}
              </div>
              {canManage && <SourceForms key={selected.id} source={selected} />}
            </Inspector>
          ) : (
            <Inspector title="Sources" sub="Nothing selected">
              <div className="b-pb">
                <p className="b-note">
                  Choose a source to rename it, replace it with a newer version or remove it.
                </p>
              </div>
              <div className="b-pb">
                <h3 className="b-pt">What Claude can read</h3>
                <p className="b-note">
                  Documents, slides and spreadsheets that hold real text: PDF, Word (.docx), slides (.pptx),
                  spreadsheets (.xlsx), CSV and plain text. It cannot read scanned pages, pictures of text,
                  video, or the older .doc, .ppt and .xls formats: add those as a typed-up document if Claude
                  needs them.
                </p>
              </div>
            </Inspector>
          )
        }
      >
        <section className="b-grp b-flush" aria-labelledby="sources-heading">
          <div className="b-sech">
            <h2 id="sources-heading" className="b-h">
              <Term text={"Course sources"} />
            </h2>
            <p className="b-p">
              Everything this course is built from: policies, guidance, slides and notes. They are one click
              away at every stage, and Claude reads them from here when you ask it to work on this course.{" "}
              <Term text={"Reference material for building this course. Learners never see these files."} />
            </p>
            <search className="b-srcfind">
              <label htmlFor="src-q" className="sr-only">
                Search sources
              </label>
              <input
                id="src-q"
                className="k-field"
                placeholder="Search sources"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
              <label htmlFor="src-use" className="sr-only">
                Use
              </label>
              <select id="src-use" className="k-select" value={use} onChange={(e) => setUse(e.target.value)}>
                <option value="">All sources</option>
                {SOURCE_USES.map((u) => (
                  <option key={u.use} value={u.use}>
                    {u.label}
                  </option>
                ))}
              </select>
            </search>
          </div>
          {shown.length === 0 ? (
            <p className="b-empty">{sources.length ? "No sources match." : "No sources yet."}</p>
          ) : (
            <ul className="b-rows" aria-label="Sources">
              {shown.map((s) => {
                const k = kindOf(s.fileName);
                return (
                  <li key={s.id} className={`b-row${picked === s.id ? " sel" : ""}`} data-source={s.id}>
                    <span aria-hidden="true" className="b-kt b-filetile">
                      {k.tile}
                    </span>
                    <div className="b-t">
                      <a href={`${base}/sources/${s.id}/download`} className="b-srcname">
                        {s.title}
                      </a>
                      <span>
                        {s.fileName} · {size(s.size)} · version {s.version}
                        {s.earlier.length ? ` (${s.earlier.length} earlier)` : ""} ·{" "}
                        {s.uploadedBy || "Someone"}, {when(s.uploadedAt)}
                      </span>
                    </div>
                    <span className="b-tags">
                      <ClaudeReads source={s} />
                      <span className="b-tag acc">{sourceUseLabel(s.use)}</span>
                    </span>
                    {canManage && (
                      <button
                        type="button"
                        className="b-dots"
                        aria-pressed={picked === s.id}
                        onClick={() => {
                          setPicked(picked === s.id ? null : s.id);
                          if (way === "claude") setWay("self");
                        }}
                      >
                        <BIcon name="dots" />
                        <span className="sr-only">Actions for {s.title}</span>
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        {canManage && (
          <Form
            method="post"
            encType="multipart/form-data"
            className="b-grp b-sec"
            aria-labelledby="add-sources-h"
          >
            <h2 className="b-h" id="add-sources-h">
              Add sources
            </h2>
            <input type="hidden" name="intent" value="upload" />
            <div className="b-2">
              <div className="b-f">
                <label htmlFor="src-file" className="b-l">
                  Files
                </label>
                <div className="b-file">
                  <input id="src-file" name="file" type="file" multiple required />
                </div>
                <p className="b-hint">
                  Word, PDF, PowerPoint, Excel, CSV, text, images or video, up to 50 MB each.
                </p>
              </div>
              <div className="b-f">
                <label htmlFor="src-new-use" className="b-l">
                  Use
                </label>
                <select id="src-new-use" name="use" className="k-select" defaultValue="lms">
                  {SOURCE_USES.map((u) => (
                    <option key={u.use} value={u.use}>
                      {u.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="b-send">
              <button type="submit" className="k-btn k-btn-alt" disabled={busy}>
                Upload
              </button>
            </div>
            <p className="b-hint" style={{ marginTop: 10 }}>
              Sources hold files only: a web link cannot be a source yet. Save the page as a PDF and add that.
            </p>
          </Form>
        )}
      </Work>
    </BuilderFrame>
  );
}

function SourceForms({ source }: { source: Source }) {
  const fetcher = useFetcher();
  return (
    <>
      <div className="b-pb">
        <Form method="post" encType="multipart/form-data">
          <input type="hidden" name="intent" value="upload" />
          <input type="hidden" name="sourceId" value={source.id} />
          <div className="b-f" style={{ marginTop: 0 }}>
            <label htmlFor={`v-${source.id}`} className="b-l">
              Upload a new version of {source.title}
            </label>
            <div className="b-file">
              <input id={`v-${source.id}`} name="file" type="file" required />
            </div>
          </div>
          <div className="b-send">
            <button type="submit" className="k-btn k-btn-alt">
              Upload new version
            </button>
          </div>
        </Form>
      </div>
      <div className="b-pb">
        <fetcher.Form method="post">
          <input type="hidden" name="intent" value="edit" />
          <input type="hidden" name="sourceId" value={source.id} />
          <div className="b-f" style={{ marginTop: 0 }}>
            <label htmlFor={`t-${source.id}`} className="b-l">
              Name
            </label>
            <input id={`t-${source.id}`} name="title" defaultValue={source.title} className="k-field" />
          </div>
          <div className="b-f">
            <label htmlFor={`u-${source.id}`} className="b-l">
              Use
            </label>
            <select id={`u-${source.id}`} name="use" defaultValue={source.use} className="k-select">
              {SOURCE_USES.map((u) => (
                <option key={u.use} value={u.use}>
                  {u.label}
                </option>
              ))}
            </select>
          </div>
          <div className="b-send">
            <button type="submit" className="k-btn k-btn-alt">
              Save
            </button>
          </div>
        </fetcher.Form>
      </div>
      <div className="b-pb">
        <Form method="post">
          <input type="hidden" name="intent" value="remove" />
          <input type="hidden" name="sourceId" value={source.id} />
          <button type="submit" className="k-btn k-btn-alt b-danger">
            Remove {source.title}
          </button>
        </Form>
      </div>
    </>
  );
}
