import { useEffect, useMemo, useState } from "react";
import { data, Link, useActionData } from "react-router";
import { ViewTabs } from "~/components/admin-list";
import { HelpHint } from "~/components/help-hint";
import { KIcon, PhoneHead } from "~/components/kanati";
import {
  ChangesToCheck,
  changesPanel,
  describeChanges,
  HiddenValues,
  onOff,
  SettingChoice,
  type SettingFields,
  SettingGroup,
  SettingNote,
  SettingRow,
  SettingSwitch,
  SettingsForm,
  SettingText,
  SettingTextArea,
  useSettingControl,
  useSettingsDraft,
} from "~/components/settings-form";
import { Term } from "~/components/term";
import { applyChange, loadSettings, previewChange } from "~/config/store.server";
import type { FrameHandle } from "~/lib/frame";
import { useTerms } from "~/lib/terms";
import { requireStaff } from "~/server/admin.server";
import {
  applyGroupRule,
  type Conflict,
  previewGroupRule,
  type Rule,
  readRule,
} from "~/server/members.server";
import { servicesContext } from "~/server/services";
import { undoAnyChange } from "~/server/user-types.server";
import type { Route } from "./+types/groups-settings";

// Group settings in the settings form of the next-gen look (docs/features/next-gen-look.md, "A settings form"):
// each setting is a row, changes are listed in the Changes panel before they are saved, and each part saves
// through its own place in the configuration model, with the change history and Undo, as before.

/** Import and Add group, as on the Groups list: in the top bar (and under the heading on a phone). */
function GroupsActions() {
  return (
    <>
      <Link to="/admin/groups/import" className="k-btn k-btn-alt">
        <KIcon name="upload" size={16} />
        Import<span className="sr-only"> from a spreadsheet</span>
      </Link>
      <Link to="/admin/groups?add=1" className="k-btn k-btn-pri">
        <KIcon name="plus" size={16} />
        <Term text="Add group" />
      </Link>
    </>
  );
}

export const handle: FrameHandle = {
  title: "Groups",
  guides: ["ADM-PEO-RF-01"],
  frame: {
    title: "heading",
    sub: () => <Term text="Group settings" />,
    actions: () => <GroupsActions />,
    trail: (_, { t }) => ({ name: t("Group settings") }),
    panel: () => changesPanel(),
    panelStarts: "folded",
  },
};

const tabs = [
  { to: "/admin/groups", label: "Groups" },
  { to: "/admin/groups/settings", label: "Group settings" },
];

export function meta() {
  return [{ title: "Group settings | Administration" }];
}

/** The details the welcome email's preview fills its placeholders with. */
const sampleFor = (site: string, baseURL: string) => ({
  name: "Sam Sample",
  firstName: "Sam",
  site,
  group: "Sample Group Ltd",
  signInLink: new URL("/", baseURL).toString(),
});

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  await requireStaff(services, request, "groups.manage");
  const settings = await loadSettings(services.db, services.siteName);
  return {
    rule: await readRule(services.db),
    leadsManage: settings.groupManagers.leadsManage,
    leadWelcome: settings.leadWelcomeEmail,
    sample: sampleFor(settings.site.name, services.baseURL),
  };
}

type Held = Record<string, string>;
type Line = { label: string; before: string; after: string };
type Result =
  | { stage: "saved"; message: string; changeIds: string[] }
  | { stage: "done"; ok: boolean; message: string }
  | { stage: "errors"; values: Held; errors: Record<string, string>; conflicts?: Conflict[] }
  | { stage: "preview"; values: Held; lines: Line[]; also: string[] };

const ruleLabels: Record<Rule, string> = { multiple: "Several groups", single: "One group only" };

/** What each setting is called on its row and in the list of changes. */
const NAMES = {
  membership: "People can be in",
  leadsManage: "Group leads manage their own group",
  leadSubject: "Subject",
  leadBody: "Text",
} as const;

/**
 * The page's settings: each one's name and its value in words. A person in several groups, while switching to one
 * group only, is a setting too: the group they keep, so the list of changes says who leaves which groups.
 */
function fieldsFor(t: (s: string) => string, conflicts: Conflict[]): SettingFields {
  return {
    membership: { label: t(NAMES.membership), words: (v) => t(ruleLabels[v as Rule] ?? v) },
    ...Object.fromEntries(
      conflicts.map((c) => {
        const names = new Map(c.groups.map((g) => [g.id, g.name]));
        return [
          `keep:${c.userId}`,
          {
            label: c.name,
            words: (v: string) =>
              v
                ? `In ${names.get(v) ?? "a group since deleted"} only`
                : `In ${c.groups.map((g) => g.name).join(" and ")}`,
          },
        ];
      }),
    ),
    leadsManage: { label: t(NAMES.leadsManage), words: onOff },
    leadSubject: { label: t(NAMES.leadSubject), inChanges: t("Group lead's welcome email: subject") },
    leadBody: {
      label: t(NAMES.leadBody),
      inChanges: t("Group lead's welcome email: text"),
      words: shorten,
    },
  };
}

/** Several lines of text in the list of changes: its start, on one line. */
const shorten = (v: string) => {
  const line = v.replace(/\s+/g, " ").trim();
  return line.length > 80 ? `${line.slice(0, 80)}…` : line || "Nothing";
};

/** The settings as the page holds them: every value as words. */
function held(rule: Rule, leadsManage: boolean, email: { subject: string; body: string }): Held {
  return {
    membership: rule,
    leadsManage: leadsManage ? "on" : "",
    leadSubject: email.subject,
    leadBody: email.body,
  };
}

/** What the form sent, as the page holds it. */
function sentFrom(form: FormData): Held {
  const out: Held = {
    membership: form.get("membership") === "single" ? "single" : "multiple",
    leadsManage: form.get("leadsManage") === "on" ? "on" : "",
    leadSubject: String(form.get("leadSubject") ?? ""),
    leadBody: String(form.get("leadBody") ?? ""),
  };
  for (const [k, v] of form.entries()) if (k.startsWith("keep:")) out[k] = String(v);
  return out;
}

const keepOf = (values: Held) =>
  Object.fromEntries(
    Object.entries(values)
      .filter(([k, v]) => k.startsWith("keep:") && v)
      .map(([k, v]) => [k.slice(5), v]),
  );

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor, access } = await requireStaff(services, request, "groups.manage");
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  if (intent === "undo") {
    // A save can have changed more than one part; Undo puts each back, the last saved first.
    const ids = String(form.get("changeId") ?? "")
      .split(",")
      .filter(Boolean)
      .reverse();
    let r: { ok: boolean; message: string } = { ok: false, message: "That change could not be found." };
    for (const id of ids) {
      r = await undoAnyChange(services.db, actor, access, id, services.siteName);
      if (!r.ok) break;
    }
    return data<Result>({ stage: "done", ok: r.ok, message: r.message }, { status: r.ok ? 200 : 409 });
  }
  const settings = await loadSettings(services.db, services.siteName);
  const rule = await readRule(services.db);
  const values = sentFrom(form);
  const next: Rule = values.membership === "single" ? "single" : "multiple";
  const keep = keepOf(values);
  const email = { subject: values.leadSubject ?? "", body: values.leadBody ?? "" };
  const emailChanged =
    email.subject !== settings.leadWelcomeEmail.subject || email.body !== settings.leadWelcomeEmail.body;
  const leadsManage = values.leadsManage === "on";
  const refused = (errors: Record<string, string>, conflicts?: Conflict[]) =>
    data<Result>({ stage: "errors", values, errors, ...(conflicts ? { conflicts } : {}) }, { status: 400 });

  // The email is checked first, so nothing is saved while any part would be refused.
  if (emailChanged) {
    const p = await previewChange(services.db, "leadWelcomeEmail", email, services.siteName);
    if (!p.ok)
      return refused(
        Object.fromEntries(
          Object.entries(p.errors).map(([k, m]) => [
            k === "body" ? "leadBody" : k === "subject" ? "leadSubject" : k,
            m,
          ]),
        ),
      );
  }
  if (rule !== next) {
    const p = await previewGroupRule(services.db, next, keep);
    if (!p.ok)
      return refused({ membership: p.message }, "conflicts" in p && p.conflicts ? p.conflicts : undefined);
  }

  if (intent === "apply") {
    const ids: string[] = [];
    if (rule !== next) {
      const r = await applyGroupRule(services.db, actor, next, keep);
      if (!r.ok)
        return refused({ membership: r.message }, "conflicts" in r && r.conflicts ? r.conflicts : undefined);
      ids.push(r.changeId);
    }
    if (leadsManage !== settings.groupManagers.leadsManage) {
      const r = await applyChange(
        services.db,
        actor,
        "groupManagers",
        { leadsManage },
        { siteName: services.siteName },
      );
      if (!r.ok) return refused({ leadsManage: Object.values(r.errors)[0] ?? "That could not be saved." });
      if (r.changeId) ids.push(r.changeId);
    }
    if (emailChanged) {
      const r = await applyChange(services.db, actor, "leadWelcomeEmail", email, {
        siteName: services.siteName,
      });
      if (!r.ok) return refused({ leadBody: Object.values(r.errors)[0] ?? "That could not be saved." });
      if (r.changeId) ids.push(r.changeId);
    }
    return data<Result>({
      stage: "saved",
      changeIds: ids,
      message: ids.length ? "Group settings saved." : "Nothing had changed, so nothing was saved.",
    });
  }

  // Sent before the page's scripts loaded: the page shows what will change, to check before saving.
  const before = held(rule, settings.groupManagers.leadsManage, settings.leadWelcomeEmail);
  const lines = describeChanges(
    fieldsFor((s) => s, []),
    before,
    values,
  );
  const also =
    rule !== next
      ? (((await previewGroupRule(services.db, next, keep)) as { lines?: string[] }).lines ?? [])
      : [];
  return data<Result>({
    stage: "preview",
    values,
    lines,
    // Who leaves which groups; the rule's own line is already in the list of changes.
    also: also.filter((l) => !l.startsWith("People can be in")),
  });
}

/** Fills an email's placeholders with the sample details, as the email sent fills them with a person's. */
const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{([^{}]*)\}/g, (whole, key: string) => values[key] ?? whole);

export default function GroupSettings({ loaderData }: Route.ComponentProps) {
  const result = useActionData<typeof action>() as Result | undefined;
  const { t, terms } = useTerms();
  const found = result?.stage === "errors" ? result.conflicts : undefined;
  const conflicts = useMemo(() => found ?? [], [found]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `t` is made afresh each time; it changes with `terms`
  const fields = useMemo(() => fieldsFor(t, conflicts), [conflicts, terms]);
  const saved = useMemo(
    () => held(loaderData.rule, loaderData.leadsManage, loaderData.leadWelcome),
    [loaderData.rule, loaderData.leadsManage, loaderData.leadWelcome],
  );
  const draft = useSettingsDraft({
    fields,
    saved,
    start: result?.stage === "errors" || result?.stage === "preview" ? result.values : undefined,
    clearOn: result?.stage === "saved" ? result : null,
  });
  // Each person who must keep one group starts with the group they joined first, listed as a change.
  const set = draft.set;
  useEffect(() => {
    for (const c of conflicts) set(`keep:${c.userId}`, c.keep);
  }, [conflicts, set]);

  const said =
    result?.stage === "saved"
      ? {
          ok: true,
          message: result.changeIds.length ? (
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
  const sample = loaderData.sample;
  return (
    <div className="k-page st-page">
      <PhoneHead title={<Term text="Groups" />} sub={<Term text="Group settings" />}>
        <GroupsActions />
      </PhoneHead>
      <div className="k-tools">
        <span className="flex-1" />
        <ViewTabs title="Groups" tabs={tabs} />
      </div>
      {result?.stage === "preview" && (
        <>
          <ChangesToCheck lines={result.lines} cancelTo="/admin/groups/settings">
            <HiddenValues values={result.values} />
          </ChangesToCheck>
          {result.also.length > 0 && (
            <ul className="st-lead">
              {result.also.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          )}
        </>
      )}
      <SettingsForm
        draft={draft}
        errors={result?.stage === "errors" ? result.errors : undefined}
        result={said}
        undo={
          result?.stage === "saved" && result.changeIds.length
            ? { changeId: result.changeIds.join(",") }
            : null
        }
      >
        <SettingGroup title={t("Group rules")} hint={<HelpHint id="groups.membership" />}>
          <SettingRow
            field="membership"
            group
            help={t("With one group only, joining a group takes a person out of any other.")}
          >
            <SettingChoice
              options={(["multiple", "single"] as const).map((r) => ({ value: r, label: t(ruleLabels[r]) }))}
            />
          </SettingRow>
          {conflicts.length > 0 && (
            <>
              <SettingNote>
                <p>
                  {t(
                    "These people are in more than one group. Choose the group each of them keeps; they leave the others when you save.",
                  )}
                </p>
              </SettingNote>
              {conflicts.map((c) => (
                <SettingRow key={c.userId} field={`keep:${c.userId}`} group help={c.email}>
                  <KeepChoice conflict={c} />
                </SettingRow>
              ))}
            </>
          )}
        </SettingGroup>
        <SettingGroup title={t("Group managers")}>
          <SettingRow
            field="leadsManage"
            help={t(
              "On: whoever is a group's lead manages it, without being added separately. Off: only people added as managers on the group's page.",
            )}
          >
            <SettingSwitch />
          </SettingRow>
        </SettingGroup>
        <SettingGroup title={t("Group lead's welcome email")}>
          <SettingNote>
            <p>
              {t(
                "Sent to a group's lead when you choose to: from the Groups list, or when adding a group or setting its lead.",
              )}{" "}
              Placeholders filled in for each person: {"{name}, {firstName}, {site}, {group}, {signInLink}"}.
            </p>
          </SettingNote>
          <SettingRow field="leadSubject">
            <SettingText />
          </SettingRow>
          <SettingRow field="leadBody" wide>
            <SettingTextArea rows={9} />
          </SettingRow>
          <SettingRow label="With sample details, it reads" wide>
            <div className="rounded-xl bg-(--fill) p-3">
              <p className="font-semibold">{fill(draft.values.leadSubject ?? "", sample)}</p>
              <p className="whitespace-pre-line">{fill(draft.values.leadBody ?? "", sample)}</p>
            </div>
          </SettingRow>
        </SettingGroup>
      </SettingsForm>
    </div>
  );
}

/**
 * The group one person keeps when switching to one group only: one radio for each of their groups. Before scripts
 * load the group they joined first is chosen, as nothing else could choose it.
 */
function KeepChoice({ conflict }: { conflict: Conflict }) {
  const c = useSettingControl();
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const value = c.value || (ready ? "" : conflict.keep);
  return (
    <div
      role="radiogroup"
      aria-labelledby={c.labelId}
      aria-describedby={c.describedBy}
      className="grid gap-1"
    >
      {conflict.groups.map((g, i) => (
        <label key={g.id} className="flex min-h-11 items-center gap-3">
          <input
            type="radio"
            name={c.name}
            value={g.id}
            checked={value === g.id}
            onChange={() => c.set(g.id)}
            className="h-5 w-5 accent-(--accf)"
          />
          {g.name}
          {i === 0 ? " (joined first)" : ""}
        </label>
      ))}
    </div>
  );
}
