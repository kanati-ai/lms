import { and, eq, inArray, sql } from "drizzle-orm";
import { allUserTypes, type CustomType } from "~/config/permissions";
import { loadSettings } from "~/config/store.server";
import { user } from "~/db/auth-schema";
import { courses, courseVersions, enrolments, questionBanks, questions, questionVersions } from "~/db/schema";
import { guides } from "~/guides";
import type { Database } from "~/server/db";
import { ADDON_GUIDES } from "~/server/guides.server";

/**
 * Getting-started courses (docs/features/training-and-guides.md, section 5): made from the guides, created on
 * every site while switched on (the default), kept up to date with each release, and not editable.
 */

export const STARTER_CODES = { learner: "KANATI-START-LEARNER", admin: "KANATI-START-ADMIN" } as const;
type Who = keyof typeof STARTER_CODES;
export const isStarter = (code: string | null | undefined) => (code ?? "").startsWith("KANATI-START-");

const CHECKS: Record<Who, [string, boolean][]> = {
  learner: [
    ["You sign in to this site with a password.", false],
    ["Your progress is saved as you go, so you can stop and come back later.", true],
    ["Help at the top of a course lets you ask a person, with the page you are on sent along.", true],
  ],
  admin: [
    ["Every change to settings is shown to you to check before it is saved.", true],
    ["One row with a problem in a spreadsheet stops the whole import.", false],
    ["People who join a group later are enrolled on the courses the group is enrolled on.", true],
  ],
};

function slug(s: string) {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 36)
    .padEnd(6, "x");
}

function courseDoc(who: Who, questionIds: string[], addons: boolean) {
  const reader = who === "learner" ? "learner" : "admin";
  // The how-tos about add-ons and skins only while the hosting has them on (decision 64).
  const howtos = guides.filter(
    (g) => g.reader === reader && g.kind === "howto" && (addons || !ADDON_GUIDES.includes(g.id)),
  );
  const title = who === "learner" ? "Getting started" : "Getting started: administrators";
  return {
    details: {
      title,
      shortDescription:
        who === "learner"
          ? "A ten-minute tour of everything you need: finding courses, exams, your record and getting help."
          : "The everyday jobs of running the site: people, groups, enrolling, reports, branding and support.",
      description: "Provided by Kanati LMS and kept up to date with each release.",
      outcomes: howtos.map((g) => g.title).slice(0, 8),
      category: "",
      tags: [],
      code: STARTER_CODES[who],
      durationMinutes: who === "learner" ? 10 : 20,
      level: "introductory",
      cpdHours: null,
      imageKey: "",
      imageAlt: "",
    },
    access:
      who === "learner"
        ? { visibility: "everyone", groupIds: [], selfEnrol: true, canLeave: true }
        : { visibility: "groups", groupIds: [], selfEnrol: false, canLeave: true },
    rules: {
      order: "any",
      completion: "required",
      dueKind: "none",
      dueDays: null,
      dueDate: "",
      accessDays: null,
      certificate: "none",
      newVersion: "move",
    },
    modules: [
      {
        id: "starter-module-guides",
        title: who === "learner" ? "Finding your way" : "Running the site",
        intro: "",
        opens: "straight",
        opensOn: "",
        items: [
          ...howtos.map((g) => ({
            id: `starter-${slug(g.id)}`,
            kind: "page",
            title: g.title,
            required: true,
            doneWhen: "end",
            blocks: [
              { id: `b-${slug(g.id)}-summary`, type: "text", text: g.summary },
              {
                id: `b-${slug(g.id)}-steps`,
                type: "text",
                text: g.steps.map((s, i) => `${i + 1}. ${s.say}`).join("\n"),
              },
              {
                id: `b-${slug(g.id)}-more`,
                type: "callout",
                text: `Pictures of each step are in Guides, under "${g.title}".`,
              },
            ],
          })),
          {
            id: "starter-check",
            kind: "check",
            title: "Check what you have learned",
            required: false,
            intro: "Three quick questions. They do not count towards anything.",
            mode: "chosen",
            questionIds,
          },
        ],
      },
    ],
  };
}

async function starterRow(db: Database, who: Who) {
  const [row] = await db
    .select({
      id: courses.id,
      version: courses.publishedVersion,
      archivedAt: courses.archivedAt,
      draft: courses.draft,
    })
    .from(courses)
    .where(sql`${courses.draft}->'details'->>'code' = ${STARTER_CODES[who]}`)
    .limit(1);
  return row;
}

async function makeQuestions(db: Database, who: Who) {
  const title = who === "learner" ? "Getting started questions" : "Getting started: administrators questions";
  const [bank] = await db.insert(questionBanks).values({ title }).returning({ id: questionBanks.id });
  const ids: string[] = [];
  for (const [text, answer] of CHECKS[who]) {
    const content = {
      format: "truefalse",
      text,
      imageKey: "",
      imageAlt: "",
      topic: "Getting started",
      outcome: "",
      points: 1,
      feedbackRight: "",
      feedbackWrong: "",
      shuffle: false,
      answer,
    };
    const [q] = await db
      .insert(questions)
      .values({
        bankId: bank?.id as string,
        format: "truefalse",
        status: "ready",
        topic: "Getting started",
        content,
      })
      .returning({ id: questions.id });
    await db.insert(questionVersions).values({ questionId: q?.id as string, version: 1, content });
    ids.push(q?.id as string);
  }
  return ids;
}

let lastRun = 0;

function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object")
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(v);
}

/**
 * Creates, updates, hides or shows the getting-started courses to match the setting. At most every 10 minutes unless
 * forced. `addons` is the hosting's switch for add-ons and skins (decision 64): while it is off, the administrators'
 * course leaves out the how-tos about them.
 */
export async function ensureStarterCourses(db: Database, siteName?: string, force = false, addons = false) {
  if (!force && Date.now() - lastRun < 10 * 60_000) return;
  lastRun = Date.now();
  const s = await loadSettings(db, siteName);
  for (const who of ["learner", "admin"] as const) {
    const row = await starterRow(db, who);
    if (!s.help.startersOn) {
      if (row && !row.archivedAt)
        await db.update(courses).set({ archivedAt: new Date() }).where(eq(courses.id, row.id));
      continue;
    }
    if (!row) {
      const doc = courseDoc(who, await makeQuestions(db, who), addons);
      const [c] = await db
        .insert(courses)
        .values({ title: doc.details.title, state: "approved", draft: doc, publishedVersion: 1 })
        .returning({ id: courses.id });
      await db.insert(courseVersions).values({ courseId: c?.id as string, version: 1, content: doc });
    } else {
      const ids =
        ((row.draft as { modules?: { items?: { id: string; questionIds?: string[] }[] }[] }).modules ?? [])
          .flatMap((m) => m.items ?? [])
          .find((i) => i.id === "starter-check")?.questionIds ?? (await makeQuestions(db, who));
      const doc = courseDoc(who, ids, addons);
      // The database keeps keys in its own order, so compare with keys sorted.
      if (stable(doc) !== stable(row.draft)) {
        const version = (row.version ?? 0) + 1;
        await db.insert(courseVersions).values({ courseId: row.id, version, content: doc });
        await db
          .update(courses)
          .set({
            title: doc.details.title,
            draft: doc,
            publishedVersion: version,
            state: "approved",
            updatedAt: new Date(),
          })
          .where(eq(courses.id, row.id));
      }
      if (row.archivedAt) await db.update(courses).set({ archivedAt: null }).where(eq(courses.id, row.id));
    }
  }
  // The administrators' course goes to everyone who can manage people or settings. Only people of those user types,
  // not yet on it, are looked up: reading every person every ten minutes was slow on a site with many learners.
  const admin = await starterRow(db, "admin");
  if (s.help.startersOn && admin) {
    const keys = allUserTypes(s.userTypes.custom as CustomType[])
      .filter((t) => t.permissions.includes("settings.manage") || t.permissions.includes("people.manage"))
      .map((t) => t.key);
    const people = keys.length
      ? await db
          .select({ id: user.id })
          .from(user)
          .where(
            and(
              inArray(user.role, keys),
              sql`coalesce(${user.banned}, false) = false`,
              sql`not exists (select 1 from enrolments e where e.course_id = ${admin.id} and e.user_id = ${user.id})`,
            ),
          )
      : [];
    if (people.length)
      await db
        .insert(enrolments)
        .values(
          people.map((p) => ({
            courseId: admin.id,
            userId: p.id,
            courseVersion: admin.version ?? 1,
            source: "starter",
          })),
        )
        .onConflictDoNothing();
  }
}

/** The learner course, when it is there and switched on: offered on Home to someone with nothing assigned. */
export async function learnerStarterId(db: Database) {
  const row = await starterRow(db, "learner");
  return row && !row.archivedAt ? row.id : null;
}
