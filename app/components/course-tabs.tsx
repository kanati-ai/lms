import { Link } from "react-router";

/**
 * The way between a course's own pages that sit outside the course builder (reviews, learners) and the builder
 * itself. The builder's stage bar does this job on its own pages.
 */
export function CourseTabs({
  courseId,
  current,
  sources,
  isTemplate = false,
}: {
  courseId: string;
  current: "editor" | "sources" | "review" | "learners" | "preview";
  sources?: number;
  isTemplate?: boolean;
}) {
  const base = `/admin/courses/${courseId}`;
  const tabs: [typeof current, string, string][] = [
    ["editor", base, "Course builder"],
    ["sources", `${base}/sources`, sources === undefined ? "Sources" : `Sources (${sources})`],
    ...(isTemplate
      ? []
      : ([
          ["review", `${base}/review`, "Reviews"],
          ["learners", `${base}/learners`, "Learners"],
        ] as [typeof current, string, string][])),
    ["preview", `${base}/preview`, "Preview as learner"],
  ];
  return (
    // The tabs wrap onto a second row where five do not fit across (a phone).
    <nav aria-label="Course views" className="k-seg k-seg-lg" style={{ flexWrap: "wrap", maxWidth: "100%" }}>
      {tabs.map(([key, to, text]) => (
        <Link key={key} to={to} aria-current={current === key ? "page" : undefined}>
          {text}
        </Link>
      ))}
    </nav>
  );
}
