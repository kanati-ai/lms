import { eq, inArray, or } from "drizzle-orm";
import { data, Form, Link, useActionData, useLocation, useNavigation } from "react-router";
import { EmptyState } from "~/components/empty-state";
import { KIcon } from "~/components/kanati";
import {
  type ListColumn,
  onePanel,
  PanelBody,
  PanelFacts,
  PanelHead,
  PanelNone,
  PanelText,
  SelectTable,
  useOpenWhenChosen,
} from "~/components/list-parts";
import { type AddonsSettings, describeAddonsChange } from "~/config/addons";
import { type AiSettings, describeAiChange } from "~/config/ai";
import { type CatalogueLists, describeCatalogueChange } from "~/config/catalogue";
import { type CourseLooks, describeCourseLooksChange } from "~/config/course-schemes";
import { describeHelpChange, type Help } from "~/config/help";
import { describeLabelsChange, type Labels } from "~/config/labels";
import { describeUserTypesChange, diffSection, isSiteSettingKey, sectionLabels } from "~/config/model";
import { describeNotificationsChange, type Notifications } from "~/config/notifications";
import { type CustomType, userTypeOf } from "~/config/permissions";
import { describeFieldChanges } from "~/config/profile-fields";
import { describeRetentionChange, type Retention } from "~/config/retention";
import { describeSkinChange, type SkinSettings } from "~/config/skins";
import { describeStatisticsChange, type StatisticsSettings } from "~/config/statistics";
import { listChanges, loadSettings } from "~/config/store.server";
import { claudeProposals, courseClaudeDrafts, settingChanges, user } from "~/db/schema";
import {
  type CoursePrices,
  describePaymentsChange,
  describePricesChange,
  type PaymentsSettings,
} from "~/integrations/payments/config";
import { describeSingleSignOnChange, type SingleSignOnSettings } from "~/integrations/sso/config";
import { describeWebhooksChange, type WebhooksSettings } from "~/integrations/webhooks/config";
import type { FrameHandle } from "~/lib/frame";
import { oneChosen, rowsRevalidate } from "~/lib/list-selection";
import { listSort, sortParam, sortRows } from "~/lib/list-sort";
import { addonWords } from "~/server/addons/built.server";
import { requireStaff } from "~/server/admin.server";
import { describeEnrolChange, type EnrolChange } from "~/server/claude-tools.server";
import { deleteUndoable } from "~/server/course-files-clear.server";
import { describeCourseChange } from "~/server/courses.server";
import { describeRuleChange } from "~/server/group-rules.server";
import { describeGroupChanges } from "~/server/groups.server";
import { bulkGroupsLabel } from "~/server/groups-admin.server";
import { describeSummary } from "~/server/imports.server";
import { describeMembershipChanges } from "~/server/members.server";
import { bulkPeopleLabel } from "~/server/people-admin.server";
import { describeBankChange } from "~/server/questions.server";
import { searchWords } from "~/server/search-address.server";
import { servicesContext } from "~/server/services";
import { undoAnyChange } from "~/server/user-types.server";
import type { Route } from "./+types/history";

/** The settings of add-ons and skins, whose changes are hidden while the hosting has them off (decision 64). */
const ADDON_KEYS: readonly string[] = ["skin", "addons"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Loaded = Awaited<ReturnType<typeof loader>>;

type Change = Loaded["changes"][number];

const countLine = (l: Loaded) =>
  `${l.changes.length.toLocaleString("en-GB")} ${l.changes.length === 1 ? "change" : "changes"}${l.q ? " match" : ", the most recent"}`;

/** The change chosen in the list: every line of it, who made it and when, and Undo. */
function ChangePanel({ d }: { d: Loaded }) {
  const location = useLocation();
  const busy = useNavigation().state !== "idle";
  const c = d.changes.find((x) => x.id === oneChosen(location.search));
  if (!c)
    return (
      <PanelBody>
        <PanelNone>Choose a change to see it in full and undo it.</PanelNone>
      </PanelBody>
    );
  return (
    <PanelBody
      foot={
        c.canUndo ? (
          <Form method="post" action="/admin/history" className="flex flex-1">
            <input type="hidden" name="changeId" value={c.id} />
            <button type="submit" className="k-btn k-btn-pri flex-1" disabled={busy}>
              Undo this change
            </button>
          </Form>
        ) : undefined
      }
    >
      <PanelHead title={`${c.section}${c.undo ? " (undo)" : ""}`} sub={dateFormat.format(new Date(c.when))} />
      <PanelFacts
        facts={[
          { name: "Who", value: c.by },
          { name: "When", value: dateFormat.format(new Date(c.when)) },
        ]}
      />
      <h4 className="k-sp-cap">What changed</h4>
      <PanelText>
        <ul data-change-lines="">
          {c.lines.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      </PanelText>
      {!c.canUndo && <p className="k-sp-note">This change cannot be undone from here.</p>}
    </PanelBody>
  );
}

// The top bar carries the page's name and how many changes are listed; the right panel shows the change chosen.
export const handle: FrameHandle<Loaded> = {
  title: "Change history",
  guides: ["ADM-SEC-HT-06"],
  frame: {
    title: "heading",
    sub: (l) => (l ? countLine(l) : null),
    panel: (l, at) =>
      l
        ? onePanel({
            label: "Change",
            path: "/admin/history",
            search: at.search,
            content: <ChangePanel d={l} />,
          })
        : undefined,
  },
};

/** Choosing a change reads it from the list already loaded: the list is not fetched again. */
export const shouldRevalidate = rowsRevalidate;

const SHOWN = 50;
const SORTS = ["when", "change", "section", "by"] as const;

export function meta() {
  return [{ title: "Change history | Administration" }];
}

const by = (kind: string) =>
  kind === "assistant"
    ? "AI assistant"
    : kind === "installer"
      ? "Installer"
      : kind === "system"
        ? "The site, automatically"
        : "Administrator";

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { access, sessionId } = await requireStaff(services, request, [
    "settings.manage",
    "people.manage",
    "groups.manage",
    "courses.manage",
  ]);
  const coursesAllowed = access.permissions.includes("courses.manage");
  const settingsAllowed = access.permissions.includes("settings.manage");
  const peopleAllowed = access.permissions.includes("people.manage");
  const groupsAllowed = access.permissions.includes("groups.manage");
  const url = new URL(request.url);
  // The words are sealed in the address for this sign-in, never in plain text (ASVS 8.3.1).
  const q = (await searchWords(services.secret, sessionId, request)).trim();
  const sort = listSort(url.searchParams.get("sort"), SORTS, { by: "when", down: true });
  // A search looks further back than the changes shown, and still shows at most 50 of what it finds.
  // Changes to skins and add-ons are left out while the hosting has them off (decision 64).
  const rows = (await listChanges(services.db, q ? 500 : SHOWN)).filter(
    (r) => services.addons || !ADDON_KEYS.includes(r.key),
  );
  const loaded = await loadSettings(services.db, services.siteName);
  const fieldNames = new Map(loaded.profileFields.fields.map((f) => [f.key, f.label]));
  const groupRows = rows.filter((r) => r.key.startsWith("group:"));
  const memberRows = rows.filter((r) => r.key === "membership");
  const memberLines = new Map(
    (await describeMembershipChanges(services.db, memberRows)).map((lines, i) => [
      memberRows[i]?.id ?? "",
      lines,
    ]),
  );
  const groupLines = new Map(
    (await describeGroupChanges(services.db, groupRows)).map((lines, i) => [groupRows[i]?.id ?? "", lines]),
  );
  // The people a change was about, and the people who made changes (named, not just their user type).
  const personIds = [
    ...new Set([
      ...rows.filter((r) => r.key.startsWith("person:")).map((r) => r.key.slice(7)),
      ...rows.filter((r) => r.actorKind === "person" && r.actorId).map((r) => r.actorId as string),
    ]),
  ];
  const names = new Map(
    personIds.length
      ? (
          await services.db
            .select({ id: user.id, name: user.name })
            .from(user)
            .where(inArray(user.id, personIds))
        ).map((u) => [u.id, u.name])
      : [],
  );
  // Changes Claude prepared and the person saved (docs/features/admin-assistant.md, section 4).
  const ids = rows.map((r) => r.id);
  const prepared = new Set(
    ids.length
      ? (
          await services.db
            .select({ id: claudeProposals.changeId })
            .from(claudeProposals)
            .where(inArray(claudeProposals.changeId, ids))
        ).map((p) => p.id)
      : [],
  );
  // Drafts Claude sent for a course and the person kept (docs/features/course-builder-claude.md, section 7).
  if (ids.length)
    for (const d of await services.db
      .select({ id: courseClaudeDrafts.changeId, extra: courseClaudeDrafts.extraChangeId })
      .from(courseClaudeDrafts)
      .where(or(inArray(courseClaudeDrafts.changeId, ids), inArray(courseClaudeDrafts.extraChangeId, ids)))) {
      prepared.add(d.id);
      prepared.add(d.extra);
    }
  const changes = rows.flatMap((r) => {
    const base = {
      id: r.id,
      when: r.changedAt.toISOString(),
      by: `${(r.actorKind === "person" && r.actorId && names.get(r.actorId)) || by(r.actorKind)}${prepared.has(r.id) ? ", prepared by Claude" : ""}`,
      undo: Boolean(r.undoOf),
      canUndo: true,
    };
    if (r.key.startsWith("course:")) {
      if (!coursesAllowed) return [];
      const isTemplate = (x: unknown) => Boolean((x as { isTemplate?: boolean })?.isTemplate);
      const absent = (x: unknown) => Boolean((x as { absent?: boolean })?.absent);
      // A course deleted longer ago than it can be brought back has had its files deleted (decision 0063).
      const gone = absent(r.after) && !absent(r.before) && !deleteUndoable(r.changedAt);
      return [
        {
          ...base,
          section: isTemplate(r.after) || isTemplate(r.before) ? "Templates" : "Courses",
          lines: describeCourseChange(r.before, r.after, Boolean(r.undoOf)),
          ...(gone ? { canUndo: false } : {}),
        },
      ];
    }
    if (r.key.startsWith("enrol:")) {
      if (!coursesAllowed && !peopleAllowed) return [];
      const lines = r.undoOf
        ? [`Undid: ${describeEnrolChange(r.before as EnrolChange)[0] ?? "an enrolment"}`]
        : describeEnrolChange(r.after as EnrolChange);
      return [{ ...base, section: "Enrolments", lines, canUndo: !r.undoOf }];
    }
    if (r.key.startsWith("sources:")) {
      if (!coursesAllowed) return [];
      return [
        {
          ...base,
          section: "Course sources",
          lines: [String((r.after as { label?: string }).label ?? "")],
          canUndo: false,
        },
      ];
    }
    if (r.key.startsWith("bank:")) {
      if (!coursesAllowed) return [];
      return [{ ...base, section: "Question banks", lines: describeBankChange(r.before, r.after) }];
    }
    if (r.key === "bulk-people" || r.key === "bulk-people-undo") {
      if (!peopleAllowed) return [];
      const label = bulkPeopleLabel(r.key === "bulk-people" ? r.after : r.before);
      return [
        {
          ...base,
          section: "People",
          lines: [r.key === "bulk-people" ? label : `Undid: ${label}`],
          canUndo: r.key === "bulk-people",
        },
      ];
    }
    if (r.key === "bulk-groups" || r.key === "bulk-groups-undo") {
      if (!groupsAllowed) return [];
      const label = bulkGroupsLabel(r.key === "bulk-groups" ? r.after : r.before);
      return [
        {
          ...base,
          section: "Groups",
          lines: [r.key === "bulk-groups" ? label : `Undid: ${label}`],
          canUndo: r.key === "bulk-groups",
        },
      ];
    }
    if (
      r.key === "welcomeEmail" ||
      r.key === "leadWelcomeEmail" ||
      r.key === "groupRules" ||
      r.key === "groupManagers"
    ) {
      const allowed = r.key === "welcomeEmail" ? peopleAllowed : groupsAllowed;
      if (!allowed) return [];
      const lines = diffSection(r.key, r.before as object, r.after as object).map((c) =>
        r.key === "groupManagers"
          ? `${c.label}: ${c.before ? "on" : "off"} → ${c.after ? "on" : "off"}`
          : r.key === "groupRules"
            ? `${c.label}: ${String(c.before)} → ${String(c.after)}`
            : `${c.label} changed`,
      );
      return [{ ...base, section: sectionLabels[r.key], lines }];
    }
    if (r.key === "profileFields") {
      if (!peopleAllowed) return [];
      return [{ ...base, section: "Profile fields", lines: describeFieldChanges(r.before, r.after) }];
    }
    if (r.key === "import" || r.key === "import-undo") {
      const rec = (r.key === "import" ? r.after : r.before) as Parameters<typeof describeSummary>[1] & {
        kind: "people" | "members" | "groups";
        summary: Parameters<typeof describeSummary>[1];
      };
      if (rec.kind !== "people" && !groupsAllowed) return [];
      if (rec.kind !== "groups" && !peopleAllowed) return [];
      const line = describeSummary(rec.kind, rec.summary);
      return [
        {
          ...base,
          section: "Import",
          lines: [r.key === "import" ? line : `Undid: ${line}`],
          canUndo: r.key === "import",
        },
      ];
    }
    if (r.key === "membership") {
      if (!groupsAllowed) return [];
      return [{ ...base, section: "Group members", lines: memberLines.get(r.id) ?? [] }];
    }
    if (r.key.startsWith("group-rule:")) {
      if (!groupsAllowed) return [];
      type Recorded = Parameters<typeof describeRuleChange>[0];
      const lines = describeRuleChange(
        r.before as Recorded,
        r.after as Recorded,
        (k) => fieldNames.get(k) ?? "A removed field",
      );
      return [{ ...base, section: "Groups", lines }];
    }
    if (r.key.startsWith("group:")) {
      if (!groupsAllowed) return [];
      return [{ ...base, section: "Groups", lines: groupLines.get(r.id) ?? [] }];
    }
    if (r.key.startsWith("person:")) {
      if (!peopleAllowed) return [];
      const from = userTypeOf((r.before as { role: string }).role, access.custom).label;
      const to = userTypeOf((r.after as { role: string }).role, access.custom).label;
      const name = names.get(r.key.slice(7)) ?? "A person no longer on the site";
      return [{ ...base, section: "User type", lines: [`${name}: ${from} → ${to}`] }];
    }
    if (r.key === "userTypes") {
      if (!peopleAllowed) return [];
      const lines = describeUserTypesChange(
        (r.before as { custom: CustomType[] }).custom ?? [],
        (r.after as { custom: CustomType[] }).custom ?? [],
      );
      return [{ ...base, section: sectionLabels.userTypes, lines }];
    }
    if (r.key === "notifications") {
      if (!settingsAllowed) return [];
      const lines = describeNotificationsChange(r.before as Notifications, r.after as Notifications);
      return [{ ...base, section: sectionLabels.notifications, lines }];
    }
    if (r.key === "catalogue") {
      if (!coursesAllowed) return [];
      const lines = describeCatalogueChange(r.before as CatalogueLists, r.after as CatalogueLists);
      return [{ ...base, section: sectionLabels.catalogue, lines }];
    }
    if (r.key === "courseLooks") {
      if (!coursesAllowed) return [];
      const lines = describeCourseLooksChange(r.before as CourseLooks, r.after as CourseLooks);
      return [{ ...base, section: sectionLabels.courseLooks, lines }];
    }
    if (r.key === "help") {
      if (!settingsAllowed) return [];
      return [
        {
          ...base,
          section: sectionLabels.help,
          lines: describeHelpChange(r.before as Help, r.after as Help),
        },
      ];
    }
    if (r.key === "labels" || r.key === "retention" || r.key === "ai") {
      if (!settingsAllowed) return [];
      const lines =
        r.key === "labels"
          ? describeLabelsChange(r.before as Labels, r.after as Labels)
          : r.key === "retention"
            ? describeRetentionChange(r.before as Retention, r.after as Retention)
            : describeAiChange(r.before as AiSettings, r.after as AiSettings);
      return [{ ...base, section: sectionLabels[r.key], lines }];
    }
    // Course purchases (decision 42).
    if (r.key === "payments" || r.key === "coursePrices") {
      if (r.key === "payments" ? !settingsAllowed : !coursesAllowed) return [];
      const lines =
        r.key === "payments"
          ? describePaymentsChange(r.before as PaymentsSettings, r.after as PaymentsSettings)
          : describePricesChange(r.before as CoursePrices, r.after as CoursePrices);
      return [{ ...base, section: sectionLabels[r.key], lines }];
    }
    // Single sign-on (decision 44).
    if (r.key === "singleSignOn") {
      if (!settingsAllowed) return [];
      const lines = describeSingleSignOnChange(
        r.before as SingleSignOnSettings,
        r.after as SingleSignOnSettings,
        (k) => userTypeOf(k, loaded.userTypes.custom).label,
      );
      return [{ ...base, section: sectionLabels.singleSignOn, lines }];
    }
    // Webhooks (decision 45).
    if (r.key === "webhooks") {
      if (!settingsAllowed) return [];
      const lines = describeWebhooksChange(r.before as WebhooksSettings, r.after as WebhooksSettings);
      return [{ ...base, section: sectionLabels.webhooks, lines }];
    }
    if (r.key === "skin") {
      if (!settingsAllowed) return [];
      const lines = describeSkinChange(r.before as SkinSettings, r.after as SkinSettings);
      return [{ ...base, section: sectionLabels.skin, lines }];
    }
    if (r.key === "statistics") {
      if (!settingsAllowed) return [];
      const lines = describeStatisticsChange(r.before as StatisticsSettings, r.after as StatisticsSettings);
      return [{ ...base, section: sectionLabels.statistics, lines }];
    }
    if (r.key === "addons") {
      if (!settingsAllowed) return [];
      const lines = describeAddonsChange(r.before as AddonsSettings, r.after as AddonsSettings, addonWords());
      return [{ ...base, section: sectionLabels.addons, lines }];
    }
    if (r.key === "sessions") {
      if (!settingsAllowed) return [];
      const lines = diffSection("sessions", r.before as object, r.after as object).map(
        (c) => `${c.label}: ${String(c.before ?? "(none)")} → ${String(c.after ?? "(none)")}`,
      );
      return [{ ...base, section: sectionLabels.sessions, lines }];
    }
    if (!isSiteSettingKey(r.key) || !settingsAllowed) return [];
    const key = r.key;
    const lines = diffSection(key, r.before as object, r.after as object).map((c) => {
      const before = c.field === "logoKey" ? (c.before ? "a logo" : "no logo") : String(c.before ?? "");
      const after = c.field === "logoKey" ? (c.after ? "a new logo" : "no logo") : String(c.after ?? "");
      return `${c.label}: ${before || "(blank)"} → ${after || "(blank)"}`;
    });
    return [{ ...base, section: sectionLabels[key], lines }];
  });
  const words = q.toLowerCase();
  const found = words
    ? changes.filter((c) => `${c.section} ${c.by} ${c.lines.join(" ")}`.toLowerCase().includes(words))
    : changes;
  return {
    q,
    sort,
    changes: sortRows(found.slice(0, SHOWN), sort, {
      when: (c) => c.when,
      change: (c) => c.lines[0] ?? "",
      section: (c) => c.section,
      by: (c) => c.by,
    }),
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor, access } = await requireStaff(services, request, [
    "settings.manage",
    "people.manage",
    "groups.manage",
    "courses.manage",
  ]);
  const form = await request.formData();
  const changeId = String(form.get("changeId"));
  // While the hosting has add-ons and skins off (decision 64) their changes are not undone: that would choose a skin
  // or switch an add-on on where neither exists.
  if (!services.addons && UUID.test(changeId)) {
    const [change] = await services.db
      .select({ key: settingChanges.key })
      .from(settingChanges)
      .where(eq(settingChanges.id, changeId))
      .limit(1);
    if (change && ADDON_KEYS.includes(change.key))
      return data({ message: "That change could not be found." }, { status: 409 });
  }
  const result = await undoAnyChange(services.db, actor, access, changeId, services.siteName);
  if (!result.ok) return data({ message: result.message }, { status: 409 });
  return { message: result.message };
}

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Europe/London",
});

export default function History({ loaderData: d }: Route.ComponentProps) {
  const result = useActionData<typeof action>();
  const busy = useNavigation().state !== "idle";
  const location = useLocation();
  useOpenWhenChosen(oneChosen(location.search));
  const rows = d.changes.map((c) => ({ ...c, name: c.lines[0] ?? c.section }));
  const columns: ListColumn<Change & { name: string }>[] = [
    {
      header: "What changed",
      main: true,
      sort: "change",
      cell: () => null,
      // A change of several lines shows them all: together they are the change.
      after: (c) =>
        c.lines.length > 1 ? (
          <ul className="text-(--ink2)">
            {c.lines.slice(1).map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        ) : null,
    },
    { header: "Section", sort: "section", cell: (c) => `${c.section}${c.undo ? " (undo)" : ""}` },
    { header: "Who", sort: "by", wide: true, cell: (c) => c.by },
    { header: "When", sort: "when", num: true, cell: (c) => dateFormat.format(new Date(c.when)) },
    // Undoing is what people come here to do, so it stays one press away on the row as well as in the panel.
    {
      header: "Undo",
      cell: (c) =>
        c.canUndo ? (
          <Form method="post">
            <input type="hidden" name="changeId" value={c.id} />
            <button type="submit" className="k-btn k-btn-alt k-btn-sm whitespace-nowrap" disabled={busy}>
              Undo this change
            </button>
          </Form>
        ) : null,
    },
  ];
  const sortValue = sortParam(d.sort);
  return (
    <div className="k-page k-lp">
      <div className="k-lp-notes">
        {/* Phones have no top bar: the page's name and its count are here instead. */}
        <div className="k-phead">
          <h1>Change history</h1>
          <p className="k-lead">{countLine(d)}</p>
        </div>
        {result && (
          <p role="status" className="k-note">
            {result.message}
          </p>
        )}
      </div>
      <Form
        method="post"
        action="/search-words"
        role="search"
        aria-label="Find changes"
        className="k-ltools"
        preventScrollReset
      >
        {sortValue !== "-when" && <input type="hidden" name="sort" value={sortValue} />}
        <label className="k-search">
          <KIcon name="search" size={16} />
          <span className="sr-only">Search what changed, its section or who made it</span>
          <input name="q" type="search" defaultValue={d.q} placeholder="Search changes" />
        </label>
      </Form>
      <SelectTable
        caption="Changes, newest first"
        one="change"
        rows={rows}
        total={rows.length}
        columns={columns}
        sort={d.sort}
        pick={false}
        second={(c) =>
          `${c.section}${c.undo ? " (undo)" : ""} · ${dateFormat.format(new Date(c.when))} · ${c.by}`
        }
        empty={
          d.q ? (
            <>
              <span>No changes match.</span>
              <Link to="/admin/history" className="k-btn k-btn-alt k-btn-sm">
                Clear the filters
              </Link>
            </>
          ) : (
            <EmptyState
              icon="audit"
              title="Nothing has been changed yet"
              line="Each change to the site's settings, people and groups is listed here as it is made, with who made it and a way to undo it."
              action={{ label: "Go to Settings", to: "/admin/settings" }}
            />
          )
        }
      />
    </div>
  );
}
