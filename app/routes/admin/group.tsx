import { eq } from "drizzle-orm";
import { useRef } from "react";
import { data, Form, Link, useActionData, useLocation, useNavigation, useSubmit } from "react-router";
import { StackFigure } from "~/components/dash-figures";
import {
  DetailFigure,
  DetailFigures,
  DetailPage,
  DetailSection,
  DetailSummary,
} from "~/components/detail-parts";
import { input, secondaryButton } from "~/components/forms";
import { GroupRuleForm } from "~/components/group-rule-form";
import { HelpHint } from "~/components/help-hint";
import { Avatar, CardHead, KIcon, PhoneHead, Tag } from "~/components/kanati";
import { LiveSay } from "~/components/live-say";
import { Term } from "~/components/term";
import { activeFields } from "~/config/profile-fields";
import { loadSettings } from "~/config/store.server";
import { groups } from "~/db/schema";
import type { FrameHandle } from "~/lib/frame";
import { requireStaff } from "~/server/admin.server";
import { addManager, listManagers, removeManager } from "~/server/group-managers.server";
import {
  type GroupRule,
  groupRuleSchema,
  planRule,
  type RulePlan,
  saveGroupRule,
} from "~/server/group-rules.server";
import { getGroup } from "~/server/groups.server";
import {
  applyMembership,
  findPeople,
  listMembers,
  previewMembership,
  readRule,
} from "~/server/members.server";
import { searchWords } from "~/server/search-address.server";
import { servicesContext } from "~/server/services";
import { undoAnyChange } from "~/server/user-types.server";
import type { Route } from "./+types/group";

type Loaded = Awaited<ReturnType<typeof loader>>;

// A detail page (docs/features/next-gen-look.md, "Detail pages"): the top bar carries the group's name, a line about
// it and its main action.
export const handle: FrameHandle<Loaded | undefined> = {
  title: "Groups",
  guides: ["ADM-PEO-HT-08", "ADM-PEO-HT-09", "ADM-PEO-HT-10"],
  frame: {
    title: "heading",
    name: (l) => l?.group.name,
    sub: (l) => (l ? groupLine(l) : null),
    actions: (l) => (l ? <GroupActions id={l.group.id} /> : null),
    trail: (l) => (l ? { name: l.group.name } : undefined),
  },
};

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData?.group.name ?? "Group"} | Administration` }];
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { access, sessionId } = await requireStaff(services, request, "groups.manage");
  const group = await getGroup(services.db, params.groupId);
  if (!group) throw data("That group could not be found.", { status: 404 });
  // The words are sealed in the address for this sign-in, never in plain text (ASVS 8.3.1).
  const q = await searchWords(services.secret, sessionId, request);
  const [members, found, rule, managers] = await Promise.all([
    listMembers(services.db, group.id, access.custom),
    findPeople(services.db, group.id, q),
    readRule(services.db),
    listManagers(services.db, group.id),
  ]);
  const [row] = await services.db
    .select({ rule: groups.rule })
    .from(groups)
    .where(eq(groups.id, group.id))
    .limit(1);
  const parsedRule = row?.rule ? groupRuleSchema.safeParse(row.rule) : null;
  return {
    group,
    groupRule: parsedRule?.success ? parsedRule.data : null,
    ruleFields: activeFields(
      (await loadSettings(services.db, services.siteName)).profileFields.fields,
    ).filter((f) => !f.personal),
    members: members.map((m) => ({ ...m, addedAt: m.addedAt.toISOString() })),
    found,
    q,
    rule,
    managers,
  };
}

type Result =
  | { stage: "preview"; op: "add" | "remove"; userIds: string[]; lines: string[] }
  | { stage: "error"; message: string }
  | { stage: "saved"; message: string; changeId: string }
  | { stage: "undo"; ok: boolean; message: string }
  | { stage: "manager"; ok: boolean; message: string }
  | { stage: "rule-check"; plan: RulePlan; rule: GroupRule }
  | { stage: "rule"; ok: boolean; message: string; changeId?: string | null };

export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor, access } = await requireStaff(services, request, "groups.manage");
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
    return data<Result>({ stage: "undo", ok: r.ok, message: r.message }, { status: r.ok ? 200 : 409 });
  }
  if (intent === "manager-add" || intent === "manager-remove") {
    const r =
      intent === "manager-add"
        ? await addManager(services.db, actor, params.groupId, String(form.get("email") ?? ""))
        : await removeManager(services.db, actor, params.groupId, String(form.get("userId") ?? ""));
    return data<Result>({ stage: "manager", ok: r.ok, message: r.message }, { status: r.ok ? 200 : 400 });
  }
  if (intent === "rule-check" || intent === "rule-save") {
    let raw: unknown = null;
    try {
      raw = JSON.parse(String(form.get("rule") ?? "null"));
    } catch {
      raw = null;
    }
    if (intent === "rule-save") {
      const r = await saveGroupRule(services.db, actor, params.groupId, raw);
      return data<Result>(
        { stage: "rule", ok: r.ok, message: r.message, changeId: r.ok ? r.changeId : null },
        { status: r.ok ? 200 : 400 },
      );
    }
    const parsed = groupRuleSchema.safeParse(raw);
    if (!parsed.success)
      return data<Result>(
        { stage: "rule", ok: false, message: parsed.error.issues[0]?.message ?? "Check the rule." },
        { status: 400 },
      );
    return data<Result>({
      stage: "rule-check",
      rule: parsed.data,
      plan: await planRule(services.db, params.groupId, parsed.data),
    });
  }
  const op = form.get("op") === "remove" ? "remove" : "add";
  const userIds = form.getAll("userId").map(String).filter(Boolean);
  const pairs = userIds.map((userId) => ({ userId, groupId: params.groupId }));
  const change = op === "add" ? { add: pairs, remove: [] } : { add: [], remove: pairs };
  if (intent === "apply") {
    const r = await applyMembership(services.db, actor, change);
    return r.ok
      ? data<Result>({ stage: "saved", message: r.message, changeId: r.changeId })
      : data<Result>({ stage: "error", message: r.message }, { status: 400 });
  }
  if (userIds.length === 0)
    return data<Result>({ stage: "error", message: "Tick at least one person first." }, { status: 400 });
  const p = await previewMembership(services.db, change);
  return p.ok
    ? data<Result>({ stage: "preview", op, userIds, lines: p.lines })
    : data<Result>({ stage: "error", message: p.message }, { status: 400 });
}

const dateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "Europe/London" });

/** The one quiet line about a group beside its name in the top bar, and under it on a phone. */
function groupLine(l: Loaded) {
  const n = l.members.length;
  return [
    `${n.toLocaleString("en-GB")} ${n === 1 ? "person" : "people"}`,
    l.group.ref ? `Ref No ${l.group.ref}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The group's one main action, in the top bar and in a phone's own heading. */
function GroupActions({ id }: { id: string }) {
  return (
    <Link to={`/admin/groups?edit=${id}`} className="k-btn k-btn-pri">
      <Term text={"Edit group details"} />
    </Link>
  );
}

export default function GroupPage({ loaderData }: Route.ComponentProps) {
  const result = useActionData<typeof action>() as Result | undefined;
  const busy = useNavigation().state !== "idle";
  const location = useLocation();
  const here = `${location.pathname}${location.search}`;
  const { group, members, found, q, rule, managers } = loaderData;
  const candidates = found.filter((p) => !p.inThisGroup);
  // The people in the group by user type, largest first: the tile's figure and its key.
  const types = [
    ...members.reduce((m, p) => m.set(p.typeLabel, (m.get(p.typeLabel) ?? 0) + 1), new Map<string, number>()),
  ].sort((a, b) => b[1] - a[1]);
  const shades = ["var(--ink)", "var(--ink2)", "var(--k-dquiet)", "var(--ink3)"];
  const managing =
    (managers.leadsManage && managers.lead ? 1 : 0) +
    managers.added.filter((a) => a.id !== (managers.leadsManage ? managers.lead?.id : undefined)).length;

  return (
    <DetailPage>
      <PhoneHead title={group.name} sub={groupLine(loaderData)}>
        <GroupActions id={group.id} />
      </PhoneHead>
      <DetailSummary
        label={`About ${group.name}`}
        mark={
          <span className="k-dp-mk" aria-hidden="true">
            <KIcon name="people" size={20} />
          </span>
        }
        lines={group.description ? <p className="whitespace-pre-line">{group.description}</p> : undefined}
        facts={[
          {
            name: "Group lead",
            value: group.leadEmail ? (
              `${group.leadName} (${group.leadEmail})`
            ) : (
              <span className="k-dim">No group lead</span>
            ),
          },
          { name: "Ref No", value: group.ref || <span className="k-dim">None</span> },
          {
            name: "How people join",
            value: loaderData.groupRule ? "Added by a rule, and by hand" : "Added by hand",
          },
          {
            name: "In more than one group",
            value: rule === "single" ? "No: one group each" : "Allowed",
          },
        ]}
      />
      <DetailFigures>
        <DetailFigure
          label={<Term text={"People"} />}
          value={members.length.toLocaleString("en-GB")}
          small="in this group"
        >
          {types.length > 0 && (
            <StackFigure
              label={`By user type: ${types.map(([t, n]) => `${n} ${t}`).join(", ")}`}
              parts={types.map(([t, n], i) => ({
                key: t,
                name: t,
                value: n,
                colour: shades[Math.min(i, shades.length - 1)] as string,
              }))}
            />
          )}
        </DetailFigure>
        <DetailFigure
          label="Managers"
          value={managing}
          cap={managing ? "See and manage only this group's people" : "Nobody manages this group yet"}
        />
      </DetailFigures>

      {result?.stage === "preview" && (
        <div role="status" className="k-note k-note-warn flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-semibold">Check this change before applying it:</p>
            <ul className="list-disc pl-5">
              {result.lines.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          </div>
          <div className="flex gap-2">
            <Link to={here} className={secondaryButton}>
              Cancel
            </Link>
            <Form method="post">
              <input type="hidden" name="intent" value="apply" />
              <input type="hidden" name="op" value={result.op} />
              {result.userIds.map((id) => (
                <input key={id} type="hidden" name="userId" value={id} />
              ))}
              <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
                Apply
              </button>
            </Form>
          </div>
        </div>
      )}
      <LiveSay
        message={
          result?.stage === "saved"
            ? `${result.message} Listed in the change history.`
            : result?.stage === "rule"
              ? `${result.message}${result.changeId ? " Listed in the change history." : ""}`
              : result?.stage === "error" || result?.stage === "undo" || result?.stage === "manager"
                ? result.message
                : null
        }
        urgent={Boolean(
          result &&
            (result.stage === "error" ||
              ((result.stage === "undo" || result.stage === "manager" || result.stage === "rule") &&
                !result.ok)),
        )}
        token={result}
      />
      {result?.stage === "saved" && (
        <div className="k-note k-note-ok flex flex-wrap items-center justify-between gap-3">
          <p>{result.message} Listed in the change history.</p>
          <Form method="post">
            <input type="hidden" name="intent" value="undo" />
            <input type="hidden" name="changeId" value={result.changeId} />
            <button type="submit" className={secondaryButton} disabled={busy}>
              Undo
            </button>
          </Form>
        </div>
      )}
      {(result?.stage === "error" || result?.stage === "undo" || result?.stage === "manager") && (
        <p className={`k-note ${result.stage !== "error" && result.ok ? "k-note-ok" : "k-note-bad"}`}>
          {result.message}
        </p>
      )}

      {result?.stage === "rule" && (
        <div
          className={`k-note flex flex-wrap items-center justify-between gap-3 ${result.ok ? "k-note-ok" : "k-note-bad"}`}
        >
          <p>
            {result.message}
            {result.changeId ? " Listed in the change history." : ""}
          </p>
          {result.changeId && (
            <Form method="post">
              <input type="hidden" name="intent" value="undo" />
              <input type="hidden" name="changeId" value={result.changeId} />
              <button type="submit" className={secondaryButton} disabled={busy}>
                Undo
              </button>
            </Form>
          )}
        </div>
      )}

      <GroupRuleForm
        key={JSON.stringify(loaderData.groupRule)}
        rule={loaderData.groupRule}
        fields={loaderData.ruleFields}
        plan={result?.stage === "rule-check" ? result.plan : null}
        checked={result?.stage === "rule-check" ? result.rule : null}
        busy={busy}
      />
      <ManagersPanel managers={managers} busy={busy} />

      <DetailSection id="add-heading" title={<Term text={"Add people to this group"} />}>
        {rule === "single" && (
          <p className="k-dp-p">
            <Term
              text={"People can be in one group only, so adding someone takes them out of any other group."}
            />
          </p>
        )}
        <div className="k-dp-pad space-y-3">
          {/* The hint goes under the field and Find together, so Find lines up with the field. */}
          <Form method="post" action="/search-words" className="space-y-1" role="search">
            <label htmlFor="find" className="k-label">
              Find people by name or email
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <div className="min-w-56 flex-1">
                <FindAsYouType q={q} />
              </div>
              <button type="submit" className={secondaryButton}>
                Find
              </button>
            </div>
            <p id="find-hint" className="k-hint">
              Matches appear as you type.
            </p>
          </Form>
          {q.trim().length >= 2 && (
            <Form method="post" className="space-y-3">
              <input type="hidden" name="intent" value="review" />
              <input type="hidden" name="op" value="add" />
              {candidates.length === 0 ? (
                <p className="k-dim">
                  {found.length === 0
                    ? `No one matches "${q}".`
                    : "Everyone matching is already in this group."}
                </p>
              ) : (
                <fieldset>
                  <legend className="sr-only">People matching "{q}"</legend>
                  {candidates.map((p) => (
                    <label
                      key={p.id}
                      className="flex min-h-11 cursor-pointer items-center gap-3 border-t border-(--hair2) py-2 first:border-(--hair)"
                    >
                      <input type="checkbox" name="userId" value={p.id} className="k-check" />
                      <Avatar name={p.name} />
                      <span className="min-w-0">
                        <span className="k-nm">{p.name}</span>
                        <span className="k-em2 block">
                          {p.email}
                          {p.otherGroups.length > 0 ? ` · also in ${p.otherGroups.join(", ")}` : ""}
                        </span>
                      </span>
                    </label>
                  ))}
                </fieldset>
              )}
              {candidates.length > 0 && (
                <button type="submit" className="k-btn k-btn-alt" disabled={busy}>
                  Review
                </button>
              )}
            </Form>
          )}
        </div>
      </DetailSection>

      <DetailSection id="members-heading" title={`People in this group (${members.length})`}>
        {members.length === 0 ? (
          <p className="k-dp-p">
            <Term text={"No one is in this group yet. Find people above to add them."} />
          </p>
        ) : (
          <ul className="k-dp-rows">
            {members.map((m) => (
              <li key={m.id}>
                <span className="k-who">
                  <Avatar name={m.name} />
                  <span className="min-w-0">
                    <span className="font-semibold">{m.name}</span>
                    {m.email === group.leadEmail && (
                      <span className="ml-2 align-middle">
                        <Tag tone="accent">
                          <Term text={"Group lead"} />
                        </Tag>
                      </span>
                    )}
                    <small>
                      {m.email} · {m.typeLabel} · added {dateFormat.format(new Date(m.addedAt))}
                    </small>
                  </span>
                </span>
                <Form method="post">
                  <input type="hidden" name="intent" value="review" />
                  <input type="hidden" name="op" value="remove" />
                  <input type="hidden" name="userId" value={m.id} />
                  <button type="submit" className="k-btn k-btn-alt k-btn-sm k-dp-bad" disabled={busy}>
                    Remove<span className="sr-only"> {m.name}</span>
                  </button>
                </Form>
              </li>
            ))}
          </ul>
        )}
        <p className="k-dp-p pt-2">
          Removing someone from the group doesn't remove their account. Every change is listed in the{" "}
          <a href="/admin/history" className="k-lnk">
            change history
          </a>
          , where it can be undone.
        </p>
      </DetailSection>
    </DetailPage>
  );
}

const welcomeLabels = {
  "signed-in": "Signed in",
  invited: "Welcome sent",
  none: "Not signed in yet",
} as const;

const welcomeTones = { "signed-in": "ok", invited: "warn", none: "plain" } as const;

function ManagersPanel({
  managers,
  busy,
}: {
  managers: Route.ComponentProps["loaderData"]["managers"];
  busy: boolean;
}) {
  const lead = managers.leadsManage ? managers.lead : null;
  const rows = [
    ...(lead ? [{ ...lead, how: "Group lead", removable: false }] : []),
    ...managers.added
      .filter((a) => a.id !== lead?.id)
      .map((a) => ({ ...a, how: "Added as a manager", removable: true })),
  ];
  return (
    <section aria-labelledby="managers-heading" className="k-card">
      <CardHead
        id="managers-heading"
        title={<Term text={"Who manages this group"} />}
        hint={<HelpHint id="group.managers" />}
      />
      {rows.length === 0 ? (
        <p className="k-dp-p">
          <Term text={"Nobody manages this group yet."} />
        </p>
      ) : (
        <table className="k-table">
          <caption className="sr-only">Managers of this group</caption>
          <thead>
            <tr>
              <th scope="col">Person</th>
              <th scope="col" data-wide>
                How
              </th>
              <th scope="col">Signed in</th>
              <th scope="col" className="k-tm">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.id}>
                <td data-main>
                  <div className="k-who">
                    <Avatar name={m.name} />
                    <div>
                      <div className="font-semibold">{m.name}</div>
                      <div className="k-em2">{m.email}</div>
                    </div>
                  </div>
                </td>
                <td data-wide>{m.how}</td>
                <td data-keep>
                  <Tag tone={welcomeTones[m.welcome as keyof typeof welcomeTones] ?? "plain"}>
                    {welcomeLabels[m.welcome as keyof typeof welcomeLabels]}
                  </Tag>
                </td>
                <td className="k-tm" style={{ width: "auto" }}>
                  {m.removable && (
                    <Form method="post">
                      <input type="hidden" name="intent" value="manager-remove" />
                      <input type="hidden" name="userId" value={m.id} />
                      <button type="submit" className="k-btn k-btn-alt k-btn-sm k-dp-bad" disabled={busy}>
                        Remove<span className="sr-only"> {m.name} as a manager</span>
                      </button>
                    </Form>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Form method="post" className="k-dp-pad flex flex-wrap items-end gap-3 border-t border-(--hair2) pt-3">
        <input type="hidden" name="intent" value="manager-add" />
        <div className="min-w-56 flex-1 space-y-1">
          <label htmlFor="manager-email" className="k-label">
            Email address of someone with an account
          </label>
          <input id="manager-email" name="email" type="email" required className={input} />
        </div>
        <button type="submit" className={secondaryButton} disabled={busy}>
          Add a manager
        </button>
      </Form>
      <p className="k-dp-p pt-2">
        Managers see and manage only this group's people. A learner added as a manager becomes a Group
        manager; removing them from their last group makes them a learner again. They keep their own learning.{" "}
        {managers.leadsManage
          ? "The group lead manages the group too, while that is switched on in Group settings."
          : "Group leads do not manage their group unless they are added here (see Group settings)."}
      </p>
    </section>
  );
}

/**
 * The search for people to add: matches appear as they type (from two letters, a moment after they stop), and
 * Find still works without scripts.
 */
function FindAsYouType({ q }: { q: string }) {
  const submit = useSubmit();
  const wait = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The search the page is showing now: once Find (or an earlier wait) has shown these words, nothing more is sent,
  // so a late search cannot undo a step the person has moved on to.
  const shown = useRef(q);
  shown.current = q;
  return (
    <input
      id="find"
      name="q"
      type="search"
      defaultValue={q}
      autoComplete="off"
      aria-describedby="find-hint"
      className={input}
      onChange={(e) => {
        const form = e.currentTarget.form;
        const value = e.currentTarget.value.trim();
        if (wait.current) clearTimeout(wait.current);
        if (!form || (value.length > 0 && value.length < 2)) return;
        wait.current = setTimeout(() => {
          if (value === shown.current.trim()) return;
          submit(form, { replace: true, preventScrollReset: true });
        }, 300);
      }}
    />
  );
}
