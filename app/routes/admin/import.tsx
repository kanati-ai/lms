import { useMemo, useState } from "react";
import { data, useFetcher } from "react-router";
import { DetailFigure, DetailFigures, DetailPage } from "~/components/detail-parts";
import { secondaryButton } from "~/components/forms";
import { HelpHint } from "~/components/help-hint";
import { CardHead, PhoneHead } from "~/components/kanati";
import { readFile, readText, type Sheet } from "~/components/sheet-file";
import { Term } from "~/components/term";
import { demoLock, useVisitorDemo } from "~/components/visitor-demo";
import {
  applyMapping,
  type ImportKind,
  importFields,
  importKinds,
  suggestMapping,
  templateHeadings,
} from "~/config/import-fields";
import { activeFields } from "~/config/profile-fields";
import { loadSettings } from "~/config/store.server";
import type { FrameHandle } from "~/lib/frame";
import { saveSpreadsheet } from "~/lib/outside/sheets";
import { requireStaff } from "~/server/admin.server";
import {
  applyImport,
  checkImport,
  describeSummary,
  type Outcome,
  type Summary,
} from "~/server/imports.server";
import { readWithin } from "~/server/request-body";
import type { AppServices } from "~/server/services";
import { servicesContext } from "~/server/services";
import { undoAnyChange } from "~/server/user-types.server";
import type { Route } from "./+types/import";

// A detail page (docs/features/next-gen-look.md, "Detail pages"): the top bar holds the page's heading; each step's
// actions stay with the step they act on.
export const handle: FrameHandle = {
  title: "Import from a spreadsheet",
  guides: ["ADM-PEO-HT-02"],
  frame: { title: "heading" },
};

export function meta() {
  return [{ title: "Import | Administration" }];
}

const kindFrom = (path: string): ImportKind => (path.startsWith("/admin/groups") ? "groups" : "people");

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const kind = kindFrom(new URL(request.url).pathname);
  const { access } = await requireStaff(
    services,
    request,
    kind === "groups" ? "groups.manage" : "people.manage",
  );
  return {
    kind,
    canPeople: access.permissions.includes("people.manage"),
    canGroups: access.permissions.includes("groups.manage"),
    profile: activeFields((await loadSettings(services.db, services.siteName)).profileFields.fields).map(
      (f) => ({
        key: `field:${f.key}`,
        label: f.label,
        required: false,
      }),
    ),
  };
}

async function importProfile(services: AppServices) {
  return {
    fields: (await loadSettings(services.db, services.siteName)).profileFields.fields,
    secret: services.secret,
  };
}

type Result =
  | { stage: "checked"; kind: ImportKind; outcomes: Outcome[]; summary: Summary }
  | { stage: "applied"; message: string; changeId: string }
  | { stage: "undone"; ok: boolean; message: string }
  | { stage: "error"; message: string };

const MAX_BYTES = 2 * 1024 * 1024;

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor, access } = await requireStaff(services, request, ["people.manage", "groups.manage"]);
  const text = await readWithin(request, MAX_BYTES, (r) => r.text());
  if (text === undefined)
    return data<Result>(
      { stage: "error", message: "That's too much to import at once. Split the file." },
      { status: 413 },
    );
  let body: { intent?: string; kind?: string; rows?: unknown; changeId?: string };
  try {
    body = JSON.parse(text);
  } catch {
    return data<Result>(
      { stage: "error", message: "The rows could not be read. Choose the file again." },
      { status: 400 },
    );
  }
  if (body.intent === "undo") {
    const r = await undoAnyChange(services.db, actor, access, String(body.changeId ?? ""), services.siteName);
    return data<Result>({ stage: "undone", ok: r.ok, message: r.message }, { status: r.ok ? 200 : 409 });
  }
  const kind: ImportKind = body.kind === "groups" || body.kind === "members" ? body.kind : "people";
  if (body.intent === "apply") {
    const r = await applyImport(services.db, actor, access, kind, body.rows, await importProfile(services));
    return r.ok
      ? data<Result>({
          stage: "applied",
          message: `${describeSummary(kind, r.summary)}.`,
          changeId: r.changeId,
        })
      : data<Result>({ stage: "error", message: r.message }, { status: 400 });
  }
  const r = await checkImport(services.db, access, kind, body.rows, await importProfile(services));
  return r.ok
    ? data<Result>({ stage: "checked", kind, outcomes: r.outcomes, summary: r.summary })
    : data<Result>({ stage: "error", message: r.message }, { status: 400 });
}

const statusLabels = { new: "New", updated: "Updated", unchanged: "No change", problem: "Problem" } as const;
const statusClass = {
  new: "k-tag-ok",
  updated: "k-tag-acc",
  unchanged: "",
  problem: "k-tag-bad",
} as const;
/** The tint of each total, matching its tag. */
export default function ImportPage({ loaderData }: Route.ComponentProps) {
  const visitors = useVisitorDemo();
  const fetcher = useFetcher<typeof action>();
  const result = fetcher.data as Result | undefined;
  const busy = fetcher.state !== "idle";
  const [kind, setKind] = useState<ImportKind>(loaderData.kind);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [mapping, setMapping] = useState<string[]>([]);
  const [readError, setReadError] = useState("");
  const [pasted, setPasted] = useState("");
  const [filter, setFilter] = useState<"all" | keyof typeof statusLabels>("all");
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const fields = kind === "groups" ? importFields[kind] : [...importFields[kind], ...loaderData.profile];
  const allowed: Record<ImportKind, boolean> = {
    people: loaderData.canPeople,
    members: loaderData.canPeople && loaderData.canGroups,
    groups: loaderData.canGroups,
  };

  const rows = useMemo(() => (sheet ? applyMapping(mapping, sheet.rows) : []), [sheet, mapping]);
  const missing = fields.filter((f) => f.required && !mapping.includes(f.key)).map((f) => f.label);

  function loaded(s: Sheet | string) {
    if (typeof s === "string") {
      setReadError(s);
      return;
    }
    setReadError("");
    setSheet(s);
    const suggested = suggestMapping(kind, s.headings);
    // Profile fields are matched by their names.
    const norm = (t: string) =>
      t
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
    setMapping(
      suggested.map((m, i) =>
        m || kind === "groups"
          ? m
          : (loaderData.profile.find(
              (f) => norm(f.label) === norm(s.headings[i] ?? "") && !suggested.includes(f.key),
            )?.key ?? ""),
      ),
    );
    setStep(2);
  }

  async function downloadTemplate(k: ImportKind) {
    const headings = [
      ...templateHeadings[k],
      ...(k === "groups" ? [] : loaderData.profile.map((f) => f.label)),
    ];
    await saveSpreadsheet(
      [headings.map((h) => ({ value: h, fontWeight: "bold" as const }))],
      {
        people: "people-template.xlsx",
        members: "people-in-groups-template.xlsx",
        groups: "groups-template.xlsx",
      }[k],
    );
  }

  const submit = (body: object) =>
    fetcher.submit(JSON.stringify(body), { method: "post", encType: "application/json" });

  const checked = result?.stage === "checked" && step === 3 ? result : null;
  const shown = checked ? checked.outcomes.filter((o) => filter === "all" || o.status === filter) : [];
  const toApply = checked
    ? checked.outcomes.filter((o) => o.status === "new" || o.status === "updated").length
    : 0;

  return (
    <DetailPage>
      <PhoneHead title="Import from a spreadsheet" />

      <ol className="k-chips" aria-label="Import steps">
        {["Choose file", "Match columns", "Check and apply"].map((label, i) => (
          <li
            key={label}
            aria-current={step === i + 1 ? "step" : undefined}
            className={`k-chip cursor-default ${step === i + 1 ? "on" : ""}`}
          >
            {i + 1}. {label}
          </li>
        ))}
      </ol>

      {result?.stage === "applied" && (
        <div className="k-note k-note-ok flex flex-wrap items-center justify-between gap-3">
          <p role="status">{result.message} One entry in the change history.</p>
          <button
            type="button"
            className={secondaryButton}
            disabled={busy}
            onClick={() => submit({ intent: "undo", changeId: result.changeId })}
          >
            Undo the whole import
          </button>
        </div>
      )}
      {(result?.stage === "error" || result?.stage === "undone") && (
        <p
          role={result.stage === "undone" && result.ok ? "status" : "alert"}
          className={`k-note ${result.stage === "undone" && result.ok ? "k-note-ok" : "k-note-bad"}`}
        >
          {result.message}
        </p>
      )}

      {step === 1 && (
        <section aria-labelledby="choose-heading" className="k-card">
          <CardHead
            id="choose-heading"
            title="Choose what to import"
            hint={<HelpHint id="import.choose" />}
          />
          <div className="k-cb space-y-4">
            <fieldset className="space-y-1">
              <legend className="k-label">What's in this file</legend>
              {importKinds.map(({ kind: k, label }) => (
                <label key={k} className="flex min-h-11 items-center gap-3">
                  <input
                    type="radio"
                    name="kind"
                    value={k}
                    checked={kind === k}
                    disabled={!allowed[k]}
                    onChange={() => setKind(k)}
                    className="k-check"
                  />
                  {label}
                  {!allowed[k] ? " (your user type can't import these)" : ""}
                </label>
              ))}
            </fieldset>
            <p className="k-hint">{importKinds.find((k) => k.kind === kind)?.hint}</p>
            <div className="space-y-3 rounded-[18px] border border-dashed border-(--fline) bg-(--hover) p-6 text-center">
              <label htmlFor="import-file" className="block font-semibold">
                Choose an Excel or CSV file
              </label>
              <input
                id="import-file"
                type="file"
                accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                className="k-file mx-auto block"
                onChange={async (e) => {
                  const file = e.currentTarget.files?.[0];
                  if (file) loaded(await readFile(file));
                }}
              />
              <p className="text-[0.8125rem] text-(--tx2)">
                <button
                  type="button"
                  className="min-h-11 font-semibold text-(--acct)"
                  onClick={() => downloadTemplate(kind)}
                >
                  Download the {importKinds.find((k) => k.kind === kind)?.label.toLowerCase()} template
                </button>{" "}
                (Excel), with the columns already set up.
              </p>
            </div>
            <details>
              <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-(--acct)">
                Or paste rows copied from a spreadsheet
              </summary>
              <div className="space-y-2 pt-2">
                <label htmlFor="paste" className="k-label">
                  Rows, with the column headings as the first row
                </label>
                <textarea
                  id="paste"
                  value={pasted}
                  onChange={(e) => setPasted(e.target.value)}
                  rows={6}
                  className="k-field"
                />
                <button
                  type="button"
                  className={secondaryButton}
                  onClick={async () => loaded(await readText("pasted rows", pasted))}
                >
                  Use these rows
                </button>
              </div>
            </details>
            {readError && (
              <p role="alert" className="k-err">
                {readError}
              </p>
            )}
          </div>
        </section>
      )}

      {step === 2 && sheet && (
        <section aria-labelledby="match-heading" className="k-card">
          <CardHead
            id="match-heading"
            title="Match your columns"
            hint={<HelpHint id="import.match" />}
            sub={`${sheet.fileName}: ${sheet.rows.length} ${sheet.rows.length === 1 ? "row" : "rows"}. Matched from your column headings; change any that are wrong.`}
          />
          <div className="k-cb space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              {sheet.headings.map((h, i) => (
                // Columns are identified by their position in the file, so the index is the right key.
                // biome-ignore lint/suspicious/noArrayIndexKey: columns have no other identity
                <div key={`${h}-${i}`} className="space-y-1">
                  <label htmlFor={`map-${i}`} className="k-label">
                    {h || `Column ${i + 1}`}
                    <span className="k-hint block font-normal">
                      For example: {sheet.rows.find((r) => r[i])?.[i] ?? "(empty)"}
                    </span>
                  </label>
                  <select
                    id={`map-${i}`}
                    value={mapping[i] ?? ""}
                    onChange={(e) => {
                      const value = e.target.value;
                      setMapping((m) => m.map((f, j) => (j === i ? value : value && f === value ? "" : f)));
                    }}
                    className="k-select"
                  >
                    <option value="">Don't import</option>
                    {fields.map((f) => (
                      <option key={f.key} value={f.key}>
                        {f.label}
                        {f.required ? " (required)" : ""}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
            {missing.length > 0 && (
              <p role="alert" className="k-err">
                Choose a column for: {missing.join(", ")}.
              </p>
            )}
          </div>
          <div className="k-cf">
            <button type="button" className={secondaryButton} onClick={() => setStep(1)}>
              Back
            </button>
            <button
              type="button"
              className="k-btn k-btn-pri"
              disabled={busy || missing.length > 0}
              onClick={() => {
                setFilter("all");
                setStep(3);
                submit({ intent: "check", kind, rows });
              }}
            >
              Check rows
            </button>
          </div>
        </section>
      )}

      {step === 3 && (
        <section aria-labelledby="check-heading" className="k-card">
          <CardHead id="check-heading" title="Check before applying" hint={<HelpHint id="import.check" />} />
          <div className="k-cb space-y-4">
            {!checked ? (
              <p role="status">{busy ? "Checking every row…" : "Nothing to show yet."}</p>
            ) : (
              <>
                <DetailFigures label="Totals">
                  {(kind !== "groups"
                    ? [
                        ["new", checked.summary.newPeople, "new people"],
                        ["updated", checked.summary.updatedPeople, "people updated"],
                        ...(kind === "members" ? [["new", checked.summary.newGroups, "new groups"]] : []),
                        ["unchanged", checked.summary.unchanged, "no change"],
                        ["problem", checked.summary.problems, "rows with problems"],
                      ]
                    : [
                        ["new", checked.summary.newGroups, "new groups"],
                        ["updated", checked.summary.updatedGroups, "groups updated"],
                        ["unchanged", checked.summary.unchanged, "no change"],
                        ["problem", checked.summary.problems, "rows with problems"],
                      ]
                  ).map(([s, n, label]) => (
                    <DetailFigure
                      key={String(label)}
                      label={String(label)}
                      value={Number(n).toLocaleString("en-GB")}
                      bad={s === "problem" && Number(n) > 0}
                    />
                  ))}
                </DetailFigures>
                {checked.summary.problems > 0 && (
                  <p className="k-note k-note-warn">
                    Rows with problems will be skipped. Fix them in your file and import it again, or apply
                    the rest now.
                  </p>
                )}
                <fieldset className="k-chips">
                  <legend className="sr-only">Show</legend>
                  {(["all", "new", "updated", "unchanged", "problem"] as const).map((f) => (
                    <label
                      key={f}
                      className={`k-chip has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-(--focus) ${filter === f ? "on" : ""}`}
                    >
                      <input
                        type="radio"
                        name="filter"
                        className="sr-only"
                        checked={filter === f}
                        onChange={() => setFilter(f)}
                      />
                      {f === "all" ? "All" : statusLabels[f]}
                    </label>
                  ))}
                </fieldset>
                <div className="relative -mx-[18px] overflow-x-auto border-y-[0.5px] border-(--sep) max-[699px]:-mx-4">
                  <table className="k-table">
                    <caption className="sr-only">What happens to each row</caption>
                    <thead>
                      <tr>
                        <th scope="col">Row</th>
                        {kind !== "groups" && <th scope="col">Person</th>}
                        <th scope="col">
                          <Term text={"Group"} />
                        </th>
                        <th scope="col">What happens</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shown.slice(0, 500).map((o) => (
                        <tr key={o.row} className="align-top">
                          <td className="text-(--tx2)">{o.row}</td>
                          {kind !== "groups" && <td data-keep>{o.who}</td>}
                          <td data-keep={kind === "groups" ? true : undefined}>{o.group}</td>
                          <td data-main>
                            <span className={`k-tag mr-2 ${statusClass[o.status]}`}>
                              {statusLabels[o.status]}
                            </span>
                            {o.detail}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="k-hint">
                  Showing {Math.min(shown.length, 500).toLocaleString("en-GB")} of{" "}
                  {shown.length.toLocaleString("en-GB")}{" "}
                  {filter === "all" ? "rows" : `"${statusLabels[filter]}" rows`}.
                </p>
              </>
            )}
          </div>
          <div className="k-cf">
            <button type="button" className={secondaryButton} onClick={() => setStep(2)} disabled={busy}>
              Back
            </button>
            {checked && (
              <button
                type="button"
                className="k-btn k-btn-pri"
                disabled={busy || toApply === 0}
                {...demoLock(visitors, "/admin/people/import")}
                onClick={() => {
                  setStep(1);
                  setSheet(null);
                  submit({ intent: "apply", kind, rows });
                }}
              >
                {toApply === 0
                  ? "Nothing to apply"
                  : `Apply ${toApply.toLocaleString("en-GB")} ${toApply === 1 ? "row" : "rows"}`}
              </button>
            )}
          </div>
        </section>
      )}
    </DetailPage>
  );
}
