import { data, Form, Link, useNavigation } from "react-router";
import { CourseText } from "~/components/course-text";
import { PhoneHead, Tag } from "~/components/kanati";
import { SettingGroup, SettingNote, SettingRow } from "~/components/settings-form";
import { Term } from "~/components/term";
import { menuPermission } from "~/config/admin-menu";
import { DOC_LABELS, type Doc, isDoc } from "~/config/policies";
import type { FrameHandle } from "~/lib/frame";
import { requireStaff } from "~/server/admin.server";
import { adoptStandardPrivacy, overview, publish } from "~/server/policies.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/terms";

// In the look of the settings form (docs/features/next-gen-look.md, "A settings form"), as groups and rows. It is
// not a form of settings held as changes: publishing makes a new version that is kept for good and may ask everyone
// to accept it again, so it keeps its own steps (write, preview as a learner, publish) and has no Changes panel.
export const handle: FrameHandle = {
  title: "Terms and privacy",
  guides: ["ADM-SEC-HT-01"],
  frame: { title: "heading", sub: () => "Settings" },
};

export function meta() {
  return [{ title: "Terms and privacy | Administration" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  await requireStaff(services, request, menuPermission("/admin/terms"));
  const edit = new URL(request.url).searchParams.get("edit");
  return { docs: await overview(services.db), edit: isDoc(edit) ? edit : null };
}

type Result =
  | { stage: "preview"; doc: Doc; body: string; changes: string; reaccept: boolean }
  | { stage: "done"; ok: boolean; message: string };

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor } = await requireStaff(services, request, menuPermission("/admin/terms"));
  const form = await request.formData();
  // The standard privacy notice, adopted in one step as the first version (ASVS 8.3.3).
  if (form.get("intent") === "standard") {
    const r = await adoptStandardPrivacy(services.db, actor, services.siteName);
    return { stage: "done" as const, ok: r.ok, message: r.message };
  }
  const doc = form.get("doc");
  if (!isDoc(doc)) throw data("That document could not be found.", { status: 400 });
  const input = {
    body: String(form.get("body") ?? ""),
    changes: String(form.get("changes") ?? ""),
    reaccept: form.get("reaccept") !== "no",
  };
  if (form.get("intent") === "preview") {
    if (!input.body.trim()) return { stage: "done" as const, ok: false, message: "Write the text first." };
    return { stage: "preview" as const, doc, ...input };
  }
  const r = await publish(services.db, actor, doc, input);
  return { stage: "done" as const, ok: r.ok, message: r.message };
}

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Europe/London",
  });

export default function Terms({ loaderData, actionData }: Route.ComponentProps) {
  const { docs, edit } = loaderData;
  const result = actionData as Result | undefined;
  const busy = useNavigation().state !== "idle";
  const editing = docs.find((d) => d.doc === (result?.stage === "preview" ? result.doc : edit));
  return (
    <div className="k-page st-page">
      <PhoneHead title="Terms and privacy" />
      <p className="st-lead">
        Everyone accepts the terms of use and confirms they have read the privacy notice before using the
        site, and again when a new version asks them to. Your organisation writes both; every version is kept.
      </p>
      {docs.map((d) => {
        const live = d.versions[0];
        return (
          <SettingGroup key={d.doc} title={d.label}>
            <SettingRow
              label={live ? `Version ${live.version}` : "No version yet"}
              help={
                live
                  ? `Published ${day(live.publishedAt)}${live.by ? ` by ${live.by}` : ""}. ${
                      d.doc === "terms" ? "Everyone accepts it." : "Everyone confirms they have read it."
                    }`
                  : "Nobody is asked about it until you publish the first version."
              }
            >
              <span className="flex flex-wrap items-center justify-end gap-2">
                {live ? (
                  <Tag tone="ok" dot>
                    Version {live.version} live
                  </Tag>
                ) : (
                  <Tag dot>Not published yet</Tag>
                )}
                <Link to={`?edit=${d.doc}`} className="k-btn k-btn-alt">
                  {live ? "Edit a new version" : "Write the first version"}
                </Link>
              </span>
            </SettingRow>
            {d.doc === "privacy" && !live && (
              <SettingRow
                label="The standard privacy notice"
                help="Learners cannot use the site until a privacy notice is published. The standard notice describes what this site holds and why, in general terms; publish it in one step, then add your organisation's contact details and anything else as a new version."
              >
                <Form method="post">
                  <button
                    type="submit"
                    name="intent"
                    value="standard"
                    className="k-btn k-btn-pri"
                    disabled={busy}
                  >
                    Use the standard privacy notice
                  </button>
                </Form>
              </SettingRow>
            )}
            {live && (
              <>
                <SettingRow
                  label="Up to date"
                  help={
                    d.people > d.upToDate
                      ? `${d.people - d.upToDate} will be asked when they next sign in.`
                      : "Every active person has agreed to this version."
                  }
                >
                  <span>
                    <strong>
                      {d.upToDate} of {d.people}
                    </strong>{" "}
                    active people
                  </span>
                </SettingRow>
                <div className="st-row">
                  <details className="min-w-0 flex-1">
                    <summary className="flex min-h-8 cursor-pointer items-center font-semibold">
                      Read version {live.version}
                    </summary>
                    <div className="mt-2 pb-1">
                      <CourseText text={live.body} />
                    </div>
                  </details>
                </div>
              </>
            )}
            {d.versions.length > 1 && (
              <div className="st-row">
                <details className="min-w-0 flex-1">
                  <summary className="flex min-h-8 cursor-pointer items-center font-semibold">
                    Earlier versions ({d.versions.length - 1})
                  </summary>
                  <ul className="k-chg mt-1">
                    {d.versions.slice(1).map((v) => (
                      <li key={v.version} className="flex-col items-start!">
                        <b>
                          Version {v.version} · {day(v.publishedAt)} ·{" "}
                          {v.reaccept ? "everyone asked again" : "small correction"}
                        </b>
                        {v.changes && <span className="text-(--ink2)">What changed: {v.changes}</span>}
                      </li>
                    ))}
                  </ul>
                </details>
              </div>
            )}
          </SettingGroup>
        );
      })}
      {editing && (
        <NewVersion
          key={editing.doc + (result?.stage ?? "")}
          doc={editing.doc}
          next={(editing.versions[0]?.version ?? 0) + 1}
          body={result?.stage === "preview" ? result.body : (editing.versions[0]?.body ?? "")}
          changes={result?.stage === "preview" ? result.changes : ""}
          reaccept={result?.stage === "preview" ? result.reaccept : true}
          preview={result?.stage === "preview" ? result.body : null}
          busy={busy}
        />
      )}
      <SettingGroup title="Who accepted what">
        <SettingRow label="Every acceptance" help="With the person, the document, its version and when.">
          <span className="flex flex-wrap justify-end gap-2">
            <a href="/admin/terms/acceptances?format=csv" className="k-btn k-btn-alt">
              Spreadsheet (CSV)
            </a>
            <a href="/admin/terms/acceptances" className="k-btn k-btn-alt">
              File for AI
            </a>
          </span>
        </SettingRow>
      </SettingGroup>
      {result?.stage === "done" && (
        <div className="st-bar" data-save-result="">
          <p className="st-bar-n" role={result.ok ? "status" : "alert"}>
            {result.message}
          </p>
        </div>
      )}
    </div>
  );
}

/** One row of the new version: its name over a control that takes the row's width. */
function Field({
  id,
  label,
  help,
  children,
}: {
  id: string;
  label: string;
  help?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="st-row st-row-wide">
      <div className="st-lb">
        <span className="st-name">
          <label htmlFor={id}>{label}</label>
        </span>
        {help && (
          <span id={`${id}-help`} className="st-help">
            {help}
          </span>
        )}
      </div>
      <div className="st-ctl">{children}</div>
    </div>
  );
}

function NewVersion({
  doc,
  next,
  body,
  changes,
  reaccept,
  preview,
  busy,
}: {
  doc: Doc;
  next: number;
  body: string;
  changes: string;
  reaccept: boolean;
  preview: string | null;
  busy: boolean;
}) {
  return (
    <SettingGroup title={`${DOC_LABELS[doc]}: version ${next}`}>
      <Form method="post">
        <input type="hidden" name="doc" value={doc} />
        <Field
          id="policy-body"
          label="The text"
          help={'A blank line between paragraphs; "- " for bullets; **bold** and [words](https://link).'}
        >
          <textarea
            id="policy-body"
            name="body"
            rows={12}
            defaultValue={body}
            className="k-field st-area"
            aria-describedby="policy-body-help"
          />
        </Field>
        {next === 1 && doc === "privacy" && (
          <fieldset className="st-row">
            <legend className="st-name float-left w-full">Ask everyone to confirm they have read it?</legend>
            <div className="grid w-full gap-1">
              <label className="flex min-h-10 items-center gap-2">
                <input
                  type="radio"
                  name="reaccept"
                  value="yes"
                  defaultChecked={reaccept}
                  className="k-check"
                />{" "}
                Yes: each person confirms it when they next sign in
              </label>
              <label className="flex min-h-10 items-center gap-2">
                <input
                  type="radio"
                  name="reaccept"
                  value="no"
                  defaultChecked={!reaccept}
                  className="k-check"
                />{" "}
                No: publish it for everyone to read, without asking
              </label>
            </div>
          </fieldset>
        )}
        {next > 1 && (
          <>
            <Field id="policy-changes" label="What changed (shown to people when they are asked again)">
              <input
                id="policy-changes"
                name="changes"
                maxLength={1000}
                defaultValue={changes}
                className="k-field"
              />
            </Field>
            <fieldset className="st-row">
              <legend className="st-name float-left w-full">Does everyone need to accept it again?</legend>
              <div className="grid w-full gap-1">
                <label className="flex min-h-10 items-center gap-2">
                  <input
                    type="radio"
                    name="reaccept"
                    value="yes"
                    defaultChecked={reaccept}
                    className="k-check"
                  />{" "}
                  Yes: ask everyone to accept again when they next sign in
                </label>
                <label className="flex min-h-10 items-center gap-2">
                  <input
                    type="radio"
                    name="reaccept"
                    value="no"
                    defaultChecked={!reaccept}
                    className="k-check"
                  />{" "}
                  No: a small correction (the change is recorded)
                </label>
              </div>
            </fieldset>
          </>
        )}
        <div className="st-acts pt-3">
          <Link to="?" className="k-btn k-btn-alt">
            Cancel
          </Link>
          <button type="submit" name="intent" value="preview" className="k-btn k-btn-alt" disabled={busy}>
            <Term text={"Preview as a learner"} />
          </button>
          <button type="submit" name="intent" value="publish" className="k-btn k-btn-pri" disabled={busy}>
            Publish version {next}
          </button>
        </div>
      </Form>
      {preview !== null && (
        <SettingNote>
          <div role="status" aria-label="Preview" className="st-note m-0!">
            <p className="mb-2 text-xs">
              <Term text={"Preview: how it reads for learners"} />
            </p>
            <CourseText text={preview} />
          </div>
        </SettingNote>
      )}
    </SettingGroup>
  );
}
