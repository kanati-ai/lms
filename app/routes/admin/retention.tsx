import type { ReactNode } from "react";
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
  SettingSelect,
  SettingsForm,
  useSettingsDraft,
} from "~/components/settings-form";
import { menuPermission } from "~/config/admin-menu";
import {
  PURCHASES_INFO,
  periodLabel,
  RETENTION_CHOICES,
  RETENTION_INFO,
  RETENTION_KEYS,
  type Retention,
  type RetentionKey,
  retentionSchema,
} from "~/config/retention";
import { applyChange, loadSettings } from "~/config/store.server";
import type { FrameHandle } from "~/lib/frame";
import { requireStaff } from "~/server/admin.server";
import { retentionPreview, retentionSample } from "~/server/retention.server";
import { servicesContext } from "~/server/services";
import { undoAnyChange } from "~/server/user-types.server";
import type { Route } from "./+types/retention";

// A settings form of the next-gen look (docs/features/next-gen-look.md, "A settings form"): each kind of record is
// a row with its period, changes are listed in the Changes panel before they are saved, and saving goes through
// the configuration model with the change history and undo, as it always has.
export const handle: FrameHandle = {
  title: "Data retention",
  guides: ["ADM-SEC-RF-02", "ADM-SEC-HT-05"],
  frame: { title: "heading", sub: () => "Settings", panel: () => changesPanel(), panelStarts: "folded" },
};

export function meta() {
  return [{ title: "Data retention | Administration" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  await requireStaff(services, request, menuPermission("/admin/retention"));
  const settings = await loadSettings(services.db, services.siteName);
  const show = new URL(request.url).searchParams.get("show") === "1";
  return {
    retention: settings.retention,
    keepDays: settings.sessions.keepDays,
    next: await retentionPreview(services.db, settings.retention),
    sample: show ? await retentionSample(services.db, settings.retention) : null,
    integrations: Boolean(services.integrations),
  };
}

/** Each period as the page holds it: its months, or "keep". */
type Held = Record<string, string>;

/** The settings the page lists, in its order: purchase records only while the Integrations package is on. */
function fieldsFor(integrations: boolean): SettingFields {
  const words = (v: string) => (v === "keep" || v === "" ? "Keep" : periodLabel(Number(v)));
  return {
    ...Object.fromEntries(RETENTION_KEYS.map((k) => [k, { label: RETENTION_INFO[k].label, words }])),
    ...(integrations ? { purchases: { label: PURCHASES_INFO.label, words } } : {}),
  };
}

function held(r: Retention, integrations: boolean): Held {
  const one = (m: number | null | undefined) => (m === null ? "keep" : String(m));
  return {
    ...Object.fromEntries(RETENTION_KEYS.map((k) => [k, one(r[k])])),
    ...(integrations ? { purchases: one(r.purchases === undefined ? 72 : r.purchases) } : {}),
  };
}

function valuesFrom(form: FormData, current: Retention): Retention {
  const out = {} as Record<string, number | null>;
  for (const k of RETENTION_KEYS) {
    const v = String(form.get(k) ?? "keep");
    out[k] = v === "keep" ? null : Number(v);
  }
  // Purchase records (decision 42): on the form only while the Integrations package is on; kept as they are otherwise.
  const p = form.get("purchases");
  out.purchases = p === null ? (current.purchases ?? 72) : p === "keep" ? null : Number(p);
  return out as Retention;
}

type Line = { label: string; before: string; after: string };
type Result =
  | { stage: "preview"; values: Held; lines: Line[] }
  | { stage: "errors"; values: Held; errors: Record<string, string> }
  | { stage: "saved"; message: string; changeId: string | null }
  | { stage: "done"; ok: boolean; message: string };

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor, access } = await requireStaff(services, request, menuPermission("/admin/retention"));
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
  const integrations = Boolean(services.integrations);
  const before = (await loadSettings(services.db, services.siteName)).retention;
  const values = valuesFrom(form, before);
  const parsed = retentionSchema.safeParse(values);
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const issue of parsed.error.issues) errors[String(issue.path[0] ?? "_")] ??= issue.message;
    return data<Result>({ stage: "errors", values: held(values, integrations), errors }, { status: 400 });
  }
  if (intent === "apply") {
    const r = await applyChange(services.db, actor, "retention", parsed.data, {
      siteName: services.siteName,
    });
    if (!r.ok)
      return data<Result>(
        { stage: "errors", values: held(values, integrations), errors: r.errors },
        { status: 400 },
      );
    return data<Result>({
      stage: "saved",
      changeId: r.changeId,
      message: r.changeId
        ? "Data retention saved. The next clear-out uses the new periods."
        : "Nothing had changed, so nothing was saved.",
    });
  }
  // Sent before the page's scripts loaded: the page shows what will change, to check before saving.
  const after = held(parsed.data, integrations);
  return data<Result>({
    stage: "preview",
    values: after,
    lines: describeChanges(fieldsFor(integrations), held(before, integrations), after),
  });
}

/** The choices for a period: the months on offer, and Keep for all but the email log, which is always cleared. */
function periods(k: RetentionKey | "purchases") {
  return [
    ...RETENTION_CHOICES.map((m) => ({ value: String(m), label: periodLabel(m) })),
    ...(k === "emailLog" ? [] : [{ value: "keep", label: "Keep" }]),
  ];
}

/** The help hints beside the kinds of record that need one (docs/hints/settings.yaml). */
const RETENTION_HELP: Partial<Record<RetentionKey, ReactNode>> = {
  learning: <HelpHint id="retention.learning" />,
  unusedAccounts: <HelpHint id="retention.accounts" />,
  examAnswers: <HelpHint id="retention.answers" />,
};

/** A row's one line of help: what the records are, then what happens to them. */
function about(info: { about: string; after: string }, hint?: ReactNode) {
  return (
    <>
      {info.about}. Then: {info.after}. {hint}
    </>
  );
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export default function RetentionPage({ loaderData, actionData }: Route.ComponentProps) {
  const { next, sample, keepDays, integrations } = loaderData;
  const result = actionData as Result | undefined;
  const fields = useMemo(() => fieldsFor(integrations), [integrations]);
  const saved = useMemo(() => held(loaderData.retention, integrations), [loaderData.retention, integrations]);
  const draft = useSettingsDraft({
    fields,
    saved,
    // Drawn again after the form was sent before scripts loaded: the form holds what was sent.
    start: result?.stage === "errors" || result?.stage === "preview" ? result.values : undefined,
    clearOn: result?.stage === "saved" ? result : null,
  });
  const going = RETENTION_KEYS.filter((k) => (next[k] ?? 0) > 0);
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
  const row = (k: RetentionKey) => (
    <SettingRow key={k} field={k} help={about(RETENTION_INFO[k], RETENTION_HELP[k])}>
      <SettingSelect options={periods(k)} />
    </SettingRow>
  );

  return (
    <div className="k-page st-page">
      <PhoneHead title="Data retention" />
      <p className="st-lead">
        How long records are kept before they are deleted automatically. The clear-out runs every hour, and
        each one that deletes anything is recorded in the audit log. The starting values are suggestions only:
        set your own to match your privacy notice.
      </p>
      {result?.stage === "preview" && (
        <ChangesToCheck lines={result.lines} cancelTo="/admin/retention">
          <HiddenValues values={result.values} />
        </ChangesToCheck>
      )}
      <SettingsForm
        draft={draft}
        errors={result?.stage === "errors" ? result.errors : undefined}
        result={said}
        undo={result?.stage === "saved" && result.changeId ? { changeId: result.changeId } : null}
        after={
          <SettingGroup title="Next clear-out" hint={<HelpHint id="retention.next" />}>
            <SettingNote>
              {going.length === 0 ? (
                <p>Nothing is due to be deleted at the moment.</p>
              ) : (
                <>
                  <p>
                    Within the hour:{" "}
                    {going.map((k, i) => (
                      <span key={k}>
                        {i > 0 ? "; " : ""}
                        {RETENTION_INFO[k].label.toLowerCase()}: {next[k]}
                      </span>
                    ))}
                    .
                  </p>
                  {sample ? (
                    <ul className="mt-1 list-disc pl-5">
                      {sample.map((s) => (
                        <li key={`${s.kind}-${s.text}`}>
                          {s.kind}: {s.text}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p>
                      <Link to="?show=1" className="k-lnk">
                        See what will go
                      </Link>
                    </p>
                  )}
                </>
              )}
            </SettingNote>
          </SettingGroup>
        }
      >
        <SettingGroup title="Learning">
          {(["learning", "examAnswers", "reviewComments"] as const).map(row)}
        </SettingGroup>
        <SettingGroup title="People">
          {row("unusedAccounts")}
          <SettingRow label="Sign-ins and learning time" help="Devices and sign-in times.">
            <span className="flex flex-col items-end text-right">
              {plural(keepDays, "day", "days")}
              <Link to="/admin/sign-in" className="k-lnk">
                Set on Sign-in and sessions
              </Link>
            </span>
          </SettingRow>
        </SettingGroup>
        <SettingGroup title="The site's own records">
          {row("emailLog")}
          {row("audit")}
          {integrations && (
            <SettingRow field="purchases" help={about(PURCHASES_INFO)}>
              <SettingSelect options={periods("purchases")} />
            </SettingRow>
          )}
        </SettingGroup>
      </SettingsForm>
    </div>
  );
}
