import { type ReactNode, useState } from "react";
import { data, Form, Link, useNavigation } from "react-router";
import { input } from "~/components/forms";
import { KIcon, PhoneHead } from "~/components/kanati";
import { SettingGroup } from "~/components/settings-form";
import { menuPermission } from "~/config/admin-menu";
import {
  describeFieldChanges,
  describeFormat,
  FIELD_TYPE_LABELS,
  FIELD_TYPES,
  FILL,
  FILL_LABELS,
  type FieldDef,
  newFieldKey,
  PURPOSE_LABELS,
  PURPOSES,
  profileFieldsSchema,
} from "~/config/profile-fields";
import { applyChange, loadSettings } from "~/config/store.server";
import type { FrameHandle } from "~/lib/frame";
import { requireStaff } from "~/server/admin.server";
import { servicesContext } from "~/server/services";
import { undoAnyChange } from "~/server/user-types.server";
import type { Route } from "./+types/profile-fields";

type Loaded = Awaited<ReturnType<typeof loader>>;

function AddField() {
  return (
    <Link to="?add=1" className="k-btn k-btn-pri">
      <KIcon name="plus" size={16} />
      Add a field
    </Link>
  );
}

// The top bar names the page and holds Add a field while no field is open for editing. The page is a list of
// records drawn in the next-gen look's tiles and rows (docs/features/profile-fields.md): adding, changing,
// moving and retiring a field each show the change to check before it is applied, as before.
export const handle: FrameHandle<Loaded> = {
  title: "Profile fields",
  guides: ["ADM-PEO-HT-12", "ADM-PEO-RF-03"],
  frame: {
    title: "heading",
    actions: (l) => (l && !l.adding && !l.edit ? <AddField /> : null),
  },
};

export function meta() {
  return [{ title: "Profile fields | Administration" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  await requireStaff(services, request, menuPermission("/admin/profile-fields"));
  const fields = (await loadSettings(services.db, services.siteName)).profileFields.fields;
  const url = new URL(request.url);
  return { fields, edit: url.searchParams.get("edit") ?? "", adding: url.searchParams.get("add") === "1" };
}

type Result =
  | { stage: "preview"; fields: FieldDef[]; lines: string[] }
  | { stage: "saved"; message: string; changeId: string | null }
  | { stage: "error"; message: string; values?: Record<string, string> }
  | { stage: "undone"; ok: boolean; message: string };

/** One field from the edit form. */
function fieldFrom(form: FormData, existing: FieldDef | undefined): FieldDef {
  const type = String(form.get("type") ?? "text") as FieldDef["type"];
  return {
    key: existing?.key ?? newFieldKey(),
    label: String(form.get("label") ?? ""),
    type,
    help: String(form.get("help") ?? ""),
    options:
      type === "choice" || type === "choices"
        ? String(form.get("options") ?? "")
            .split(/\r?\n/)
            .map((o) => o.trim())
            .filter(Boolean)
        : [],
    format: type === "text" ? String(form.get("format") ?? "").trim() : "",
    purpose: (type === "text" || type === "date"
      ? String(form.get("purpose") ?? "")
      : "") as FieldDef["purpose"],
    required: form.get("required") === "on",
    unique: form.get("unique") === "on",
    fill: String(form.get("fill") ?? "admin") as FieldDef["fill"],
    personal: form.get("personal") === "on",
    retired: existing?.retired ?? false,
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor, access } = await requireStaff(services, request, menuPermission("/admin/profile-fields"));
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const current = (await loadSettings(services.db, services.siteName)).profileFields.fields;
  const fail = (message: string, values?: Record<string, string>) =>
    data<Result>({ stage: "error", message, values }, { status: 400 });

  if (intent === "undo") {
    const r = await undoAnyChange(
      services.db,
      actor,
      access,
      String(form.get("changeId")),
      services.siteName,
    );
    return data<Result>({ stage: "undone", ok: r.ok, message: r.message }, { status: r.ok ? 200 : 409 });
  }
  if (intent === "apply") {
    let proposed: unknown;
    try {
      proposed = JSON.parse(String(form.get("fields") ?? "[]"));
    } catch {
      return fail("The change could not be read. Try again.");
    }
    const r = await applyChange(
      services.db,
      actor,
      "profileFields",
      { fields: proposed },
      { siteName: services.siteName },
    );
    if (!r.ok) return fail(Object.values(r.errors).join(" "));
    return data<Result>({
      stage: "saved",
      message: "Saved. Listed in the change history.",
      changeId: r.changeId,
    });
  }

  // Everything else proposes a new list of fields, shown for checking before it is applied.
  const key = String(form.get("key") ?? "");
  const at = current.findIndex((f) => f.key === key);
  let next = [...current];
  if (intent === "save") {
    const f = fieldFrom(form, current[at]);
    next = at >= 0 ? current.map((x, i) => (i === at ? f : x)) : [...current, f];
  } else if (intent === "up" || intent === "down") {
    const to = intent === "up" ? at - 1 : at + 1;
    if (at < 0 || to < 0 || to >= current.length) return fail("That field cannot move further.");
    [next[at], next[to]] = [next[to] as FieldDef, next[at] as FieldDef];
  } else if (intent === "retire" || intent === "restore") {
    if (at < 0) return fail("That field could not be found.");
    next = current.map((x, i) => (i === at ? { ...x, retired: intent === "retire" } : x));
  } else {
    return fail("That action is not recognised.");
  }
  const checked = profileFieldsSchema.safeParse({ fields: next });
  if (!checked.success)
    return fail(
      checked.error.issues.map((i) => i.message).join(" "),
      Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)])),
    );
  return data<Result>({
    stage: "preview",
    fields: checked.data.fields,
    lines: describeFieldChanges({ fields: current }, { fields: checked.data.fields }),
  });
}

const muted = "text-(--tx2)";

export default function ProfileFields({ loaderData, actionData }: Route.ComponentProps) {
  const { fields, edit, adding } = loaderData;
  const result = actionData as Result | undefined;
  const busy = useNavigation().state !== "idle";
  const editing = fields.find((f) => f.key === edit);
  const showForm = adding || Boolean(editing) || (result?.stage === "error" && Boolean(result.values));
  return (
    <div className="k-page st-page st-page-wide">
      <nav aria-label="Where you are" className="flex items-center gap-2 text-[0.8125rem]">
        <Link to="/admin/people" className="k-lnk">
          People
        </Link>
        <span aria-hidden="true" className="text-(--tx2)">
          ›
        </span>
      </nav>
      <PhoneHead title="Profile fields">{!showForm && <AddField />}</PhoneHead>
      <p className="st-lead">
        Your own fields on each person's record, such as a membership number or job role. They appear on the
        person's page, in People, in imports and exports, in reports, and can decide who may take a course.
      </p>
      {result?.stage === "preview" && (
        <div role="status" className="st-grp st-check">
          <p className="st-check-t">Check this change before applying it:</p>
          <ul className="st-chg-list">
            {result.lines.map((l) => (
              <li key={l} className="st-chg">
                <p className="st-chg-t">{l}</p>
              </li>
            ))}
          </ul>
          <div className="st-acts">
            <Link to="?" className="k-btn k-btn-alt">
              Cancel
            </Link>
            <Form method="post" action="?">
              <input type="hidden" name="intent" value="apply" />
              <input type="hidden" name="fields" value={JSON.stringify(result.fields)} />
              <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
                Apply
              </button>
            </Form>
          </div>
        </div>
      )}
      {result?.stage === "saved" && (
        <div className="st-bar" data-save-result="">
          <p className="st-bar-n" role="status">
            {result.message}
          </p>
          {result.changeId && (
            <Form method="post">
              <input type="hidden" name="intent" value="undo" />
              <input type="hidden" name="changeId" value={result.changeId} />
              <button type="submit" className="k-btn k-btn-alt st-bar-b" disabled={busy}>
                Undo
              </button>
            </Form>
          )}
        </div>
      )}
      {result?.stage === "undone" && result.ok && (
        <div className="st-bar" data-save-result="">
          <p className="st-bar-n" role="status">
            {result.message}
          </p>
        </div>
      )}
      {(result?.stage === "error" || (result?.stage === "undone" && !result.ok)) && (
        <div role="alert" className="st-bad mx-0!">
          <p>{result.message}</p>
        </div>
      )}
      {showForm && (
        <FieldForm
          key={editing?.key ?? "new"}
          field={editing}
          values={result?.stage === "error" ? result.values : undefined}
          busy={busy}
        />
      )}
      <SettingGroup title="Fields">
        {fields.length === 0 ? (
          <p className="st-gnote">No fields yet. Add your first with Add a field.</p>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="k-table">
              <caption className="sr-only">Profile fields, in order</caption>
              <thead>
                <tr>
                  {["Field", "Type", "Who fills it in", "Required"].map((h) => (
                    <th
                      key={h}
                      scope="col"
                      data-wide={h === "Who fills it in" || h === "Required" ? true : undefined}
                    >
                      {h}
                    </th>
                  ))}
                  <th scope="col">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {fields.map((f, i) => (
                  <tr key={f.key} className={f.retired ? muted : ""}>
                    <td data-main>
                      <span className="font-semibold">{f.label}</span>
                      <span className="k-em2 block">
                        {[
                          f.retired ? "Retired" : "",
                          f.unique ? "Unique" : "",
                          f.format ? `Format: ${describeFormat(f.format)}` : "",
                          f.personal ? "Personal: encrypted, hidden from reports" : "",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </td>
                    <td>{FIELD_TYPE_LABELS[f.type]}</td>
                    <td data-wide>{FILL_LABELS[f.fill]}</td>
                    <td data-wide>{f.required ? "Yes" : "No"}</td>
                    <td className="pr-3!">
                      <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
                        <Link to={`?edit=${f.key}`} className="k-lnk min-h-10 content-center">
                          Edit<span className="sr-only"> {f.label}</span>
                        </Link>
                        {(
                          [
                            ["up", "Move up", i > 0],
                            ["down", "Move down", i < fields.length - 1],
                            [f.retired ? "restore" : "retire", f.retired ? "Bring back" : "Retire", true],
                          ] as const
                        ).map(([intent, text, show]) =>
                          show ? (
                            <Form key={intent} method="post">
                              <input type="hidden" name="intent" value={intent} />
                              <input type="hidden" name="key" value={f.key} />
                              <button
                                type="submit"
                                className="min-h-10 text-[0.8125rem] font-semibold text-(--acct)"
                                disabled={busy}
                              >
                                {text}
                                <span className="sr-only"> {f.label}</span>
                              </button>
                            </Form>
                          ) : null,
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="st-gnote border-t border-(--hair2) pt-2">
          A field with values cannot be removed or change type; retire it instead, and its values are kept.
          Every change can be undone from the change history.
        </p>
      </SettingGroup>
    </div>
  );
}

/** One setting of the field being added or changed: its name and help on the left, its control on the right. */
function Row({
  id,
  name,
  help,
  wide = false,
  children,
}: {
  id: string;
  name: string;
  help?: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={wide ? "st-row st-row-wide" : "st-row"}>
      <div className="st-lb">
        <label htmlFor={id} className="st-name">
          {name}
        </label>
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

function FieldForm({
  field,
  values,
  busy,
}: {
  field?: FieldDef;
  values?: Record<string, string>;
  busy: boolean;
}) {
  const v = (k: string, fallback: string) => values?.[k] ?? fallback;
  const [type, setType] = useState(v("type", field?.type ?? "text"));
  const choice = type === "choice" || type === "choices";
  const check = (name: string, on: boolean) => (values ? values[name] === "on" : on);
  return (
    <SettingGroup title={field ? `Edit: ${field.label}` : "Add a field"}>
      <Form method="post">
        <input type="hidden" name="intent" value="save" />
        <input type="hidden" name="key" value={field?.key ?? ""} />
        <Row id="pf-label" name="Name">
          <input
            id="pf-label"
            name="label"
            required
            maxLength={60}
            defaultValue={v("label", field?.label ?? "")}
            className={`${input} st-text`}
          />
        </Row>
        <Row id="pf-type" name="Type">
          <select
            id="pf-type"
            name="type"
            value={type}
            onChange={(e) => setType(e.target.value)}
            className="k-select st-select"
          >
            {FIELD_TYPES.map((t) => (
              <option key={t} value={t}>
                {FIELD_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </Row>
        <Row id="pf-help" name="Help text" help="Shown with the field wherever it is filled in.">
          <input
            id="pf-help"
            name="help"
            maxLength={200}
            defaultValue={v("help", field?.help ?? "")}
            aria-describedby="pf-help-help"
            className={`${input} st-text`}
          />
        </Row>
        {choice && (
          <div className="st-deps">
            <Row id="pf-options" name="Choices, one per line" wide>
              <textarea
                id="pf-options"
                name="options"
                rows={5}
                defaultValue={v("options", field?.options.join("\n") ?? "")}
                className={`${input} st-area`}
              />
            </Row>
          </div>
        )}
        {type === "text" && (
          <div className="st-deps">
            <Row
              id="pf-format"
              name="Format (optional)"
              help="A is any letter, 9 any digit, anything else exactly as written. For example AA999999 means two letters then six digits."
            >
              <input
                id="pf-format"
                name="format"
                maxLength={40}
                defaultValue={v("format", field?.format ?? "")}
                aria-describedby="pf-format-help"
                className={`${input} st-text`}
              />
            </Row>
          </div>
        )}
        {(type === "text" || type === "date") && (
          <div className="st-deps">
            <Row
              id="pf-purpose"
              name="What it asks for"
              help="When it is something about the person, saying what lets browsers and password managers fill it in."
            >
              <select
                id="pf-purpose"
                name="purpose"
                defaultValue={v("purpose", field?.purpose ?? "")}
                aria-describedby="pf-purpose-help"
                className="k-select st-select"
              >
                {PURPOSES.filter((p) => type === "text" || p === "" || p === "bday").map((p) => (
                  <option key={p} value={p}>
                    {PURPOSE_LABELS[p]}
                  </option>
                ))}
              </select>
            </Row>
          </div>
        )}
        <Row id="pf-fill" name="Who fills it in">
          <select
            id="pf-fill"
            name="fill"
            defaultValue={v("fill", field?.fill ?? "admin")}
            className="k-select st-select"
          >
            {FILL.map((f) => (
              <option key={f} value={f}>
                {FILL_LABELS[f]}
              </option>
            ))}
          </select>
        </Row>
        {(
          [
            ["required", "Required", "", field?.required ?? false],
            ["unique", "No two people may have the same value", "", field?.unique ?? false],
            [
              "personal",
              "Personal or sensitive",
              "Kept encrypted, hidden from reports and the file for AI.",
              field?.personal ?? false,
            ],
          ] as const
        ).map(([name, text, help, on]) => (
          <Row key={name} id={`pf-${name}`} name={text} help={help || undefined}>
            <input
              id={`pf-${name}`}
              type="checkbox"
              name={name}
              defaultChecked={check(name, on)}
              aria-describedby={help ? `pf-${name}-help` : undefined}
              className="k-switch"
            />
          </Row>
        ))}
        <div className="st-acts pt-3">
          <Link to="?" className="k-btn k-btn-alt">
            Cancel
          </Link>
          <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
            Review
          </button>
        </div>
      </Form>
    </SettingGroup>
  );
}
