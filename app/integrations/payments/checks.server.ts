import { and, eq, inArray } from "drizzle-orm";
import { courseSchema } from "~/config/course-model";
import { courses, courseVersions } from "~/db/schema";
import type { Database } from "~/server/db";
import { CONNECT_FIRST, type CoursePrices, type PaymentsSettings } from "./config";
import { connected } from "./secrets.server";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Db = Database | Tx;

/** Selling can be switched on only once Stripe is connected (both the key and the webhook secret are saved). */
export async function sellingProblem(db: Db, after: unknown): Promise<Record<string, string> | null> {
  const p = after as PaymentsSettings;
  if (p.selling && !(await connected(db))) return { selling: CONNECT_FIRST };
  return null;
}

/** The access settings a price depends on: the published version's, or the draft's before the first publish. */
async function accessOf(db: Db, courseIds: string[]) {
  if (courseIds.length === 0)
    return new Map<string, { selfEnrol: boolean; everyone: boolean; template: boolean }>();
  const rows = await db
    .select({
      id: courses.id,
      draft: courses.draft,
      published: courses.publishedVersion,
      template: courses.isTemplate,
    })
    .from(courses)
    .where(inArray(courses.id, courseIds));
  const out = new Map<string, { selfEnrol: boolean; everyone: boolean; template: boolean }>();
  for (const r of rows) {
    let content: unknown = r.draft;
    if (r.published !== null) {
      const [v] = await db
        .select({ content: courseVersions.content })
        .from(courseVersions)
        .where(and(eq(courseVersions.courseId, r.id), eq(courseVersions.version, r.published)))
        .limit(1);
      if (v) content = v.content;
    }
    const doc = courseSchema.safeParse(content);
    out.set(r.id, {
      selfEnrol: doc.success ? doc.data.access.selfEnrol : false,
      everyone: doc.success ? doc.data.access.visibility === "everyone" : false,
      template: r.template,
    });
  }
  return out;
}

/**
 * A price can be set while a course is designed, before learners may enrol themselves on it: it is kept, and is
 * offered only once a published version lets learners enrol themselves (`offersFor`). A public page is only for a
 * course everyone can see (docs/features/course-purchases.md, "Prices and currency"). Prices that did not change
 * are not checked again, so a course changed since keeps its price until it is next changed.
 */
export async function pricesProblem(
  db: Db,
  before: unknown,
  after: unknown,
): Promise<Record<string, string> | null> {
  const b = (before as CoursePrices).prices ?? {};
  const a = (after as CoursePrices).prices ?? {};
  const changed = Object.keys(a).filter((id) => JSON.stringify(a[id]) !== JSON.stringify(b[id]));
  const access = await accessOf(db, changed);
  for (const id of changed) {
    const c = access.get(id);
    const title = a[id]?.title || "This course";
    if (!c || c.template) return { prices: "That course could not be found." };
    if (a[id]?.publicPage && !c.everyone)
      return {
        prices: `${title} can't have a public page: only courses everyone can see can. Courses for chosen groups, or for people who meet a rule, are sold from the catalogue.`,
      };
  }
  return null;
}
