import { and, asc, eq, ilike, inArray, isNull, or, type SQL, sql } from "drizzle-orm";
import type { Actor } from "~/config/store.server";
import { auditEvents, groupMembers, groups, personActivity, settingChanges, user } from "~/db/schema";
import type { Database } from "~/server/db";
import { queueEmails } from "~/server/email-queue.server";
import { toCsv } from "~/server/people-admin.server";
import { compareNames } from "~/server/people-store.server";

/** The Groups list: search, filters, paging, selections and bulk actions. */
export type GroupFilters = { q?: string; lead?: string; people?: string };

// Sub-queries name their tables in full: Drizzle leaves column names unqualified in single-table queries.
const peopleCount = sql<number>`(select count(*)::int from group_members gm where gm.group_id = "groups"."id")`;
const leadWelcomed = sql`exists (select 1 from email_sends es where es.group_id = "groups"."id" and es.user_id = "groups"."lead_user_id" and es.kind = 'lead-welcome' and es.status in ('sent', 'queued'))`;
const leadSignedIn = sql`exists (select 1 from person_activity pa where pa.user_id = "groups"."lead_user_id")`;

export function groupsWhere(f: GroupFilters): SQL | undefined {
  const parts: SQL[] = [];
  const q = (f.q ?? "").trim().slice(0, 80);
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const either = or(ilike(groups.name, like), ilike(groups.ref, like));
    if (either) parts.push(either);
  }
  if (f.lead === "none") parts.push(isNull(groups.leadUserId));
  if (f.lead === "not-welcomed") parts.push(sql`"groups"."lead_user_id" is not null and not ${leadWelcomed}`);
  if (f.lead === "signed-in") parts.push(sql`"groups"."lead_user_id" is not null and ${leadSignedIn}`);
  // The strip's two other parts: the welcome has gone and the lead has not signed in, or neither.
  if (f.lead === "sent")
    parts.push(sql`"groups"."lead_user_id" is not null and not ${leadSignedIn} and ${leadWelcomed}`);
  if (f.lead === "not-sent")
    parts.push(sql`"groups"."lead_user_id" is not null and not ${leadSignedIn} and not ${leadWelcomed}`);
  if (f.people === "none") parts.push(sql`${peopleCount} = 0`);
  return parts.length ? and(...parts) : undefined;
}

export type LeadState = "none" | "not-sent" | "sending" | "sent" | "signed-in" | "deactivated";

/** Where a group's lead stands, as the strip above the Groups list counts it: each group in one part. */
export type LeadStanding = "signed-in" | "sent" | "not-sent" | "none";

/**
 * How many groups the search and the other filters leave stand in each part of the strip. The lead filter itself
 * is left out, so the strip shows every part while one of them is chosen.
 */
export async function groupStandings(
  db: Database,
  filters: GroupFilters,
): Promise<Record<LeadStanding, number>> {
  const where = groupsWhere({ ...filters, lead: "" });
  const [r] = await db
    .select({
      none: sql<number>`count(*) filter (where "groups"."lead_user_id" is null)::int`,
      signedIn: sql<number>`count(*) filter (where "groups"."lead_user_id" is not null and ${leadSignedIn})::int`,
      sent: sql<number>`count(*) filter (where "groups"."lead_user_id" is not null and not ${leadSignedIn} and ${leadWelcomed})::int`,
      notSent: sql<number>`count(*) filter (where "groups"."lead_user_id" is not null and not ${leadSignedIn} and not ${leadWelcomed})::int`,
    })
    .from(groups)
    .where(where);
  return {
    "signed-in": Number(r?.signedIn ?? 0),
    sent: Number(r?.sent ?? 0),
    "not-sent": Number(r?.notSent ?? 0),
    none: Number(r?.none ?? 0),
  };
}

/** The orders the Groups list offers: a column's key, with a minus in front for last first. */
export const GROUP_SORTS = ["name", "ref", "lead", "people", "added"] as const;

function groupOrder(sort: { by: string; down: boolean }) {
  const key =
    sort.by === "ref"
      ? sql`nullif(lower(${groups.ref}), '')`
      : sort.by === "people"
        ? peopleCount
        : sort.by === "added"
          ? sql`${groups.createdAt}`
          : sql`lower(${groups.name})`;
  // A group with nothing to sort by (no Ref No, no lead) goes last whichever way; ties are in name order.
  return [sql`${key} ${sort.down ? sql`desc` : sql`asc`} nulls last`, asc(sql`lower(${groups.name})`)];
}

export async function listGroupsPage(
  db: Database,
  filters: GroupFilters,
  page: number,
  size: number,
  sort: { by: string; down: boolean } = { by: "name", down: false },
) {
  const where = groupsWhere(filters);
  const [{ total } = { total: 0 }] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(groups)
    .where(where);
  const pages = Math.max(1, Math.ceil(total / size));
  const current = Math.min(Math.max(1, Math.floor(page) || 1), pages);
  // Leads' names are stored encrypted, so in order of the lead the page is chosen here (decision 0059); a group
  // with no lead goes last whichever way, and ties are in the group's name order.
  let onPage: string[] | null = null;
  if (sort.by === "lead") {
    const all = await db
      .select({ id: groups.id, name: groups.name, lead: user.name })
      .from(groups)
      .leftJoin(user, eq(user.id, groups.leadUserId))
      .where(where);
    all.sort(
      (a, b) =>
        (a.lead === null ? 1 : 0) - (b.lead === null ? 1 : 0) ||
        (sort.down ? -1 : 1) * compareNames(a.lead, b.lead) ||
        compareNames(a.name, b.name),
    );
    onPage = all.slice((current - 1) * size, current * size).map((g) => g.id);
  }
  const rows = await db
    .select({
      id: groups.id,
      name: groups.name,
      ref: groups.ref,
      description: groups.description,
      createdAt: groups.createdAt,
      people: peopleCount,
      leadName: user.name,
      leadEmail: user.email,
      leadBanned: user.banned,
      leadSignedIn: sql<boolean>`${personActivity.userId} is not null`,
      leadSentAt: sql<Date | null>`(select max(es.sent_at) from email_sends es where es.group_id = "groups"."id" and es.user_id = "groups"."lead_user_id" and es.kind = 'lead-welcome' and es.status = 'sent')`,
      leadSending: sql<boolean>`exists (select 1 from email_sends es where es.group_id = "groups"."id" and es.user_id = "groups"."lead_user_id" and es.kind = 'lead-welcome' and es.status = 'queued')`,
    })
    .from(groups)
    .leftJoin(user, eq(user.id, groups.leadUserId))
    .leftJoin(personActivity, eq(personActivity.userId, groups.leadUserId))
    .where(onPage ? (onPage.length ? inArray(groups.id, onPage) : sql`false`) : where)
    .orderBy(...groupOrder(sort))
    .limit(size)
    .offset(onPage ? 0 : (current - 1) * size);
  if (onPage) {
    const at = new Map(onPage.map((id, i) => [id, i]));
    rows.sort((a, b) => (at.get(a.id) ?? 0) - (at.get(b.id) ?? 0));
  }
  return {
    total,
    page: current,
    pages,
    rows: rows.map((r) => {
      const lead: LeadState = !r.leadEmail
        ? "none"
        : r.leadBanned
          ? "deactivated"
          : r.leadSignedIn
            ? "signed-in"
            : r.leadSending
              ? "sending"
              : r.leadSentAt
                ? "sent"
                : "not-sent";
      return {
        id: r.id,
        name: r.name,
        ref: r.ref,
        description: r.description,
        people: r.people,
        createdAt: r.createdAt.toISOString(),
        leadName: r.leadName,
        leadEmail: r.leadEmail,
        lead,
        leadSentAt: r.leadSentAt ? new Date(r.leadSentAt).toISOString() : null,
      };
    }),
  };
}

export type GroupSelection = { ids: string[]; all: boolean; filters: GroupFilters };

export async function resolveGroups(db: Database, sel: GroupSelection): Promise<string[]> {
  if (sel.all)
    return (await db.select({ id: groups.id }).from(groups).where(groupsWhere(sel.filters)).limit(10000)).map(
      (r) => r.id,
    );
  const ids = [...new Set(sel.ids)].filter((i) => /^[0-9a-f-]{36}$/.test(i)).slice(0, 10000);
  if (ids.length === 0) return [];
  return (await db.select({ id: groups.id }).from(groups).where(inArray(groups.id, ids))).map((r) => r.id);
}

// ---------- Emails ----------

async function leads(db: Database, ids: string[]) {
  if (ids.length === 0) return [];
  return db
    .select({
      groupId: groups.id,
      leadId: groups.leadUserId,
      email: user.email,
      banned: user.banned,
      sent: leadWelcomed,
    })
    .from(groups)
    .leftJoin(user, eq(user.id, groups.leadUserId))
    .where(inArray(groups.id, ids));
}

export async function previewLeadWelcome(db: Database, ids: string[], again: boolean) {
  const rows = await leads(db, ids);
  const noLead = rows.filter((r) => !r.leadId).length;
  const deactivated = rows.filter((r) => r.leadId && r.banned).length;
  const alreadySent = rows.filter((r) => r.leadId && !r.banned && r.sent).length;
  return {
    toSend: rows.length - noLead - deactivated - (again ? 0 : alreadySent),
    noLead,
    deactivated,
    alreadySent,
  };
}

export async function sendLeadWelcome(db: Database, actor: Actor, ids: string[], again: boolean) {
  const rows = (await leads(db, ids)).filter((r) => r.leadId && r.email && !r.banned && (again || !r.sent));
  if (rows.length === 0) return { batchId: null, count: 0 };
  const batchId = await queueEmails(
    db,
    actor.id,
    rows.map((r) => ({
      kind: "lead-welcome" as const,
      userId: r.leadId as string,
      toEmail: r.email as string,
      groupId: r.groupId,
    })),
  );
  return { batchId, count: rows.length };
}

/** The distinct people in these groups, for the members' welcome. */
export async function membersOf(db: Database, ids: string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await db
    .selectDistinct({ id: groupMembers.userId })
    .from(groupMembers)
    .where(inArray(groupMembers.groupId, ids));
  return rows.map((r) => r.id);
}

// ---------- Delete empty groups ----------

type Snapshot = { id: string; name: string; ref: string; description: string; leadUserId: string | null };
type BulkGroupsRecord = { label: string; deleted: Snapshot[] };

async function emptyOnes(db: Database | Tx, ids: string[]) {
  if (ids.length === 0) return { empty: [] as Snapshot[], kept: 0 };
  const rows = await db
    .select({
      id: groups.id,
      name: groups.name,
      ref: groups.ref,
      description: groups.description,
      leadUserId: groups.leadUserId,
      people: peopleCount,
    })
    .from(groups)
    .where(inArray(groups.id, ids));
  return {
    empty: rows.filter((r) => r.people === 0).map(({ people: _p, ...g }) => g),
    kept: rows.filter((r) => r.people > 0).length,
  };
}

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

export async function previewDeleteEmpty(db: Database, ids: string[]) {
  const { empty, kept } = await emptyOnes(db, ids);
  if (empty.length === 0)
    return { ok: false as const, message: "None of these groups is empty, so none can be deleted." };
  const names = empty.map((g) => g.name);
  return {
    ok: true as const,
    lines: [
      `Delete ${empty.length} empty ${empty.length === 1 ? "group" : "groups"}: ${names.length > 10 ? `${names.slice(0, 10).join(", ")} and ${names.length - 10} others` : names.join(", ")}`,
      ...(kept
        ? [
            `Kept: ${kept} ${kept === 1 ? "group has" : "groups have"} people in ${kept === 1 ? "it" : "them"}`,
          ]
        : []),
    ],
  };
}

export async function deleteEmptyGroups(db: Database, actor: Actor, ids: string[]) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`lock table ${groupMembers} in share row exclusive mode`);
    const { empty } = await emptyOnes(tx, ids);
    if (empty.length === 0)
      return { ok: false as const, message: "None of these groups is empty, so none can be deleted." };
    for (let i = 0; i < empty.length; i += 500)
      await tx.delete(groups).where(
        inArray(
          groups.id,
          empty.slice(i, i + 500).map((g) => g.id),
        ),
      );
    const record: BulkGroupsRecord = {
      label: `Deleted ${empty.length} empty ${empty.length === 1 ? "group" : "groups"}`,
      deleted: empty,
    };
    const [c] = await tx
      .insert(settingChanges)
      .values({
        actorId: actor.id,
        actorKind: actor.kind,
        key: "bulk-groups",
        before: { action: "delete" },
        after: record,
      })
      .returning({ id: settingChanges.id });
    await tx.insert(auditEvents).values({
      actorId: actor.id,
      actorKind: actor.kind,
      action: "group.bulk.delete",
      target: record.label,
      details: { changeId: c?.id, groups: empty.length },
    });
    return { ok: true as const, changeId: c?.id ?? "", message: `Saved: ${record.label}.` };
  });
}

export async function undoDeleteGroups(
  db: Database,
  actor: Actor,
  change: typeof settingChanges.$inferSelect,
) {
  const rec = change.after as BulkGroupsRecord;
  return db.transaction(async (tx) => {
    const names = rec.deleted.map((g) => g.name.toLowerCase());
    const clash = names.length
      ? await tx
          .select({ name: groups.name })
          .from(groups)
          .where(
            sql`lower(${groups.name}) in (${sql.join(
              names.map((n) => sql`${n}`),
              sql`, `,
            )})`,
          )
          .limit(1)
      : [];
    if (clash.length)
      return {
        ok: false as const,
        message: `A group called ${clash[0]?.name} exists again, so this can't be undone.`,
      };
    const leadIds = rec.deleted.map((g) => g.leadUserId).filter((x): x is string => Boolean(x));
    const living = new Set(
      leadIds.length
        ? (await tx.select({ id: user.id }).from(user).where(inArray(user.id, leadIds))).map((u) => u.id)
        : [],
    );
    const now = new Date();
    for (let i = 0; i < rec.deleted.length; i += 500)
      await tx.insert(groups).values(
        rec.deleted.slice(i, i + 500).map((g) => ({
          ...g,
          leadUserId: g.leadUserId && living.has(g.leadUserId) ? g.leadUserId : null,
          updatedAt: now,
        })),
      );
    const [c] = await tx
      .insert(settingChanges)
      .values({
        actorId: actor.id,
        actorKind: actor.kind,
        key: "bulk-groups-undo",
        before: rec,
        after: { action: "restore" },
        undoOf: change.id,
      })
      .returning({ id: settingChanges.id });
    await tx.insert(auditEvents).values({
      actorId: actor.id,
      actorKind: actor.kind,
      action: "group.bulk.undo",
      target: rec.label,
      details: { changeId: c?.id, undoOf: change.id },
    });
    return { ok: true as const, message: `Undone: ${rec.label}. They're back.` };
  });
}

export function bulkGroupsLabel(after: unknown): string {
  return (after as BulkGroupsRecord).label ?? "Changed groups";
}

// ---------- Export ----------

export async function exportGroups(db: Database, ids: string[]) {
  const rows: string[][] = [
    ["Group name", "Ref No", "Description", "Group lead", "Group lead's email", "People"],
  ];
  for (let i = 0; i < ids.length; i += 500) {
    const part = ids.slice(i, i + 500);
    const list = await db
      .select({
        name: groups.name,
        ref: groups.ref,
        description: groups.description,
        leadName: user.name,
        leadEmail: user.email,
        people: peopleCount,
      })
      .from(groups)
      .leftJoin(user, eq(user.id, groups.leadUserId))
      .where(inArray(groups.id, part))
      .orderBy(asc(sql`lower(${groups.name})`));
    for (const g of list)
      rows.push([g.name, g.ref, g.description, g.leadName ?? "", g.leadEmail ?? "", String(g.people)]);
  }
  return toCsv(rows);
}
