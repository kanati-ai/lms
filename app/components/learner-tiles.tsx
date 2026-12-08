import type { ReactNode } from "react";
import { Link } from "react-router";
import { CourseIcon } from "~/components/course-art";
import { KIcon, type KIconName } from "~/components/kanati";
import type { CourseIconData } from "~/config/course-icon";

/**
 * The parts the learner's pages share in the next-gen look (docs/features/learner-design.md, section 9): a tile
 * with a small label, the rows inside one, a course's path as short marks, and a thin bar of progress. A tile is
 * the dashboard's own (`k-dtile`, docs/features/dashboard.md), so a figure looks the same wherever it is drawn;
 * what is added here is in `app/learner.css`.
 */

/** A section of an account page: a tile whose first thing is its small label. */
export const accountTile = "k-dtile k-acc-sec";

/** A tile: a small label as its heading, then what it holds. */
export function LearnerTile({
  id,
  label,
  aside,
  className = "",
  children,
  ...rest
}: {
  id: string;
  label: ReactNode;
  /** A quiet link or a help hint at the right of the label. */
  aside?: ReactNode;
  className?: string;
  children: ReactNode;
  "data-tile"?: string;
}) {
  return (
    <section className={`k-dtile k-ltile ${className}`} aria-labelledby={id} {...rest}>
      <div className="k-lth">
        <h2 id={id} className="k-dth">
          <span>{label}</span>
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** The mark at the left of a row: a course's own icon, small, or a plain symbol in quiet ink. */
export function RowMark({
  course,
  icon,
}: {
  course?: { icon: CourseIconData | null | undefined; courseId: string };
  icon?: KIconName;
}) {
  if (course)
    return <CourseIcon icon={course.icon} courseId={course.courseId} size={24} className="k-lr-mark" />;
  return (
    <span className="k-lr-mark k-lr-sym" aria-hidden="true">
      <KIcon name={icon ?? "chev"} size={16} />
    </span>
  );
}

/**
 * One row of a tile's list, the whole of it a link: a mark, a name with a quiet line under it, and a few words at
 * the right. `late` puts those words in red, which is kept for what is overdue or has run out.
 */
export function TileRow({
  to,
  reload = false,
  mark,
  name,
  line,
  end,
  late = false,
}: {
  to: string;
  /** A full page load, for a course (which opens outside the frame). */
  reload?: boolean;
  mark: ReactNode;
  name: ReactNode;
  line?: ReactNode;
  end?: ReactNode;
  late?: boolean;
}) {
  return (
    <Link to={to} reloadDocument={reload} className="k-lr">
      {mark}
      <span className="k-lr-tx">
        <b>{name}</b>
        {line && <small>{line}</small>}
      </span>
      {end && <em className={late ? "k-late" : undefined}>{end}</em>}
    </Link>
  );
}

/**
 * A course's path: one short mark for each page, grouped by part, with the exam as a dot. A page done is a
 * dark mark, the place a longer one in the accent, and a page to come a pale one. The same progress is said in
 * words for a screen reader.
 */
export function PathMarks({
  groups,
  label,
}: {
  groups: { key: string; test: boolean; marks: ("d" | "h" | "t")[] }[];
  label: string;
}) {
  return (
    <span className="k-lpath" role="img" aria-label={label} data-path="">
      {groups.map((g) => (
        <span key={g.key} data-test={g.test ? "" : undefined}>
          {g.marks.map((m, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: one mark for each page, in order.
            <i key={i} data-mark={m} />
          ))}
        </span>
      ))}
    </span>
  );
}

/**
 * A thin bar of progress. With a `label` it is a progress bar a screen reader can read; without one it is drawn
 * for the eye only, for a place where the words beside it already say the same.
 */
export function ThinBar({ percent, label }: { percent: number; label?: string }) {
  const p = Math.max(0, Math.min(100, Math.round(percent)));
  if (!label)
    return (
      <span className="k-lbar" aria-hidden="true" data-bar={p}>
        <i style={{ width: `${p}%` }} />
      </span>
    );
  return (
    <span
      className="k-lbar"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={p}
      aria-label={label}
      data-bar={p}
    >
      <i style={{ width: `${p}%` }} />
    </span>
  );
}
