import { blankCourse, type Course, newItem, readiness } from "~/config/course-model";
import { blankQuestion } from "~/config/questions";
import type { Actor } from "~/config/store.server";
import { changeState, createCourse, getCourse, saveDraft } from "~/server/courses.server";
import { enrolPeople } from "~/server/learning.server";
import { addQuestions } from "~/server/questions.server";
import { sendForReview } from "~/server/reviews.server";
import type { OwnSite } from "./site";

/**
 * Courses, groups and enrolments for a Unit Test, made through the product's own steps where it has them: a course
 * is created, its draft saved and published by an administrator, and people are enrolled as an administrator
 * enrols them. The course has one module with one page of words, so it is ready to publish.
 */

export const ADMIN: Actor = { id: null, kind: "system" };
export const ALL = [
  "settings.manage",
  "people.manage",
  "groups.manage",
  "courses.manage",
  "courses.review",
  "reports.view",
  "audit.view",
] as const;

export type CourseShape = {
  title?: string;
  /** Who may see it: everyone, some groups, or people who meet a rule. */
  access?: Partial<Course["access"]>;
  rules?: Partial<Course["rules"]>;
  /** Items for its one module, made with the product's own `newItem`; a page of words when none are given. */
  items?: Course["modules"][number]["items"];
  /** Several modules, each its own list of items, in place of `items`. */
  modules?: Course["modules"][number]["items"][];
  /** Leave it as a draft instead of publishing it. */
  draft?: boolean;
  /** Course details over the ready ones, such as its category. */
  details?: Partial<Course["details"]>;
};

export function readyDoc(shape: CourseShape = {}): Course {
  const doc = blankCourse(shape.title ?? "A course");
  const page = {
    ...newItem("page", "First page"),
    blocks: [{ id: crypto.randomUUID(), type: "text", text: "Some words to read." }],
  } as Course["modules"][number]["items"][number];
  const first = doc.modules[0] as Course["modules"][number];
  doc.modules = shape.modules
    ? shape.modules.map((items, i) => ({
        ...first,
        id: crypto.randomUUID(),
        title: `Module ${i + 1}`,
        items,
      }))
    : [{ ...first, title: "Module one", items: shape.items ?? [page] }];
  doc.details = {
    ...doc.details,
    description: "What the course is about.",
    shortDescription: "Short.",
    outcomes: ["Do the thing."] as never,
    ...shape.details,
  };
  doc.access = { ...doc.access, visibility: "everyone", ...shape.access };
  doc.rules = { ...doc.rules, ...shape.rules };
  return doc;
}

/** A published course (or a draft), made as an administrator makes one. Returns its id. */
export async function course(site: OwnSite, shape: CourseShape = {}): Promise<string> {
  await site.setting("courseReview", { rule: "none" });
  const made = await createCourse(site.db, ADMIN, { shape: "blank", title: shape.title ?? "A course" });
  if (!made.ok) throw new Error(`Could not make the course: ${made.message}`);
  const id = made.id;
  const row = await getCourse(site.db, id);
  const saved = await saveDraft(site.db, ADMIN, id, row?.draftRev ?? 1, readyDoc(shape));
  if (!saved.ok) throw new Error(`Could not save the course: ${JSON.stringify(saved)}`);
  if (!shape.draft) {
    const published = await changeState(site.db, ADMIN, ALL, id, "publish");
    if (!published.ok) {
      const row2 = await getCourse(site.db, id);
      const unmet = row2
        ? readiness(row2.doc)
            .filter((r) => !r.ok)
            .map((r) => r.text)
        : [];
      throw new Error(`Could not publish the course: ${published.message} ${unmet.join(" | ")}`);
    }
  }
  return id;
}

/** Enrols people on a published course, as an administrator does. */
export async function enrol(site: OwnSite, courseId: string, ...emails: string[]) {
  const r = await enrolPeople(site.db, ADMIN, courseId, emails);
  if (!r.ok) throw new Error(`Could not enrol: ${r.message}`);
}

/** A group, with a lead if one is named, and its members. Returns its id. */
export async function group(
  site: OwnSite,
  name: string,
  o: { lead?: string; members?: string[] } = {},
): Promise<string> {
  const [g] = await site.q<{ id: string }>(
    `insert into groups (name, lead_user_id) values ($1, $2) returning id`,
    [name, o.lead ?? null],
  );
  for (const userId of o.members ?? [])
    await site.q(`insert into group_members (user_id, group_id) values ($1, $2)`, [userId, g?.id]);
  return g?.id as string;
}

/** Sends a draft course for review to these reviewers, as a course builder does. Returns the round's id. */
export async function review(site: OwnSite, courseId: string, reviewerIds: string[]): Promise<string> {
  const due = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
  const r = await sendForReview(
    site.db,
    ADMIN,
    [...ALL],
    [],
    courseId,
    { reviewerIds, dueDate: due, note: "" },
    {
      email: site.services.email,
      baseURL: site.services.baseURL,
      siteName: site.services.siteName,
    },
  );
  if (!r.ok) throw new Error(`Could not send for review: ${r.message}`);
  const [round] = await site.q<{ id: string }>(
    `select id from review_rounds where course_id = $1 order by number desc limit 1`,
    [courseId],
  );
  return round?.id as string;
}

/** A Claude connection for a person, as the sign-in library keeps one: an app, the person's consent and a token. */
export async function connection(site: OwnSite, userId: string) {
  const clientId = `client-${crypto.randomUUID()}`;
  await site.q(
    `insert into oauth_client (id, client_id, redirect_uris, name) values ($1, $2, $3, 'Claude')`,
    [crypto.randomUUID(), clientId, ["https://claude.ai/api/mcp/auth_callback"]],
  );
  const consentId = crypto.randomUUID();
  await site.q(
    `insert into oauth_consent (id, client_id, user_id, scopes, created_at, updated_at) values ($1, $2, $3, $4, now(), now())`,
    [consentId, clientId, userId, ["openid"]],
  );
  const token = `token-${crypto.randomUUID()}`;
  await site.q(
    `insert into oauth_access_token (id, token, client_id, user_id, scopes, created_at, expires_at) values ($1, $2, $3, $4, $5, now(), now() + interval '1 hour')`,
    [crypto.randomUUID(), token, clientId, userId, ["openid"]],
  );
  return { clientId, consentId, token };
}

/**
 * A question bank of ready single-choice questions, made as a course builder adds them. Each question's right answer
 * is its first option, "Right". Returns the bank's id and the questions' ids.
 */
export async function bank(
  site: OwnSite,
  title: string,
  count = 3,
  topic = "",
): Promise<{ id: string; ids: string[] }> {
  const list = Array.from({ length: count }, (_, i) => ({
    status: "ready" as const,
    content: {
      ...blankQuestion("single"),
      text: `Question ${i + 1} of ${title}?`,
      topic,
      options: [
        { id: "right", text: "Right", correct: true, feedback: "" },
        { id: "wrong", text: "Wrong", correct: false, feedback: "" },
      ],
    },
  }));
  const r = await addQuestions(site.db, ADMIN, { newTitle: title }, list);
  if (!r.ok) throw new Error(`Could not make the question bank: ${r.message}`);
  return { id: r.bankId, ids: r.ids };
}

/** An exam item drawing `count` questions from a bank, made with the product's own `newItem`. */
export function examItem(bankId: string, count: number, o: Record<string, unknown> = {}) {
  const exam = newItem("exam", "The exam") as Record<string, unknown>;
  return { ...exam, plan: [{ id: "plan-1", bankId, topic: "", count }], ...o } as never;
}
