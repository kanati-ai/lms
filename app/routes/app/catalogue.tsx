import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { type CardCourse, CatalogueGrid } from "~/components/course-card";
import { KIcon } from "~/components/kanati";
import { ExampleNotice } from "~/components/learning";
import { Term } from "~/components/term";
import { enrolledStanding } from "~/config/learner-pages";
import { loadSettings } from "~/config/store.server";
import { CardBuy, type Offer } from "~/integrations/payments/points";
import { offersFor, pricedCourseIds } from "~/integrations/payments/points.server";
import { exampleCourses } from "~/lib/examples";
import type { FrameHandle } from "~/lib/frame";
import { anyPublishedCourse, type CatalogueCard, catalogueCards } from "~/server/learning.server";
import { servicesContext } from "~/server/services";
import { readOnly, requireUser } from "~/server/session.server";
import type { Route } from "./+types/catalogue";

/**
 * The Catalogue (docs/features/learner-design.md, sections 5 and 9): what else can be taken. Search and filters, then one
 * card per course the person can see; a card opens the course's own page, and its button starts the course.
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  const empty = { categories: [], tags: [] };
  if (!(await anyPublishedCourse(services.db))) return { real: false as const, courses: [], lists: empty };
  const lists = (await loadSettings(services.db, services.siteName)).catalogue;
  const cards = await catalogueCards(services.db, user.id, lists, new Date(), readOnly(user));
  // Course purchases (decision 42, point 4): a priced course shows Buy with its price where Start would be, and
  // never Start: without a way to buy it, it shows as one only an administrator can enrol people on.
  const priced = await pricedCourseIds(services);
  const offers = await offersFor(
    services,
    cards.filter((c) => c.standing === "can-enrol" && priced.has(c.courseId)).map((c) => c.courseId),
  );
  const courses = cards.map((c) =>
    c.standing === "can-enrol" && priced.has(c.courseId)
      ? {
          ...c,
          standing: offers.has(c.courseId) ? c.standing : ("assigned-only" as const),
          buy: offers.get(c.courseId),
        }
      : c,
  );
  // Only the categories and tags some visible course uses are offered as filters.
  return {
    real: true as const,
    courses,
    lists: {
      categories: lists.categories
        .filter((c) => courses.some((x) => x.categoryKey === c.key))
        .map((c) => ({ key: c.key, name: c.name })),
      tags: lists.tags
        .filter((t) => courses.some((x) => x.tagKeys.includes(t.key)))
        .map((t) => ({ key: t.key, name: t.name })),
    },
  };
}

type Lists = { categories: { key: string; name: string }[]; tags: { key: string; name: string }[] };

const asCard = (c: CatalogueCard & { buy?: Offer }): CardCourse => ({
  courseId: c.courseId,
  title: c.title,
  summary: c.shortDescription,
  category: c.category,
  icon: c.icon,
  cover: c.cover,
  minutes: c.minutes,
  atLeast: c.atLeast,
  parts: c.parts,
  certificate: c.certificate,
  cpdHours: c.cpdHours,
  standing: c.standing,
  about: `/learn/${c.courseId}/about`,
  href: `/learn/${c.courseId}`,
  ...(c.buy ? { buy: <CardBuy offer={c.buy} /> } : {}),
});

/** Phones have no top bar: the page's name and its line are here instead. */
function PhoneHead() {
  return (
    <div className="k-phead">
      <h1>Catalogue</h1>
      <p className="k-lead">
        <Term text={SUB} />
      </p>
    </div>
  );
}

/** The search field above the cards. */
function Search({ value, onChange }: { value?: string; onChange?: (v: string) => void }) {
  return (
    <label className="k-search">
      <KIcon name="search" size={16} />
      <span className="sr-only">Search the catalogue</span>
      <input
        id="catalogue-search"
        type="search"
        value={value}
        onChange={onChange ? (e) => onChange(e.target.value) : undefined}
        placeholder="Search courses"
        autoComplete="off"
      />
    </label>
  );
}

function RealCatalogue({ courses, lists }: { courses: (CatalogueCard & { buy?: Offer })[]; lists: Lists }) {
  const [q, setQ] = useState("");
  const [params] = useSearchParams();
  const cat = params.get("category") ?? "";
  const tags = params.getAll("tag");
  // A course must be in the chosen category and have every chosen tag.
  const shown = courses.filter(
    (c) =>
      `${c.title} ${c.shortDescription} ${c.category} ${c.tags.join(" ")}`
        .toLowerCase()
        .includes(q.toLowerCase()) &&
      (!cat || c.categoryKey === cat) &&
      tags.every((t) => c.tagKeys.includes(t)),
  );
  const withTag = (key: string) => {
    const next = new URLSearchParams(params);
    const list = next.getAll("tag");
    next.delete("tag");
    for (const t of list.includes(key) ? list.filter((x) => x !== key) : [...list, key])
      next.append("tag", t);
    return `?${next}`;
  };
  const withCategory = (key: string) => {
    const next = new URLSearchParams(params);
    if (key) next.set("category", key);
    else next.delete("category");
    const out = next.toString();
    return out ? `?${out}` : "?";
  };
  return (
    <div className="k-page k-lp">
      <PhoneHead />
      <div className="k-tools">
        <Search value={q} onChange={setQ} />
        {lists.categories.length > 0 && (
          <fieldset className="k-chips">
            <legend className="sr-only">Category</legend>
            {[{ key: "", name: "All" }, ...lists.categories].map((c) => (
              <Link
                key={c.key || "all"}
                to={withCategory(c.key)}
                role="button"
                aria-pressed={cat === c.key}
                preventScrollReset
                className="k-chip"
              >
                {c.name}
              </Link>
            ))}
          </fieldset>
        )}
        {lists.tags.length > 0 && (
          <fieldset className="k-chips">
            <legend className="sr-only">Tags</legend>
            {lists.tags.map((t) => (
              <Link
                key={t.key}
                to={withTag(t.key)}
                aria-pressed={tags.includes(t.key)}
                role="button"
                preventScrollReset
                className="k-chip"
              >
                {t.name}
              </Link>
            ))}
          </fieldset>
        )}
        <span className="k-n2" aria-live="polite">
          {shown.length === 1 ? "1 course" : `${shown.length} courses`}
        </span>
      </div>
      {shown.length === 0 && (
        <p className="k-empty">
          <Term text={"No courses match."} />
        </p>
      )}
      <CatalogueGrid courses={shown.map(asCard)} />
    </div>
  );
}

const SUB = "Courses you can choose to take";

export const handle: FrameHandle = {
  title: "Catalogue",
  frame: { title: "heading", sub: () => <Term text={SUB} /> },
};

export function meta(_: Route.MetaArgs) {
  return [{ title: "Catalogue" }];
}

const filters = ["All", "Courses", "Tests", "Learning paths", "Under 30 minutes"];

export default function Catalogue({ loaderData }: Route.ComponentProps) {
  if (loaderData.real) return <RealCatalogue courses={loaderData.courses} lists={loaderData.lists} />;
  return (
    <div className="k-page k-lp">
      <PhoneHead />
      <div className="mb-3">
        <ExampleNotice />
      </div>
      <div className="k-tools">
        <Search />
        <fieldset className="k-chips">
          <legend className="sr-only">Show</legend>
          {filters.map((f, i) => (
            <button key={f} type="button" aria-pressed={i === 0} className="k-chip">
              {f}
            </button>
          ))}
        </fieldset>
      </div>
      <CatalogueGrid
        courses={exampleCourses.map((c) => ({
          courseId: c.id,
          title: c.title,
          summary: "",
          category: c.type,
          icon: null,
          cover: null,
          minutes: c.minutes,
          parts: 10,
          certificate: false,
          cpdHours: null,
          standing: enrolledStanding(c.progress >= 100, c.progress > 0),
          about: "/learn/example",
          href: "/learn/example",
        }))}
      />
    </div>
  );
}
