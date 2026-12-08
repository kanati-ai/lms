import { type AnyColumn, and, asc, eq, isNotNull, isNull, like, sql } from "drizzle-orm";
import {
  AddonAccessError,
  type AddonSite,
  type BlockContent,
  type CertificateInfo,
  type CompletionInfo,
  type CourseContent,
  type EnrolmentInfo,
  type Filter,
  type ItemContent,
  type ResultInfo,
} from "~/config/addon-interface";
import { type Access, accessLabels, settingValues } from "~/config/addons";
import type { Block, Course, Item } from "~/config/course-model";
import type { Settings } from "~/config/model";
import { userTypeOf } from "~/config/permissions";
import {
  addonFiles,
  addonRecords,
  auditEvents,
  certificates,
  courses,
  enrolments,
  examAttempts,
  groupMembers,
  groups,
  user,
} from "~/db/schema";
import type { Database } from "~/server/db";
import { queueEmails } from "~/server/email-queue.server";
import { scanProblem } from "~/server/file-scan";
import {
  enrolmentFor,
  enrolmentProgress,
  enrolPeople,
  publishedCourse,
  setDueDate,
} from "~/server/learning.server";
import { logError } from "~/server/log";
import { byName } from "~/server/people-store.server";
import { valuesOf } from "~/server/profile-fields.server";
import { addonHost, type BuiltAddon } from "./built.server";
import { COMMON_PLACEHOLDERS, ownAddonEmail } from "./emails.server";

/**
 * The one object an add-on's code is handed (docs/add-ons/interface.md): the site's data through the access its
 * description file asks for, and nothing else. Every part is there for every add-on; a part it did not ask for
 * throws and is written to the audit log. There is no way from here to exam answers, the audit log, sign-in, notes
 * or the site's settings.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const iso = (d: Date | null) => (d ? d.toISOString() : null);

/** The most an add-on keeps: the size of one record, and how many records. */
export const RECORD_BYTES = 100_000;
export const MOST_RECORDS = 10_000;
const KEY = /^[\w.:\-/]{1,200}$/;
/** The most an add-on keeps in files: one file, all of them, and how many. */
export const FILE_BYTES = 5 * 1024 * 1024;
export const ALL_FILES_BYTES = 50 * 1024 * 1024;
export const MOST_FILES = 500;
const FILE_NAME = /^[\w.-]{1,100}$/;
const FILE_TYPE = /^[\w.+-]{1,60}\/[\w.+-]{1,80}$/;
const fileName = (name: unknown) => {
  const n = String(name ?? "");
  if (!FILE_NAME.test(n) || /^\.+$/.test(n))
    throw new Error("Give a file a name of up to 100 letters, digits and . - _ characters.");
  return n;
};
const storageOf = () => {
  const store = addonHost().storage;
  if (!store) throw new Error("This site has no file storage for add-ons.");
  return store;
};

// A refusal is written to the audit log once a minute for each add-on and thing asked for, so an add-on that keeps
// trying cannot fill the log.
const recorded = new Map<string, number>();
async function recordRefusal(db: Database, addon: BuiltAddon, what: string, details: object) {
  const key = `${addon.description.id} ${what}`;
  const now = Date.now();
  if (now - (recorded.get(key) ?? 0) < 60_000) return;
  recorded.set(key, now);
  await db
    .insert(auditEvents)
    .values({
      actorId: null,
      actorKind: "addon",
      action: "addon.refused",
      target: addon.description.id,
      details: { name: addon.description.name, ...details },
    })
    .catch((error) => logError("addon.refusal-record", error));
}

/** For the tests: forgets which refusals were recorded in the last minute. */
export function forgetRefusals() {
  recorded.clear();
}

/** True when the address is one the add-on declared: https, the same host, and at or under the declared path. */
export function mayContact(address: string, declared: readonly string[]): boolean {
  if (!URL.canParse(address)) return false;
  const url = new URL(address);
  if (url.protocol !== "https:" || url.username || url.password) return false;
  return declared.some((d) => {
    const a = new URL(d);
    if (a.protocol !== "https:" || a.host !== url.host) return false;
    const base = a.pathname.endsWith("/") ? a.pathname : `${a.pathname}/`;
    return url.pathname === a.pathname || url.pathname.startsWith(base);
  });
}

/**
 * A published course's whole content as an add-on reads it (access `courses.read`): every page's words, never a
 * test's questions or answers, never which answer to a quick question is right, and another add-on's block without
 * its data.
 */
export function courseContent(id: string, doc: Course, addonId: string): CourseContent {
  const block = (b: Block): BlockContent => {
    switch (b.type) {
      case "heading":
      case "text":
        return { type: b.type, text: b.text };
      case "callout":
        return { type: "callout", text: b.text, title: b.title ?? "", tone: b.tone ?? "note" };
      case "image":
        return { type: "image", alt: b.alt, caption: b.caption, description: b.description ?? "" };
      case "video":
        return { type: "video", caption: b.caption, transcript: b.transcript };
      case "document":
        return { type: "document", caption: b.caption, fileName: b.fileName };
      case "table":
        return { type: "table", caption: b.caption, header: b.header, rows: b.rows.map((r) => [...r]) };
      case "steps":
        return { type: "steps", steps: b.steps.map((x) => ({ title: x.title, text: x.text })) };
      case "example":
        return {
          type: "example",
          title: b.title,
          steps: b.steps.map((x) => ({ text: x.text, key: x.key })),
          outcome: b.outcome,
        };
      case "question":
        return { type: "question", text: b.text, options: b.options.map((o) => o.text) };
      case "addon":
        return b.addon === addonId
          ? { type: "addon", addon: b.addon, key: b.key, data: structuredClone(b.data) }
          : { type: "addon", addon: b.addon, key: b.key };
    }
  };
  const item = (i: Item): ItemContent => {
    const common = { id: i.id, title: i.title, required: i.required };
    switch (i.kind) {
      case "page":
        return { ...common, kind: "page", lead: i.lead ?? "", blocks: i.blocks.map(block) };
      case "video":
        return { ...common, kind: "video", transcript: i.transcript };
      case "document":
        return { ...common, kind: "document", description: i.description, fileName: i.fileName };
      default:
        return { ...common, kind: i.kind };
    }
  };
  return {
    id,
    title: doc.details.title,
    description: doc.details.shortDescription,
    cpdHours: doc.details.cpdHours,
    outcomes: [...doc.details.outcomes],
    parts: doc.modules.map((m) => ({ title: m.title, intro: m.intro, items: m.items.map(item) })),
  };
}

export function addonSite(db: Database, addon: BuiltAddon, settings: Settings): AddonSite {
  const d = addon.description;
  const host = addonHost();
  const holds = (access: Access) => d.needs.includes(access);
  /** Refuses, and records, anything the add-on did not ask for. */
  const need = async (access: Access) => {
    if (holds(access)) return;
    await recordRefusal(db, addon, access, { asked: access });
    throw new AddonAccessError(
      `${d.name} did not ask for this access, so it was refused: ${access} (${accessLabels[access]}).`,
    );
  };
  /** Narrows a list to a course, a person or both. An id that cannot be one finds nothing. */
  const only = (filter: Filter | undefined, courseId: AnyColumn, userId: AnyColumn) =>
    filter?.courseId !== undefined && !UUID.test(String(filter.courseId))
      ? sql`false`
      : and(
          filter?.courseId ? eq(courseId, String(filter.courseId)) : undefined,
          filter?.userId ? eq(userId, String(filter.userId)) : undefined,
        );

  const site: AddonSite = {
    addon: Object.freeze({ id: d.id, name: d.name, version: d.version }),
    settings: Object.freeze(settingValues(d, settings.addons.settings[d.id])),

    people: Object.freeze({
      async names() {
        await need("people.names");
        const rows = await db
          .select({ id: user.id, name: user.name, role: user.role, banned: user.banned })
          .from(user);
        byName(rows, (r) => r.name);
        return rows.map((r) => ({
          id: r.id,
          name: r.name,
          userType: userTypeOf(r.role, settings.userTypes.custom).label,
          active: !r.banned,
        }));
      },
      async contact() {
        await need("people.contact");
        const rows = byName(await db.select({ id: user.id, email: user.email }).from(user), (r) => r.email);
        const defs = settings.profileFields.fields.filter((f) => !f.retired);
        const values = await valuesOf(
          db,
          host.secret,
          rows.map((r) => r.id),
          defs,
          { personal: Boolean(host.secret) },
        );
        return rows.map((r) => ({
          id: r.id,
          email: r.email,
          fields: defs.flatMap((f) => {
            const value = values.get(r.id)?.[f.key];
            return value === undefined ? [] : [{ key: f.key, label: f.label, value }];
          }),
        }));
      },
    }),

    groups: Object.freeze({
      async list() {
        await need("groups.read");
        const rows = await db
          .select({ id: groups.id, name: groups.name })
          .from(groups)
          .orderBy(asc(groups.name));
        const members = await db.select().from(groupMembers);
        return rows.map((g) => ({
          id: g.id,
          name: g.name,
          memberIds: members.filter((m) => m.groupId === g.id).map((m) => m.userId),
        }));
      },
    }),

    courses: Object.freeze({
      async list() {
        await need("courses.read");
        const rows = await db
          .select({
            id: courses.id,
            title: courses.title,
            version: courses.publishedVersion,
            archivedAt: courses.archivedAt,
          })
          .from(courses)
          .where(eq(courses.isTemplate, false))
          .orderBy(asc(courses.title));
        return rows.map((c) => ({
          id: c.id,
          title: c.title,
          published: c.version !== null,
          archived: c.archivedAt !== null,
        }));
      },
      async outline(courseId) {
        await need("courses.read");
        const pub = await publishedCourse(db, String(courseId));
        if (!pub) return null;
        return {
          id: pub.row.id,
          title: pub.doc.details.title,
          description: pub.doc.details.shortDescription,
          cpdHours: pub.doc.details.cpdHours,
          parts: pub.doc.modules.map((m) => ({
            title: m.title,
            items: m.items.map((i) => ({ id: i.id, kind: i.kind, title: i.title })),
          })),
        };
      },
      async content(courseId) {
        await need("courses.read");
        const pub = await publishedCourse(db, String(courseId));
        return pub ? courseContent(pub.row.id, pub.doc, d.id) : null;
      },
      async look(courseId, key) {
        await need("courses.read");
        const pub = await publishedCourse(db, String(courseId));
        const look = pub?.doc.looks?.find((l) => l.addon === d.id && l.key === String(key));
        return look ? structuredClone(look.data) : null;
      },
    }),

    enrolments: Object.freeze({
      async list(filter) {
        await need("enrolments.read");
        const rows = await db
          .select()
          .from(enrolments)
          .where(only(filter, enrolments.courseId, enrolments.userId))
          .orderBy(asc(enrolments.enrolledAt));
        return rows.map(
          (e): EnrolmentInfo => ({
            userId: e.userId,
            courseId: e.courseId,
            status: e.status,
            source: e.source,
            enrolledAt: e.enrolledAt.toISOString(),
            dueAt: iso(e.dueAt),
            startedAt: iso(e.startedAt),
            completedAt: iso(e.completedAt),
          }),
        );
      },
      async progress(courseId, userId) {
        await need("enrolments.read");
        if (!UUID.test(String(courseId))) return null;
        const e = await enrolmentFor(db, String(userId), String(courseId));
        return e ? (await enrolmentProgress(db, e)).percent : null;
      },
      async enrol(courseId, userId) {
        await need("enrolments.write");
        const [person] = await db
          .select({ email: user.email })
          .from(user)
          .where(eq(user.id, String(userId)))
          .limit(1);
        if (!person) return { ok: false, message: "That person is not on this site." };
        const r = await enrolPeople(db, { id: null, kind: "addon" }, String(courseId), [person.email]);
        return { ok: r.ok, message: r.message };
      },
      async setDue(courseId, userId, day) {
        await need("enrolments.write");
        if (!UUID.test(String(courseId))) return { ok: false, message: "That enrolment could not be found." };
        const e = await enrolmentFor(db, String(userId), String(courseId));
        if (!e) return { ok: false, message: "That enrolment could not be found." };
        const r = await setDueDate(db, { id: null, kind: "addon" }, e.courseId, e.id, day ?? "");
        return { ok: r.ok, message: r.message };
      },
    }),

    completions: Object.freeze({
      async list(filter) {
        await need("completions.read");
        const rows = await db
          .select({
            userId: enrolments.userId,
            courseId: enrolments.courseId,
            completedAt: enrolments.completedAt,
          })
          .from(enrolments)
          .where(
            and(
              eq(enrolments.status, "completed"),
              isNotNull(enrolments.completedAt),
              only(filter, enrolments.courseId, enrolments.userId),
            ),
          )
          .orderBy(asc(enrolments.completedAt));
        return rows.map(
          (r): CompletionInfo => ({
            userId: r.userId,
            courseId: r.courseId,
            completedAt: (r.completedAt as Date).toISOString(),
          }),
        );
      },
    }),

    results: Object.freeze({
      async list(filter) {
        await need("results.read");
        // Only what a result is: never the questions drawn or the answers given.
        const rows = await db
          .select({
            userId: examAttempts.userId,
            courseId: examAttempts.courseId,
            itemId: examAttempts.itemId,
            number: examAttempts.number,
            percent: examAttempts.percent,
            passed: examAttempts.passed,
            submittedAt: examAttempts.submittedAt,
            results: examAttempts.results,
          })
          .from(examAttempts)
          .where(
            and(
              isNotNull(examAttempts.submittedAt),
              only(filter, examAttempts.courseId, examAttempts.userId),
            ),
          )
          .orderBy(asc(examAttempts.submittedAt));
        return rows.map(
          (r): ResultInfo => ({
            userId: r.userId,
            courseId: r.courseId,
            itemId: r.itemId,
            attempt: r.number,
            percent: r.percent,
            passed: r.passed,
            submittedAt: (r.submittedAt as Date).toISOString(),
            topics: (Array.isArray((r.results as { topics?: unknown } | null)?.topics)
              ? ((r.results as { topics: unknown[] }).topics as {
                  name?: unknown;
                  right?: unknown;
                  total?: unknown;
                }[])
              : []
            ).map((t: { name?: unknown; right?: unknown; total?: unknown }) => ({
              name: String(t.name ?? ""),
              right: Number(t.right ?? 0),
              total: Number(t.total ?? 0),
            })),
          }),
        );
      },
    }),

    certificates: Object.freeze({
      async list(filter) {
        await need("certificates.read");
        const rows = await db
          .select()
          .from(certificates)
          .where(
            and(only(filter, certificates.courseId, certificates.userId), isNull(certificates.withdrawnAt)),
          )
          .orderBy(asc(certificates.issuedAt));
        return rows.map(
          (c): CertificateInfo => ({
            id: c.id,
            number: c.number,
            userId: c.userId,
            courseId: c.courseId,
            courseTitle: c.courseTitle,
            learnerName: c.learnerName,
            completedAt: c.completedAt.toISOString(),
            issuedAt: c.issuedAt.toISOString(),
            expiresAt: iso(c.expiresAt),
          }),
        );
      },
    }),

    email: Object.freeze({
      async send(message) {
        await need("email.send");
        const [person] = await db
          .select({ id: user.id, email: user.email, banned: user.banned })
          .from(user)
          .where(eq(user.id, String(message?.to ?? "")))
          .limit(1);
        const queue = (data: Record<string, unknown>) =>
          queueEmails(db, null, [
            {
              kind: "addon",
              userId: (person as { id: string }).id,
              toEmail: (person as { email: string }).email,
              // Each email is its own: the queue sends an email with the same ref to the same person once only.
              ref: `${d.id}:${crypto.randomUUID()}`,
              data: { addon: d.id, addonName: d.name, ...data },
            },
          ]);
        // One of the emails it lists in Notifications, in the wording the site keeps for it.
        if ("email" in (message ?? {})) {
          const m = message as { email: string; values?: Record<string, string | number> };
          const ref = ownAddonEmail(settings, addon, String(m.email));
          if (!ref) return { ok: false, message: `${d.name} lists no email called ${String(m.email)}.` };
          if (ref.problem) return { ok: false, message: ref.problem };
          if (!ref.on) return { ok: false, message: `${ref.label} is switched off in Notifications.` };
          if (!person || person.banned) return { ok: false, message: "That person is not on this site." };
          const own = new Set(ref.placeholders.map((p) => p.key).filter((k) => !(k in COMMON_PLACEHOLDERS)));
          const values: Record<string, string> = {};
          for (const [k, v] of Object.entries(m.values ?? {}))
            if (own.has(k) && (typeof v === "string" || typeof v === "number"))
              values[k] = String(v).slice(0, 2000);
          await queue({
            email: ref.key,
            emailLabel: ref.label,
            subject: ref.wording.subject,
            body: ref.wording.body,
            values,
          });
          return { ok: true, message: "Queued." };
        }
        const m = message as { subject: string; text: string };
        const subject = String(m?.subject ?? "")
          .replace(/[\r\n]+/g, " ")
          .trim();
        const text = String(m?.text ?? "").trim();
        if (!subject || subject.length > 150)
          return { ok: false, message: "Give the email a subject of up to 150 characters." };
        if (!text || text.length > 5000)
          return { ok: false, message: "Give the email text of up to 5,000 characters." };
        if (!person || person.banned) return { ok: false, message: "That person is not on this site." };
        await queue({ subject, body: text });
        return { ok: true, message: "Queued." };
      },
    }),

    storage: Object.freeze({
      async get(key) {
        await need("storage.own");
        const [row] = await db
          .select({ value: addonRecords.value })
          .from(addonRecords)
          .where(and(eq(addonRecords.addonId, d.id), eq(addonRecords.key, String(key))))
          .limit(1);
        return row ? row.value : undefined;
      },
      async set(key, value) {
        await need("storage.own");
        if (!KEY.test(String(key)))
          throw new Error("Give a record a key of up to 200 letters, digits and . : - / _ characters.");
        const json = JSON.stringify(value);
        if (json === undefined) throw new Error("A record must hold a value that can be written as JSON.");
        if (json.length > RECORD_BYTES) throw new Error("A record can hold up to 100,000 characters.");
        const [held] = await db
          .select({ n: sql<number>`count(*)::int` })
          .from(addonRecords)
          .where(eq(addonRecords.addonId, d.id));
        if ((held?.n ?? 0) >= MOST_RECORDS) {
          const [there] = await db
            .select({ key: addonRecords.key })
            .from(addonRecords)
            .where(and(eq(addonRecords.addonId, d.id), eq(addonRecords.key, String(key))))
            .limit(1);
          if (!there) throw new Error("An add-on can keep up to 10,000 records. Remove some first.");
        }
        await db
          .insert(addonRecords)
          .values({ addonId: d.id, key: String(key), value: JSON.parse(json) })
          .onConflictDoUpdate({
            target: [addonRecords.addonId, addonRecords.key],
            set: { value: JSON.parse(json), updatedAt: new Date() },
          });
      },
      async remove(key) {
        await need("storage.own");
        await db
          .delete(addonRecords)
          .where(and(eq(addonRecords.addonId, d.id), eq(addonRecords.key, String(key))));
      },
      async keys(prefix = "") {
        await need("storage.own");
        const rows = await db
          .select({ key: addonRecords.key })
          .from(addonRecords)
          .where(
            and(
              eq(addonRecords.addonId, d.id),
              prefix
                ? like(addonRecords.key, `${String(prefix).replace(/[\\%_]/g, (c) => `\\${c}`)}%`)
                : undefined,
            ),
          )
          .orderBy(asc(addonRecords.key));
        return rows.map((r) => r.key);
      },
    }),

    files: Object.freeze({
      async put(name, bytes, type) {
        await need("storage.own");
        const store = storageOf();
        const n = fileName(name);
        const kind = String(type ?? "");
        if (!FILE_TYPE.test(kind)) throw new Error("Give the file's type, such as image/png or text/plain.");
        const body = typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes;
        if (!(body instanceof Uint8Array)) throw new Error("Give the file as bytes or text.");
        if (body.byteLength > FILE_BYTES) throw new Error("A file can be up to 5 MB.");
        const held = await db
          .select({ name: addonFiles.name, size: addonFiles.size, key: addonFiles.storageKey })
          .from(addonFiles)
          .where(eq(addonFiles.addonId, d.id));
        const before = held.find((f) => f.name === n);
        if (!before && held.length >= MOST_FILES)
          throw new Error("An add-on can keep up to 500 files. Remove some first.");
        const total = held.reduce((t, f) => t + (f.name === n ? 0 : f.size), 0) + body.byteLength;
        if (total > ALL_FILES_BYTES)
          throw new Error("An add-on can keep up to 50 MB of files. Remove some first.");
        // Scanned for viruses, as every file the site keeps is (ASVS 12.4.2).
        const infected = await scanProblem(addonHost().fileScan, { bytes: body, name: n });
        if (infected) throw new Error(infected);
        // Each file is stored under a name the site makes; the add-on's own name for it is in its list.
        const key = `addons/${crypto.randomUUID()}.bin`;
        await store.put(key, body, kind);
        await db
          .insert(addonFiles)
          .values({ addonId: d.id, name: n, storageKey: key, type: kind, size: body.byteLength })
          .onConflictDoUpdate({
            target: [addonFiles.addonId, addonFiles.name],
            set: { storageKey: key, type: kind, size: body.byteLength, updatedAt: new Date() },
          });
        if (before) await store.delete(before.key).catch((e) => logError("addon.file-remove", e));
      },
      async get(name) {
        await need("storage.own");
        const [row] = await db
          .select()
          .from(addonFiles)
          .where(and(eq(addonFiles.addonId, d.id), eq(addonFiles.name, fileName(name))))
          .limit(1);
        if (!row) return null;
        const file = await storageOf().get(row.storageKey);
        if (!file) return null;
        const bytes = new Uint8Array(await new Response(file.body).arrayBuffer());
        return { bytes, type: row.type, size: bytes.byteLength };
      },
      async remove(name) {
        await need("storage.own");
        const [row] = await db
          .delete(addonFiles)
          .where(and(eq(addonFiles.addonId, d.id), eq(addonFiles.name, fileName(name))))
          .returning({ key: addonFiles.storageKey });
        if (row)
          await storageOf()
            .delete(row.key)
            .catch((e) => logError("addon.file-remove", e));
      },
      async list() {
        await need("storage.own");
        const rows = await db
          .select()
          .from(addonFiles)
          .where(eq(addonFiles.addonId, d.id))
          .orderBy(asc(addonFiles.name));
        return rows.map((r) => ({
          name: r.name,
          type: r.type,
          size: r.size,
          updatedAt: r.updatedAt.toISOString(),
        }));
      },
    }),

    async fetch(address, init) {
      const to = String(address);
      if (
        !mayContact(
          to,
          d.sends.map((s) => s.address),
        )
      ) {
        // Only where it tried to go, never what it tried to send.
        const where = URL.canParse(to) ? `${new URL(to).origin}${new URL(to).pathname}` : "an address";
        await recordRefusal(db, addon, `fetch ${where}`, { address: where });
        throw new AddonAccessError(
          `${d.name} may contact only the addresses in its description file, so this was refused: ${where}.`,
        );
      }
      // A reply that points somewhere else is handed back as it is, never followed.
      return host.fetch(to, { ...init, redirect: "manual" });
    },
  };
  return Object.freeze(site);
}
