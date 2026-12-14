import { guideSearchText } from "~/config/guides";
import { MIN_LETTERS, type SearchResults } from "~/config/search";
import { loadSettings } from "~/config/store.server";
import { guidesFor } from "~/server/guides.server";
import { catalogue, myCourses } from "~/server/learning.server";
import type { AppServices } from "~/server/services";

/**
 * Search for a learner (docs/features/learner-journey.md, section 2): their own courses with progress,
 * courses they may join, and Help answers. Only what the person can already see; never other people.
 */
const matches = (q: string, ...texts: (string | null | undefined)[]) =>
  texts.some((t) => (t ?? "").toLocaleLowerCase("en-GB").includes(q));

export async function searchFor(
  services: Pick<AppServices, "db" | "siteName">,
  who: { id: string; role: string | null },
  raw: string,
  limit: number,
  readOnly = false,
): Promise<SearchResults> {
  const shown = raw.trim().slice(0, 100);
  const q = shown.toLocaleLowerCase("en-GB");
  if (q.length < MIN_LETTERS) return { q: shown, mine: [], join: [], help: [], guides: [] };
  // Everything searched is looked up at the same time (each waits on the database).
  const [own, offered, settings, readable] = await Promise.all([
    myCourses(services.db, who.id, new Date(), readOnly),
    catalogue(services.db, who.id),
    loadSettings(services.db, services.siteName),
    guidesFor(services, who),
  ]);
  const mine = own
    .filter((c) => matches(q, c.title, c.shortDescription))
    // Courses still to finish come first.
    .sort((a, b) => Number(a.status === "Complete") - Number(b.status === "Complete"))
    .slice(0, limit)
    .map((c) => ({ courseId: c.courseId, title: c.title, percent: c.percent, status: c.status }));
  const join = offered
    .filter(
      (c) => !c.enrolled && c.canEnrol && matches(q, c.title, c.shortDescription, c.category, ...c.tags),
    )
    .slice(0, limit)
    .map((c) => ({ courseId: c.courseId, title: c.title }));
  const help = settings.help.questions
    .map((x, index) => ({ index, q: x.q, a: x.a }))
    .filter((x) => matches(q, x.q, x.a))
    .slice(0, limit)
    .map(({ index, q }) => ({ index, q }));
  const guides = readable
    .filter((g) => g.kind !== "answer" && guideSearchText(g).includes(q))
    .slice(0, limit)
    .map((g) => ({ id: g.id, title: g.title }));
  return { q: shown, mine, join, help, guides };
}
