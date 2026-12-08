import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { type AddonsSettings, describeAddonsChange } from "~/config/addons";
import { type AiSettings, describeAiChange } from "~/config/ai";
import { type CatalogueLists, describeCatalogueChange } from "~/config/catalogue";
import {
  claudeMayPrepare,
  type FullChange,
  fixedFieldChanged,
  fullChanges,
  sectionHash,
} from "~/config/claude-settings";
import { type CourseLooks, describeCourseLooksChange } from "~/config/course-schemes";
import { describeHelpChange, type Help } from "~/config/help";
import { describeLabelsChange, type Labels } from "~/config/labels";
import { diffSection, isSettingKey, type SettingKey, sectionLabels, settingsSchema } from "~/config/model";
import { describeNotificationsChange, type Notifications } from "~/config/notifications";
import { describeRetentionChange, type Retention } from "~/config/retention";
import { describeSkinChange, type SkinSettings } from "~/config/skins";
import { describeStatisticsChange, type StatisticsSettings } from "~/config/statistics";
import { type Actor, applyChange, loadSettings } from "~/config/store.server";
import { claudeProposals, enrolments, groupMembers, groups, settingChanges, user } from "~/db/schema";
import { recordAccess } from "~/server/access-log.server";
import { addonWords } from "~/server/addons/built.server";
import type { ClaudePerson } from "~/server/claude.server";
import { settleArrival } from "~/server/claude-arrivals.server";
import { applyPeopleProposal } from "~/server/claude-people.server";
import { listCourses } from "~/server/courses.server";
import type { Database } from "~/server/db";
import { listGroups } from "~/server/groups.server";
import {
  courseLearners,
  enrolPeople,
  publishedCourse,
  removeEnrolment,
  setDueDate,
} from "~/server/learning.server";
import { byName, emailIn, peopleMatching } from "~/server/people-store.server";
import { type ReviewTextPayload, saveReviewText } from "~/server/review-stage.server";
import { ensureStarterCourses } from "~/server/starter-courses.server";

/**
 * What Claude can do on a site for the person it acts for (docs/features/admin-assistant.md, sections 3 and 4).
 * Every function checks that person's permissions as the pages do. Looking up changes nothing; preparing stores a
 * proposal that is applied only when the person saves it on the site.
 */

/**
 * Which permissions each tool needs (any one of them). Claude is only told about the tools the person's user type
 * allows; each tool also checks again when used.
 */
export const TOOL_PERMISSIONS: Record<string, readonly ClaudePerson["access"]["permissions"][number][]> = {
  list_courses: ["courses.manage", "reports.view", "people.manage"],
  list_groups: ["groups.manage", "people.manage", "reports.view", "courses.manage"],
  find_people: ["people.manage", "reports.view"],
  course_progress: ["reports.view", "courses.manage"],
  get_settings: ["settings.manage"],
  prepare_enrolment: ["courses.manage", "people.manage"],
  prepare_settings_change: ["settings.manage"],
  prepare_people_change: ["people.manage"],
  prepare_group_change: ["groups.manage"],
  prepare_group_membership: ["groups.manage"],
  my_prepared_changes: [],
  // Everyone connected has a briefing for their role (decision 0071).
  get_briefing: [],
  get_icon_rules: ["courses.manage"],
  set_course_icon: ["courses.manage"],
  // The course builder's hand-over (docs/features/course-builder-claude.md).
  collect_course_requests: ["courses.manage"],
  read_course: ["courses.manage"],
  read_course_item: ["courses.manage"],
  list_course_sources: ["courses.manage"],
  read_course_source: ["courses.manage"],
  send_course_draft: ["courses.manage"],
  finish_course_request: ["courses.manage"],
  // Reviewing (decision 0075): a reviewer's or final approver's Claude reads only the reviews they turn it on for,
  // and drafts only their own comments; a designer's prepares a round's summary and the final approver's brief.
  list_my_reviews: ["courses.review"],
  read_review_course: ["courses.review"],
  read_review_item: ["courses.review"],
  read_review_comments: ["courses.review", "courses.manage"],
  draft_review_comment: ["courses.review"],
  prepare_round_summary: ["courses.manage"],
  prepare_approver_brief: ["courses.manage"],
};

/** The tools Claude is told about for someone with these permissions. */
export const toolsFor = (permissions: readonly string[]) =>
  Object.entries(TOOL_PERMISSIONS)
    .filter(([, need]) => need.length === 0 || need.some((p) => permissions.includes(p)))
    .map(([name]) => name);

/**
 * What a tool stored from what the AI sent, for the person's own record (decision 0071): what it is in the site's
 * own words, the course it is for, and the draft or prepared change it became.
 */
export type Stored = {
  what: string;
  courseId?: string | null;
  draftId?: string | null;
  proposalId?: string | null;
  outcome?: "waiting" | "saved" | "done";
};

export type ToolResult =
  | { ok: true; text: string; data?: unknown; stored?: Stored }
  | { ok: false; text: string; data?: unknown; stored?: undefined };

/** How long a prepared change can wait to be saved. */
export const PROPOSAL_HOURS = 24;

const MAX_ROWS = 50;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function needs(person: ClaudePerson, ...any: ClaudePerson["access"]["permissions"]): ToolResult | null {
  return any.some((p) => person.access.permissions.includes(p))
    ? null
    : { ok: false, text: "Your user type doesn't allow this, so Claude can't do it for you either." };
}

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
const fmtDate = (d: Date) =>
  d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

// ---- Looking up ----

export async function listCoursesTool(db: Database, person: ClaudePerson, q?: string): Promise<ToolResult> {
  const refused = needs(person, "courses.manage", "reports.view", "people.manage");
  if (refused) return refused;
  const rows = (await listCourses(db, { templates: false, q })).slice(0, MAX_ROWS);
  const data = rows.map((r) => ({
    id: r.id,
    title: r.title,
    published: r.publishedVersion != null && !r.archivedAt,
    state: r.archivedAt ? "archived" : r.state,
  }));
  return { ok: true, text: `${plural(data.length, "course")} found.`, data };
}

export async function listGroupsTool(db: Database, person: ClaudePerson, q?: string): Promise<ToolResult> {
  const refused = needs(person, "groups.manage", "people.manage", "reports.view", "courses.manage");
  if (refused) return refused;
  const { rows, total } = await listGroups(db, { q });
  const data = rows.map((r) => ({ id: r.id, name: r.name, ref: r.ref, people: r.people, lead: r.leadName }));
  return {
    ok: true,
    text: `${plural(total, "group")} found${total > data.length ? `; showing ${data.length}` : ""}.`,
    data,
  };
}

export async function findPeopleTool(db: Database, person: ClaudePerson, q: string): Promise<ToolResult> {
  const refused = needs(person, "people.manage", "reports.view");
  if (refused) return refused;
  const term = q.trim().slice(0, 80);
  if (!term)
    return {
      ok: false,
      text: "Specify who to look for: part of a name, an email address or its domain.",
    };
  // Whole words of a name, or a whole address or domain: names are stored encrypted (decision 0059).
  const rows = byName(
    await db
      .select({ id: user.id, name: user.name, email: user.email, role: user.role, banned: user.banned })
      .from(user)
      .where(await peopleMatching(term))
      .limit(1000),
    (r) => r.name,
    (r) => r.email,
  ).slice(0, MAX_ROWS);
  const member = rows.length
    ? await db
        .select({ userId: groupMembers.userId, name: groups.name })
        .from(groupMembers)
        .innerJoin(groups, eq(groups.id, groupMembers.groupId))
        .where(
          inArray(
            groupMembers.userId,
            rows.map((r) => r.id),
          ),
        )
    : [];
  const data = rows.map((r) => ({
    name: r.name,
    email: r.email,
    userType: r.role ?? "learner",
    active: !r.banned,
    groups: member.filter((m) => m.userId === r.id).map((m) => m.name),
  }));
  // What Claude read is recorded: how many people, not who (ASVS 8.3.5).
  await recordAccess({ db }, person.actor, "access.claude-people", "People", { people: data.length });
  return { ok: true, text: `${plural(data.length, "person", "people")} found.`, data };
}

export async function courseProgressTool(
  db: Database,
  person: ClaudePerson,
  courseId: string,
  groupName?: string,
): Promise<ToolResult> {
  const refused = needs(person, "reports.view", "courses.manage");
  if (refused) return refused;
  if (!UUID.test(courseId))
    return { ok: false, text: "That isn't a course on this site. List the courses first." };
  let rows = await courseLearners(db, courseId);
  if (groupName) rows = rows.filter((r) => r.group.toLowerCase().includes(groupName.toLowerCase()));
  const data = rows.slice(0, 500).map((r) => ({
    name: r.name,
    email: r.email,
    group: r.group,
    status: r.status,
    due: (r as { due?: string | null }).due ?? null,
  }));
  await recordAccess({ db }, person.actor, "access.claude-progress", "Course progress", {
    courseId,
    people: data.length,
  });
  return {
    ok: true,
    text: `${plural(rows.length, "learner")} on this course${groupName ? ` in "${groupName}"` : ""}.`,
    data,
  };
}

export async function getSettingsTool(db: Database, person: ClaudePerson, siteName: string, section: string) {
  const refused = needs(person, "settings.manage");
  if (refused) return refused;
  // An add-on's settings can hold what it needs to reach another service, so Claude does not read them. While the
  // hosting has add-ons and skins off (decision 64) there is no skin to read either.
  if (
    !isSettingKey(section) ||
    section === "userTypes" ||
    section === "claude" ||
    section === "addons" ||
    (section === "skin" && !person.access.addons)
  )
    return {
      ok: false as const,
      text: `There is no settings section called "${section}" that Claude can read.`,
    };
  const settings = await loadSettings(db, siteName);
  return { ok: true as const, text: `Current ${sectionLabels[section]} settings.`, data: settings[section] };
}

// ---- Preparing changes ----

/** A saved enrolment as Change history keeps it (key "enrol:" and the course id). */
export type EnrolChange = { courseTitle: string; userIds: string[]; names: string[]; dueDate: string | null };

/** Change history's words for a saved enrolment. */
export function describeEnrolChange(after: EnrolChange): string[] {
  const n = after.userIds.length;
  const who =
    after.names.slice(0, 10).join(", ") +
    (after.names.length > 10 ? ` and ${after.names.length - 10} more` : "");
  return [
    `Enrolled ${n} ${n === 1 ? "person" : "people"} on ${after.courseTitle}${after.dueDate ? `, due ${after.dueDate.split("-").reverse().join("/")}` : ""}`,
    ...(who ? [who] : []),
  ];
}

/**
 * Undoes a saved enrolment: each person is taken off the course again unless they have started it, in which
 * case they stay (their work is never thrown away) and the message says so.
 */
export async function undoEnrolChange(
  db: Database,
  actor: Actor,
  change: { id: string; key: string; after: unknown },
): Promise<{ ok: boolean; message: string }> {
  const courseId = change.key.slice("enrol:".length);
  const after = change.after as EnrolChange;
  const rows = await db
    .select({ id: enrolments.id, userId: enrolments.userId, startedAt: enrolments.startedAt })
    .from(enrolments)
    .where(
      and(
        eq(enrolments.courseId, courseId),
        inArray(enrolments.userId, after.userIds.length ? after.userIds : [""]),
        ne(enrolments.status, "removed"),
      ),
    );
  let removed = 0;
  let kept = 0;
  for (const r of rows) {
    if (r.startedAt) {
      kept++;
      continue;
    }
    const res = await removeEnrolment(db, actor, courseId, r.id);
    if (res.ok) removed++;
  }
  await db.insert(settingChanges).values({
    actorId: actor.id,
    actorKind: actor.kind,
    key: change.key,
    before: after,
    after: { userIds: [] },
    undoOf: change.id,
  });
  const parts = [`Undone: ${removed} ${removed === 1 ? "person" : "people"} taken off ${after.courseTitle}.`];
  if (kept) parts.push(`${kept} had already started, so they stay enrolled.`);
  return { ok: true, message: parts.join(" ") };
}

export type EnrolPayload = {
  courseId: string;
  courseTitle: string;
  userIds: string[];
  names: string[];
  already: string[];
  group: string | null;
  dueDate: string | null;
};

/**
 * A settings change in short plain lines, as Change history words it, for Claude's reply in the chat: sections
 * with their own describer use it; otherwise each changed field, with a list or group of values named as changed.
 * The "Check before saving" page shows every value in full instead (fullChanges).
 */
export function describeSettings(section: SettingKey, before: object, after: object): string[] {
  switch (section) {
    case "notifications":
      return describeNotificationsChange(before as Notifications, after as Notifications);
    case "help":
      return describeHelpChange(before as Help, after as Help);
    case "labels":
      return describeLabelsChange(before as Labels, after as Labels);
    case "retention":
      return describeRetentionChange(before as Retention, after as Retention);
    case "ai":
      return describeAiChange(before as AiSettings, after as AiSettings);
    case "catalogue":
      return describeCatalogueChange(before as CatalogueLists, after as CatalogueLists);
    case "courseLooks":
      return describeCourseLooksChange(before as CourseLooks, after as CourseLooks);
    case "skin":
      return describeSkinChange(before as SkinSettings, after as SkinSettings);
    case "addons":
      return describeAddonsChange(before as AddonsSettings, after as AddonsSettings, addonWords());
    case "statistics":
      return describeStatisticsChange(before as StatisticsSettings, after as StatisticsSettings);
    default:
      return diffSection(section, before, after).map((c) =>
        (c.before !== null && typeof c.before === "object") ||
        (c.after !== null && typeof c.after === "object")
          ? `${c.label} changed`
          : c.field === "logoKey"
            ? `${c.label}: ${c.before ? "a logo" : "no logo"} → ${c.after ? "a new logo" : "no logo"}`
            : `${c.label}: ${String(c.before ?? "") || "(blank)"} → ${String(c.after ?? "") || "(blank)"}`,
      );
  }
}

/**
 * A prepared settings change: the whole section as it will be saved, the fingerprint of the section as it stood
 * when Claude prepared it (sectionHash), and Claude's short lines. Older proposals have no fingerprint.
 */
export type SettingsPayload = { section: SettingKey; after: unknown; hash?: string; lines: string[] };

async function propose(db: Database, person: ClaudePerson, kind: string, title: string, payload: unknown) {
  const [row] = await db
    .insert(claudeProposals)
    .values({
      userId: person.id,
      kind,
      title,
      payload,
      expiresAt: new Date(Date.now() + PROPOSAL_HOURS * 60 * 60 * 1000),
    })
    .returning({ id: claudeProposals.id });
  return row?.id as string;
}

export const proposalPath = (id: string) => `/admin/claude/check/${id}`;

/** Stores a prepared people or group change and tells Claude where the person checks and saves it. */
export async function preparePeopleOrGroupTool(
  db: Database,
  person: ClaudePerson,
  baseURL: string,
  kind: "people" | "group" | "membership",
  prepared: { ok: true; title: string; payload: unknown } | { ok: false; text: string },
): Promise<ToolResult> {
  if (!prepared.ok) return { ok: false, text: prepared.text };
  const id = await propose(db, person, kind, prepared.title, prepared.payload);
  const lines = (prepared.payload as { lines: string[] }).lines;
  return {
    ok: true,
    text: `Prepared, not yet saved: ${prepared.title} (${lines.join("; ")}). Nothing has changed. Check and save it on the site: ${baseURL}${proposalPath(id)}`,
    data: { checkAndSave: `${baseURL}${proposalPath(id)}`, changes: lines },
    stored: { what: prepared.title, proposalId: id },
  };
}

export async function prepareEnrolmentTool(
  db: Database,
  person: ClaudePerson,
  baseURL: string,
  input: { courseId: string; groupName?: string; emails?: string[]; dueDate?: string },
): Promise<ToolResult> {
  const refused = needs(person, "courses.manage", "people.manage");
  if (refused) return refused;
  if (!UUID.test(input.courseId))
    return { ok: false, text: "That isn't a course on this site. List the courses first." };
  const pub = await publishedCourse(db, input.courseId);
  if (!pub) return { ok: false, text: "That course isn't published yet, so nobody can be enrolled on it." };
  if (input.dueDate && (!DATE.test(input.dueDate) || Number.isNaN(Date.parse(input.dueDate))))
    return { ok: false, text: "Give the due date as a date, such as 2027-03-31." };
  if (input.dueDate && Date.parse(input.dueDate) < Date.now() - 24 * 60 * 60 * 1000)
    return { ok: false, text: "The due date is in the past." };
  let ids: string[] = [];
  let groupLabel: string | null = null;
  if (input.groupName) {
    const found = await db
      .select({ id: groups.id, name: groups.name })
      .from(groups)
      // The exact name, in any case: a name's own % or _ matches only itself (ASVS 5.3.5).
      .where(sql`lower(${groups.name}) = lower(${input.groupName.trim()})`);
    if (found.length !== 1)
      return {
        ok: false,
        text: `No group is called "${input.groupName}". List the groups to find its exact name.`,
      };
    groupLabel = found[0]?.name ?? null;
    ids = (
      await db
        .select({ id: groupMembers.userId })
        .from(groupMembers)
        .where(eq(groupMembers.groupId, found[0]?.id as string))
    ).map((r) => r.id);
  }
  if (input.emails?.length) {
    const wanted = [...new Set(input.emails.map((e) => e.trim().toLowerCase()).filter(Boolean))].slice(
      0,
      5000,
    );
    const people = await db
      .select({ id: user.id, email: user.email })
      .from(user)
      .where(await emailIn(wanted));
    const unknown = wanted.filter((e) => !people.some((p) => p.email.toLowerCase() === e));
    if (unknown.length)
      return { ok: false, text: `These aren't people on the site: ${unknown.slice(0, 10).join(", ")}.` };
    ids = [...new Set([...ids, ...people.map((p) => p.id)])];
  }
  if (ids.length === 0) return { ok: false, text: "Specify the group or the people (by email) to enrol." };
  const people = await db
    .select({ id: user.id, name: user.name, banned: user.banned })
    .from(user)
    .where(inArray(user.id, ids));
  byName(people, (p) => p.name);
  const active = people.filter((p) => !p.banned);
  const enrolled = new Set(
    (
      await db
        .select({ userId: enrolments.userId })
        .from(enrolments)
        .where(
          and(
            eq(enrolments.courseId, input.courseId),
            ne(enrolments.status, "removed"),
            inArray(
              enrolments.userId,
              active.map((p) => p.id),
            ),
          ),
        )
    ).map((r) => r.userId),
  );
  const toEnrol = active.filter((p) => !enrolled.has(p.id));
  const already = active.filter((p) => enrolled.has(p.id));
  if (toEnrol.length === 0)
    return { ok: false, text: "Everyone you named is already enrolled on that course." };
  const payload: EnrolPayload = {
    courseId: input.courseId,
    courseTitle: pub.row.title,
    userIds: toEnrol.map((p) => p.id),
    names: toEnrol.map((p) => p.name),
    already: already.map((p) => p.name),
    group: groupLabel,
    dueDate: input.dueDate ?? null,
  };
  const title = `Enrol ${plural(toEnrol.length, "person", "people")} on ${pub.row.title}`;
  const id = await propose(db, person, "enrol", title, payload);
  const due = input.dueDate ? `, due ${fmtDate(new Date(`${input.dueDate}T00:00:00Z`))}` : "";
  return {
    ok: true,
    text: `Prepared, not yet saved: ${title}${due}.${already.length ? ` ${plural(already.length, "person is", "people are")} already enrolled and will be left as they are.` : ""} Nothing has changed. Check and save it on the site: ${baseURL}${proposalPath(id)}`,
    data: {
      checkAndSave: `${baseURL}${proposalPath(id)}`,
      enrol: payload.names.slice(0, 20),
      more: Math.max(0, payload.names.length - 20),
    },
    stored: { what: title, courseId: input.courseId, proposalId: id },
  };
}

/**
 * Prepares a change to one settings section, for its person to check and save. Claude may change only the
 * sections in CLAUDE_SECTIONS, and only where the person could change them on the page (decision 40). The
 * proposal keeps the section's fingerprint as it stood, so saving is refused if anyone changes it meanwhile.
 */
export async function prepareSettingsTool(
  db: Database,
  person: ClaudePerson,
  baseURL: string,
  siteName: string,
  section: string,
  changes: Record<string, unknown>,
): Promise<ToolResult> {
  const refused = needs(person, "settings.manage");
  if (refused) return refused;
  const may = claudeMayPrepare(section, person.access.permissions, { addons: person.access.addons });
  if (!may.ok) return { ok: false, text: may.text };
  const key = may.section;
  const current = (await loadSettings(db, siteName))[key] as Record<string, unknown>;
  const merged = mergeDeep(current, changes);
  const parsed = settingsSchema[key].safeParse(merged);
  if (!parsed.success)
    return {
      ok: false,
      text: `That change isn't allowed: ${parsed.error.issues.map((i) => i.message).join(" ")}`,
    };
  const after = parsed.data as object;
  const fixed = fixedFieldChanged(key, current, after);
  if (fixed) return { ok: false, text: fixed };
  if (fullChanges(key, current, after).length === 0)
    return { ok: false, text: "That's already how the settings are; nothing to change." };
  const lines = describeSettings(key, current, after);
  const title = `Change ${sectionLabels[key]}`;
  const payload: SettingsPayload = { section: key, after, hash: await sectionHash(current), lines };
  const id = await propose(db, person, "settings", title, payload);
  return {
    ok: true,
    text: `Prepared, not yet saved: ${title} (${lines.join("; ")}). Nothing has changed. Check and save it on the site: ${baseURL}${proposalPath(id)}`,
    data: { checkAndSave: `${baseURL}${proposalPath(id)}`, changes: lines },
    stored: { what: title, proposalId: id },
  };
}

/** What the "Check before saving" page shows for a prepared settings change, worked out again from the site now. */
export type SettingsCheck = { rows: FullChange[]; problem: string | null };

/**
 * Works out a prepared settings change against the settings as they are now: every changed value in full, or the
 * reason it can no longer be saved (the person may no longer change that section, or the section has changed
 * since Claude prepared it). Run when the page opens and again when the person saves.
 */
export async function checkSettingsProposal(
  db: Database,
  person: ClaudePerson,
  siteName: string,
  payload: SettingsPayload,
): Promise<SettingsCheck> {
  const may = claudeMayPrepare(payload.section, person.access.permissions, {
    addons: person.access.addons,
  });
  if (!may.ok) return { rows: [], problem: may.text };
  const key = may.section;
  const current = (await loadSettings(db, siteName))[key] as object;
  // A proposal prepared before fingerprints were kept has nothing to compare, so it is treated as out of date.
  if (!payload.hash || (await sectionHash(current)) !== payload.hash)
    return { rows: [], problem: staleText(key) };
  const parsed = settingsSchema[key].safeParse(payload.after);
  if (!parsed.success) return { rows: [], problem: "This change is no longer allowed. Ask Claude again." };
  const after = parsed.data as object;
  const fixed = fixedFieldChanged(key, current, after);
  if (fixed) return { rows: [], problem: fixed };
  return { rows: fullChanges(key, current, after), problem: null };
}

const staleText = (section: SettingKey) =>
  `The ${sectionLabels[section]} settings have changed since Claude prepared this, so it can't be saved. Ask Claude to prepare it again.`;

function mergeDeep(base: Record<string, unknown>, change: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(change)) {
    const was = base[k];
    out[k] =
      v && typeof v === "object" && !Array.isArray(v) && was && typeof was === "object" && !Array.isArray(was)
        ? mergeDeep(was as Record<string, unknown>, v as Record<string, unknown>)
        : v;
  }
  return out;
}

export async function recentProposalsTool(db: Database, person: ClaudePerson): Promise<ToolResult> {
  const rows = await db
    .select()
    .from(claudeProposals)
    .where(eq(claudeProposals.userId, person.id))
    .orderBy(desc(claudeProposals.createdAt))
    .limit(10);
  const now = Date.now();
  const data = rows.map((r) => ({
    title: r.title,
    prepared: r.createdAt.toISOString(),
    outcome: r.status === "waiting" && r.expiresAt.getTime() < now ? "expired" : r.status,
  }));
  return { ok: true, text: `Your last ${plural(data.length, "prepared change")}.`, data };
}

// ---- Saving or cancelling, by the person on the site ----

export type ProposalView = {
  id: string;
  title: string;
  kind: "enrol" | "settings" | "people" | "group" | "membership" | "review-summary" | "approver-brief";
  payload: EnrolPayload | SettingsPayload | { lines: string[] };
  status: string;
  expired: boolean;
  createdAt: string;
  expiresAt: string;
};

export async function proposalFor(db: Database, userId: string, id: string): Promise<ProposalView | null> {
  if (!UUID.test(id)) return null;
  const [r] = await db
    .select()
    .from(claudeProposals)
    .where(and(eq(claudeProposals.id, id), eq(claudeProposals.userId, userId)));
  if (!r) return null;
  return {
    id: r.id,
    title: r.title,
    kind: r.kind as ProposalView["kind"],
    payload: r.payload as ProposalView["payload"],
    status: r.status,
    expired: r.status === "waiting" && r.expiresAt.getTime() < Date.now(),
    createdAt: r.createdAt.toISOString(),
    expiresAt: r.expiresAt.toISOString(),
  };
}

export async function decideProposal(
  db: Database,
  person: ClaudePerson,
  siteName: string,
  id: string,
  save: boolean,
): Promise<{ ok: boolean; message: string; changeId?: string | null }> {
  const p = await proposalFor(db, person.id, id);
  if (!p) return { ok: false, message: "That prepared change isn't yours or doesn't exist." };
  if (p.status !== "waiting") return { ok: false, message: `This change was already ${p.status}.` };
  if (p.expired) return { ok: false, message: "This change has expired. Ask Claude to prepare it again." };
  // Claim it first, so a double click or two tabs can't apply it twice.
  const claimed = await db
    .update(claudeProposals)
    .set({ status: save ? "saving" : "cancelled", decidedAt: new Date() })
    .where(and(eq(claudeProposals.id, id), eq(claudeProposals.status, "waiting")))
    .returning({ id: claudeProposals.id });
  if (claimed.length === 0) return { ok: false, message: "This change was already dealt with." };
  if (!save) {
    await settleArrival(db, person.id, { proposalId: id }, "cancelled");
    return { ok: true, message: "Cancelled. Nothing was changed." };
  }
  const finish = async (status: string, changeId: string | null = null) => {
    await db.update(claudeProposals).set({ status, changeId }).where(eq(claudeProposals.id, id));
    if (status === "saved") await settleArrival(db, person.id, { proposalId: id }, "saved");
  };
  if (p.kind === "people" || p.kind === "group" || p.kind === "membership") {
    const r = await applyPeopleProposal(db, person, p.kind, p.payload);
    if (!r.ok) {
      await finish("waiting");
      return { ok: false, message: r.message };
    }
    await finish("saved", r.changeId ?? null);
    return { ok: true, message: `Saved: ${p.title}.`, changeId: r.changeId ?? null };
  }
  // A round's summary or the final approver's brief, from the designer's Claude (decision 0075).
  if (p.kind === "review-summary" || p.kind === "approver-brief") {
    const r = await saveReviewText(
      db,
      person.access.permissions,
      p.kind,
      p.payload as unknown as ReviewTextPayload,
    );
    if (!r.ok) {
      await finish("waiting");
      return { ok: false, message: r.message };
    }
    await finish("saved");
    return { ok: true, message: `Saved: ${p.title}.` };
  }
  if (p.kind === "settings") {
    const sp = p.payload as SettingsPayload;
    const refused = needs(person, "settings.manage");
    if (refused) return finish("waiting").then(() => ({ ok: false, message: refused.text }));
    const check = await checkSettingsProposal(db, person, siteName, sp);
    if (check.problem) {
      await finish("waiting");
      return { ok: false, message: check.problem };
    }
    // Checked again inside the save, with the section locked, so a change saved a moment ago is not overwritten.
    const r = await applyChange(db, person.actor, sp.section, sp.after, {
      siteName,
      unchangedSince: sp.hash,
    });
    if (!r.ok) {
      await finish("waiting");
      return {
        ok: false,
        message: r.stale ? staleText(sp.section) : (Object.values(r.errors)[0] ?? "Not saved."),
      };
    }
    // As the Help page does when it saves.
    if (sp.section === "help") await ensureStarterCourses(db, siteName, true, Boolean(person.access.addons));
    await finish("saved", r.changeId);
    return { ok: true, message: `Saved: ${p.title}.`, changeId: r.changeId };
  }
  const ep = p.payload as EnrolPayload;
  const refused = needs(person, "courses.manage", "people.manage");
  if (refused) return finish("waiting").then(() => ({ ok: false, message: refused.text }));
  const emails = (await db.select({ email: user.email }).from(user).where(inArray(user.id, ep.userIds))).map(
    (r) => r.email,
  );
  const r = await enrolPeople(db, person.actor, ep.courseId, emails);
  if (!r.ok) {
    await finish("waiting");
    return { ok: false, message: r.message };
  }
  if (ep.dueDate) {
    const rows = await db
      .select({ id: enrolments.id })
      .from(enrolments)
      .where(and(eq(enrolments.courseId, ep.courseId), inArray(enrolments.userId, ep.userIds)));
    for (const e of rows) await setDueDate(db, person.actor, ep.courseId, e.id, ep.dueDate);
  }
  // In Change history as the person's change, prepared by Claude, so it can be undone there (AP9).
  const record: EnrolChange = {
    courseTitle: ep.courseTitle,
    userIds: ep.userIds,
    names: ep.names,
    dueDate: ep.dueDate ?? null,
  };
  const [change] = await db
    .insert(settingChanges)
    .values({
      actorId: person.actor.id,
      actorKind: person.actor.kind,
      key: `enrol:${ep.courseId}`,
      before: { userIds: [] },
      after: record,
    })
    .returning({ id: settingChanges.id });
  await finish("saved", change?.id ?? null);
  return { ok: true, message: `Saved: ${p.title}.`, changeId: change?.id ?? null };
}
