import { asc } from "drizzle-orm";
import { useMemo } from "react";
import { data, Link, redirect, useNavigation } from "react-router";
import { HelpHint } from "~/components/help-hint";
import { PhoneHead } from "~/components/kanati";
import { AskFirst } from "~/components/popup";
import {
  ChangesToCheck,
  changesPanel,
  onOff,
  SettingDependents,
  type SettingFields,
  SettingGroup,
  SettingNote,
  SettingRow,
  SettingSelect,
  SettingStepper,
  SettingSwitch,
  SettingsForm,
  SettingText,
  useSettingsDraft,
} from "~/components/settings-form";
import { menuPermission } from "~/config/admin-menu";
import type { Settings } from "~/config/model";
import { allUserTypes, offeredUserTypes } from "~/config/permissions";
import { applyChange, loadSettings, previewChange } from "~/config/store.server";
import { groups } from "~/db/schema";
import type { FrameHandle } from "~/lib/frame";
import { useTerms } from "~/lib/terms";
import { requireStaff } from "~/server/admin.server";
import { signedInNow, signOutEveryone } from "~/server/devices.server";
import { requireFreshProof } from "~/server/fresh-proof.server";
import { servicesContext } from "~/server/services";
import { currentSession } from "~/server/session.server";
import { hasAdminRights } from "~/server/sign-in-check.server";
import { undoAnyChange } from "~/server/user-types.server";
import type { Route } from "./+types/sign-in";

// The reference page for the settings form of the next-gen look (docs/features/next-gen-look.md, "A settings
// form"): every setting is a row with its control, changes are listed in the Changes panel before they are saved,
// and saving goes through the configuration model with the change history and undo, as it always has.
export const handle: FrameHandle = {
  title: "Sign-in and sessions",
  guides: ["ADM-SEC-RF-01", "ADM-SEC-HT-02", "ADM-SEC-HT-03", "ADM-SEC-HT-04"],
  frame: { title: "heading", sub: () => "Settings", panel: () => changesPanel(), panelStarts: "folded" },
};

export function meta() {
  return [{ title: "Sign-in and sessions | Administration" }];
}

type Rules = Settings["sessions"];

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  await requireStaff(services, request, menuPermission("/admin/sign-in"));
  const settings = await loadSettings(services.db, services.siteName);
  return {
    rules: settings.sessions,
    // Every user type the site offers, for the second sign-in check (decision 0034).
    // Those with administration rights always have it (ASVS 4.0.3 V4.3.1): their switch shows on and can't be changed.
    types: offeredUserTypes(settings.userTypes.custom, settings.demo.on).map((t) => ({
      key: t.key,
      label: t.label,
      locked: hasAdminRights(t.key, settings.userTypes.custom),
    })),
    groups: await services.db
      .select({ id: groups.id, name: groups.name })
      .from(groups)
      .orderBy(asc(groups.name)),
    now: await signedInNow(services.db),
  };
}

/** The form's values as the configuration model expects them. */
function rulesFrom(form: FormData) {
  const n = (k: string) => Number(form.get(k));
  const idle = (k: string) => (form.get(k) === "" || form.get(k) === null ? null : n(k));
  return {
    learnerDays: n("learnerDays"),
    staffHours: n("staffHours"),
    learnerIdleMinutes: idle("learnerIdleMinutes"),
    staffIdleMinutes: n("staffIdleMinutes"),
    linkMinutes: n("linkMinutes"),
    selfSignUp: form.get("selfSignUp") === "on",
    domains: String(form.get("domains") ?? "")
      .split(/[\s,;]+/)
      .map((d) => d.trim().replace(/^@/, ""))
      .filter(Boolean),
    signUpGroupId: String(form.get("signUpGroupId") ?? ""),
    keepDays: n("keepDays"),
    checkTypes: form.getAll("checkTypes").map(String),
  };
}

type Line = { label: string; before: string; after: string };
type Result =
  | { stage: "preview"; values: Rules; lines: Line[] }
  | { stage: "errors"; values: ReturnType<typeof rulesFrom>; errors: Record<string, string> }
  | { stage: "saved"; message: string; changeId: string | null }
  | { stage: "done"; ok: boolean; message: string };

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor, access, sessionId } = await requireStaff(
    services,
    request,
    menuPermission("/admin/sign-in"),
  );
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
  // Signing everyone out and changing how people sign in are among the riskiest actions: they ask for fresh proof of
  // who is doing them (ASVS 4.0.3 V4.3.3). Undo and the check of changes before saving do not.
  if (intent === "everyone" || intent === "apply")
    await requireFreshProof(services, request, "/admin/sign-in");
  if (intent === "everyone") {
    const r = await signOutEveryone(services.db, actor, sessionId);
    return data<Result>({ stage: "done", ok: r.ok, message: r.message });
  }
  const settings = await loadSettings(services.db, services.siteName);
  const typeNames = new Map(allUserTypes(settings.userTypes.custom).map((t) => [t.key, t.label]));
  const values = rulesFrom(form);
  // User types with administration rights always have it, so only the others are kept as chosen.
  values.checkTypes = values.checkTypes.filter(
    (k) => typeNames.has(k) && !hasAdminRights(k, settings.userTypes.custom),
  );
  const groupNames = new Map(
    (await services.db.select({ id: groups.id, name: groups.name }).from(groups)).map((g) => [g.id, g.name]),
  );
  if (values.signUpGroupId && !groupNames.has(values.signUpGroupId))
    return data<Result>(
      { stage: "errors", values, errors: { signUpGroupId: "That group could not be found." } },
      { status: 400 },
    );
  if (intent === "apply") {
    const r = await applyChange(services.db, actor, "sessions", values, { siteName: services.siteName });
    if (!r.ok) return data<Result>({ stage: "errors", values, errors: r.errors }, { status: 400 });
    // Switching the second check on for their own user type applies to this sign-in too (decision 0034): they set
    // it up now, while signed in, and the set-up page says the settings were saved.
    if (r.changeId && (await currentSession(services, request)).check !== "passed")
      throw redirect("/sign-in/check?saved=sessions&next=%2Fadmin%2Fsign-in");
    return data<Result>({
      stage: "saved",
      changeId: r.changeId,
      message: r.changeId ? "Sign-in and sessions saved." : "Nothing had changed, so nothing was saved.",
    });
  }
  // Sent before the page's scripts loaded: the page shows what will change, to check before saving.
  const p = await previewChange(services.db, "sessions", values, services.siteName);
  if (!p.ok) return data<Result>({ stage: "errors", values, errors: p.errors }, { status: 400 });
  const lines = p.changes.map((c) => ({
    label: NAMES[c.field as keyof typeof NAMES] ?? c.label,
    before: show(c.field, c.before, groupNames, typeNames),
    after: show(c.field, c.after, groupNames, typeNames),
  }));
  return data<Result>({ stage: "preview", values: p.after as Rules, lines });
}

/** What each setting is called on its row and in the list of changes. */
const NAMES = {
  learnerDays: "Learners stay signed in for",
  staffHours: "Staff stay signed in for",
  learnerIdleMinutes: "Sign learners out after no activity",
  staffIdleMinutes: "Sign staff out after no activity",
  linkMinutes: "A sign-in link works for",
  selfSignUp: "People can sign themselves up",
  domains: "Email domains for self sign-up",
  signUpGroupId: "They become learners in this group",
  keepDays: "Keep sign-ins and learning time for",
  checkTypes: "Multi-factor authentication (MFA) for",
} as const;

const days = (d: number) =>
  d % 365 === 0 ? (d === 365 ? "1 year" : `${d / 365} years`) : d === 1 ? "1 day" : `${d} days`;
const minutes = (m: number | null) =>
  m === null
    ? "Never"
    : m % 1440 === 0
      ? m === 1440
        ? "1 day"
        : `${m / 1440} days`
      : m % 60 === 0
        ? m === 60
          ? "1 hour"
          : `${m / 60} hours`
        : m === 1
          ? "1 minute"
          : `${m} minutes`;
const hours = (h: number) => (h === 1 ? "1 hour" : `${h} hours`);
const keep = (d: number) =>
  d === 90 ? "3 months" : d === 180 ? "6 months" : d % 365 === 0 ? days(d) : `${d} days`;

/** A setting's value in words, for the changes shown before scripts load. */
function show(
  field: string,
  value: unknown,
  groupNames: Map<string, string>,
  typeNames: Map<string, string>,
): string {
  switch (field) {
    case "learnerDays":
      return days(Number(value));
    case "staffHours":
      return hours(Number(value));
    case "learnerIdleMinutes":
    case "staffIdleMinutes":
      return minutes(value as number | null);
    case "linkMinutes":
      return minutes(Number(value));
    case "keepDays":
      return keep(Number(value));
    case "selfSignUp":
      return value ? "On" : "Off";
    case "domains":
      return (value as string[]).join(", ") || "None";
    case "checkTypes":
      return (value as string[]).map((k) => typeNames.get(k) ?? k).join(", ") || "Nobody";
    case "signUpGroupId":
      return value ? (groupNames.get(String(value)) ?? "(a deleted group)") : "None";
    default:
      return String(value);
  }
}

/** Choices for each setting; the saved value is always offered, even if it is not one of these. */
const CHOICES = {
  learnerDays: [1, 7, 14, 30],
  staffHours: [1, 2, 4, 8, 12],
  idle: [15, 30, 60, 120, 240, 480, 1440, 10_080],
  staffIdle: [5, 10, 15, 30],
  keepDays: [90, 180, 365, 730, 1095, 1825, 3650],
};
const choices = (list: number[], current: number | null, words: (n: number) => string, never = false) => [
  ...(never ? [{ value: "", label: "Never" }] : []),
  ...(current === null || list.includes(current) ? list : [...list, current].sort((a, b) => a - b)).map(
    (n) => ({ value: String(n), label: words(n) }),
  ),
];

/** The key a user type's switch is held under on the page; the form sends them all as `checkTypes`. */
const checkKey = (type: string) => `checkTypes:${type}`;

type Shape = Omit<Rules, "checkTypes"> & { checkTypes: string[] };

/** The settings as the page holds them: every value as words, each user type's switch on its own. */
function held(r: Shape, types: { key: string; locked: boolean }[]): Record<string, string> {
  const number = (n: number | null) => (n === null ? "" : String(n));
  return {
    learnerDays: number(r.learnerDays),
    staffHours: number(r.staffHours),
    learnerIdleMinutes: number(r.learnerIdleMinutes),
    staffIdleMinutes: number(r.staffIdleMinutes),
    linkMinutes: number(r.linkMinutes),
    selfSignUp: r.selfSignUp ? "on" : "",
    domains: r.domains.join(", "),
    signUpGroupId: r.signUpGroupId,
    keepDays: number(r.keepDays),
    ...Object.fromEntries(
      types.map((t) => [checkKey(t.key), t.locked || r.checkTypes.includes(t.key) ? "on" : ""]),
    ),
  };
}

export default function SignInPage({ loaderData, actionData }: Route.ComponentProps) {
  const { rules, groups: groupList, now, types } = loaderData;
  const result = actionData as Result | undefined;
  const busy = useNavigation().state !== "idle";
  const { terms, t } = useTerms();

  // biome-ignore lint/correctness/useExhaustiveDependencies: `t` is made afresh each time; it changes with `terms`
  const fields = useMemo((): SettingFields => {
    const groupNames = new Map(groupList.map((g) => [g.id, g.name]));
    const whole = (words: (n: number) => string) => (v: string) => (v === "" ? "Nothing" : words(Number(v)));
    return {
      learnerDays: { label: NAMES.learnerDays, words: whole(days) },
      staffHours: { label: NAMES.staffHours, words: whole(hours) },
      learnerIdleMinutes: {
        label: NAMES.learnerIdleMinutes,
        words: (v) => minutes(v === "" ? null : Number(v)),
      },
      staffIdleMinutes: { label: NAMES.staffIdleMinutes, words: (v) => minutes(v === "" ? null : Number(v)) },
      linkMinutes: { label: NAMES.linkMinutes, words: whole(minutes) },
      ...Object.fromEntries(
        types.map((type) => [
          checkKey(type.key),
          { label: type.label, inChanges: `${NAMES.checkTypes} ${type.label}`, words: onOff },
        ]),
      ),
      selfSignUp: { label: NAMES.selfSignUp, words: onOff },
      domains: { label: NAMES.domains, words: (v) => v.trim() || "None" },
      signUpGroupId: {
        label: t(NAMES.signUpGroupId),
        words: (v) => (v ? (groupNames.get(v) ?? "(a deleted group)") : "None"),
      },
      keepDays: { label: NAMES.keepDays, words: whole(keep) },
    };
  }, [types, groupList, terms]);
  const saved = useMemo(() => held(rules, types), [rules, types]);
  const draft = useSettingsDraft({
    fields,
    saved,
    // Drawn again after the form was sent before scripts loaded: the form holds what was sent.
    start: result?.stage === "errors" || result?.stage === "preview" ? held(result.values, types) : undefined,
    clearOn: result?.stage === "saved" ? result : null,
  });
  // A user type that has the check but is no longer offered here keeps it: nothing on this page takes it away.
  const unlisted = rules.checkTypes.filter((k) => !types.some((type) => type.key === k));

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
      <PhoneHead title="Sign-in and sessions" />
      <p className="st-lead">
        How people get in, and how long they stay in. People sign in with a link sent to their email; there
        are no passwords.
      </p>
      {result?.stage === "preview" && (
        <ChangesToCheck lines={result.lines} cancelTo="/admin/sign-in">
          <HiddenRules rules={result.values} />
        </ChangesToCheck>
      )}
      <SettingsForm
        draft={draft}
        errors={result?.stage === "errors" ? result.errors : undefined}
        result={said}
        undo={result?.stage === "saved" && result.changeId ? { changeId: result.changeId } : null}
        after={
          <SettingGroup title="Signed in now">
            <SettingRow
              label={`${now.people} ${now.people === 1 ? "person" : "people"} on ${now.devices} ${
                now.devices === 1 ? "device" : "devices"
              }`}
              help="Signing everyone out leaves you signed in. They each need a new emailed link."
            >
              <AskFirst
                label="Sign everyone out (except you)"
                openerClassName="k-btn k-btn-alt st-risky"
                disabled={busy}
                title="Sign everyone out except you?"
                says="Everyone else is signed out on every device straight away. They each need a new emailed link to sign in again."
                confirm="Sign everyone out"
                fields={{ intent: "everyone" }}
              />
            </SettingRow>
          </SettingGroup>
        }
      >
        <SettingGroup title="Staying signed in" hint={<HelpHint id="sign-in.staying" />}>
          <SettingRow field="learnerDays" help="On a device they have signed in on.">
            <SettingSelect options={choices(CHOICES.learnerDays, rules.learnerDays, days)} />
          </SettingRow>
          <SettingRow
            field="staffHours"
            help="Staff means anyone whose user type has administration rights, including group managers. At most 12 hours."
          >
            <SettingSelect options={choices(CHOICES.staffHours, rules.staffHours, hours)} />
          </SettingRow>
          <SettingRow field="learnerIdleMinutes">
            <SettingSelect options={choices(CHOICES.idle, rules.learnerIdleMinutes, minutes, true)} />
          </SettingRow>
          <SettingRow
            field="staffIdleMinutes"
            help="At most 30 minutes. Shorter times are safer on shared computers."
          >
            <SettingSelect options={choices(CHOICES.staffIdle, rules.staffIdleMinutes, minutes)} />
          </SettingRow>
        </SettingGroup>
        <SettingGroup title="Sign-in links" hint={<HelpHint id="sign-in.links" />}>
          <SettingRow
            field="linkMinutes"
            help="Each link works once, for at most 10 minutes. After that the person asks for a new one."
          >
            <SettingStepper min={5} max={10} step={5} unit={{ one: "minute", many: "minutes" }} />
          </SettingRow>
        </SettingGroup>
        <SettingGroup title="Multi-factor authentication (MFA)">
          <SettingNote>
            <p>
              After the emailed sign-in link, people of the user types switched on here also type a six-digit
              code from an authenticator app on their phone, or use a passkey or security key. Someone who
              gets into their email still can't get into the site. Every user type with administration rights
              always has it, so those switches can't be turned off.
            </p>
            <details className="st-more">
              <summary>When you switch a user type on</summary>
              <ul>
                <li>
                  The next time each of them opens a page, they set up their app: scan a QR code, type a code,
                  and keep ten backup codes. If it is your own user type, you do this straight after saving,
                  so have your phone ready.
                </li>
                <li>From then on, every sign-in asks for a code from the app.</li>
                <li>
                  Switching it off stops the code being asked for. Their app stays set up, so switching it on
                  again asks for a code with no new set-up.
                </li>
                <li>
                  If someone loses their phone and their backup codes, open their page under People and press
                  Reset MFA. They set up their app again at their next sign-in.
                </li>
              </ul>
            </details>
          </SettingNote>
          {types.map((type) => (
            <SettingRow
              key={type.key}
              field={checkKey(type.key)}
              help={type.locked ? "Always on: this user type has administration rights." : undefined}
            >
              <SettingSwitch name="checkTypes" value={type.key} locked={type.locked} />
            </SettingRow>
          ))}
          {unlisted.map((k) => (
            <input key={k} type="hidden" name="checkTypes" value={k} />
          ))}
        </SettingGroup>
        <SettingGroup title="Who can get a sign-in link" hint={<HelpHint id="sign-in.self" />}>
          <SettingRow
            field="selfSignUp"
            help="Off: only people added by an administrator, a group manager or an import."
          >
            <SettingSwitch />
          </SettingRow>
          <SettingDependents show={draft.values.selfSignUp === "on"}>
            <SettingRow
              field="domains"
              help="Separated by commas. Each must match exactly: example.org does not cover staff.example.org. Everyone else is told to ask their administrator."
            >
              <SettingText placeholder="example.org, example.com" />
            </SettingRow>
            <SettingRow field="signUpGroupId">
              <SettingSelect
                options={[
                  { value: "", label: "None" },
                  ...groupList.map((g) => ({ value: g.id, label: g.name })),
                ]}
              />
            </SettingRow>
          </SettingDependents>
        </SettingGroup>
        <SettingGroup title="Records" hint={<HelpHint id="sign-in.records" />}>
          <SettingRow
            field="keepDays"
            help="Older records are deleted automatically. Say so in your privacy notice."
          >
            <SettingSelect options={choices(CHOICES.keepDays, rules.keepDays, keep)} />
          </SettingRow>
        </SettingGroup>
      </SettingsForm>
    </div>
  );
}

/** The same values again, for the Save of a form that was sent before scripts loaded. */
function HiddenRules({ rules }: { rules: Rules }) {
  return (
    <>
      {(["learnerDays", "staffHours", "linkMinutes", "keepDays"] as const).map((k) => (
        <input key={k} type="hidden" name={k} value={rules[k]} />
      ))}
      <input type="hidden" name="learnerIdleMinutes" value={rules.learnerIdleMinutes ?? ""} />
      <input type="hidden" name="staffIdleMinutes" value={rules.staffIdleMinutes ?? ""} />
      {rules.selfSignUp && <input type="hidden" name="selfSignUp" value="on" />}
      <input type="hidden" name="domains" value={rules.domains.join(", ")} />
      <input type="hidden" name="signUpGroupId" value={rules.signUpGroupId} />
      {rules.checkTypes.map((k) => (
        <input key={k} type="hidden" name="checkTypes" value={k} />
      ))}
    </>
  );
}
