import { useState } from "react";
import { Link, useFetcher } from "react-router";
import { DetailPage, DetailSummary } from "~/components/detail-parts";
import { input, secondaryButton } from "~/components/forms";
import { CardHead, PhoneHead } from "~/components/kanati";
import { readFile, readText, type Sheet } from "~/components/sheet-file";
import { demoLock, useVisitorDemo } from "~/components/visitor-demo";
import { suggestMapping } from "~/config/import-fields";
import type { FrameHandle } from "~/lib/frame";
import {
  type AddOutcome,
  addGroupPeople,
  checkGroupPeople,
  type NewPerson,
  requireGroupManager,
} from "~/server/group-managers.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/add";

// A detail page (docs/features/next-gen-look.md, "Detail pages"): the top bar names the page and the group. Its
// steps (check the rows, then add them) stay with the rows they act on.
export const handle: FrameHandle<Awaited<ReturnType<typeof loader>> | undefined> = {
  title: "Add several people",
  frame: {
    title: "heading",
    sub: (l) => l?.group.name,
    trail: () => ({ name: "Add several people" }),
  },
};

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `Add several people | ${loaderData?.group.name ?? "Your group"}` }];
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { group } = await requireGroupManager(services, request, params.groupId);
  return { group };
}

type Result =
  | { stage: "checked"; outcomes: AddOutcome[]; rows: NewPerson[] }
  | { stage: "done"; ok: boolean; message: string }
  | { stage: "error"; message: string };

export async function action({ request, context, params }: Route.ActionArgs): Promise<Result> {
  const services = context.get(servicesContext);
  const { actor, group } = await requireGroupManager(services, request, params.groupId);
  const form = await request.formData();
  let rows: NewPerson[] = [];
  try {
    const parsed = JSON.parse(String(form.get("rows") ?? "[]")) as unknown;
    if (Array.isArray(parsed))
      rows = parsed.slice(0, 1001).map((r) => ({
        name: String((r as NewPerson)?.name ?? ""),
        email: String((r as NewPerson)?.email ?? ""),
      }));
  } catch {
    return { stage: "error", message: "The rows could not be read. Try again." };
  }
  if (rows.length === 0) return { stage: "error", message: "There is nobody to add." };
  if (rows.length > 1000) return { stage: "error", message: "Add at most 1,000 people at a time." };
  if (form.get("intent") === "apply") {
    const r = await addGroupPeople(services.db, actor, group.id, rows);
    return { stage: "done", ok: r.ok, message: r.message };
  }
  return { stage: "checked", outcomes: await checkGroupPeople(services.db, rows), rows };
}

/** Name and email columns found by their headings; without headings, the first two columns. */
function peopleFrom(sheet: Sheet): NewPerson[] | string {
  const mapping = suggestMapping("people", sheet.headings);
  const n = mapping.indexOf("name");
  const e = mapping.indexOf("email");
  if (n >= 0 && e >= 0) return sheet.rows.map((r) => ({ name: r[n] ?? "", email: r[e] ?? "" }));
  if (sheet.headings.length >= 2 && /@/.test(sheet.headings[1] ?? ""))
    return [sheet.headings, ...sheet.rows].map((r) => ({ name: r[0] ?? "", email: r[1] ?? "" }));
  return "Name the columns Name and Email, or put names in the first column and email addresses in the second.";
}

export default function AddSeveral({ loaderData }: Route.ComponentProps) {
  const visitors = useVisitorDemo();
  const { group } = loaderData;
  const fetcher = useFetcher<typeof action>();
  const result = fetcher.data;
  const [rows, setRows] = useState<NewPerson[]>([]);
  const [problem, setProblem] = useState("");
  const [pasted, setPasted] = useState("");
  const busy = fetcher.state !== "idle";

  async function use(sheet: Sheet | string) {
    if (typeof sheet === "string") return setProblem(sheet);
    const people = peopleFrom(sheet);
    if (typeof people === "string") return setProblem(people);
    setProblem("");
    setRows(people);
    fetcher.submit({ intent: "check", rows: JSON.stringify(people) }, { method: "post" });
  }

  const toAdd = result?.stage === "checked" ? result.outcomes.filter((o) => o.status === "new").length : 0;
  return (
    <DetailPage narrow>
      <PhoneHead title="Add several people" sub={group.name} />
      <DetailSummary
        label="About adding several people"
        lines={
          <p>
            Use a spreadsheet or paste rows with each person's name and email address. Everyone is added to{" "}
            {group.name} as a learner. Someone who already has an account cannot be added here; ask an
            administrator.
          </p>
        }
      />
      <section className="k-card" aria-labelledby="source-h">
        <CardHead id="source-h" title="The people" />
        <div className="k-cb space-y-4">
          <div className="space-y-2">
            <label htmlFor="add-file" className="k-label">
              An Excel (.xlsx) or CSV file
            </label>
            <input
              id="add-file"
              type="file"
              accept=".xlsx,.csv,.txt,.tsv"
              className="k-file block"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) await use(await readFile(f));
              }}
            />
          </div>
          <div className="space-y-2">
            <label htmlFor="add-paste" className="k-label">
              Or paste rows from a spreadsheet
            </label>
            <textarea
              id="add-paste"
              rows={6}
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              className={input}
            />
            <button
              type="button"
              className={secondaryButton}
              disabled={!pasted.trim() || busy}
              {...demoLock(visitors, "/manage/x/add")}
              onClick={async () => await use(await readText("pasted rows", pasted))}
            >
              Check the pasted rows
            </button>
          </div>
          {problem && (
            <p role="alert" className="k-err">
              {problem}
            </p>
          )}
        </div>
      </section>
      {result?.stage === "error" && (
        <p role="alert" className="k-note k-note-bad">
          {result.message}
        </p>
      )}
      {result?.stage === "done" && (
        <p
          role={result.ok ? "status" : "alert"}
          className={`k-note ${result.ok ? "k-note-ok" : "k-note-bad"}`}
        >
          {result.message}{" "}
          <Link to={`/manage/${group.id}`} className="k-lnk">
            Back to {group.name}
          </Link>
        </p>
      )}
      {result?.stage === "checked" && (
        <section className="k-card" aria-labelledby="check-h">
          <CardHead
            id="check-h"
            title="What will happen"
            sub={`${toAdd} to add, ${result.outcomes.filter((o) => o.status === "problem").length} with problems (not added).`}
          />
          <table className="k-table mt-1">
            <caption className="sr-only">Each row and what will happen</caption>
            <thead>
              <tr>
                <th scope="col">Row</th>
                <th scope="col">Person</th>
                <th scope="col">What will happen</th>
              </tr>
            </thead>
            <tbody>
              {result.outcomes.map((o) => (
                <tr key={o.row}>
                  <td>{o.row}</td>
                  <td data-keep>{o.who}</td>
                  <td className={o.status === "problem" ? "text-(--badt)" : ""}>
                    {o.status === "problem" ? `Problem: ${o.detail}` : o.detail}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="k-cf">
            <button
              type="button"
              className="k-btn k-btn-pri"
              disabled={busy || !result.outcomes.some((o) => o.status === "new")}
              {...demoLock(visitors, "/manage/x/add")}
              onClick={() =>
                fetcher.submit({ intent: "apply", rows: JSON.stringify(rows) }, { method: "post" })
              }
            >
              Add {toAdd} to {group.name}
            </button>
          </div>
        </section>
      )}
    </DetailPage>
  );
}
