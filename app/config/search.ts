/** Search (docs/features/learner-journey.md, section 2): what the box and the results page share. */
export type SearchResults = {
  q: string;
  mine: { courseId: string; title: string; percent: number; status: string }[];
  join: { courseId: string; title: string }[];
  help: { index: number; q: string }[];
  guides: { id: string; title: string }[];
};

export const MIN_LETTERS = 2;

export type SearchLink = { to: string; label: string; note: string; group: string };

/** The results as links, grouped in order: the person's courses, courses to join, Help. */
export function searchLinks(r: SearchResults): SearchLink[] {
  return [
    ...r.mine.map((c) => ({
      to: `/learn/${c.courseId}`,
      label: c.title,
      note: c.status === "Complete" ? "Finished" : `${c.percent}% done`,
      group: "My courses",
    })),
    ...r.join.map((c) => ({
      to: `/learn/${c.courseId}`,
      label: c.title,
      note: "",
      group: "Courses you can join",
    })),
    ...r.help.map((h) => ({ to: `/help?open=${h.index}`, label: h.q, note: "", group: "Help" })),
    ...r.guides.map((g) => ({ to: `/guides/${g.id}`, label: g.title, note: "", group: "Guides" })),
  ];
}
