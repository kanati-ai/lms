import { useState } from "react";
import { data, useFetcher } from "react-router";
import { DetailPage } from "~/components/detail-parts";
import { secondaryButton } from "~/components/forms";
import { CardHead, KIcon, PhoneHead } from "~/components/kanati";
import { demoLock, useVisitorDemo } from "~/components/visitor-demo";
import {
  FORMATS,
  type Format,
  formatLabel,
  importColumns,
  importExample,
  MAX_IMPORT_ROWS,
} from "~/config/questions";
import { bankImportShape } from "~/config/request-shapes";
import type { FrameHandle } from "~/lib/frame";
import { parseCsv, readSpreadsheet, saveSpreadsheet } from "~/lib/outside/sheets";
import { bankPath } from "~/lib/trail";
import { requireStaff } from "~/server/admin.server";
import { jsonInput } from "~/server/json-input";
import { getBank, type ImportOutcome, importQuestions } from "~/server/questions.server";
import { servicesContext } from "~/server/services";
import { undoAnyChange } from "~/server/user-types.server";
import type { Route } from "./+types/bank-import";

type Loaded = Awaited<ReturnType<typeof loader>>;

// In the Kanati style the top bar carries the page's name and the bank the questions go into.
export const handle: FrameHandle<Loaded> = {
  title: "Import questions from a spreadsheet",
  guides: ["AUT-CRS-HT-07"],
  frame: {
    title: "heading",
    sub: (l) => (l ? `Into ${l.bank.title}` : null),
    trail: (l) => (l ? { path: bankPath(l.bank), name: "Import questions" } : undefined),
  },
};

export function meta() {
  return [{ title: "Import questions | Question banks | Administration" }];
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  await requireStaff(services, request, "courses.manage");
  const bank = await getBank(services.db, params.bankId);
  if (!bank) throw data("That question bank could not be found.", { status: 404 });
  return { bank: { id: bank.id, title: bank.title } };
}

type Result =
  | {
      stage: "checked" | "applied";
      message: string;
      outcomes: ImportOutcome[];
      added: number;
      changeId?: string;
    }
  | { stage: "undone" | "error"; message: string; ok?: boolean };

const MAX_BYTES = 4 * 1024 * 1024;

export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor, access } = await requireStaff(services, request, "courses.manage");
  // Only a body of the right shape is read (app/config/request-shapes.ts); each row is then checked as it is read.
  const input = await jsonInput(request, bankImportShape, MAX_BYTES);
  if (!input.ok)
    return data<Result>(
      {
        stage: "error",
        message:
          input.status === 413
            ? "That's too much to import at once. Split the file."
            : "The rows could not be read. Choose the file again.",
      },
      { status: input.status },
    );
  const body = input.data;
  if (body.intent === "undo") {
    const r = await undoAnyChange(services.db, actor, access, String(body.changeId ?? ""), services.siteName);
    return data<Result>({
      stage: "undone",
      ok: r.ok,
      message: r.ok ? "Import undone: those questions have been removed." : r.message,
    });
  }
  const apply = body.intent === "apply";
  const r = await importQuestions(
    services.db,
    actor,
    params.bankId,
    String(body.format ?? ""),
    body.rows,
    apply,
  );
  if (!r.ok) return data<Result>({ stage: "error", message: r.message }, { status: 400 });
  return data<Result>({
    stage: apply && r.added ? "applied" : "checked",
    message: r.message,
    outcomes: r.outcomes,
    added: r.added,
    changeId: r.changeId,
  });
}

type Rows = Record<string, string>[];

const cell = (v: unknown) => (v === null || v === undefined ? "" : String(v));

function toRows(table: unknown[][]): Rows | string {
  const rows = table.map((r) => r.map(cell)).filter((r) => r.some((c) => c.trim() !== ""));
  if (rows.length < 2) return "The file needs the template's headings and at least one question below them.";
  const [headings = [], ...rest] = rows;
  if (rest.length > MAX_IMPORT_ROWS)
    return `The file has ${rest.length} questions. Import at most ${MAX_IMPORT_ROWS} at a time.`;
  const names = headings.map((h) => h.trim());
  return rest.map((r) => Object.fromEntries(names.map((h, i) => [h, r[i] ?? ""])));
}

async function readFile(file: File): Promise<Rows | string> {
  if (file.size > 10 * 1024 * 1024) return "The file is over 10 MB. Split it into smaller files.";
  if (/\.xlsx$/i.test(file.name)) {
    try {
      return toRows(await readSpreadsheet(file));
    } catch {
      return "That Excel file couldn't be read. Save it again as .xlsx or CSV and try again.";
    }
  }
  if (/\.(csv|txt)$/i.test(file.name)) {
    return toRows(await parseCsv((await file.text()).replace(/^﻿/, "")));
  }
  return "Choose an Excel (.xlsx) or CSV file.";
}

export default function BankImport({ loaderData }: Route.ComponentProps) {
  const visitors = useVisitorDemo();
  const fetcher = useFetcher<typeof action>();
  const result = fetcher.data as Result | undefined;
  const busy = fetcher.state !== "idle";
  const [format, setFormat] = useState<Format>("single");
  const [rows, setRows] = useState<Rows | null>(null);
  const [fileName, setFileName] = useState("");
  const [readError, setReadError] = useState("");
  const submit = (body: object) =>
    fetcher.submit(JSON.stringify(body), { method: "post", encType: "application/json" });

  async function downloadTemplate() {
    const headings = importColumns(format).map((h) => ({ value: h, fontWeight: "bold" as const }));
    const example = importExample(format).map((v) => ({ value: v }));
    await saveSpreadsheet([headings, example], `questions-${format}-template.xlsx`);
  }

  const checked = result && (result.stage === "checked" || result.stage === "applied") ? result : null;
  const bad = checked ? checked.outcomes.filter((o) => o.problems.length).length : 0;

  return (
    <DetailPage>
      {/* Phones have no top bar: the page's name and the bank are here instead. */}
      <PhoneHead title="Import questions from a spreadsheet" sub={`Into ${loaderData.bank.title}`} />

      <section aria-labelledby="choose-heading" className="k-card">
        <CardHead id="choose-heading" title="1. Choose the kind of question" />
        <div className="k-cb space-y-3">
          <fieldset className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            <legend className="sr-only">Kind of question in the file</legend>
            {FORMATS.map((f) => (
              <label
                key={f.format}
                className="flex min-h-11 cursor-pointer items-start gap-3 rounded-2xl bg-(--fill) p-3 has-checked:bg-(--accs) has-checked:shadow-[inset_0_0_0_1.5px_var(--acc)]"
              >
                <input
                  type="radio"
                  name="format"
                  className="k-check mt-0.5"
                  checked={format === f.format}
                  onChange={() => {
                    setFormat(f.format);
                    setRows(null);
                  }}
                />
                <span>
                  <span className="block font-semibold">{f.label}</span>
                  <span className="text-xs text-(--tx2g)">{f.hint}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <p className="text-sm">
            Each kind has its own template.{" "}
            <button
              type="button"
              className="k-btn k-btn-alt k-btn-sm my-1"
              onClick={() => void downloadTemplate()}
            >
              <KIcon name="download" size={16} />
              Download the {formatLabel(format).toLowerCase()} template
            </button>{" "}
            (Excel), with an example row to replace.
          </p>
        </div>
      </section>

      <section aria-labelledby="file-heading" className="k-card">
        <CardHead id="file-heading" title="2. Choose the filled-in file" />
        <div className="k-cb space-y-2">
          <label htmlFor="q-import-file" className="k-label">
            Excel or CSV file of {formatLabel(format).toLowerCase()} questions
          </label>
          <input
            id="q-import-file"
            type="file"
            accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="k-file block"
            onChange={async (e) => {
              const file = e.currentTarget.files?.[0];
              if (!file) return;
              const r = await readFile(file);
              if (typeof r === "string") {
                setReadError(r);
                setRows(null);
                return;
              }
              setReadError("");
              setRows(r);
              setFileName(file.name);
              submit({ intent: "check", format, rows: r });
            }}
          />
          {readError && (
            <p role="alert" className="k-err">
              {readError}
            </p>
          )}
        </div>
      </section>

      <section aria-labelledby="check-heading" className="k-card">
        <CardHead id="check-heading" title="3. Check and add" />
        <div className="k-cb space-y-3">
          {busy && <p role="status">Checking every row…</p>}
          {result && !busy && (
            <p
              role={
                result.stage === "error" || (result.stage === "undone" && !result.ok) || bad
                  ? "alert"
                  : "status"
              }
              className={`k-note ${result.stage === "error" || bad ? "k-note-bad" : "k-note-ok"}`}
            >
              {result.message}
            </p>
          )}
          {result?.stage === "applied" && result.changeId && (
            <button
              type="button"
              className={secondaryButton}
              disabled={busy}
              onClick={() => submit({ intent: "undo", changeId: result.changeId })}
            >
              Undo the whole import
            </button>
          )}
          {checked && checked.stage === "checked" && (
            <>
              <div className="-mx-[18px] overflow-x-auto max-[699px]:-mx-4">
                <table className="k-table min-[700px]:min-w-[560px]">
                  <caption className="sr-only">Each row of {fileName}</caption>
                  <thead>
                    <tr>
                      <th scope="col">Row</th>
                      <th scope="col">Question</th>
                      <th scope="col">What to fix</th>
                    </tr>
                  </thead>
                  <tbody>
                    {checked.outcomes.slice(0, 500).map((o) => (
                      <tr key={o.row} className="align-top">
                        <td>{o.row}</td>
                        <td data-keep>{o.summary || "(not readable)"}</td>
                        <td
                          className={`max-[699px]:pr-4 ${o.problems.length ? "font-semibold text-(--badt)" : "text-(--ok)"}`}
                        >
                          {o.problems.length ? o.problems.join(" ") : "Ready to add"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button
                type="button"
                className="k-btn k-btn-pri"
                disabled={busy || bad > 0 || !rows}
                {...demoLock(visitors, "/admin/courses/banks/x/import")}
                onClick={() => submit({ intent: "apply", format, rows })}
              >
                {bad > 0
                  ? "Fix the rows above first"
                  : `Add ${checked.outcomes.length} question${checked.outcomes.length === 1 ? "" : "s"}`}
              </button>
            </>
          )}
          {!result && !busy && <p className="text-(--tx2)">Choose a file to check it.</p>}
        </div>
      </section>
    </DetailPage>
  );
}
