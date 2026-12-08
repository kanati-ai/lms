import { and, desc, eq } from "drizzle-orm";
import { useMemo } from "react";
import { data, Link } from "react-router";
import { EmptyState } from "~/components/empty-state";
import { PhoneHead } from "~/components/kanati";
import {
  ChangesToCheck,
  changesPanel,
  describeChanges,
  HiddenValues,
  onOff,
  type SettingFields,
  SettingGroup,
  SettingNote,
  SettingRow,
  SettingStepper,
  SettingSwitch,
  SettingsForm,
  useSettingsDraft,
} from "~/components/settings-form";
import { menuPermission } from "~/config/admin-menu";
import { userTypeOf } from "~/config/permissions";
import {
  ALERT_INFO,
  ALERT_KINDS,
  type SecurityAlerts,
  securityAlertsSchema,
  thresholdWords,
} from "~/config/security-alerts";
import { applyChange, loadSettings } from "~/config/store.server";
import { auditEvents, user } from "~/db/schema";
import type { FrameHandle } from "~/lib/frame";
import { requireStaff } from "~/server/admin.server";
import { servicesContext } from "~/server/services";
import { undoAnyChange } from "~/server/user-types.server";
import type { Route } from "./+types/security-alerts";

// Security alerts (docs/it/logs-and-alerts.md): how much unusual activity in an hour raises an alert, and who is
// told. A settings form of the next-gen look (docs/features/next-gen-look.md, "A settings form"): changes are listed
// in the Changes panel before they are saved, and saving goes through the configuration model with the change
// history and undo.
export const handle: FrameHandle = {
  title: "Security alerts",
  frame: { title: "heading", sub: () => "Settings", panel: () => changesPanel(), panelStarts: "folded" },
  guides: ["ADM-SEC-EX-02", "ADM-SEC-HT-08"],
};

export function meta() {
  return [{ title: "Security alerts | Administration" }];
}

type Person = { id: string; name: string; email: string };

/** The people who may be told: anyone able to see the audit log, other than a demo administrator, not deactivated. */
async function eligible(db: Parameters<typeof loadSettings>[0], siteName: string): Promise<Person[]> {
  const settings = await loadSettings(db, siteName);
  const rows = await db
    .select({ id: user.id, name: user.name, email: user.email, role: user.role, banned: user.banned })
    .from(user)
    .orderBy(user.name);
  return rows
    .filter(
      (r) =>
        !r.banned &&
        r.role !== "demo-admin" &&
        userTypeOf(r.role, settings.userTypes.custom).permissions.includes("audit.view"),
    )
    .map(({ id, name, email }) => ({ id, name, email }));
}

const personKey = (id: string) => `person:${id}`;

function fieldsFor(people: Person[]): SettingFields {
  return {
    ...Object.fromEntries(
      people.map((p) => [
        personKey(p.id),
        { label: p.name || p.email, inChanges: `Tell ${p.name || p.email}`, words: onOff },
      ]),
    ),
    ...Object.fromEntries(
      ALERT_KINDS.map((k) => [
        k,
        { label: ALERT_INFO[k].label, words: (v: string) => thresholdWords(Number(v)) },
      ]),
    ),
  };
}

function held(a: SecurityAlerts, people: Person[]): Record<string, string> {
  return {
    ...Object.fromEntries(people.map((p) => [personKey(p.id), a.people.includes(p.id) ? "on" : ""])),
    ...Object.fromEntries(ALERT_KINDS.map((k) => [k, String(a[k])])),
  };
}

function valuesFrom(form: FormData): SecurityAlerts {
  const number = (k: string) => {
    const v = String(form.get(k) ?? "").trim();
    return v === "" ? Number.NaN : Number(v);
  };
  return {
    people: [...new Set(form.getAll("people").map(String))],
    ...(Object.fromEntries(ALERT_KINDS.map((k) => [k, number(k)])) as Omit<SecurityAlerts, "people">),
  };
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  await requireStaff(services, request, menuPermission("/admin/security-alerts"));
  const settings = await loadSettings(services.db, services.siteName);
  const recent = await services.db
    .select({ at: auditEvents.occurredAt, target: auditEvents.target, details: auditEvents.details })
    .from(auditEvents)
    .where(and(eq(auditEvents.action, "security.alert")))
    .orderBy(desc(auditEvents.occurredAt))
    .limit(10);
  return {
    alerts: settings.securityAlerts,
    people: await eligible(services.db, services.siteName),
    recent: recent.map((r) => ({
      at: r.at.toISOString(),
      what: String((r.details as { what?: unknown } | null)?.what ?? r.target ?? ""),
      count: Number((r.details as { count?: unknown } | null)?.count ?? 0),
    })),
  };
}

type Line = { label: string; before: string; after: string };
type Result =
  | { stage: "preview"; values: Record<string, string>; lines: Line[] }
  | { stage: "errors"; values: Record<string, string>; errors: Record<string, string> }
  | { stage: "saved"; message: string; changeId: string | null }
  | { stage: "done"; ok: boolean; message: string };

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor, access } = await requireStaff(services, request, menuPermission("/admin/security-alerts"));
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
  const people = await eligible(services.db, services.siteName);
  const before = (await loadSettings(services.db, services.siteName)).securityAlerts;
  const values = valuesFrom(form);
  const errors: Record<string, string> = {};
  const parsed = securityAlertsSchema.safeParse(values);
  if (!parsed.success)
    for (const issue of parsed.error.issues) errors[String(issue.path[0] ?? "_")] ??= issue.message;
  // Only someone who can see the audit log can be told: the alert sends them there.
  const unknown = values.people.filter((id) => !people.some((p) => p.id === id));
  if (unknown.length) errors._ = "Only people who can see the audit log can be told.";
  if (!parsed.success || unknown.length)
    return data<Result>(
      { stage: "errors", values: held({ ...before, ...values }, people), errors },
      { status: 400 },
    );
  if (intent === "apply") {
    const r = await applyChange(services.db, actor, "securityAlerts", parsed.data, {
      siteName: services.siteName,
    });
    if (!r.ok)
      return data<Result>(
        { stage: "errors", values: held(parsed.data, people), errors: r.errors },
        { status: 400 },
      );
    return data<Result>({
      stage: "saved",
      changeId: r.changeId,
      message: r.changeId ? "Security alerts saved." : "Nothing had changed, so nothing was saved.",
    });
  }
  // Sent before the page's scripts loaded: the page shows what will change, to check before saving.
  const after = held(parsed.data, people);
  return data<Result>({
    stage: "preview",
    values: after,
    lines: describeChanges(fieldsFor(people), held(before, people), after),
  });
}

const UK = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export default function SecurityAlertsPage({ loaderData, actionData }: Route.ComponentProps) {
  const { people, recent } = loaderData;
  const result = actionData as Result | undefined;
  const fields = useMemo(() => fieldsFor(people), [people]);
  const saved = useMemo(() => held(loaderData.alerts, people), [loaderData.alerts, people]);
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
  const errors = result?.stage === "errors" ? result.errors : undefined;
  const nobody = people.every((p) => draft.values[personKey(p.id)] !== "on");

  return (
    <div className="k-page st-page">
      <PhoneHead title="Security alerts" />
      <p className="st-lead">
        The site records every refused sign-in, refused page, rejected entry and limit reached, with who, what
        and when. When there are more of one kind in an hour than you set here, the people you choose get an
        email and the alert goes in the <Link to="/admin/audit">audit log</Link>. Set a number to 0 for no
        alert.
      </p>
      {result?.stage === "preview" && (
        <ChangesToCheck lines={result.lines} cancelTo="/admin/security-alerts">
          <HiddenValues values={result.values} />
        </ChangesToCheck>
      )}
      {errors?._ && (
        <p className="k-err" role="alert">
          {errors._}
        </p>
      )}
      <SettingsForm
        draft={draft}
        errors={errors}
        result={said}
        undo={result?.stage === "saved" && result.changeId ? { changeId: result.changeId } : null}
        after={
          <SettingGroup title="Recent alerts">
            <SettingNote>
              {recent.length === 0 ? (
                <EmptyState
                  level={3}
                  icon="alert"
                  title="No alerts yet"
                  line="When there is more of one kind of activity in an hour than you set under When to alert, the alert is listed here."
                  action={{ label: "Open the audit log", to: "/admin/audit" }}
                />
              ) : (
                <ul className="mt-1 list-disc pl-5">
                  {recent.map((r) => (
                    <li key={`${r.at}-${r.what}`}>
                      {UK.format(new Date(r.at))}: {r.what}, {r.count} in an hour
                    </li>
                  ))}
                </ul>
              )}
            </SettingNote>
          </SettingGroup>
        }
      >
        <SettingGroup title="When to alert">
          {ALERT_KINDS.map((k) => (
            <SettingRow key={k} field={k} help={`${ALERT_INFO[k].about}.`}>
              <SettingStepper min={0} max={100_000} unit={{ one: "in an hour", many: "in an hour" }} />
            </SettingRow>
          ))}
        </SettingGroup>
        <SettingGroup title="Who is told">
          <SettingNote>
            <p>
              {nobody
                ? "Nobody is chosen, so every administrator is told."
                : "Only the people switched on are told."}{" "}
              Anyone who can see the audit log can be chosen.
            </p>
          </SettingNote>
          {people.map((p) => (
            <SettingRow key={p.id} field={personKey(p.id)} help={p.email}>
              <SettingSwitch name="people" value={p.id} />
            </SettingRow>
          ))}
        </SettingGroup>
      </SettingsForm>
    </div>
  );
}
