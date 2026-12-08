import { useMemo } from "react";
import { data, Form, Link, useNavigation } from "react-router";
import { PhoneHead } from "~/components/kanati";
import {
  ChangesToCheck,
  changesPanel,
  describeChanges,
  HiddenValues,
  onOff,
  type SettingFields,
  SettingGroup,
  SettingRow,
  SettingSwitch,
  SettingsForm,
  SettingText,
  useSettingControl,
  useSettingsDraft,
} from "~/components/settings-form";
import { menuPermission } from "~/config/admin-menu";
import { type AiSettings, aiSchema, RECOMMENDED_MODEL } from "~/config/ai";
import { applyChange, loadSettings } from "~/config/store.server";
import type { FrameHandle } from "~/lib/frame";
import { integrationsTrail } from "~/lib/trail";
import { requireStaff } from "~/server/admin.server";
import { keyHint, removeKey, saveKey, testConnection } from "~/server/ai.server";
import { requireFreshProof } from "~/server/fresh-proof.server";
import { servicesContext } from "~/server/services";
import { undoAnyChange } from "~/server/user-types.server";
import type { Route } from "./+types/ai";

// Reached from the Integrations home (decision 47), as "AI built into this site". A settings form of the next-gen
// look (docs/features/next-gen-look.md, "A settings form"): the key is a row like the others, but its words in the
// list of changes never hold the key itself.
export const handle: FrameHandle = {
  title: "AI",
  guides: ["ADM-AIS-HT-01"],
  frame: {
    title: "heading",
    sub: () => "Settings",
    trail: () => integrationsTrail(),
    panel: () => changesPanel(),
    panelStarts: "folded",
  },
};

export function meta() {
  return [{ title: "AI | Administration" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  await requireStaff(services, request, menuPermission("/admin/ai"));
  return { ai: (await loadSettings(services.db, services.siteName)).ai, hint: await keyHint(services.db) };
}

type Line = { label: string; before: string; after: string };
type Result =
  | { stage: "preview"; values: Record<string, string>; lines: Line[]; key: boolean }
  | { stage: "errors"; values: Record<string, string>; errors: Record<string, string> }
  | { stage: "saved"; message: string; changeId: string | null }
  | { stage: "done"; ok: boolean; message: string }
  | { stage: "tested"; ok: boolean; message: string };

const valuesFrom = (form: FormData): AiSettings => ({
  // "on" from the switch; "1" from a form made before the page moved to the settings form.
  on: form.get("on") === "on" || form.get("on") === "1",
  model: String(form.get("model") ?? "").trim(),
});

/** The settings as the page holds them: every value as words. The key is never held, only what is typed. */
const held = (a: AiSettings): Record<string, string> => ({ on: a.on ? "on" : "", model: a.model, key: "" });

/** What each setting is called, and its value in words. A key reads only as "a new key", never as itself. */
function fieldsFor(hint: string): SettingFields {
  return {
    on: { label: "Use AI on this site", words: onOff },
    key: {
      label: "Anthropic API key",
      words: (v) => (v.trim() ? "A new key" : hint ? `The saved key, ending ${hint}` : "No key"),
    },
    model: { label: "Model", words: (v) => v || `The recommended model (${RECOMMENDED_MODEL})` },
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor, access } = await requireStaff(services, request, menuPermission("/admin/ai"));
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
  if (intent === "remove-key") {
    await removeKey(services.db, actor);
    return data<Result>({ stage: "done", ok: true, message: "The key has been removed." });
  }
  const values = valuesFrom(form);
  const key = String(form.get("key") ?? "");
  const shown = { ...held(values) };
  const parsed = aiSchema.safeParse(values);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return data<Result>(
      {
        stage: "errors",
        values: shown,
        errors: { [String(issue?.path[0] ?? "model")]: issue?.message ?? "Check the settings." },
      },
      { status: 400 },
    );
  }
  // The check uses the model on the form, saved or not.
  if (intent === "test") {
    const r = await testConnection(services.db, services.secret, parsed.data);
    return data<Result>({ stage: "tested", ...r });
  }
  if (intent === "apply") {
    if (key.trim()) {
      // A new key for an AI service asks for fresh proof of who is setting it (ASVS 4.0.3 V4.3.3).
      await requireFreshProof(services, request, new URL(request.url).pathname);
      const k = await saveKey(services.db, services.secret, actor, key);
      if (!k.ok)
        return data<Result>({ stage: "errors", values: shown, errors: { key: k.message } }, { status: 400 });
    }
    const r = await applyChange(services.db, actor, "ai", parsed.data, { siteName: services.siteName });
    if (!r.ok) return data<Result>({ stage: "errors", values: shown, errors: r.errors }, { status: 400 });
    return data<Result>({
      stage: "saved",
      changeId: r.changeId,
      message:
        r.changeId || key.trim()
          ? `AI saved.${key.trim() ? " The key is stored encrypted and is not shown again." : ""}`
          : "Nothing had changed, so nothing was saved.",
    });
  }
  // Sent before the page's scripts loaded: what will change, to check before saving. A key typed is not sent
  // back to the page; it is asked for again beside Save.
  const before = held((await loadSettings(services.db, services.siteName)).ai);
  const fields = fieldsFor(await keyHint(services.db));
  const lines = describeChanges(fields, before, { ...held(parsed.data), key: key.trim() ? "typed" : "" });
  return data<Result>({ stage: "preview", values: held(parsed.data), lines, key: Boolean(key.trim()) });
}

/** The key, typed into a field that never shows it. */
function KeyField({ placeholder }: { placeholder: string }) {
  const c = useSettingControl();
  return (
    <input
      id={c.id}
      name={c.name}
      type="password"
      autoComplete="new-password"
      className="k-field st-text"
      value={c.value}
      placeholder={placeholder}
      aria-describedby={c.describedBy}
      aria-invalid={c.invalid ? true : undefined}
      onChange={(e) => c.set(e.target.value)}
    />
  );
}

export default function AiPage({ loaderData, actionData }: Route.ComponentProps) {
  const busy = useNavigation().state !== "idle";
  const { ai, hint } = loaderData;
  const result = actionData as Result | undefined;
  const fields = useMemo(() => fieldsFor(hint), [hint]);
  const saved = useMemo(() => held(ai), [ai]);
  const draft = useSettingsDraft({
    fields,
    saved,
    start: result?.stage === "errors" || result?.stage === "preview" ? result.values : undefined,
    clearOn: result?.stage === "saved" ? result : null,
  });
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
      {/* Phones have no top bar: the page's name is here instead. */}
      <PhoneHead title="AI" />
      <p className="st-lead">
        The site uses Claude, from Anthropic. It works fully with AI switched off. What AI can do is limited
        to what the signed-in person may do, and every change it proposes is previewed and approved by a
        person.
      </p>
      <p className="st-lead">
        This page is for Claude built into the site, using one key for the whole site: your organisation pays
        Anthropic for each request. No feature uses the key yet, apart from Test the connection; it will power
        AI features in the site as they arrive. For people to use their own Claude app with this site instead,
        paid for by their own Claude plan, see{" "}
        <a href="/admin/claude" className="k-lnk">
          Connect Claude
        </a>
        .
      </p>
      {result?.stage === "preview" && (
        <ChangesToCheck lines={result.lines} cancelTo="/admin/ai">
          <HiddenValues values={{ on: result.values.on ?? "", model: result.values.model ?? "" }} />
          {result.key && (
            <p className="st-check-t">
              <label htmlFor="ai-key-again">Paste the key again to save it</label>{" "}
              <input
                id="ai-key-again"
                name="key"
                type="password"
                autoComplete="new-password"
                className="k-field st-text"
              />
            </p>
          )}
        </ChangesToCheck>
      )}
      <SettingsForm
        draft={draft}
        errors={result?.stage === "errors" ? result.errors : undefined}
        result={said}
        undo={result?.stage === "saved" && result.changeId ? { changeId: result.changeId } : null}
        after={
          <SettingGroup title="The connection">
            <SettingRow
              label="Test the connection"
              help={
                <>
                  Asks Claude for a short answer with the saved key and the model above, saved or not.
                  {result?.stage === "tested" && (
                    <b role={result.ok ? "status" : "alert"} className={`block ${result.ok ? "" : "k-err"}`}>
                      {result.message}
                    </b>
                  )}
                </>
              }
            >
              <Form method="post">
                <input type="hidden" name="intent" value="test" />
                <input type="hidden" name="on" value={draft.values.on ?? ""} />
                <input type="hidden" name="model" value={draft.values.model ?? ""} />
                <button type="submit" className="k-btn k-btn-alt" disabled={busy}>
                  Test the connection
                </button>
              </Form>
            </SettingRow>
            {hint && (
              <SettingRow
                label={`The saved key, ending ${hint}`}
                help="Removing it stops every use of AI that needs it, straight away."
              >
                <Form method="post">
                  <input type="hidden" name="intent" value="remove-key" />
                  <button type="submit" className="k-btn k-btn-alt st-risky" disabled={busy}>
                    Remove the saved key
                  </button>
                </Form>
              </SettingRow>
            )}
          </SettingGroup>
        }
      >
        <SettingGroup title="Claude on this site">
          <SettingRow field="on">
            <SettingSwitch />
          </SettingRow>
          <SettingRow
            field="key"
            help={`${hint ? `Key saved, ending ${hint}. ` : ""}Stored encrypted and never shown again.`}
          >
            <KeyField placeholder={hint ? "Enter a new one to replace it" : "Paste the key"} />
          </SettingRow>
          <SettingRow field="model" help="Leave blank for the recommended model.">
            <SettingText placeholder={RECOMMENDED_MODEL} />
          </SettingRow>
        </SettingGroup>
      </SettingsForm>
    </div>
  );
}
