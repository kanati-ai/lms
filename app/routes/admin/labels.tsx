import { useMemo } from "react";
import { data, Link } from "react-router";
import { HelpHint } from "~/components/help-hint";
import { PhoneHead } from "~/components/kanati";
import {
  ChangesToCheck,
  changesPanel,
  describeChanges,
  HiddenValues,
  type SettingFields,
  SettingGroup,
  SettingNote,
  SettingRow,
  SettingsForm,
  SettingText,
  useSettingsDraft,
} from "~/components/settings-form";
import { menuPermission } from "~/config/admin-menu";
import {
  defaultLabels,
  type Labels,
  labelsSchema,
  relabel,
  STANDARD,
  TERM_KEYS,
  type TermKey,
  termsFrom,
} from "~/config/labels";
import { applyChange, loadSettings } from "~/config/store.server";
import type { FrameHandle } from "~/lib/frame";
import { requireStaff } from "~/server/admin.server";
import { servicesContext } from "~/server/services";
import { undoAnyChange } from "~/server/user-types.server";
import type { Route } from "./+types/labels";

// A settings form of the next-gen look (docs/features/next-gen-look.md, "A settings form"): each word is a row,
// changes are listed in the Changes panel before they are saved, and saving goes through the configuration model
// with the change history and undo, as it always has.
export const handle: FrameHandle = {
  title: "Labels",
  guides: ["ADM-SET-HT-02"],
  frame: { title: "heading", sub: () => "Settings", panel: () => changesPanel(), panelStarts: "folded" },
};

export function meta() {
  return [{ title: "Labels | Administration" }];
}

// The sample sentence; {name} stands for a group's own name, which Labels never changes.
const SAMPLE =
  "Tom Tate was added to the group {name}. Their group lead has been told, and the course's exam gives a certificate.";

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  await requireStaff(services, request, menuPermission("/admin/labels"));
  return { labels: (await loadSettings(services.db, services.siteName)).labels };
}

const oneKey = (k: TermKey) => `${k}.one`;
const manyKey = (k: TermKey) => `${k}.many`;

/** Every word on the page, in its order: for each standard word, the site's word for one, then for many. */
const FIELDS: SettingFields = Object.fromEntries(
  TERM_KEYS.flatMap((k) => {
    const words = (standard: string) => (v: string) => v.trim() || `the standard word (${standard})`;
    return [
      [
        oneKey(k),
        { label: `Your word for one ${STANDARD[k].one.toLowerCase()}`, words: words(STANDARD[k].one) },
      ],
      [
        manyKey(k),
        { label: `Your word for many ${STANDARD[k].many.toLowerCase()}`, words: words(STANDARD[k].many) },
      ],
    ];
  }),
);

function held(labels: Labels): Record<string, string> {
  return Object.fromEntries(
    TERM_KEYS.flatMap((k) => [
      [oneKey(k), labels[k].one],
      [manyKey(k), labels[k].many],
    ]),
  );
}

function valuesFrom(form: FormData): Labels {
  const out = defaultLabels();
  for (const k of TERM_KEYS)
    out[k] = {
      one: String(form.get(oneKey(k)) ?? "").trim(),
      many: String(form.get(manyKey(k)) ?? "").trim(),
    };
  return out;
}

/** The labels as the page holds them, back in the shape the configuration model keeps. */
function labelsOf(values: Record<string, string>): Labels {
  const out = defaultLabels();
  for (const k of TERM_KEYS)
    out[k] = { one: (values[oneKey(k)] ?? "").trim(), many: (values[manyKey(k)] ?? "").trim() };
  return out;
}

type Line = { label: string; before: string; after: string };
type Result =
  | { stage: "preview"; values: Record<string, string>; lines: Line[] }
  | { stage: "errors"; values: Record<string, string>; errors: Record<string, string> }
  | { stage: "saved"; message: string; changeId: string | null }
  | { stage: "done"; ok: boolean; message: string };

/** A mistake about a pair of words shows on the row of the word for one. */
function errorsOf(issues: { path: PropertyKey[]; message: string }[]): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    const [k, part] = issue.path.map(String);
    errors[k ? `${k}.${part === "many" ? "many" : "one"}` : "_"] ??= issue.message;
  }
  return errors;
}

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor, access } = await requireStaff(services, request, menuPermission("/admin/labels"));
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  if (intent === "undo") {
    const r = await undoAnyChange(
      services.db,
      actor,
      access,
      String(form.get("changeId")),
      services.siteName,
    );
    return data<Result>({ stage: "done", ok: r.ok, message: r.message }, { status: r.ok ? 200 : 409 });
  }
  // "Back to standard words", sent before scripts load: every word blank, to check before saving.
  const values = intent === "standard" ? defaultLabels() : valuesFrom(form);
  const parsed = labelsSchema.safeParse(values);
  if (!parsed.success)
    return data<Result>(
      { stage: "errors", values: held(values), errors: errorsOf(parsed.error.issues) },
      { status: 400 },
    );
  if (intent === "apply") {
    const r = await applyChange(services.db, actor, "labels", parsed.data, { siteName: services.siteName });
    if (!r.ok)
      return data<Result>({ stage: "errors", values: held(values), errors: r.errors }, { status: 400 });
    return data<Result>({
      stage: "saved",
      changeId: r.changeId,
      message: r.changeId
        ? "Labels saved. The new words show across the site."
        : "Nothing had changed, so nothing was saved.",
    });
  }
  const before = (await loadSettings(services.db, services.siteName)).labels;
  const after = held(parsed.data);
  return data<Result>({
    stage: "preview",
    values: after,
    lines: describeChanges(FIELDS, held(before), after),
  });
}

export default function LabelsPage({ loaderData, actionData }: Route.ComponentProps) {
  const result = actionData as Result | undefined;
  const saved = useMemo(() => held(loaderData.labels), [loaderData.labels]);
  const draft = useSettingsDraft({
    fields: FIELDS,
    saved,
    start: result?.stage === "errors" || result?.stage === "preview" ? result.values : undefined,
    clearOn: result?.stage === "saved" ? result : null,
  });
  // The sample reads as the words on the page do now, saved or not, so a change can be seen before it is saved.
  const sample = relabel(SAMPLE, termsFrom(labelsOf(draft.values))).replace("{name}", "Tate Group");
  const standard = TERM_KEYS.every((k) => !draft.values[oneKey(k)] && !draft.values[manyKey(k)]);
  const said =
    result?.stage === "saved"
      ? {
          ok: true,
          message: result.changeId ? (
            <>
              {result.message} It is in the <Link to="/admin/history">change history</Link>.
            </>
          ) : (
            result.message
          ),
        }
      : result?.stage === "done"
        ? { ok: result.ok, message: result.message }
        : null;

  return (
    <div className="k-page st-page">
      <PhoneHead title="Labels" />
      <p className="st-lead">
        The words the site uses for its main things, in the menus, page titles, lists, learner pages and
        reports. Emails keep the standard words for now. Leave a word blank for the standard word. Names
        people have typed, such as a group's name, never change.
      </p>
      {result?.stage === "preview" && (
        <ChangesToCheck lines={result.lines} cancelTo="/admin/labels">
          <HiddenValues values={result.values} />
        </ChangesToCheck>
      )}
      <SettingsForm
        draft={draft}
        errors={result?.stage === "errors" ? result.errors : undefined}
        result={said}
        undo={result?.stage === "saved" && result.changeId ? { changeId: result.changeId } : null}
      >
        {TERM_KEYS.map((k, i) => (
          <SettingGroup
            key={k}
            title={STANDARD[k].one}
            hint={i === 0 ? <HelpHint id="labels.words" /> : undefined}
          >
            <SettingRow field={oneKey(k)} help={`Standard: ${STANDARD[k].one}.`}>
              <SettingText placeholder={STANDARD[k].one} />
            </SettingRow>
            <SettingRow field={manyKey(k)} help={`Standard: ${STANDARD[k].many}.`}>
              <SettingText placeholder={STANDARD[k].many} />
            </SettingRow>
          </SettingGroup>
        ))}
        <SettingGroup title="How it reads">
          <SettingNote>
            <p data-labels-sample="">"{sample}"</p>
          </SettingNote>
          <SettingRow
            label="Back to standard words"
            help="Every word blank, so the site uses its own words again. Listed as changes before you save."
          >
            <button
              type="submit"
              name="intent"
              value="standard"
              className="k-btn k-btn-alt"
              disabled={standard}
              onClick={(e) => {
                // With scripts, the standard words are changes on the page like any other, listed before saving.
                e.preventDefault();
                for (const k of TERM_KEYS) {
                  draft.set(oneKey(k), "");
                  draft.set(manyKey(k), "");
                }
              }}
            >
              Back to standard words
            </button>
          </SettingRow>
        </SettingGroup>
      </SettingsForm>
    </div>
  );
}
