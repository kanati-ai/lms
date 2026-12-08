import { data, Form, Link, useNavigation } from "react-router";
import {
  DetailPage,
  DetailSection,
  DetailSummary,
  usePageAction,
  usePageAddress,
} from "~/components/detail-parts";
import { primaryButton, secondaryButton } from "~/components/forms";
import { KIcon, PhoneHead, Tag } from "~/components/kanati";
import { menuPermission } from "~/config/admin-menu";
import type { FullChange } from "~/config/claude-settings";
import type { FrameHandle } from "~/lib/frame";
import { integrationsTrail } from "~/lib/trail";
import { requireStaff } from "~/server/admin.server";
import type { ClaudePerson } from "~/server/claude.server";
import {
  checkSettingsProposal,
  decideProposal,
  type EnrolPayload,
  proposalFor,
  type SettingsCheck,
  type SettingsPayload,
} from "~/server/claude-tools.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/claude-check";

type Loaded = Awaited<ReturnType<typeof loader>>;

// A detail page (docs/features/next-gen-look.md, "Detail pages"): the top bar names the check, says where it stands
// and holds its two actions, Save the main one.
export const handle: FrameHandle<Loaded | undefined> = {
  title: "Check before saving",
  guides: ["ADM-AIS-EX-02", "ADM-AIS-EX-01"],
  // Under Connect Claude, which is reached from the Integrations home (decision 47).
  frame: {
    title: "heading",
    sub: (l) => (l ? standing(l.p).text : null),
    actions: (l) => (l ? <CheckActions l={l} /> : null),
    trail: () => integrationsTrail([{ label: "Connect Claude", to: "/admin/claude" }], "Check before saving"),
  },
};

/** Where a prepared change stands, after anything just done to it. */
function standing(p: Loaded["p"], result?: Result) {
  return result?.ok || p.status !== "waiting"
    ? { text: result?.ok ? "Done" : `This was ${p.status}`, tone: "plain" as const }
    : p.expired
      ? { text: "Expired", tone: "bad" as const }
      : { text: "Waiting for you", tone: "warn" as const };
}

/** Save and Cancel, while the change is still waiting: in the top bar, and in a phone's own heading. */
function CheckActions({ l }: { l: Loaded }) {
  const result = usePageAction<Result>();
  const to = usePageAddress();
  const busy = useNavigation().state !== "idle";
  const open = l.p.status === "waiting" && !l.p.expired && !result?.ok;
  if (!open) return null;
  return (
    <Form method="post" action={to} className="k-dp-form">
      <button type="submit" name="decision" value="cancel" className={secondaryButton} disabled={busy}>
        Cancel
      </button>
      {!l.check?.problem && (
        <button type="submit" name="decision" value="save" className={primaryButton} disabled={busy}>
          Save
        </button>
      )}
    </Form>
  );
}

export function meta() {
  return [{ title: "Check before saving | Administration" }];
}

/** A change Claude prepared, for its person to check and save (docs/features/admin-assistant.md, section 4). */
export async function loader({ request, params, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { user: me, actor, access } = await requireStaff(services, request, menuPermission("/admin/claude"));
  const p = await proposalFor(services.db, me.id, params.proposalId);
  if (!p) throw data("This prepared change isn't yours, or doesn't exist.", { status: 404 });
  // A settings change is worked out again from the settings as they are now, so the page shows exactly what saving
  // would change, or why it no longer can.
  const person: ClaudePerson = { id: me.id, name: me.name, email: me.email, actor, access };
  const check =
    p.kind === "settings" && p.status === "waiting" && !p.expired
      ? await checkSettingsProposal(services.db, person, services.siteName, p.payload as SettingsPayload)
      : null;
  return { p, name: me.name, check };
}

type Result = { ok: boolean; message: string; changeId?: string | null };

export async function action({ request, params, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { user: me, actor, access } = await requireStaff(services, request, menuPermission("/admin/claude"));
  const form = await request.formData();
  const person: ClaudePerson = { id: me.id, name: me.name, email: me.email, actor, access };
  const r = await decideProposal(
    services.db,
    person,
    services.siteName,
    params.proposalId,
    form.get("decision") === "save",
  );
  return data<Result>(r, { status: r.ok ? 200 : 409 });
}

const fmt = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  });
const fmtDate = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

export default function ClaudeCheck({ loaderData, actionData }: Route.ComponentProps) {
  const { p, name, check } = loaderData;
  const result = actionData as Result | undefined;
  const state = standing(p, result);
  return (
    <DetailPage narrow>
      <PhoneHead title="Check before saving" sub={state.text}>
        <CheckActions l={loaderData} />
      </PhoneHead>
      <DetailSummary
        label="About this change"
        mark={
          <span className="k-dp-mk" aria-hidden="true">
            <KIcon name="check" size={20} />
          </span>
        }
        lines={
          <p>
            <strong className="font-semibold">Prepared by Claude for {name}</strong>, {fmt(p.createdAt)}.{" "}
            {p.status === "waiting" && !p.expired
              ? "Nothing changes until you save."
              : p.expired
                ? "This has expired: ask Claude to prepare it again."
                : `This was ${p.status}.`}
          </p>
        }
        facts={[
          { name: "Status", value: <Tag tone={state.tone}>{state.text}</Tag> },
          { name: "Expires", value: fmt(p.expiresAt) },
        ]}
      />
      {result && (
        <p
          role={result.ok ? "status" : "alert"}
          className={`k-note ${result.ok ? "k-note-ok" : "k-note-bad"}`}
        >
          {result.message}
          {result.changeId ? (
            <>
              {" "}
              Listed in{" "}
              <Link to="/admin/history" className="font-semibold text-(--acct) underline">
                Change history
              </Link>
              , where it can be undone.
            </>
          ) : null}
        </p>
      )}
      <DetailSection id="what-h" title={p.title}>
        <div className="k-dp-pad space-y-3">
          {p.kind === "enrol" ? (
            <Enrol e={p.payload as EnrolPayload} />
          ) : p.kind === "settings" && check ? (
            <Settings check={check} lines={(p.payload as SettingsPayload).lines} />
          ) : (
            <Lines lines={(p.payload as { lines: string[] }).lines} />
          )}
        </div>
      </DetailSection>
    </DetailPage>
  );
}

function Enrol({ e }: { e: EnrolPayload }) {
  return (
    <>
      <p>
        Course: <strong className="font-semibold">{e.courseTitle}</strong>
        {e.group ? ` · Group: ${e.group}` : ""}
        {e.dueDate ? ` · Due ${fmtDate(e.dueDate)}` : " · Due date: the course's own"}. They'll get the "New
        course for you" email if it's switched on.
      </p>
      <div className="-mx-(--dp-in)">
        <table className="k-table">
          <caption className="sr-only">People to enrol</caption>
          <thead>
            <tr>
              <th scope="col">Person</th>
              <th scope="col">Now</th>
              <th scope="col">After saving</th>
            </tr>
          </thead>
          <tbody>
            {e.names.slice(0, 50).map((n, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: names can repeat; the list never reorders
              <tr key={i}>
                <td>{n}</td>
                <td data-wide>Not enrolled</td>
                <td>
                  <Tag tone="ok">Enrolled</Tag>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {(e.names.length > 50 || e.already.length > 0) && (
        <p className="text-(--tx2)">
          {e.names.length > 50 ? `and ${e.names.length - 50} more. ` : ""}
          {e.already.length
            ? `${e.already.length} already enrolled ${e.already.length === 1 ? "is" : "are"} left as they are.`
            : ""}
        </p>
      )}
    </>
  );
}

function Lines({ lines }: { lines: string[] }) {
  return (
    <ul className="space-y-2">
      {lines.map((l) => (
        <li key={l} className="rounded-xl bg-(--accs) px-3 py-2 shadow-[inset_3px_0_0_var(--acc)]">
          {l}
        </li>
      ))}
    </ul>
  );
}

/** Each value as whole lines, kept as written (an email's text keeps its line breaks); nothing is cut short. */
function Value({ lines }: { lines: string[] }) {
  return (
    <>
      {lines.map((l, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: lines can repeat; the list never reorders
        <span key={i} className="block whitespace-pre-wrap break-words">
          {l}
        </span>
      ))}
    </>
  );
}

/** A prepared settings change: every changed value in full, now and after saving, or why it can't be saved. */
function Settings({ check, lines }: { check: SettingsCheck; lines: string[] }) {
  if (check.problem)
    return (
      <>
        <p role="alert" className="k-note k-note-bad">
          {check.problem}
        </p>
        <p className="text-(--tx2)">What Claude prepared:</p>
        <Lines lines={lines} />
      </>
    );
  return (
    <div className="-mx-(--dp-in)">
      <table className="k-table">
        <caption className="sr-only">Settings that will change</caption>
        <thead>
          <tr>
            <th scope="col">Setting</th>
            <th scope="col">Now</th>
            <th scope="col">After saving</th>
          </tr>
        </thead>
        <tbody>
          {check.rows.map((r: FullChange) => (
            <tr key={r.label}>
              <th scope="row" className="font-semibold">
                {r.label}
              </th>
              <td>
                <Value lines={r.before} />
              </td>
              <td>
                <Value lines={r.after} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
